"use server";

import { isFinanceEntryId } from "@/lib/finance-entry-id";
import { reconcileTreasuryPayment } from "@/lib/treasury-corrections";
import { recordActivity } from "@/lib/activity";
import { databaseTransaction } from "@/lib/database";
import { approvedMutation } from "@/lib/approval-data";
import { Decimal128, MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { completeMutation } from "@/lib/mutation-result";
import { financeMutationFilter, financeVisible, financeEntries, requireLedger } from "@/lib/finance-data";
import { currencies, entryKinds, financePath, financeUrl, bankPath, parsePaymentComment, parseOptionalPaymentComment, toUzsMinorUnits, parseAmount, parseFinanceQuery, parseRate, paymentMethods } from "@/lib/finance";
import type { MessageKey } from "@/lib/messages";
import { employmentToday, isEmploymentDate } from "@/lib/workers";

type State = { error?: MessageKey };

function text(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function returnUrl(form: FormData, treasury: boolean) {
  return financeUrl(parseFinanceQuery({
    q: form.get("q"), balanceDate: form.get("balanceDate"), balancePeriod: form.get("balancePeriod"), page: form.get("page"), sort: form.get("sort"), kind: form.get("filterKind"), method: form.get("filterMethod"),
    period: form.get("period"), start: form.get("start"), end: form.get("end"),
  }), undefined, treasury ? bankPath : financePath);
}

function target(form: FormData) {
  const id = text(form, "id");
  const revision = text(form, "revision");
  if (!isFinanceEntryId(id) || !/^\d{1,12}$/.test(revision)) return null;
  return { _id: id, revision: Number(revision) };
}

export async function saveEntry(_previous: State, form: FormData): Promise<State> {
  const editing = form.has("revision");
  const session = await requireLedger();
  if (session.role === "director") return { error: "checkFields" };
  const id = text(form, "id");
  const existing = editing ? target(form) : null;
  if (editing ? !existing : !/^[0-9a-f-]{36}$/.test(id)) return { error: "checkFields" };

  const name = text(form, "name").trim().replace(/\s+/gu, " ");
  const value = parseAmount(text(form, "amount"));
  const date = text(form, "date");
  const kind = entryKinds.find((item) => item === form.get("kind"));
  const method = paymentMethods.find((item) => item === form.get("method"));
  if (session.role === "treasurer" && method !== "transfer") return { error: "checkFields" };
  const paymentComment = session.role === "treasurer" ? parseOptionalPaymentComment(form.get("paymentComment")) : parsePaymentComment(method, form.get("paymentComment"));
  if (paymentComment === null) return { error: "checkFields" };
  const currency = currencies.find((item) => item === form.get("currency"));
  const counterparty = text(form, "counterparty").trim().replace(/\s+/gu, " ");
  const usdRate = currency === "USD" ? parseRate(text(form, "usdRate")) : null;
  if (currency === "USD" && usdRate === null) return { error: "invalidRate" };
  const validNames = name && name.length <= 120 && counterparty && counterparty.length <= 120;
  if (!editing && !validNames) return { error: "checkFields" };
  if (!value) return { error: "invalidAmount" };
  if (!isEmploymentDate(date) || !kind || !method || !currency) return { error: "checkFields" };

  const entries = financeEntries();
  const now = new Date();
  const amount = Decimal128.fromString(value.toString());
  const treasury = session.role === "treasurer";
  const changes = { ...(treasury ? { treasury: true as const } : {}), name, amount, currency, counterparty, usdRate, date, kind, method, paymentComment, updatedAt: now, updatedBy: session._id };
  try {
    if (existing) {
      const error = await approvedMutation(session._id, { scope: "finance", id, revision: existing.revision, operation: "edit" }, async (dbSession) => {
        const filter = { ...existing, ...await financeMutationFilter(session) };
        const entry = await entries.findOne(filter, { session: dbSession });
        if (!entry) return "financeChanged";
        const linked = entry.futurePaymentId || entry.creditorPayment || entry.payrollKey;
        if (!linked && !validNames) return "checkFields";
        const uzs = usdRate ? toUzsMinorUnits(value, usdRate) : value;
        if (linked && (kind !== entry.kind || date > employmentToday() || uzs <= 0 || (entry.payrollKey && currency !== "UZS"))) return "checkFields";
        const error = await reconcileTreasuryPayment(entry, { uzs, date }, dbSession);
        if (error) return error;
        const result = await entries.updateOne(filter, { $set: { ...changes,
          ...(linked ? { name: entry.name, counterparty: entry.counterparty } : {}),
          ...(entry.creditorPayment ? { settlementUzs: Decimal128.fromString(uzs.toString()) } : {}),
        }, $unset: { usdtRate: "" }, $inc: { revision: 1 } }, { session: dbSession });
        if (!result.matchedCount) return "financeChanged";
        await recordActivity(session, { area: "finance", change: "activityEdited", title: name }, dbSession);
      });
      if (error) return { error };
    } else {
      await databaseTransaction(async (dbSession) => {
        await entries.insertOne({ _id: id, ...changes, revision: 0, createdAt: now, createdBy: session._id }, { session: dbSession });
        await recordActivity(session, { area: "finance", change: "activityCreated", title: name }, dbSession);
      });
    }
  } catch (error) {
    if (!editing && error instanceof MongoServerError && error.code === 11000) {
      const retry = await entries.findOne({ _id: id, revision: 0, createdBy: session._id, name, amount, currency, counterparty, usdRate, date, kind, method, paymentComment, ...financeVisible });
      if (!retry) return { error: "financeChanged" };
    } else {
      console.error("Finance save failed", error instanceof Error ? error.name : "Unknown error");
      return { error: "saveError" };
    }
  }

  revalidatePath(financePath);
  revalidatePath("/dashboard", "layout");
  completeMutation(returnUrl(form, session.role === "treasurer"));
}

export async function deleteEntry(_previous: State, form: FormData): Promise<State> {
  const session = await requireLedger();
  if (session.role === "director") return { error: "checkFields" };
  const existing = target(form);
  if (!existing) return { error: "checkFields" };

  try {
    const error = await approvedMutation(session._id,
      { scope: "finance", id: existing._id, revision: existing.revision, operation: "delete" }, async (dbSession) => {
        const filter = { ...existing, ...await financeMutationFilter(session) };
        const entry = await financeEntries().findOne(filter, { session: dbSession });
        if (!entry) return "financeChanged";
        const error = await reconcileTreasuryPayment(entry, null, dbSession);
        if (error) return error;
        await financeEntries().updateOne(filter, {
          $set: { deletedAt: new Date(), deletedBy: session._id },
          $inc: { revision: 1 },
        }, { session: dbSession });
        await recordActivity(session, { area: "finance", change: "activityDeleted", title: entry.name }, dbSession);
      });
    if (error) return { error };
  } catch (error) {
    console.error("Finance removal failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }

  revalidatePath(financePath);
  revalidatePath("/dashboard", "layout");
  completeMutation(returnUrl(form, session.role === "treasurer"));
}
