"use client";

import { useActionState, useState } from "react";
import { amountField, financeMoney, parseAmount, paymentMethods } from "@/lib/finance";
import { employmentToday, type WorkerRole } from "@/lib/workers";
import { messages, type Locale } from "@/lib/messages";
import { attendancePercent, attendanceStates, payrollPaymentKinds, type payrollCalendar } from "@/lib/payroll";
import { saveRosterWorker } from "./roster-actions";
import { payPayroll, savePayroll } from "./actions";

type Context = { worker: string; month: string; revision: number; locale: Locale };

function PayrollContext({ worker, month, revision }: Context) {
  return <>
    <input type="hidden" name="worker" value={worker} />
    <input type="hidden" name="month" value={month} />
    <input type="hidden" name="revision" value={revision} />
  </>;
}

function PayrollError({ error, locale }: { error?: keyof typeof messages.uz; locale: Locale }) {
  return error && <p className="form-error" role="alert">{messages[locale][error]}</p>;
}

export function PayrollSettings({ context, monthly, workDays, daysInMonth, locked }: {
  context: Context; monthly?: string; workDays?: number; daysInMonth: number; locked: boolean;
}) {
  const t = messages[context.locale];
  const [state, action, pending] = useActionState(savePayroll.bind(null, "settings"), {});
  const [salary, setSalary] = useState(monthly ? amountField(monthly) : "");
  const [workdays, setWorkdays] = useState(String(workDays ?? (monthly ? daysInMonth : "")));
  const parsed = parseAmount(salary);
  const days = Number(workdays);
  const validDays = Number.isInteger(days) && days > 0 && days <= daysInMonth;
  const daily = parsed !== null && validDays ? (parsed + BigInt(days) / BigInt(2)) / BigInt(days) : null;
  const money = financeMoney(context.locale === "uz" ? "uz-Latn-UZ" : "ru-RU");
  return <form action={action} className="finance-card payroll-form">
    <PayrollContext {...context} />
    <label className="field">{t.payrollMonthly} (UZS)
      <input name="monthly" value={salary} onChange={event => setSalary(event.target.value)} inputMode="decimal" maxLength={15}
        pattern="[0-9]{1,12}([.,][0-9]{1,2})?" required disabled={locked} />
    </label>
    <label className="field">{t.payrollWorkDays}
      <input name="workDays" type="number" min={1} max={daysInMonth} step={1} value={workdays}
        onChange={event => setWorkdays(event.target.value)} required disabled={locked} />
    </label>
    {daily !== null && <p className="field-help" role="status">{t.payrollDaily} · <strong>{money(daily)}</strong></p>}
    <PayrollError error={state.error} locale={context.locale} />
    {!locked && <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.save}</button>}
  </form>;
}

export function PayrollAttendance({ context, monthCalendar, editable, today }: {
  context: Context; monthCalendar: ReturnType<typeof payrollCalendar>; editable: boolean; today: string;
}) {
  const t = messages[context.locale];
  const [state, action, pending] = useActionState(savePayroll.bind(null, "attendance"), {});
  const [statuses, setStatuses] = useState(() => Object.fromEntries(monthCalendar.calendar.map(({ day, status }) => [day, status])));
  const labels = { worked: t.payrollWorked, absent: t.payrollAbsent, late: t.payrollLate, lateHalf: t.payrollLate, excused: t.payrollExcused };
  const attendanceLabel = (status: keyof typeof labels) => `${labels[status]} · ${attendancePercent[status]}%`;
  const weekdays = new Intl.DateTimeFormat(context.locale === "uz" ? "uz-Latn-UZ" : "ru-RU", { weekday: "short", timeZone: "UTC" });
  return <form action={action} className="finance-card payroll-attendance">
    <PayrollContext {...context} />
    <h2>{t.payrollAttendance}</h2>
    <div className="payroll-legend">{attendanceStates.map(status => <span key={status} data-attendance={status}>{attendanceLabel(status)}</span>)}</div>
    <div className="payroll-calendar">
      {Array.from({ length: 7 }, (_, i) => <strong key={i}>{weekdays.format(new Date(Date.UTC(2024, 0, i + 1)))}</strong>)}
      {Array.from({ length: monthCalendar.firstWeekday }, (_, i) => <span key={i} aria-hidden="true" />)}
      {monthCalendar.calendar.map(({ day, eligible, status }) => <div key={day} className="payroll-day" data-attendance={statuses[day]}>
        <time dateTime={day}>{Number(day.slice(-2))}</time>
        {editable && eligible && day <= today ? <select aria-label={day} name={day} value={statuses[day] ?? ""}
          onChange={event => {
            const value = event.target.value;
            setStatuses(current => ({ ...current, [day]: value === "excused" ? value : attendanceStates.find(state => state === value) }));
          }}>
          <option value="">{t.payrollUnmarked}</option>
          {status === "excused" && <option value="excused">{attendanceLabel("excused")}</option>}
          {attendanceStates.map(value => <option key={value} value={value}>{attendanceLabel(value)}</option>)}
        </select> : <span>{eligible ? status ? attendanceLabel(status) : t.payrollUnmarked : t.payrollOutside}</span>}
      </div>)}
    </div>
    <PayrollError error={state.error} locale={context.locale} />
    {editable && <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.save}</button>}
  </form>;
}

