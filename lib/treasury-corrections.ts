import "server-only";

import { Decimal128, type ClientSession } from "mongodb";
import { financeEntries, financeVisible, type FinanceRecord } from "./finance-data";
import { futurePayments } from "./future-payment-data";
import { toUzsMinorUnits } from "./finance";
import { effectiveAttendance, payrollRecords, payrollWorkerProfile, payrollWorkers } from "./payroll-data";
import { payrollAmounts, payrollCalendar } from "./payroll";
import type { MessageKey } from "./messages";

export async function reconcileTreasuryPayment(
  entry: FinanceRecord, replacement: { uzs: bigint; date: string } | null, session: ClientSession,
): Promise<MessageKey | undefined> {
  if (entry.futurePaymentId) {
    const plan = await futurePayments().findOne({ _id: entry.futurePaymentId }, { session });
    if (!plan) return "paymentChanged";
    const rate = entry.usdRate ?? entry.usdtRate;
    const original = BigInt(entry.amount.toString());
    const previous = rate ? toUzsMinorUnits(original, rate) : original;
    const total = BigInt(plan.amount.toString());
    const paid = BigInt(plan.paidAmount?.toString() ?? (plan.registeredDate ? plan.amount.toString() : "0"));
    const revised = paid - previous + (replacement?.uzs ?? BigInt(0));
    if (revised > total) return "paymentAboveRemaining";
    if (revised < 0) return "paymentChanged";
    const paidAmount = Decimal128.fromString(revised.toString());
    const closingDate = replacement && plan.registeredDate === entry.date ? replacement.date : plan.registeredDate ?? entry.date;
    await futurePayments().updateOne({ _id: plan._id }, {
      $set: { paidAmount, updatedAt: new Date(),
        ...(revised === total ? { registeredDate: closingDate, postedToFinance: true as const } : {}) },
      ...(revised < total ? { $unset: { registeredDate: "", postedToFinance: "" } } : {}),
      $inc: { revision: 1 },
    }, { session });
  }

  if (entry.payrollKey) {
    const payroll = await payrollRecords().findOne({ _id: entry.payrollKey }, { session });
    if (!payroll?.monthly) return "payrollChanged";
    const others = await financeEntries().find({ ...financeVisible, payrollKey: entry.payrollKey, _id: { $ne: entry._id } }, { session, projection: { amount: 1, payrollKind: 1 } }).toArray();
    const hasSalary = others.some(item => item.payrollKind === "salary") || Boolean(replacement && entry.payrollKind === "salary");
    if (replacement && replacement.uzs > BigInt(entry.amount.toString())) {
      const roster = await payrollWorkers().findOne({ _id: payroll.workerId }, { session });
      const worker = roster && await payrollWorkerProfile(roster);
      if (!worker) return "payrollChanged";
      const monthly = BigInt(payroll.monthly);
      const ceiling = hasSalary ? payrollAmounts(monthly, payrollCalendar(payroll.month, worker, effectiveAttendance(payroll)), payroll.workDays).earned : monthly;
      const paid = others.reduce((sum, item) => sum + BigInt(item.amount.toString()), replacement.uzs);
      if (paid > ceiling) return "payrollPaymentUnavailable";
    }
    await payrollRecords().updateOne({ _id: payroll._id }, {
      $inc: { revision: 1 },
      ...(hasSalary ? { $set: { salaryPosted: true as const } } : { $unset: { salaryPosted: "" } }),
    }, { session });
  }
}
