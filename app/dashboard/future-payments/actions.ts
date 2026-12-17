"use server";

import { directorAccountId } from "@/lib/director.mjs";
import { Decimal128, MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { completeMutation } from "@/lib/mutation-result";
import { approvedMutation } from "@/lib/approval-data";
import { approvalsPath } from "@/lib/approvals";
import { recordActivity } from "@/lib/activity";
import { databaseTransaction } from "@/lib/database";
import { activePayments, editablePayments, futurePayments, findPaymentCategory, paymentCategories, paymentManagementFilter, remainingPaymentAmount } from "@/lib/future-payment-data";
import { bankFuturePaymentsPath, futurePaymentsPath, parsePaymentQuery, paymentUrl, type PaymentQuery } from "@/lib/future-payments";
import { bankPath, financePath, kassaMethods, parseOperationAmount, parsePaymentComment, parseSplitAmounts, paymentMethods } from "@/lib/finance";
import { financeEntries, requireFinance, requireLedger } from "@/lib/finance-data";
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
  const actor = await requireLedger();
  const treasury = actor.role === "treasurer";
  const editing = form.has("revision");
  if ((editing && actor.role === "director") || (!editing && treasury)) return { error: "checkFields" };
  const id = text(form, "id");
  const rawRevision = text(form, "revision");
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
  if (paymentComment === null || (treasury && method !== "transfer")) return { error: "checkFields" };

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
        const filter = { _id: id, ...paymentManagementFilter(actor), revision, category: submittedCategory };
        const payment = await futurePayments().findOne(filter, { session });
        if (!payment) return "paymentChanged";
        if (payment.paidAmount && ((treasury && method !== "transfer") || amount.uzs <= BigInt(payment.paidAmount.toString()))) return "paymentBelowPaid";
        const update = await futurePayments().updateOne(filter, {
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
  revalidatePath(bankFuturePaymentsPath);
  if (treasury) {
    revalidatePath(futurePaymentsPath);
    completeMutation(bankFuturePaymentsPath);
  }
  complete({ ...query, category }, id);
}

export async function manageFuturePayment(query: PaymentQuery, operation: "register" | "delete", _previous: State, form: FormData): Promise<State> {
  const actor = await requireLedger();
  if (operation === "delete" && actor.role === "director") return { error: "checkFields" };
  const treasury = actor.role === "treasurer";
  const id = text(form, "id");
  const revision = text(form, "revision");
  if (!isWarehouseId(id) || !/^\d{1,12}$/.test(revision) || !["register", "delete"].includes(operation)) return { error: "checkFields" };

  const registeredDate = text(form, "registeredDate");
  const split = operation === "register" && form.has("splitPayment");
  const method = split ? "transfer" : paymentMethods.find((candidate) => candidate === form.get("method"));
  if (treasury && operation === "register" && (split || method !== "transfer")) return { error: "checkFields" };
  const portions = split ? parseSplitAmounts(form) : null;
  if (split && !portions) return { error: "invalidAmount" };
  if (operation === "register" && (!isEmploymentDate(registeredDate) || registeredDate > employmentToday() || !method)) {
    return { error: "checkFields" };
  }
  const actual = operation === "register" && !split && form.has("amount") ? parseOperationAmount(form) : null;
  if (actual && "error" in actual) return { error: actual.error };
  const paymentComment = parsePaymentComment(method, form.get("paymentComment"));
  if (paymentComment === null) return { error: "checkFields" };
  const actualFields = portions ? {
    amount: Decimal128.fromString(portions.total.toString()), sourceAmount: null, usdRate: null,
    splitAmounts: { cash: Decimal128.fromString(portions.cash.toString()), transfer: Decimal128.fromString(portions.transfer.toString()) },
  } : actual ? {
    amount: Decimal128.fromString(actual.uzs.toString()),
    sourceAmount: actual.usdRate ? Decimal128.fromString(actual.amount.toString()) : null,
    usdRate: actual.usdRate,
  } : {};
  const now = new Date();
  const identity = { _id: id, ...(treasury ? {} : { owner: operation === "register" && actor.role === "accountant" ? { $in: [actor._id, directorAccountId] } : actor._id }), ...activePayments };
  const target = { ...identity, ...editablePayments, revision: Number(revision) };
  try {
    if (operation === "delete") {
      const error = await approvedMutation(actor._id, { scope: "futurePayment", id, revision: target.revision, operation: "delete" }, async (session) => {
        const result = await futurePayments().updateOne({ _id: id, revision: target.revision, ...paymentManagementFilter(actor) }, {
          $set: { deletedAt: now, updatedAt: now }, $inc: { revision: 1 },
        }, { session });
        if (!result.matchedCount) return "paymentChanged";
      });
      if (error) return { error };
    } else if (method) {
      const saved = await databaseTransaction(async (session) => {
        const installmentId = `${id}:installment:${target.revision}`;
        const prior = await financeEntries().findOne({ _id: installmentId, createdBy: actor._id }, { session });
        if (prior) {
          return prior.date === registeredDate && prior.method === (split ? "cash" : method) &&
            (portions ? prior.amount.toString() === portions.cash.toString() && Boolean(await financeEntries().findOne({ _id: `${installmentId}:transfer`, amount: Decimal128.fromString(portions.transfer.toString()) }, { session })) : true) &&
            (!actual || (prior.amount.toString() === actual.amount.toString() && prior.usdRate === actual.usdRate));
        }

        const pending = await futurePayments().findOne({ ...target, registeredDate: { $exists: false } }, { session });
        if (pending || treasury) {
          if (!pending || (treasury && pending.method !== "transfer")) return false;
          const remaining = remainingPaymentAmount(pending);
          const installment = portions?.total ?? actual?.uzs ?? remaining;
          if (installment <= 0 || installment > remaining) return "paymentAboveRemaining" as const;
          const paidAmount = Decimal128.fromString((BigInt(pending.paidAmount?.toString() ?? "0") + installment).toString());
          const result = await futurePayments().updateOne(target, {
            $set: { paidAmount, updatedBy: actor._id, updatedAt: now,
              ...(installment === remaining ? { registeredDate, postedToFinance: true as const } : {}) },
            $inc: { revision: 1 },
          }, { session });
          if (!result.matchedCount) return false;
          const usdRate = actual ? actual.usdRate : pending.paidAmount ? null : pending.usdRate;
          const ledgerAmount = actual ? actual.amount : pending.paidAmount ? remaining : BigInt((pending.sourceAmount ?? pending.amount).toString());
          const legs = portions ? kassaMethods.map((method, index) => ({
            _id: index ? `${installmentId}:transfer` : installmentId, method,
            amount: Decimal128.fromString(portions[method].toString()), usdRate: null,
          })) : [{ _id: installmentId, method, amount: Decimal128.fromString(ledgerAmount.toString()), usdRate }];
          await financeEntries().insertMany(legs.map(leg => ({
            ...leg, futurePaymentId: id, name: pending.purpose, counterparty: pending.payee, paymentComment,
            currency: leg.usdRate ? "USD" as const : "UZS" as const, kind: "expense" as const,
            date: registeredDate, revision: 0, createdAt: now, updatedAt: now, createdBy: actor._id, updatedBy: actor._id,
          })), { session });
          await recordActivity(actor, { area: "finance", change: "activityCreated", title: pending.purpose }, session);
          return true;
        }

        const payment = await futurePayments().findOneAndUpdate({ ...target, ...(treasury ? { method: "transfer" as const } : {}), registeredDate: { $exists: false } }, {
          $set: { ...actualFields, registeredDate, method, paymentComment, postedToFinance: true, updatedBy: actor._id, updatedAt: now }, $inc: { revision: 1 },
        }, { session });
        if (!payment) {
          return Boolean(await futurePayments().findOne({
            ...identity, ...actualFields, paidAmount: { $exists: false }, ...(split ? {} : { splitAmounts: { $exists: false } }), revision: Number(revision) + 1, registeredDate, method, paymentComment, postedToFinance: true,
            ...(treasury ? { updatedBy: actor._id } : {}),
          }, { session, projection: { _id: 1 } }));
        }
        const usdRate = actual ? actual.usdRate : payment.usdRate;
        const ledgerAmount = actual ? Decimal128.fromString(actual.amount.toString()) : payment.sourceAmount ?? payment.amount;
        const legs = portions ? kassaMethods.map((method, index) => ({
          _id: index ? `${id}:transfer` : id, method, amount: Decimal128.fromString(portions[method].toString()), usdRate: null,
        })) : [{ _id: id, method, amount: ledgerAmount, usdRate }];
        await financeEntries().insertMany(legs.map(leg => ({
          ...leg, futurePaymentId: id, name: payment.purpose, counterparty: payment.payee, paymentComment,
          currency: leg.usdRate ? "USD" as const : "UZS" as const, kind: "expense" as const, date: registeredDate, revision: 0,
          createdAt: now, updatedAt: now, createdBy: actor._id, updatedBy: actor._id,
        })), { session });
        await recordActivity(actor, { area: "finance", change: "activityCreated", title: payment.purpose }, session);
        return true;
      });
      if (saved !== true) return { error: saved || "paymentChanged" };
    }
  } catch (error) {
    console.error("Future payment update failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  revalidatePath(bankPath);
  revalidatePath(bankFuturePaymentsPath);
  if (treasury) {
    revalidatePath(futurePaymentsPath);
    revalidatePath(financePath);
    completeMutation(bankFuturePaymentsPath);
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
