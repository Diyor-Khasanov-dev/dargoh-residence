"use server";

import { Decimal128, MongoServerError } from "mongodb";
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { recordActivity } from "@/lib/activity";
import { databaseTransaction } from "@/lib/database";
import { bankPath, financePath, parseAmount, paymentMethods } from "@/lib/finance";
import { financeEntries, requireLedger } from "@/lib/finance-data";
import { messages, type MessageKey } from "@/lib/messages";
import { completeMutation } from "@/lib/mutation-result";
import { attendanceStates, payrollAmounts, payrollCalendar, payrollPath, payrollPaymentKinds, validPayrollMonth, type Attendance } from "@/lib/payroll";
import { payrollKey, payrollLedger, payrollRecords } from "@/lib/payroll-data";
import { isWarehouseId } from "@/lib/warehouse";
import { findWorker } from "@/lib/worker-data";
import { employmentToday, isWorkerId } from "@/lib/workers";
import { tableUrl } from "@/lib/table-query";

type State = { error?: MessageKey };

function value(form: FormData, key: string) {
  const raw = form.get(key);
  return typeof raw === "string" ? raw.trim() : "";
}

function complete(worker: string, month: string): never {
  for (const path of [payrollPath, financePath, bankPath, "/dashboard"]) revalidatePath(path);
  completeMutation(tableUrl(payrollPath, { worker, month }));
}

export async function savePayroll(operation: "settings" | "attendance", _state: State, form: FormData): Promise<State> {
  const actor = await requireLedger();
  if (operation === "settings" && actor.role === "director") notFound();
  const workerId = value(form, "worker");
  const month = value(form, "month");
  const today = employmentToday();
  const revisionInput = value(form, "revision");
  if (!isWorkerId(workerId) || !validPayrollMonth(month) || month > today.slice(0, 7) || !/^\d{1,10}$/.test(revisionInput)) return { error: "checkFields" };
  const worker = await findWorker(workerId);
  if (!worker) return { error: "checkFields" };

  const _id = payrollKey(workerId, month);
  const revision = Number(revisionInput);
  const records = payrollRecords();
  const existing = await records.findOne({ _id });
  const target = { _id, revision, salaryPosted: { $exists: false } };
  if ((existing?.revision ?? 0) !== revision || existing?.salaryPosted) return { error: "payrollChanged" };

  let changes;
  if (operation === "settings") {
    const monthly = parseAmount(value(form, "monthly"));
    const mode = value(form, "mode");
    if (!monthly || (mode !== "automatic" && mode !== "manual")) return { error: "checkFields" };
    changes = { monthly: monthly.toString(), mode } as const;
  } else if (operation === "attendance") {
    const director = actor.role === "director";
    if (!director && existing?.mode !== "manual") return { error: "checkFields" };
    const attendance: Attendance = {};
    for (const { day, eligible } of payrollCalendar(month, worker, {}).calendar) {
      if (!eligible || day > today) continue;
      const status = attendanceStates.find(status => status === value(form, day));
      if (status) attendance[day] = status;
    }
    changes = director ? { directorAttendance: attendance } : { manualAttendance: attendance };
  } else return { error: "checkFields" };
  try {
    const saved = await records.updateOne(target, {
      $setOnInsert: { workerId, month }, $set: changes, $inc: { revision: 1 },
    }, { upsert: !existing });
    if (!saved.matchedCount && !saved.upsertedCount) return { error: "payrollChanged" };
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return { error: "payrollChanged" };
    console.error("Payroll update failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  complete(workerId, month);
}

export async function payPayroll(locale: "ru" | "uz", _state: State, form: FormData): Promise<State> {
  const actor = await requireLedger();
  if (actor.role === "director") notFound();
  const workerId = value(form, "worker");
  const month = value(form, "month");
  const id = value(form, "paymentId");
  const today = employmentToday();
  const method = paymentMethods.find(method => method === form.get("method"));
  const kind = payrollPaymentKinds.find(kind => kind === form.get("kind"));
  const amount = parseAmount(value(form, "amount"));
  if (!isWorkerId(workerId) || !validPayrollMonth(month) || month > today.slice(0, 7) || !isWarehouseId(id) ||
      !kind || !method || !amount || (actor.role === "treasurer" && method !== "transfer")) return { error: "checkFields" };
  const worker = await findWorker(workerId);
  if (!worker) return { error: "checkFields" };
  const key = payrollKey(workerId, month);
  const financeAmount = Decimal128.fromString(amount.toString());
  const paymentIdentity = { _id: id, payrollKey: key, payrollKind: kind, createdBy: actor._id, method, amount: financeAmount };
  try {
    const result = await databaseTransaction(async session => {
      if (await financeEntries().findOne(paymentIdentity, { session, projection: { _id: 1 } })) return true;
      const payroll = await payrollRecords().findOne({ _id: key }, { session });
      if (!payroll?.monthly || !payroll.mode) return false;
      const monthly = BigInt(payroll.monthly);
      const attendance = (payroll.mode === "manual" ? payroll.manualAttendance : payroll.directorAttendance) ?? {};
      const calendar = payrollCalendar(month, worker, attendance);
      const { earned, lastDay, unmarked } = payrollAmounts(monthly, calendar);
      if (!lastDay || (kind === "salary" && (unmarked || lastDay > today)) || (kind === "advance" && payroll.salaryPosted)) return false;
      const history = await payrollLedger(key, false, session).toArray();
      const paid = history.reduce((sum, item) => sum + BigInt(item.amount.toString()), BigInt(0));
      if (paid + amount > (kind === "advance" ? monthly : earned)) return false;
      const updated = await payrollRecords().updateOne({ _id: key, revision: payroll.revision }, {
        $inc: { revision: 1 }, ...(kind === "salary" ? { $set: { salaryPosted: true as const } } : {}),
      }, { session });
      if (!updated.matchedCount) return false;
      const t = messages[locale] ?? messages.uz;
      const name = `${kind === "advance" ? t.payrollAdvance : t.payrollSalary} · ${worker.fullName} · ${month}`;
      const now = new Date();
      await financeEntries().insertOne({ ...paymentIdentity, name, counterparty: worker.fullName,
        kind: "expense", currency: "UZS", date: today, revision: 0, createdAt: now, updatedAt: now, updatedBy: actor._id,
      }, { session });
      await recordActivity(actor, { area: "finance", change: "activityCreated", title: name }, session);
      return true;
    });
    if (!result) return { error: "payrollPaymentUnavailable" };
  } catch (error) {
    console.error("Payroll payment failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  complete(workerId, month);
}
