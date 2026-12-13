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
  mode?: PayrollMode;
  directorAttendance?: Attendance;
  manualAttendance?: Attendance;
  salaryPosted?: true;
};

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
