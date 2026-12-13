import "server-only";

import type { ClientSession } from "mongodb";
import { getDatabase } from "./database";
import { financeEntries, financeVisible } from "./finance-data";
import type { Attendance, PayrollMode } from "./payroll";

export type PayrollRecord = {
  _id: string;
  workerId: string;
  month: string;
  revision: number;
  monthly?: string;
  workDays?: number;
  attendance?: Attendance;
  mode?: PayrollMode;
  directorAttendance?: Attendance;
  manualAttendance?: Attendance;
  salaryPosted?: true;
};

export const activePayrollWorker = { deletedAt: { $exists: false } } as const;

export type PayrollWorker = {
  _id: string;
  name: string;
  revision: number;
  blocked?: boolean;
  deletedAt?: Date;
  activityVersion?: number;
};

export function payrollWorkers() {
  return getDatabase().collection<PayrollWorker>("payroll_workers");
}

export function effectiveAttendance(payroll: PayrollRecord | null): Attendance {
  return payroll?.attendance ?? (payroll?.mode === "manual" ? payroll.manualAttendance : payroll?.directorAttendance) ?? {};
}

export function payrollRecords() {
  return getDatabase().collection<PayrollRecord>("payroll_months");
}

export function payrollKey(workerId: string, month: string) {
  return `${workerId}:${month}`;
}

export function payrollLedger(key: string, transferOnly = false, session?: ClientSession) {
  return financeEntries().find({
    ...financeVisible, payrollKey: key, ...(transferOnly ? { method: "transfer" as const } : {}),
  }, { session, projection: { amount: 1, method: 1, date: 1, payrollKind: 1 } }).sort({ date: -1, _id: -1 });
}