export function PayrollPayment({ context, paymentId, transferOnly, advanceAllowed, salaryAllowed }: {
  context: Context; paymentId: string; transferOnly: boolean; advanceAllowed: boolean; salaryAllowed: boolean;
}) {
  const t = messages[context.locale];
  const [state, action, pending] = useActionState(payPayroll.bind(null, context.locale), {});
  const labels = { advance: t.payrollAdvance, salary: t.payrollSalary };
  if (!advanceAllowed && !salaryAllowed) return null;
  return <form action={action} className="finance-card payroll-form">
    <PayrollContext {...context} />
    <input type="hidden" name="paymentId" value={paymentId} />
    <label className="field">{t.entryKind}
      <select name="kind">{payrollPaymentKinds.filter(kind => kind === "advance" ? advanceAllowed : salaryAllowed)
        .map(kind => <option key={kind} value={kind}>{labels[kind]}</option>)}</select>
    </label>
    {transferOnly ? <input type="hidden" name="method" value="transfer" /> : <label className="field">{t.paymentMethod}
      <select name="method">{paymentMethods.map(method => <option key={method} value={method}>{t[method]}</option>)}</select>
    </label>}
    <label className="field">{t.amount} (UZS)
      <input name="amount" inputMode="decimal" required maxLength={15} pattern="[0-9]{1,12}([.,][0-9]{1,2})?" />
    </label>
    <PayrollError error={state.error} locale={context.locale} />
    <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.payCreditor}</button>
  </form>;
}

export function TreasurySalaryPayment({ context, paymentId, page }: { context: Context; paymentId: string; page: number }) {
  const t = messages[context.locale];
  const [state, action, pending] = useActionState(payPayroll.bind(null, context.locale), {});
  return <form action={action} className="account-actions">
    <PayrollContext {...context} />
    <input type="hidden" name="paymentId" value={paymentId} />
    <input type="hidden" name="page" value={page} />
    <input type="hidden" name="method" value="transfer" />
    <input type="hidden" name="kind" value="salary" />
    <PayrollError error={state.error} locale={context.locale} />
    <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.payrollSalary}</button>
  </form>;
}

export function PayrollRosterForm({ operation, locale, month, worker, newId }: {
  operation: "add" | "edit" | "delete" | "block" | "unblock";
  locale: Locale;
  month: string;
  newId?: string;
  worker?: { _id: string; name: string; revision: number; position?: string; role?: WorkerRole; startDate?: string; endDate?: string | null };
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(saveRosterWorker.bind(null, operation), {});
  const [start, setStart] = useState(worker?.startDate ?? employmentToday());
  const [ongoing, setOngoing] = useState(!worker?.endDate);
  const label = { add: t.payrollEnroll, edit: t.save, delete: t.payrollRemove, block: t.payrollBlock, unblock: t.payrollUnblock }[operation];
  return <form action={action} className="finance-card payroll-form">
    <input type="hidden" name="month" value={month} />
    <input type="hidden" name="worker" value={worker?._id ?? newId} />
    {worker && <input type="hidden" name="revision" value={worker.revision} />}
    {(operation === "add" || operation === "edit") && <>
      <label className="field">{t.fullName}<input name="fullName" defaultValue={worker?.name} maxLength={120} /></label>
      <label className="field">{t.role}
        <input name="position" defaultValue={worker?.position ?? (worker?.role ? t[worker.role] : "")} maxLength={120} required />
      </label>
      <label className="field">{t.startDate}<input name="startDate" type="date" required value={start}
        onChange={event => setStart(event.target.value)} /></label>
      <label className="worker-checkbox">
        <input name="ongoing" type="checkbox" checked={ongoing} onChange={event => setOngoing(event.target.checked)} />{t.ongoing}
      </label>
      {!ongoing && <label className="field">{t.endDate}
        <input name="endDate" type="date" required min={start} defaultValue={worker?.endDate ?? ""} />
      </label>}
    </>}
    {operation === "delete" && <p className="field-help">{t.payrollRemovePrompt}</p>}
    <PayrollError error={state.error} locale={locale} />
    <button type="submit" className={operation === "delete" || operation === "block" ? "button-secondary button-danger" : "button-primary"}
      disabled={pending}>{pending ? t.saving : label}</button>
  </form>;
}
