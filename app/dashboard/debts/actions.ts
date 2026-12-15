"use server";

import { Decimal128, MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { completeMutation } from "@/lib/mutation-result";
import { recordActivity } from "@/lib/activity";
import { approvedMutation } from "@/lib/approval-data";
import { approvalsPath } from "@/lib/approvals";
import { databaseTransaction } from "@/lib/database";
import { activeDebt, creditorCollation, debts } from "@/lib/debt-data";
import { bankDebtsPath, debtUrl, debtsPath, parseDebtQuery } from "@/lib/debts";
import { financeEntries, financeVisible, requireAccountant, requireLedger } from "@/lib/finance-data";
import { bankPath, financePath, kassaMethods, parseOperationAmount, parsePaymentComment, parseOptionalPaymentComment, parseSplitAmounts, paymentMethods } from "@/lib/finance";
import type { MessageKey } from "@/lib/messages";
import { isWarehouseId } from "@/lib/warehouse";
import { employmentToday, isEmploymentDate } from "@/lib/workers";

type State = { error?: MessageKey };

function text(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function revisionValue(form: FormData) {
  const value = text(form, "revision");
  return /^\d{1,12}$/.test(value) ? Number(value) : null;
}

function complete(form: FormData, id?: string, creditor?: string): never {
  revalidatePath(debtsPath);
  revalidatePath(financePath);
  revalidatePath(approvalsPath);
  revalidatePath("/dashboard");
  completeMutation(debtUrl(parseDebtQuery({ page: form.get("page"), status: form.get("status"), q: form.get("q"), creditor: creditor ?? form.get("creditorFilter"), order: form.get("order") }), id));
}

export async function saveDebt(_previous: State, form: FormData): Promise<State> {
  const actor = await requireAccountant();
  const id = text(form, "id");
  const creditor = text(form, "creditor").replace(/\s+/gu, " ");
  const purpose = text(form, "purpose").replace(/\s+/gu, " ");
  const date = text(form, "date");
  const amount = parseOperationAmount(form);
  const revision = revisionValue(form);
  if (!isWarehouseId(id) || !isEmploymentDate(date) || !creditor || creditor.length > 120 ||
      !purpose || purpose.length > 120 || (form.has("revision") && revision === null)) return { error: "checkFields" };
  if ("error" in amount) return { error: amount.error };

  const fields = { creditor, purpose, date, amount: Decimal128.fromString(amount.uzs.toString()),
    sourceAmount: amount.usdRate ? Decimal128.fromString(amount.amount.toString()) : null, usdRate: amount.usdRate };
  try {
    if (revision !== null) {
      const error = await approvedMutation(actor._id, { scope: "debt", id, revision, operation: "edit" }, async (session) => {
        const result = await debts().updateOne({ _id: id, revision, supplyId: { $exists: false }, ...activeDebt }, {
          $set: { ...fields, updatedAt: new Date() }, $inc: { revision: 1 },
        }, { session });
        if (!result.matchedCount) return "approvalStale";
        await recordActivity(actor, { area: "debts", change: "activityEdited", title: purpose, debtId: id }, session);
      });
      if (error) return { error };
    } else {
      const now = new Date();
      await databaseTransaction(async (session) => {
        await debts().insertOne({ _id: id, ...fields, paid: Decimal128.fromString("0"),
          createdBy: actor._id, revision: 0, createdAt: now, updatedAt: now }, { session });
        await recordActivity(actor, { area: "debts", change: "activityCreated", title: purpose, debtId: id }, session);
      });
    }
  } catch (error) {
    if (revision === null && error instanceof MongoServerError && error.code === 11000) {
      if (!await debts().findOne({ _id: id, ...fields, createdBy: actor._id, revision: 0, ...activeDebt })) return { error: "approvalStale" };
    } else {
      console.error("Debt save failed", error instanceof Error ? error.name : "Unknown error");
      return { error: "saveError" };
    }
  }
  complete(form, id, creditor);
}

export async function payCreditor(_previous: State, form: FormData): Promise<State> {
  const actor = await requireLedger();
  if (actor.role !== "accountant" && actor.role !== "treasurer") return { error: "checkFields" };
  const treasury = actor.role === "treasurer";
  const creditor = text(form, "creditor");
  const paymentId = text(form, "paymentId");
  const date = text(form, "date");
  const split = form.has("splitPayment");
  const method = paymentMethods.find((value) => value === form.get("method"));
  if (!creditor || creditor.length > 120 || !isWarehouseId(paymentId) || !isEmploymentDate(date) ||
      (treasury && (date > employmentToday() || split || method !== "transfer")) || (!split && !method)) return { error: "checkFields" };

  const amount = split ? null : parseOperationAmount(form);
  if (amount && "error" in amount) return { error: amount.error };
  const portions = split ? parseSplitAmounts(form) : null;
  if (split && !portions) return { error: "invalidAmount" };
  const rawComment = form.get("paymentComment");
  const paymentComment = treasury ? parseOptionalPaymentComment(rawComment) : parsePaymentComment(method, rawComment);
  if (paymentComment === null) return { error: "checkFields" };
  const common = { createdBy: actor._id, date };
  const payments = portions ? kassaMethods.map((method, index) => ({
    ...common, _id: index ? `${paymentId}:transfer` : paymentId, method,
    amount: Decimal128.fromString(portions[method].toString()), settlementUzs: Decimal128.fromString(portions[method].toString()),
    currency: "UZS" as const, usdRate: null, paymentComment: "",
  })) : amount && method ? [{
    ...common, _id: paymentId, method, amount: Decimal128.fromString(amount.amount.toString()),
    settlementUzs: Decimal128.fromString(amount.uzs.toString()), currency: amount.currency, usdRate: amount.usdRate, paymentComment,
  }] : [];
  let accountName = creditor;
  try {
    const error = await databaseTransaction(async (session) => {
      const options = { session, collation: creditorCollation };
      const debt = await debts().findOne({ creditor, $or: [activeDebt, { paid: { $gt: Decimal128.fromString("0") } }] }, options);
      const prior = debt ? null : await financeEntries().findOne({ creditorPayment: creditor, ...financeVisible }, options);
      const name = debt?.creditor ?? prior?.creditorPayment;
      if (!name) return "approvalStale" as const;
      accountName = name;
      const now = new Date();
      await financeEntries().insertMany(payments.map(payment => ({
        ...payment, creditorPayment: name, name, counterparty: name, kind: "expense" as const, revision: 0,
        createdAt: now, updatedAt: now, updatedBy: actor._id,
      })), { session });
      await recordActivity(actor, { area: "debts", change: "activityDebtPaid", title: name, creditor: name }, session);
    });
    if (error) return { error };
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      const matches = await Promise.all(payments.map(payment => financeEntries().findOne({
        ...payment, creditorPayment: creditor, ...financeVisible,
      }, { collation: creditorCollation, projection: { _id: 1 } })));
      if (matches.some(match => !match)) return { error: "financeChanged" };
    } else {
      console.error("Creditor payment failed", error instanceof Error ? error.name : "Unknown error");
      return { error: "saveError" };
    }
  }
  revalidatePath(bankPath);
  revalidatePath(bankDebtsPath);
  if (treasury) {
    revalidatePath(debtsPath);
    revalidatePath(financePath);
    completeMutation(bankDebtsPath);
  }
  complete(form, undefined, accountName);
}

export async function deleteDebt(_previous: State, form: FormData): Promise<State> {
  const actor = await requireAccountant();
  const id = text(form, "id");
  const revision = revisionValue(form);
  if (!isWarehouseId(id) || revision === null) return { error: "checkFields" };
  try {
    const error = await approvedMutation(actor._id, { scope: "debt", id, revision, operation: "delete" }, async (session) => {
      const debt = await debts().findOneAndUpdate({ _id: id, revision, supplyId: { $exists: false }, ...activeDebt },
        { $set: { deletedAt: new Date() }, $inc: { revision: 1 } }, { session });
      if (!debt) return "approvalStale";
      await recordActivity(actor, { area: "debts", change: "activityDeleted", title: debt.purpose }, session);
    });
    if (error) return { error };
  } catch (error) {
    console.error("Debt deletion failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  complete(form);
}
