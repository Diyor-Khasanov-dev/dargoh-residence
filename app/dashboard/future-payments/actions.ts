"use server";

import { Decimal128, MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { completeMutation } from "@/lib/mutation-result";
import { approvedMutation } from "@/lib/approval-data";
import { approvalsPath } from "@/lib/approvals";
import { recordActivity } from "@/lib/activity";
import { databaseTransaction } from "@/lib/database";
import { activePayments, editablePayments, futurePayments } from "@/lib/future-payment-data";
import { futurePaymentsPath, parsePaymentQuery, paymentUrl, type PaymentQuery } from "@/lib/future-payments";
import { financePath, parseAmount, paymentMethods } from "@/lib/finance";
import { financeEntries, requireAccountant } from "@/lib/finance-data";
import type { MessageKey } from "@/lib/messages";
import { isWarehouseId } from "@/lib/warehouse";
import { employmentToday, isEmploymentDate } from "@/lib/workers";

type State = { error?: MessageKey };

function text(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value.trim().replace(/\s+/gu, " ") : "";
}

function complete(query: PaymentQuery, id?: string): never {
  revalidatePath(futurePaymentsPath);
  revalidatePath(approvalsPath);
  revalidatePath("/dashboard/notifications");
  revalidatePath(financePath);
  revalidatePath("/dashboard");
  completeMutation(paymentUrl(parsePaymentQuery({ ...query, page: String(query.page) }), id));
}

export async function saveFuturePayment(query: PaymentQuery, _previous: State, form: FormData): Promise<State> {
  const actor = await requireAccountant();
  const id = text(form, "id");
  const rawRevision = text(form, "revision");
  const editing = form.has("revision");
  const purpose = text(form, "purpose");
  const payee = text(form, "payee");
  const category = text(form, "category");
  const dueDate = text(form, "dueDate");
  const method = paymentMethods.find((candidate) => candidate === form.get("method"));
  const amount = parseAmount(text(form, "amount"));
  if (!isWarehouseId(id) || (editing && !/^\d{1,12}$/.test(rawRevision)) || !isEmploymentDate(dueDate) || !method ||
      !purpose || purpose.length > 120 || !payee || payee.length > 120 || !category || category.length > 80) return { error: "checkFields" };
  if (amount === null) return { error: "invalidAmount" };

  const fields = { purpose, payee, category, dueDate, method, amount: Decimal128.fromString(amount.toString()) };
  const identity = { _id: id, owner: actor._id, ...activePayments };
  const now = new Date();
  try {
    if (editing) {
      const revision = Number(rawRevision);
      const error = await approvedMutation(actor._id, { scope: "futurePayment", id, revision, operation: "edit" }, async (session) => {
        const update = await futurePayments().updateOne({ ...identity, ...editablePayments, revision }, {
          $set: { ...fields, updatedAt: now }, $inc: { revision: 1 },
        }, { session });
        if (!update.matchedCount) return "paymentChanged";
      });
      if (error) return { error };
    } else {
      await futurePayments().insertOne({ _id: id, ...fields, owner: actor._id, revision: 0, createdAt: now, updatedAt: now });
    }
  } catch (error) {
    if (!editing && error instanceof MongoServerError && error.code === 11000) {
      if (!await futurePayments().findOne({ ...identity, ...fields, revision: 0 })) return { error: "paymentChanged" };
    } else {
      console.error("Future payment save failed", error instanceof Error ? error.name : "Unknown error");
      return { error: "saveError" };
    }
  }
  complete(query, id);
}

export async function manageFuturePayment(query: PaymentQuery, operation: "register" | "delete", _previous: State, form: FormData): Promise<State> {
  const actor = await requireAccountant();
  const id = text(form, "id");
  const revision = text(form, "revision");
  if (!isWarehouseId(id) || !/^\d{1,12}$/.test(revision) || !["register", "delete"].includes(operation)) return { error: "checkFields" };

  const registeredDate = text(form, "registeredDate");
  const method = paymentMethods.find((candidate) => candidate === form.get("method"));
  if (operation === "register" && (!isEmploymentDate(registeredDate) || registeredDate > employmentToday() || !method)) {
    return { error: "checkFields" };
  }
  const now = new Date();
  const identity = { _id: id, owner: actor._id, ...activePayments };
  const target = { ...identity, ...editablePayments, revision: Number(revision) };
  try {
    if (operation === "delete") {
      const error = await approvedMutation(actor._id, { scope: "futurePayment", id, revision: target.revision, operation: "delete" }, async (session) => {
        const result = await futurePayments().updateOne(target, {
          $set: { deletedAt: now, updatedAt: now }, $inc: { revision: 1 },
        }, { session });
        if (!result.matchedCount) return "paymentChanged";
      });
      if (error) return { error };
    } else if (method) {
      const saved = await databaseTransaction(async (session) => {
        const payment = await futurePayments().findOneAndUpdate({ ...target, registeredDate: { $exists: false } }, {
          $set: { registeredDate, method, postedToFinance: true, updatedAt: now }, $inc: { revision: 1 },
        }, { session });
        if (!payment) {
          return Boolean(await futurePayments().findOne({
            ...identity, revision: Number(revision) + 1, registeredDate, method, postedToFinance: true,
          }, { session, projection: { _id: 1 } }));
        }
        await financeEntries().insertOne({
          _id: id, futurePaymentId: id, name: payment.purpose, counterparty: payment.payee, amount: payment.amount,
          currency: "UZS", kind: "expense", method, date: registeredDate, revision: 0,
          createdAt: now, updatedAt: now, createdBy: actor._id, updatedBy: actor._id,
        }, { session });
        await recordActivity(actor, { area: "finance", change: "activityCreated", title: payment.purpose }, session);
        return true;
      });
      if (!saved) return { error: "paymentChanged" };
    }
  } catch (error) {
    console.error("Future payment update failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  complete(query, operation === "register" ? id : undefined);
}
