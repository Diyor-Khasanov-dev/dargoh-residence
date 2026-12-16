import Link from "next/link";
import { notFound } from "next/navigation";
import { RouteDialog } from "@/app/ui/route-dialog";
import { ApprovalGate } from "@/app/dashboard/approvals/approval-gate";
import { approvalStatus } from "@/lib/approval-data";
import { PaymentForm, PaymentManagement } from "@/app/dashboard/future-payments/forms";
import { bankPath, financeMoney, financeUrl } from "@/lib/finance";
import { financeEntries, financeVisible, requireLedger } from "@/lib/finance-data";
import { pendingBankPayments, futurePayments, plannedPaymentSummary, remainingPaymentAmount } from "@/lib/future-payment-data";
import { bankFuturePaymentsPath, parsePaymentQuery, paymentDeadlineIn } from "@/lib/future-payments";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { tablePage, tableUrl } from "@/lib/table-query";
import { isWarehouseId } from "@/lib/warehouse";
import { employmentToday } from "@/lib/workers";

export default async function BankFuturePaymentsPage({ searchParams }: PageProps<"/dashboard/bank/future-payments">) {
  const actor = await requireLedger();
  if (actor.role !== "treasurer") notFound();
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const t = messages[locale];
  const money = financeMoney(locale === "uz" ? "uz-Latn-UZ" : "ru-RU");
  const page = tablePage(params.page);
  const size = 25;
  const paid = params.view === "paid";
  const selection = typeof params.payment === "string" ? params.payment : "";
  const operation = (["edit", "delete"] as const).find(value => selection.startsWith(`${value}-`));
  const id = operation ? selection.slice(operation.length + 1) : selection;
  const selected = isWarehouseId(id) ? id : undefined;
  const pendingFilter = pendingBankPayments;
  const today = employmentToday();
  const status = !paid && (params.status === "paymentOverdue" || params.status === "paymentDueSoon") ? params.status : undefined;
  const dueDate = status === "paymentOverdue" ? { $lt: today }
    : status === "paymentDueSoon" ? { $gte: today, $lte: paymentDeadlineIn(today, 3) } : undefined;
  const [rows, payment, summary] = await Promise.all([
    paid
      ? financeEntries().find({ ...financeVisible, method: "transfer", futurePaymentId: { $exists: true } })
        .sort({ date: -1, _id: -1 }).skip((page - 1) * size).limit(size + 1).toArray()
        .then(records => records.map(item => ({ id: item._id, name: item.name, payee: item.counterparty, date: item.date,
          href: item.createdBy === actor._id ? financeUrl(undefined, item._id, bankPath) : undefined,
          value: money(BigInt(item.amount.toString()), item.currency === "USD" ? "USD" : "UZS") })))
      : futurePayments().find({ ...pendingFilter, ...(dueDate ? { dueDate } : {}) }).sort({ dueDate: 1, _id: 1 }).skip((page - 1) * size).limit(size + 1).toArray()
        .then(records => records.map(item => ({ id: item._id, name: item.purpose, payee: item.payee, date: item.dueDate, href: undefined, value: money(remainingPaymentAmount(item)) }))),
    !paid && selected ? futurePayments().findOne({ ...pendingFilter, _id: selected }) : null,
    paid ? null : plannedPaymentSummary(today, undefined, true),
  ]);
  const url = (page: number, payment?: string) => tableUrl(bankFuturePaymentsPath, { page, payment, status, view: paid ? "paid" : undefined });
  const target = payment && operation ? { scope: "futurePayment" as const, id: payment._id, revision: payment.revision, operation } : null;
  const approval = target ? await approvalStatus(actor._id, target) : undefined;
  const remaining = payment ? remainingPaymentAmount(payment) : BigInt(0);
  const query = parsePaymentQuery({});
  const detailUrl = payment ? url(page, payment._id) : url(page);
  return <section aria-labelledby="bank-plans-title">
    <header className="dashboard-heading"><h1 id="bank-plans-title" tabIndex={-1}>{t.futurePayments}</h1></header>
    <nav className="finance-periods" aria-label={t.futurePayments}>
      <Link href={bankFuturePaymentsPath} aria-current={!paid ? "true" : undefined}>{t.paymentPlanned}</Link>
      <Link href={tableUrl(bankFuturePaymentsPath, { view: "paid" })} aria-current={paid ? "true" : undefined}>{t.paymentRegistered}</Link>
    </nav>
    {summary && <div className="planned-payment-summary">
      <Link className="finance-card" href={tableUrl(bankFuturePaymentsPath, { status: "paymentOverdue" })}>
        <h2>{t.paymentOverdue}</h2><p className="finance-total">{summary.overdue}</p>
      </Link>
      <Link className="finance-card" href={tableUrl(bankFuturePaymentsPath, { status: "paymentDueSoon" })}>
        <h2>{t.paymentDueSoon}</h2><p className="finance-total">{summary.dueSoon}</p>
      </Link>
    </div>}
    {rows.length ? <div className="records-table-wrap"><table className="records-table">
      <thead><tr><th>{t.paymentPurpose}</th><th>{t.paymentPayee}</th><th>{t.date}</th><th>{paid ? t.amount : t.paymentRemaining}</th></tr></thead>
      <tbody>{rows.slice(0, size).map(item => <tr key={item.id}>
        <th scope="row">{paid ? item.href ? <Link className="text-link" href={item.href}>{item.name}</Link> : item.name : <Link className="text-link" href={url(page, item.id)}>{item.name}</Link>}</th>
        <td><span className="record-mobile-label">{t.paymentPayee}</span>{item.payee}</td>
        <td><span className="record-mobile-label">{t.date}</span>{item.date}</td>
        <td><span className="record-mobile-label">{paid ? t.amount : t.paymentRemaining}</span>{paid ? item.value : <strong className="outstanding-balance">{item.value}</strong>}</td>
      </tr>)}</tbody>
    </table></div> : <p className="workers-empty">{t.emptyFinance}</p>}
    {(page > 1 || rows.length > size) && <nav className="records-pagination" aria-label={t.page}>
      {page > 1 && <Link href={url(page - 1)}>{t.previous}</Link>}
      {rows.length > size && <Link href={url(page + 1)}>{t.next}</Link>}
    </nav>}
    {payment && <RouteDialog key={selection} title={operation === "edit" ? t.paymentEdit : operation === "delete" ? t.paymentDelete : payment.purpose}
      closeLabel={t.close} closeUrl={url(page)} queryParam="payment" triggerId="bank-plans-title" fallbackTriggerId="bank-plans-title">
      {target ? <>
        <ApprovalGate status={approval} target={target} locale={locale}>
          {operation === "edit" ? <PaymentForm id={payment._id} query={query} today={today} locale={locale} closeUrl={detailUrl} transferOnly
            payment={{ purpose: payment.purpose, payee: payment.payee, category: payment.category, startDate: payment.startDate,
              dueDate: payment.dueDate, amount: (payment.sourceAmount ?? payment.amount).toString(), usdRate: payment.usdRate,
              revision: payment.revision, method: "transfer" }} />
            : <PaymentManagement id={payment._id} revision={payment.revision} operation="delete" hasInstallments={Boolean(payment.paidAmount)} query={query}
              locale={locale} today={today} closeUrl={detailUrl} />}
        </ApprovalGate>
        {approval !== "approved" && <div className="account-actions">
          <Link href={detailUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        </div>}
      </> : <>
        <dl className="account-summary">
          <div><dt>{t.amount}</dt><dd>{money(BigInt(payment.amount.toString()))}</dd></div>
          <div><dt>{t.paymentPaidSoFar}</dt><dd>{money(BigInt(payment.paidAmount?.toString() ?? "0"))}</dd></div>
          <div><dt>{t.paymentRemaining}</dt><dd className="outstanding-balance">{money(remaining)}</dd></div>
        </dl>
        <div className="account-actions">
          <Link href={url(page, `edit-${payment._id}`)} replace scroll={false} className="button-link button-secondary">{t.paymentEdit}</Link>
          <Link href={url(page, `delete-${payment._id}`)} replace scroll={false} className="button-link button-secondary button-danger">{t.paymentDelete}</Link>
        </div>
        <PaymentManagement id={payment._id} revision={payment.revision} operation="register" query={query}
          locale={locale} today={today} closeUrl={url(page)} transferOnly installmentLimit={remaining.toString()} />
      </>}
    </RouteDialog>}
  </section>;
}
