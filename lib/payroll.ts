import { isEmploymentDate } from "./workers";

export const payrollPath = "/dashboard/payroll";
export const attendanceStates = ["worked", "late", "lateHalf", "absent"] as const;
type AttendanceState = typeof attendanceStates[number] | "excused";
export type Attendance = Partial<Record<string, AttendanceState>>;

export const attendancePercent: Record<AttendanceState, number> = {
  worked: 100,
  late: 75,
  lateHalf: 50,
  absent: 0,
  excused: 100,
};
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
  const paidPercent = eligible.reduce((sum, day) => sum + (day.status ? attendancePercent[day.status] : 0), 0);
  const days = BigInt(scheduledDays);
  const divisor = days * BigInt(100);
  return {
    daily: (monthly + days / BigInt(2)) / days,
    earned: (monthly * BigInt(paidPercent) + divisor / BigInt(2)) / divisor,
    paidDays: paidPercent / 100,
    scheduledDays,
    unmarked: Math.max(0, Math.min(scheduledDays, eligible.length) - eligible.filter(day => day.status).length),
    lastDay: eligible.at(-1)?.day,
  };
}
