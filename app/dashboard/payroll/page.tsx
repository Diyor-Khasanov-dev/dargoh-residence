import { randomUUID } from "node:crypto";
import Link from "next/link";
import Form from "next/form";
import { ApprovalGate } from "@/app/dashboard/approvals/approval-gate";
import { RouteDialog } from "@/app/ui/route-dialog";
import { approvalStatus } from "@/lib/approval-data";
import { financeMoney } from "@/lib/finance";
import { requireLedger } from "@/lib/finance-data";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { payrollAmounts, payrollCalendar, payrollPath, validPayrollMonth } from "@/lib/payroll";
import { activePayrollWorker, effectiveAttendance, payrollKey, payrollLedger, payrollRecords, payrollWorkerProfile, payrollWorkers } from "@/lib/payroll-data";
import { tablePage, tableUrl } from "@/lib/table-query";
import { employmentToday, isWorkerId } from "@/lib/workers";
import { PayrollAttendance, PayrollPayment, PayrollRosterForm, PayrollSettings, TreasurySalaryPayment } from "./forms";

export default async function PayrollPage({ searchParams }: PageProps<"/dashboard/payroll">) {
  const actor = await requireLedger();
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const t = messages[locale];
  const today = employmentToday();
  const currentMonth = today.slice(0, 7);
  const month = typeof params.month === "string" && validPayrollMonth(params.month) && params.month <= currentMonth ? params.month : currentMonth;
  const selected = typeof params.worker === "string" && isWorkerId(params.worker) ? params.worker : undefined;
  const roster = selected ? await payrollWorkers().findOne({ _id: selected, ...activePayrollWorker }) : null;
  const worker = roster ? await payrollWorkerProfile(roster) : null;
  const page = tablePage(params.page);
  const size = 25;
  const director = actor.role === "director";
  const accountant = actor.role === "accountant";
  const adding = accountant && params.roster === "add";
  const operation = accountant && roster ? (["edit", "delete"] as const).find(value => value === params.roster) : undefined;
  const target = operation && roster ? { scope: "payrollWorker" as const, id: roster._id, revision: roster.revision, operation } : undefined;
  const transferOnly = actor.role === "treasurer";
  const key = worker ? payrollKey(worker._id, month) : "";
  const [workers, payroll, payments, approval] = await Promise.all([
    worker && !transferOnly ? [] : payrollWorkers().find(activePayrollWorker).sort({ name: 1, _id: 1 }).skip((page - 1) * size).limit(size + 1).toArray(),
    worker ? payrollRecords().findOne({ _id: key }) : null,
    worker && !director ? payrollLedger(key).toArray() : [],
    target ? approvalStatus(actor._id, target) : undefined,
  ]);
  const displayedWorkers = await Promise.all(workers.slice(0, size).map(async item => {
    if (item.position || item.role) return item;
    return await payrollWorkerProfile(item) ?? item;
  }));
  const workerName = (item: { name: string; _id: string }) => item.name || `${t.payrollUnnamed} · ${item._id.slice(0, 8)}`;
  const money = financeMoney(locale === "uz" ? "uz-Latn-UZ" : "ru-RU");
  const calendar = worker ? payrollCalendar(month, worker, effectiveAttendance(payroll)) : null;
  const amounts = calendar && payroll?.monthly && !director ? payrollAmounts(BigInt(payroll.monthly), calendar, payroll.workDays) : null;
  const sum = (kind: "advance" | "salary") => payments.filter(item => item.payrollKind === kind)
    .reduce((total, item) => total + BigInt(item.amount.toString()), BigInt(0));
  const context = worker ? { month, worker: worker._id, revision: payroll?.revision ?? 0, locale } : null;
  const url = (page: number, worker?: string) => tableUrl(payrollPath, { month, page, worker });
  const remaining = amounts ? amounts.earned - sum("advance") - sum("salary") : BigInt(0);
  const locked = Boolean(payroll?.salaryPosted || roster?.blocked);
  const closeUrl = url(page, worker?._id);
  const manageUrl = (roster: string) => tableUrl(payrollPath, { month, page, worker: worker?._id, roster });
  const ready = Boolean(amounts?.lastDay && amounts.lastDay <= today && !amounts.unmarked);
  return <section aria-labelledby="payroll-heading">
    <header className="dashboard-heading workers-heading">
      <div>{worker && !transferOnly && <Link className="text-link" href={url(1)}>{t.payroll}</Link>}
        <h1 id="payroll-heading" tabIndex={-1}>{roster && !transferOnly ? workerName(roster) : t.payroll}</h1>
      </div>
      {accountant && !worker && <Link className="button-link button-primary" href={manageUrl("add")}>{t.payrollEnroll}</Link>}
      <Form action={payrollPath} className="payroll-month-filter">
        {worker && !transferOnly && <input type="hidden" name="worker" value={worker._id} />}
        <label className="field">{t.payrollMonth}<input type="month" name="month" defaultValue={month} max={currentMonth} required /></label>
        <button type="submit" className="button-secondary">{t.apply}</button>
      </Form>
    </header>
    {accountant && worker && roster && <div className="finance-toolbar payroll-roster-actions">
      <Link className="button-link button-secondary" href={manageUrl("edit")}>{t.edit}</Link>
      <Link className="button-link button-secondary button-danger" href={manageUrl("delete")}>{t.payrollRemove}</Link>
      <PayrollRosterForm operation={roster.blocked ? "unblock" : "block"} locale={locale} month={month} worker={roster} />
    </div>}
    {!transferOnly && roster?.blocked && <p className="field-help">{t.blocked}</p>}
    {!transferOnly && worker && context && calendar ? <div className="payroll-workspace" key={`${key}:${context.revision}`}>
      {!director && <PayrollSettings context={context} monthly={payroll?.monthly} workDays={payroll?.workDays} daysInMonth={calendar.days} locked={locked} />}
      {amounts && !transferOnly && <dl className="finance-card payroll-totals">
        <div><dt>{t.payrollDaily}</dt><dd>{money(amounts.daily)}</dd></div>
        <div><dt>{t.payrollEarned} · {amounts.paidDays}/{amounts.scheduledDays}</dt><dd>{money(amounts.earned)}</dd></div>
        <div><dt>{t.payrollAdvance}</dt><dd>{money(sum("advance"))}</dd></div>
        <div><dt>{t.payrollPaid}</dt><dd>{money(sum("salary"))}</dd></div>
        {remaining < 0 && <div><dt>{t.payrollAdvanceExcess}</dt><dd>{money(-remaining)}</dd></div>}
        <div><dt>{t.payrollRemaining}</dt><dd>{money(remaining > 0 ? remaining : BigInt(0))}</dd></div>
      </dl>}
      <PayrollAttendance context={context} monthCalendar={calendar} today={today}
        editable={accountant && !locked} />
      {amounts && !roster?.blocked && <>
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
        <thead><tr><th>{t.fullName}</th><th>{t.role}</th><th>{t.status}</th></tr></thead>
        <tbody>{displayedWorkers.map(worker => <tr key={worker._id}>
          <th scope="row"><Link id={`payroll-worker-${worker._id}`} className="text-link" href={url(page, worker._id)}>{workerName(worker)}</Link></th>
          <td>{worker.position || (worker.role ? t[worker.role] : "—")}</td>
          <td>{worker.blocked ? t.blocked : t.active}</td>
        </tr>)}</tbody>
      </table></div> : <p className="workers-empty">{t.payrollEmpty}</p>}
      {(page > 1 || workers.length > size) && <nav className="records-pagination" aria-label={t.page}>
        {page > 1 && <Link href={url(page - 1)}>{t.previous}</Link>}
        {workers.length > size && <Link href={url(page + 1)}>{t.next}</Link>}
      </nav>}
    </>}
    {transferOnly && worker && roster && context && <RouteDialog title={workerName(roster)} closeLabel={t.close}
      closeUrl={url(page)} queryParam="worker" triggerId={`payroll-worker-${worker._id}`} fallbackTriggerId="payroll-heading">
      <dl className="account-summary">
        <div><dt>{t.payrollMonth}</dt><dd>{month}</dd></div>
        <div><dt>{t.paymentMethod}</dt><dd>{t.transfer}</dd></div>
        {ready && <div><dt>{t.payrollRemaining}</dt><dd>{money(remaining > 0 ? remaining : BigInt(0))}</dd></div>}
      </dl>
      {roster.blocked ? <p className="field-help worker-form-error">{t.blocked}</p>
        : !amounts ? <p className="field-help worker-form-error">{t.payrollPaymentUnavailable}</p>
        : !ready ? <p className="field-help worker-form-error">{amounts.unmarked ? t.payrollAttendanceRequired : t.payrollFinalDay}</p>
        : remaining > 0 && <TreasurySalaryPayment context={context} paymentId={randomUUID()} page={page} />}
    </RouteDialog>}
    {adding && <RouteDialog title={t.payrollEnroll} closeLabel={t.close} closeUrl={closeUrl}
      queryParam="roster" triggerId="payroll-heading" fallbackTriggerId="payroll-heading">
      <PayrollRosterForm operation="add" locale={locale} month={month} newId={randomUUID()} />
    </RouteDialog>}
    {operation && target && roster && <RouteDialog key={operation} title={operation === "edit" ? t.edit : t.payrollRemove}
      closeLabel={t.close} closeUrl={closeUrl} queryParam="roster" triggerId="payroll-heading" fallbackTriggerId="payroll-heading">
      <ApprovalGate key={target.revision} status={approval} target={target} locale={locale}>
        <PayrollRosterForm operation={operation} locale={locale} month={month} worker={worker ?? roster} />
      </ApprovalGate>
    </RouteDialog>}
  </section>;
}
