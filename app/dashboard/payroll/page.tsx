import { randomUUID } from "node:crypto";
import Link from "next/link";
import Form from "next/form";
import { financeMoney } from "@/lib/finance";
import { requireLedger } from "@/lib/finance-data";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { payrollAmounts, payrollCalendar, payrollPath, validPayrollMonth } from "@/lib/payroll";
import { payrollKey, payrollLedger, payrollRecords } from "@/lib/payroll-data";
import { tablePage, tableUrl } from "@/lib/table-query";
import { employmentToday, isWorkerId } from "@/lib/workers";
import { findWorker, listWorkers } from "@/lib/worker-data";
import { PayrollAttendance, PayrollPayment, PayrollSettings } from "./forms";

export default async function PayrollPage({ searchParams }: PageProps<"/dashboard/payroll">) {
  const actor = await requireLedger();
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const t = messages[locale];
  const today = employmentToday();
  const currentMonth = today.slice(0, 7);
  const month = typeof params.month === "string" && validPayrollMonth(params.month) && params.month <= currentMonth ? params.month : currentMonth;
  const selected = typeof params.worker === "string" && isWorkerId(params.worker) ? params.worker : undefined;
  const worker = selected ? await findWorker(selected) : null;
  const page = tablePage(params.page);
  const size = 25;
  const director = actor.role === "director";
  const transferOnly = actor.role === "treasurer";
  const key = worker ? payrollKey(worker._id, month) : "";
  const [workers, payroll, payments] = await Promise.all([
    worker ? [] : listWorkers({ page, q: "" }, size),
    worker ? payrollRecords().findOne({ _id: key }) : null,
    worker && !director ? payrollLedger(key, transferOnly).toArray() : [],
  ]);
  const money = financeMoney(locale === "uz" ? "uz-Latn-UZ" : "ru-RU");
  const calendar = worker ? payrollCalendar(month, worker,
    (!director && payroll?.mode === "manual" ? payroll.manualAttendance : payroll?.directorAttendance) ?? {}) : null;
  const amounts = calendar && payroll?.monthly && !director ? payrollAmounts(BigInt(payroll.monthly), calendar) : null;
  const sum = (kind: "advance" | "salary") => payments.filter(item => item.payrollKind === kind)
    .reduce((total, item) => total + BigInt(item.amount.toString()), BigInt(0));
  const context = worker ? { month, worker: worker._id, revision: payroll?.revision ?? 0, locale } : null;
  const url = (page: number, worker?: string) => tableUrl(payrollPath, { month, page, worker });
  const remaining = amounts ? amounts.earned - sum("advance") - sum("salary") : BigInt(0);
  const ready = Boolean(amounts?.lastDay && amounts.lastDay <= today && !amounts.unmarked);
  return <section aria-labelledby="payroll-heading">
    <header className="dashboard-heading workers-heading">
      <div>{worker && <Link className="text-link" href={url(1)}>{t.payroll}</Link>}
        <h1 id="payroll-heading">{worker?.fullName ?? t.payroll}</h1>
      </div>
      <Form action={payrollPath} className="payroll-month-filter">
        {worker && <input type="hidden" name="worker" value={worker._id} />}
        <label className="field">{t.payrollMonth}<input type="month" name="month" defaultValue={month} max={currentMonth} required /></label>
        <button type="submit" className="button-secondary">{t.apply}</button>
      </Form>
    </header>
    {worker && context && calendar ? <div className="payroll-workspace" key={`${key}:${context.revision}`}>
      {!director && <PayrollSettings context={context} monthly={payroll?.monthly} mode={payroll?.mode} locked={Boolean(payroll?.salaryPosted)} />}
      {amounts && !transferOnly && <dl className="finance-card payroll-totals">
        <div><dt>{t.payrollDaily}</dt><dd>{money(amounts.daily)}</dd></div>
        <div><dt>{t.payrollEarned} · {amounts.paidDays}/{calendar.days}</dt><dd>{money(amounts.earned)}</dd></div>
        <div><dt>{t.payrollAdvance}</dt><dd>{money(sum("advance"))}</dd></div>
        <div><dt>{t.payrollPaid}</dt><dd>{money(sum("salary"))}</dd></div>
        {remaining < 0 && <div><dt>{t.payrollAdvanceExcess}</dt><dd>{money(-remaining)}</dd></div>}
        <div><dt>{t.payrollRemaining}</dt><dd>{money(remaining > 0 ? remaining : BigInt(0))}</dd></div>
      </dl>}
      <PayrollAttendance context={context} monthCalendar={calendar} today={today}
        editable={!payroll?.salaryPosted && (director || payroll?.mode === "manual")} />
      {amounts && <>
        {!ready && <p className="field-help">{amounts.unmarked ? t.payrollAttendanceRequired : t.payrollFinalDay}</p>}
        <PayrollPayment context={context} paymentId={randomUUID()} transferOnly={transferOnly}
          advanceAllowed={Boolean(amounts.lastDay && !payroll?.salaryPosted)} salaryAllowed={ready} />
      </>}
      {payments.length > 0 && <div className="finance-card payroll-history">
        <h2>{t.payrollHistory}</h2>
        <div className="records-table-wrap"><table className="records-table">
          <thead><tr><th>{t.date}</th><th>{t.entryKind}</th><th>{t.paymentMethod}</th><th>{t.amount}</th></tr></thead>
          <tbody>{payments.map(item => <tr key={item._id}>
            <th scope="row">{item.date}</th>
            <td>{item.payrollKind === "advance" ? t.payrollAdvance : t.payrollSalary}</td>
            <td>{t[item.method]}</td><td>{money(BigInt(item.amount.toString()))}</td>
          </tr>)}</tbody>
        </table></div>
      </div>}
    </div> : <>
      {workers.length ? <div className="records-table-wrap"><table className="records-table">
        <thead><tr><th>{t.fullName}</th><th>{t.role}</th></tr></thead>
        <tbody>{workers.slice(0, size).map(worker => <tr key={worker._id}>
          <th scope="row"><Link className="text-link" href={url(page, worker._id)}>{worker.fullName}</Link></th>
          <td>{t[worker.role]}</td>
        </tr>)}</tbody>
      </table></div> : <p className="workers-empty">{t.emptyWorkers}</p>}
      {(page > 1 || workers.length > size) && <nav className="records-pagination" aria-label={t.page}>
        {page > 1 && <Link href={url(page - 1)}>{t.previous}</Link>}
        {workers.length > size && <Link href={url(page + 1)}>{t.next}</Link>}
      </nav>}
    </>}
  </section>;
}
