import { isEmploymentDate } from "./workers";

export const payrollPath = "/dashboard/payroll";
export const attendanceStates = ["worked", "absent", "late"] as const;
export type Attendance = Partial<Record<string, typeof attendanceStates[number] | "excused">>;
export type PayrollMode = "automatic" | "manual";
export const payrollPaymentKinds = ["advance", "salary"] as const;

export function validPayrollMonth(month: string) {
  return /^\d{4}-\d{2}$/.test(month) && isEmploymentDate(`${month}-01`);
}

export function payrollCalendar(month: string, worker: { startDate: string; endDate: string | null }, attendance: Attendance) {
  const start = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const days = end.getUTCDate();
  const calendar = Array.from({ length: days }, (_, index) => {
    const day = `${month}-${String(index + 1).padStart(2, "0")}`;
    return { day, status: attendance[day], eligible: day >= worker.startDate && (!worker.endDate || day <= worker.endDate) };
  });
  return { calendar, days, firstWeekday: (start.getUTCDay() + 6) % 7 };
}

export function payrollAmounts(monthly: bigint, calendar: ReturnType<typeof payrollCalendar>, workDays?: number) {
  const eligible = calendar.calendar.filter(day => day.eligible);
  const scheduledDays = workDays ?? calendar.days;
  const paidDays = Math.min(scheduledDays, eligible.filter(day => day.status === "worked" || day.status === "late" || day.status === "excused").length);
  const days = BigInt(scheduledDays);
  return {
    daily: (monthly + days / BigInt(2)) / days,
    earned: (monthly * BigInt(paidDays) + days / BigInt(2)) / days,
    paidDays,
    scheduledDays,
    unmarked: Math.max(0, Math.min(scheduledDays, eligible.length) - eligible.filter(day => day.status).length),
    lastDay: eligible.at(-1)?.day,
  };
}
