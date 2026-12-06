"use server";

import { Decimal128, MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { completeMutation } from "@/lib/mutation-result";
import { recordActivity } from "@/lib/activity";
import { approvedMutation } from "@/lib/approval-data";
import { approvalsPath } from "@/lib/approvals";
import { databaseTransaction } from "@/lib/database";
import { activeDebt, debts } from "@/lib/debt-data";
import { debtUrl, debtsPath, parseDebtQuery } from "@/lib/debts";
import { financeEntries, financeVisible, requireAccountant } from "@/lib/finance-data";
import { financePath, parseOperationAmount, parsePaymentComment, paymentMethods } from "@/lib/finance";
import type { MessageKey } from "@/lib/messages";
import { isWarehouseId } from "@/lib/warehouse";
import { isEmploymentDate } from "@/lib/workers";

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

export async function payDebt(_previous: State, form: FormData): Promise<State> {
  const actor = await requireAccountant();
  const id = text(form, "id");
  const paymentId = text(form, "paymentId");
  const date = text(form, "date");
  const amount = parseOperationAmount(form);
  const method = paymentMethods.find((value) => value === form.get("method"));
  if (!isWarehouseId(id) || !isWarehouseId(paymentId) || !isEmploymentDate(date) || !method) return { error: "checkFields" };
  if ("error" in amount) return { error: amount.error };
  const paymentComment = parsePaymentComment(method, form.get("paymentComment"));
  if (paymentComment === null) return { error: "checkFields" };
  const settlementUzs = Decimal128.fromString(amount.uzs.toString());
  const payment = { _id: paymentId, debtId: id, createdBy: actor._id, date, method,
    amount: Decimal128.fromString(amount.amount.toString()), settlementUzs, currency: amount.currency, usdRate: amount.usdRate, paymentComment, ...financeVisible };
  try {
    const error = await databaseTransaction(async (session) => {
      const debt = await debts().findOne({ _id: id, ...activeDebt }, { session });
      if (!debt) return "approvalStale" as const;
      const now = new Date();
      await financeEntries().insertOne({
        _id: paymentId, debtId: id, name: debt.purpose, counterparty: debt.creditor,
        date, method, amount: payment.amount, settlementUzs, currency: amount.currency, usdRate: amount.usdRate, paymentComment, kind: "expense", revision: 0,
        createdAt: now, updatedAt: now, createdBy: actor._id, updatedBy: actor._id,
      }, { session });
      await debts().updateOne({ _id: id }, { $inc: { paid: settlementUzs, revision: 1 }, $set: { updatedAt: now } }, { session });
      await recordActivity(actor, { area: "debts", change: "activityDebtPaid", title: debt.purpose, debtId: id }, session);
    });
    if (error) return { error };
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      if (!await financeEntries().findOne(payment)) return { error: "financeChanged" };
    } else {
      console.error("Debt payment failed", error instanceof Error ? error.name : "Unknown error");
      return { error: "saveError" };
    }
  }
  complete(form, id);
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
