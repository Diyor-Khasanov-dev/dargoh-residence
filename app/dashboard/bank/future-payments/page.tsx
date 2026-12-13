import Link from "next/link";
import { notFound } from "next/navigation";
import { RouteDialog } from "@/app/ui/route-dialog";
import { PaymentManagement } from "@/app/dashboard/future-payments/forms";
import { financeMoney } from "@/lib/finance";
import { financeEntries, financeVisible, requireLedger } from "@/lib/finance-data";
import { editablePayments, futurePayments, plannedPaymentSummary } from "@/lib/future-payment-data";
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
  const selected = typeof params.payment === "string" && isWarehouseId(params.payment) ? params.payment : undefined;
  const pendingFilter = { ...editablePayments, method: "transfer" as const, registeredDate: { $exists: false } };
  const today = employmentToday();
  const status = !paid && (params.status === "paymentOverdue" || params.status === "paymentDueSoon") ? params.status : undefined;
  const dueDate = status === "paymentOverdue" ? { $lt: today }
    : status === "paymentDueSoon" ? { $gte: today, $lte: paymentDeadlineIn(today, 3) } : undefined;
  const [rows, payment, summary] = await Promise.all([
    paid
      ? financeEntries().find({ ...financeVisible, method: "transfer", futurePaymentId: { $exists: true } })
        .sort({ date: -1, _id: -1 }).skip((page - 1) * size).limit(size + 1).toArray()
        .then(records => records.map(item => ({ id: item._id, name: item.name, payee: item.counterparty, date: item.date,
          value: money(BigInt(item.amount.toString()), item.currency === "USD" ? "USD" : "UZS") })))
      : futurePayments().find({ ...pendingFilter, ...(dueDate ? { dueDate } : {}) }).sort({ dueDate: 1, _id: 1 }).skip((page - 1) * size).limit(size + 1).toArray()
        .then(records => records.map(item => ({ id: item._id, name: item.purpose, payee: item.payee, date: item.dueDate, value: money(BigInt(item.amount.toString())) }))),
    !paid && selected ? futurePayments().findOne({ ...pendingFilter, _id: selected }) : null,
    paid ? null : plannedPaymentSummary(today, undefined, true),
  ]);
  const url = (page: number, payment?: string) => tableUrl(bankFuturePaymentsPath, { page, payment, status, view: paid ? "paid" : undefined });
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
      <thead><tr><th>{t.paymentPurpose}</th><th>{t.paymentPayee}</th><th>{t.date}</th><th>{t.amount}</th></tr></thead>
      <tbody>{rows.slice(0, size).map(item => <tr key={item.id}>
        <th scope="row">{paid ? item.name : <Link className="text-link" href={url(page, item.id)}>{item.name}</Link>}</th>
        <td><span className="record-mobile-label">{t.paymentPayee}</span>{item.payee}</td>
        <td><span className="record-mobile-label">{t.date}</span>{item.date}</td>
        <td><span className="record-mobile-label">{t.amount}</span>{paid ? item.value : <strong className="outstanding-balance">{item.value}</strong>}</td>
      </tr>)}</tbody>
    </table></div> : <p className="workers-empty">{t.emptyFinance}</p>}
    {(page > 1 || rows.length > size) && <nav className="records-pagination" aria-label={t.page}>
      {page > 1 && <Link href={url(page - 1)}>{t.previous}</Link>}
      {rows.length > size && <Link href={url(page + 1)}>{t.next}</Link>}
    </nav>}
    {payment && <RouteDialog title={t.paymentRegister} closeLabel={t.close} closeUrl={url(page)} queryParam="payment" triggerId="bank-plans-title" fallbackTriggerId="bank-plans-title">
      <PaymentManagement key={payment._id} id={payment._id} revision={payment.revision} operation="register" query={parsePaymentQuery({})}
        locale={locale} today={employmentToday()} closeUrl={url(page)} transferOnly
        plannedAmount={{ amount: (payment.sourceAmount ?? payment.amount).toString(), usdRate: payment.usdRate }} />
    </RouteDialog>}
  </section>;
}
