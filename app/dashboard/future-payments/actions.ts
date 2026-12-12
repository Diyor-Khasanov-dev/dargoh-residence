"use server";

import { directorAccountId } from "@/lib/director.mjs";
import { Decimal128, MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { completeMutation } from "@/lib/mutation-result";
import { approvedMutation } from "@/lib/approval-data";
import { approvalsPath } from "@/lib/approvals";
import { recordActivity } from "@/lib/activity";
import { databaseTransaction } from "@/lib/database";
import { activePayments, editablePayments, futurePayments, findPaymentCategory, paymentCategories } from "@/lib/future-payment-data";
import { futurePaymentsPath, parsePaymentQuery, paymentUrl, type PaymentQuery } from "@/lib/future-payments";
import { financePath, parseOperationAmount, parsePaymentComment, paymentMethods } from "@/lib/finance";
import { financeEntries, requireAccountant, requireFinance } from "@/lib/finance-data";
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
  const actor = await requireFinance();
  if (form.has("revision") && actor.role !== "accountant") return { error: "checkFields" };
  const id = text(form, "id");
  const rawRevision = text(form, "revision");
  const editing = form.has("revision");
  const purpose = text(form, "purpose");
  const payee = text(form, "payee");
  const submittedCategory = text(form, "category");
  const dueDate = text(form, "dueDate");
  const startDate = form.has("startDate") ? text(form, "startDate") : dueDate;
  const method = paymentMethods.find((candidate) => candidate === form.get("method"));
  const amount = parseOperationAmount(form);
  const paymentComment = parsePaymentComment(method, form.get("paymentComment"));
  if (!isWarehouseId(id) || (editing && !/^\d{1,12}$/.test(rawRevision)) || !isEmploymentDate(startDate) || !isEmploymentDate(dueDate) || startDate > dueDate || !method ||
      !purpose || purpose.length > 120 || !payee || payee.length > 120 || !submittedCategory || submittedCategory.length > 80) return { error: "checkFields" };
  if ("error" in amount) return { error: amount.error };
  if (paymentComment === null) return { error: "checkFields" };

  const category = await findPaymentCategory(submittedCategory);
  if (!category || (query.category && query.category.toLowerCase() !== category.toLowerCase())) return { error: "paymentCategoryRequired" };
  const fields = { purpose, payee, category, startDate, dueDate, method, paymentComment, amount: Decimal128.fromString(amount.uzs.toString()),
    sourceAmount: amount.usdRate ? Decimal128.fromString(amount.amount.toString()) : null, usdRate: amount.usdRate };
  const identity = { _id: id, owner: actor._id, ...activePayments };
  const now = new Date();
  try {
    if (editing) {
      const revision = Number(rawRevision);
      const error = await approvedMutation(actor._id, { scope: "futurePayment", id, revision, operation: "edit" }, async (session) => {
        const update = await futurePayments().updateOne({ ...identity, ...editablePayments, revision, category: submittedCategory }, {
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
  complete({ ...query, category }, id);
}

export async function manageFuturePayment(query: PaymentQuery, operation: "register" | "delete", _previous: State, form: FormData): Promise<State> {
  const actor = operation === "register" ? await requireFinance() : await requireAccountant();
  const id = text(form, "id");
  const revision = text(form, "revision");
  if (!isWarehouseId(id) || !/^\d{1,12}$/.test(revision) || !["register", "delete"].includes(operation)) return { error: "checkFields" };

  const registeredDate = text(form, "registeredDate");
  const method = paymentMethods.find((candidate) => candidate === form.get("method"));
  if (operation === "register" && (!isEmploymentDate(registeredDate) || registeredDate > employmentToday() || !method)) {
    return { error: "checkFields" };
  }
  const actual = operation === "register" && form.has("amount") ? parseOperationAmount(form) : null;
  if (actual && "error" in actual) return { error: actual.error };
  const paymentComment = parsePaymentComment(method, form.get("paymentComment"));
  if (paymentComment === null) return { error: "checkFields" };
  const actualFields = actual ? {
    amount: Decimal128.fromString(actual.uzs.toString()),
    sourceAmount: actual.usdRate ? Decimal128.fromString(actual.amount.toString()) : null,
    usdRate: actual.usdRate,
  } : {};
  const now = new Date();
  const identity = { _id: id, owner: operation === "register" && actor.role === "accountant" ? { $in: [actor._id, directorAccountId] } : actor._id, ...activePayments };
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
          $set: { ...actualFields, registeredDate, method, paymentComment, postedToFinance: true, updatedAt: now }, $inc: { revision: 1 },
        }, { session });
        if (!payment) {
          return Boolean(await futurePayments().findOne({
            ...identity, ...actualFields, revision: Number(revision) + 1, registeredDate, method, paymentComment, postedToFinance: true,
          }, { session, projection: { _id: 1 } }));
        }
        const usdRate = actual ? actual.usdRate : payment.usdRate;
        const ledgerAmount = actual ? Decimal128.fromString(actual.amount.toString()) : payment.sourceAmount ?? payment.amount;
        await financeEntries().insertOne({
          _id: id, futurePaymentId: id, name: payment.purpose, counterparty: payment.payee, amount: ledgerAmount, usdRate, paymentComment,
          currency: usdRate ? "USD" : "UZS", kind: "expense", method, date: registeredDate, revision: 0,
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

export async function savePaymentCategory(_previous: State, form: FormData): Promise<State> {
  await requireFinance();
  const name = text(form, "name");
  if (!name || name.length > 80) return { error: "checkFields" };
  const existing = await findPaymentCategory(name);
  if (existing) complete({ ...parsePaymentQuery({}), category: existing });
  const _id = name.normalize("NFKC").toLowerCase();
  const seller = await paymentCategories().findOneAndUpdate({ _id }, { $setOnInsert: { name } }, { upsert: true, returnDocument: "after" });
  complete({ ...parsePaymentQuery({}), category: seller?.name ?? name });
}
