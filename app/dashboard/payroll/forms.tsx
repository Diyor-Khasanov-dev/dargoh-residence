"use client";

import { useActionState } from "react";
import { amountField, paymentMethods } from "@/lib/finance";
import { messages, type Locale } from "@/lib/messages";
import { attendanceStates, payrollPaymentKinds, type PayrollMode, type payrollCalendar } from "@/lib/payroll";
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

export function PayrollSettings({ context, monthly, mode, locked }: {
  context: Context; monthly?: string; mode?: PayrollMode; locked: boolean;
}) {
  const t = messages[context.locale];
  const [state, action, pending] = useActionState(savePayroll.bind(null, "settings"), {});
  return <form action={action} className="finance-card payroll-form">
    <PayrollContext {...context} />
    <label className="field">{t.payrollMonthly} (UZS)
      <input name="monthly" defaultValue={monthly ? amountField(monthly) : ""} inputMode="decimal" maxLength={15}
        pattern="[0-9]{1,12}([.,][0-9]{1,2})?" required disabled={locked} />
    </label>
    <label className="field">{t.payrollMode}
      <select name="mode" defaultValue={mode ?? "automatic"} disabled={locked}>
        <option value="automatic">{t.payrollAutomatic}</option>
        <option value="manual">{t.payrollManual}</option>
      </select>
    </label>
    <PayrollError error={state.error} locale={context.locale} />
    {!locked && <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.save}</button>}
  </form>;
}

export function PayrollAttendance({ context, monthCalendar, editable, today }: {
  context: Context; monthCalendar: ReturnType<typeof payrollCalendar>; editable: boolean; today: string;
}) {
  const t = messages[context.locale];
  const [state, action, pending] = useActionState(savePayroll.bind(null, "attendance"), {});
  const labels = { worked: t.payrollWorked, absent: t.payrollAbsent, excused: t.payrollExcused };
  const weekdays = new Intl.DateTimeFormat(context.locale === "uz" ? "uz-Latn-UZ" : "ru-RU", { weekday: "short", timeZone: "UTC" });
  return <form action={action} className="finance-card payroll-attendance">
    <PayrollContext {...context} />
    <h2>{t.payrollAttendance}</h2>
    <div className="payroll-calendar">
      {Array.from({ length: 7 }, (_, i) => <strong key={i}>{weekdays.format(new Date(Date.UTC(2024, 0, i + 1)))}</strong>)}
      {Array.from({ length: monthCalendar.firstWeekday }, (_, i) => <span key={i} aria-hidden="true" />)}
      {monthCalendar.calendar.map(({ day, eligible, status }) => <div key={day} className="payroll-day" data-attendance={status}>
        <time dateTime={day}>{Number(day.slice(-2))}</time>
        {editable && eligible && day <= today ? <select aria-label={day} name={day} defaultValue={status ?? ""}>
          <option value="">{t.payrollUnmarked}</option>
          {attendanceStates.map(value => <option key={value} value={value}>{labels[value]}</option>)}
        </select> : <span>{eligible ? status ? labels[status] : t.payrollUnmarked : t.payrollOutside}</span>}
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
