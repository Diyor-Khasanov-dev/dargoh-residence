import { FilterPanel, TableChoices } from "@/app/ui/table-controls";
import { randomUUID } from "node:crypto";
import { CalendarClock, Download, Plus } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { RouteDialog } from "@/app/ui/route-dialog";
import { approvalStatus } from "@/lib/approval-data";
import type { ApprovalTarget } from "@/lib/approvals";
import { activePayments, findPayments, futurePayments, plannedPaymentPurposes, plannedPaymentSummary, remainingPaymentAmount, listPaymentCategories, findPaymentCategory } from "@/lib/future-payment-data";
import { financeMoney } from "@/lib/finance";
import { requireFinance } from "@/lib/finance-data";
import { futurePaymentOrders, futurePaymentsPath, parsePaymentQuery, paymentStatus, paymentUrl } from "@/lib/future-payments";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { isWarehouseId } from "@/lib/warehouse";
import { employmentToday } from "@/lib/workers";
import { ApprovalGate } from "../approvals/approval-gate";
import { PaymentFilters, PaymentForm, PaymentManagement, PaymentCategoryForm } from "./forms";

export async function generateMetadata() {
  return { title: messages[await getLocale()].futurePayments };
}

const size = 25;

export default async function FuturePaymentsPage({ searchParams }: PageProps<"/dashboard/future-payments">) {
  const actor = await requireFinance();
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const t = messages[locale];
  const today = employmentToday();
  const query = parsePaymentQuery(params);
  const listUrl = paymentUrl(query);
  const selection = typeof params.payment === "string" ? params.payment : null;
  const accountant = actor.role === "accountant";
  const categoryList = !query.category && (!selection || selection === "category-new" || selection === "new") &&
    !query.seller && !query.status && !query.q && !query.purpose && !query.method && !query.from && !query.to && !query.min && !query.max && !query.order;
  if (categoryList) return <CategoryList locale={locale} today={today} page={query.page} adding={selection === "category-new" || selection === "new"} />;
  if (query.category && !await findPaymentCategory(query.category)) notFound();
  const adding = Boolean(query.category) && selection === "new";
  const mode = selection?.startsWith("register-") ? "register" : selection?.startsWith("delete-") ? "delete"
    : selection?.startsWith("edit-") ? "edit" : "view";
  const id = mode === "view" ? selection : selection?.slice(mode.length + 1);
  const [entries, payment, summary, purposes] = await Promise.all([
    findPayments(query, today).skip((query.page - 1) * size).limit(size + 1).toArray(),
    id && isWarehouseId(id) ? futurePayments().findOne({ _id: id, ...activePayments }) : null,
    plannedPaymentSummary(today, query.category),
    plannedPaymentPurposes(query.category),
  ]);
  if (payment && !query.category) redirect(paymentUrl({ ...query, category: payment.category }, selection ?? undefined));
  if (payment && query.category.toLowerCase() !== payment.category.toLowerCase()) notFound();
  const canRegister = Boolean(payment && !payment.postedToFinance && !payment.registeredDate &&
    (payment.owner === actor._id || accountant));
  const canManage = accountant && payment?.owner === actor._id && !payment.postedToFinance;
  if (selection && !adding && (!payment || (mode === "register" ? !canRegister : mode !== "view" && !canManage))) redirect(listUrl);

  const target: ApprovalTarget | undefined = payment && canManage && (mode === "edit" || mode === "delete")
    ? { scope: "futurePayment", id: payment._id, revision: payment.revision, operation: mode }
    : undefined;
  const approval = target ? await approvalStatus(actor._id, target) : undefined;

  const numericLocale = locale === "ru" ? "ru-RU" : "uz-Latn-UZ";
  const money = financeMoney(numericLocale);
  const dates = new Intl.DateTimeFormat(numericLocale, { dateStyle: "medium", timeZone: "UTC" });
  const date = (value: string) => dates.format(new Date(value));
  const exportQuery = paymentUrl({ ...query, page: 1 }).split("?")[1];
  const detailUrl = payment ? paymentUrl(query, payment._id) : listUrl;
  const title = adding ? t.paymentAdd : mode === "edit" ? t.paymentEdit : mode === "delete" ? t.paymentDelete
    : mode === "register" ? t.paymentRegister : payment?.purpose ?? t.futurePayments;

  return (
    <section aria-labelledby="future-payments-heading">
      <header className="dashboard-heading workers-heading">
        <div>{query.category && <Link href={futurePaymentsPath} className="text-link">{t.paymentCategories}</Link>}<h1 id="future-payments-heading" tabIndex={-1}>{query.category || t.futurePayments}</h1><p className="intro">{t.futurePaymentsDescription}</p></div>
        <div className="finance-toolbar">
          <a className="button-link button-secondary" href={`${futurePaymentsPath}/excel${exportQuery ? `?${exportQuery}` : ""}`}>
            <Download size={17} aria-hidden="true" />{t.excelExport}
          </a>
          {query.category && <Link id="future-payment-new" href={paymentUrl(query, "new")} scroll={false} className="button-link button-primary">
            <Plus size={17} aria-hidden="true" />{t.paymentAdd}
          </Link>}
        </div>
      </header>
      <div className="planned-payment-summary">
        <div className="finance-card">
          <h2>{t.paymentUnpaidTotal}</h2>
          <p className="finance-total outstanding-balance">{money(summary.total)}</p>
        </div>
        <Link className="finance-card" href={paymentUrl({ ...parsePaymentQuery({}), category: query.category, status: "paymentOverdue" })}>
          <h2>{t.paymentOverdue}</h2>
          <p className="finance-total">{new Intl.NumberFormat(numericLocale).format(summary.overdue)}</p>
        </Link>
        <Link className="finance-card" href={paymentUrl({ ...parsePaymentQuery({}), category: query.category, status: "paymentDueSoon" })}>
          <h2>{t.paymentDueSoon}</h2><p className="finance-total">{summary.dueSoon}</p>
        </Link>
      </div>
      <FilterPanel label={t.tableFilters} activeLabel={(query.q || query.purpose || query.status || query.method || query.from || query.to || query.min || query.max) ? t.filtersActive : undefined}>
        <PaymentFilters key={paymentUrl({ ...query, page: 1 })} locale={locale} query={query} purposes={purposes} overdue={summary.overdue} />
      </FilterPanel>
      <TableChoices label={t.sort} options={futurePaymentOrders.map((order) => ({
        label: t[order], href: paymentUrl({ ...query, order, page: 1 }), active: (query.order ?? "deadlineAscending") === order,
      }))} />
      {entries.length ? <div className="records-table-wrap" role="region" aria-label={t.futurePayments} tabIndex={0}>
        <table className="records-table" role="table">
          <thead role="rowgroup"><tr role="row">{[t.paymentPurpose, t.paymentCategory, t.paymentPeriod, t.amount, t.paymentMethod, t.status, t.paymentRegister].map((label) =>
            <th key={label} scope="col" role="columnheader">{label}</th>)}</tr></thead>
          <tbody role="rowgroup">{entries.slice(0, size).map((entry) => {
            const status = paymentStatus(entry, today);
            return <tr key={entry._id} role="row">
              <th scope="row" role="rowheader">
                <Link id={`future-payment-${entry._id}`} href={paymentUrl(query, entry._id)} scroll={false} className="worker-name-link">{entry.purpose}</Link>
                <small className="field-help finance-entry-rate">{entry.payee}</small>
              </th>
              <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.paymentCategory}</span>{entry.category}</td>
              <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.paymentPeriod}</span>{date(entry.startDate ?? entry.dueDate)} – {date(entry.dueDate)}</td>
              <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.amount}</span>{status === "paymentRegistered" ? money(BigInt(entry.amount.toString())) : <strong className="outstanding-balance">{money(remainingPaymentAmount(entry))}</strong>}</td>
              <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.paymentMethod}</span>{entry.splitAmounts ? t.splitPayment : entry.method ? t[entry.method] : t.paymentMethodUnspecified}{entry.paymentComment && <small className="field-help finance-entry-rate">{entry.paymentComment}</small>}</td>
              <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.status}</span>
                <span className="worker-status" data-status={status === "paymentOverdue" ? "blocked" : status === "paymentRegistered" ? "active" : "scheduled"}>{t[status]}</span>
              </td>
              <td role="cell">{!entry.postedToFinance && !entry.registeredDate && (accountant || entry.owner === actor._id) &&
                <Link href={paymentUrl(query, `register-${entry._id}`)} scroll={false} className="button-link button-primary">{t.paymentRegister}</Link>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div> : <div className="workers-empty"><CalendarClock aria-hidden="true" /><p>{t.paymentEmpty}</p></div>}
      {(query.page > 1 || entries.length > size) && <nav className="records-pagination" aria-label={t.page}>
        {query.page > 1 && <Link href={paymentUrl({ ...query, page: query.page - 1 })} className="button-link button-secondary">{t.previous}</Link>}
        <span>{t.page} {query.page}</span>
        {entries.length > size && <Link href={paymentUrl({ ...query, page: query.page + 1 })} className="button-link button-secondary">{t.next}</Link>}
      </nav>}
      {(payment || adding) && <RouteDialog key={selection} title={title} closeLabel={t.close} closeUrl={listUrl}
        queryParam="payment" triggerId={`future-payment-${payment?._id ?? "new"}`} fallbackTriggerId="future-payments-heading">
        {adding && <PaymentForm id={randomUUID()} query={query} today={today} locale={locale} closeUrl={listUrl} />}
        {payment && mode === "view" && <>
          <dl className="account-summary">
            {[[t.paymentPayee, payment.payee], [t.paymentCategory, payment.category], [t.paymentStartDate, date(payment.startDate ?? payment.dueDate)], [t.paymentEndDate, date(payment.dueDate)],
              [t.amount, money(BigInt(payment.amount.toString()))], [t.paymentMethod, payment.splitAmounts ? t.splitPayment : payment.method ? t[payment.method] : t.paymentMethodUnspecified], [t.status, t[paymentStatus(payment, today)]],
              ...(payment.paidAmount ? [[t.paymentPaidSoFar, money(BigInt(payment.paidAmount.toString()))],
                [t.paymentRemaining, money(remainingPaymentAmount(payment))]] : []),
              ...(payment.splitAmounts ? [
                [t.cash, money(BigInt(payment.splitAmounts.cash.toString()))],
                [t.transfer, money(BigInt(payment.splitAmounts.transfer.toString()))],
              ] : []),
              ...(payment.sourceAmount ? [[t.currency, money(BigInt(payment.sourceAmount.toString()), "USD")]] : []),
              ...(payment.paymentComment ? [[t.paymentComment, payment.paymentComment]] : []),
              ...(payment.registeredDate ? [[t.paymentActualDate, date(payment.registeredDate)]] : [])]
              .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{(label === t.amount || label === t.paymentRemaining) && !payment.registeredDate ? <strong className="outstanding-balance">{value}</strong> : value}</dd></div>)}
          </dl>
          {(canManage || canRegister) && <div className="account-actions">
            {canManage && <><Link href={paymentUrl(query, `edit-${payment._id}`)} replace scroll={false} className="button-link button-secondary">{t.paymentEdit}</Link>
            <Link href={paymentUrl(query, `delete-${payment._id}`)} replace scroll={false} className="button-link button-secondary button-danger">{t.paymentDelete}</Link></>}
            {canRegister && <Link href={paymentUrl(query, `register-${payment._id}`)} replace scroll={false} className="button-link button-primary">{t.paymentRegister}</Link>}
          </div>}
        </>}
        {payment && target && <>
          <ApprovalGate key={`${mode}-${payment.revision}`} status={approval} target={target} locale={locale}>
            {target.operation === "edit"
              ? <PaymentForm id={payment._id} query={query} today={today} locale={locale} closeUrl={detailUrl}
                  payment={{ purpose: payment.purpose, payee: payment.payee, category: payment.category, startDate: payment.startDate, dueDate: payment.dueDate, amount: (payment.sourceAmount ?? payment.amount).toString(), usdRate: payment.usdRate, paymentComment: payment.paymentComment, revision: payment.revision, method: payment.method }} />
              : <PaymentManagement id={payment._id} revision={payment.revision} operation="delete" hasInstallments={Boolean(payment.paidAmount)} query={query} today={today} locale={locale} closeUrl={detailUrl} />}
          </ApprovalGate>
          {approval !== "approved" && <div className="account-actions">
            <Link href={detailUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
          </div>}
        </>}
        {payment && canRegister && mode === "register" && <>
          <dl className="account-summary">
            <div><dt>{t.paymentPurpose}</dt><dd>{payment.purpose}</dd></div>
            <div><dt>{t.paymentRemaining}</dt><dd className="outstanding-balance">{money(remainingPaymentAmount(payment))}</dd></div>
          </dl>
          <PaymentManagement key={`register-${payment._id}-${payment.revision}`} id={payment._id} revision={payment.revision}
          operation="register" plannedMethod={payment.method} plannedComment={payment.paymentComment}
          installmentLimit={remainingPaymentAmount(payment).toString()} query={query} today={today} locale={locale} closeUrl={detailUrl} /></>}
      </RouteDialog>}
    </section>
  );
}

async function CategoryList({ locale, today, page, adding }: {
  locale: Awaited<ReturnType<typeof getLocale>>; today: string; page: number; adding: boolean;
}) {
  const t = messages[locale];
  const money = financeMoney(locale === "ru" ? "ru-RU" : "uz-Latn-UZ");
  const [sellers, summary] = await Promise.all([
    listPaymentCategories(today).skip((page - 1) * size).limit(size + 1).toArray(),
    plannedPaymentSummary(today),
  ]);
  const query = parsePaymentQuery({});
  return <section aria-labelledby="future-payments-heading">
    <header className="dashboard-heading workers-heading">
      <div><h1 id="future-payments-heading" tabIndex={-1}>{t.futurePayments}</h1><p className="intro">{t.paymentCategories}</p></div>
      <div className="finance-toolbar">
        <a href={`${futurePaymentsPath}/excel`} className="button-link button-secondary"><Download size={17} aria-hidden="true" />{t.excelExport}</a>
        <Link id="payment-category-new" href={paymentUrl({ ...query, page }, "category-new")} scroll={false} className="button-link button-primary">
          <Plus size={17} aria-hidden="true" />{t.paymentCategoryAdd}
        </Link>
      </div>
    </header>
    <div className="planned-payment-summary">
      <div className="finance-card"><h2>{t.paymentUnpaidTotal}</h2><p className="finance-total outstanding-balance">{money(summary.total)}</p></div>
      <Link className="finance-card" href={paymentUrl({ ...query, status: "paymentOverdue" })}>
        <h2>{t.paymentOverdue}</h2><p className="finance-total">{summary.overdue}</p>
      </Link>
      <Link className="finance-card" href={paymentUrl({ ...query, status: "paymentDueSoon" })}>
        <h2>{t.paymentDueSoon}</h2><p className="finance-total">{summary.dueSoon}</p>
      </Link>
    </div>
    {sellers.length ? <div className="records-table-wrap" role="region" aria-label={t.paymentCategories} tabIndex={0}>
      <table className="records-table">
        <thead><tr><th scope="col">{t.paymentCategory}</th><th scope="col">{t.paymentUnpaidTotal}</th><th scope="col">{t.status}</th></tr></thead>
        <tbody>{sellers.slice(0, size).map(seller => {
          const total = BigInt(seller.total.toString());
          const status = seller.overdue ? "paymentOverdue" : total > BigInt(0) ? "paymentPlanned" : "paymentCategoryClear";
          return <tr key={seller._id}>
            <th scope="row"><Link className="worker-name-link" href={paymentUrl({ ...query, category: seller._id })}>{seller._id}</Link></th>
            <td><span className="record-mobile-label">{t.paymentUnpaidTotal}</span><strong className="outstanding-balance">{money(total)}</strong></td>
            <td><span className="record-mobile-label">{t.status}</span><span className="worker-status" data-status={seller.overdue ? "blocked" : "active"}>{t[status]}</span></td>
          </tr>;
        })}</tbody>
      </table>
    </div> : <div className="workers-empty"><p>{t.paymentCategoryEmpty}</p></div>}
    {(page > 1 || sellers.length > size) && <nav className="records-pagination" aria-label={t.page}>
      {page > 1 && <Link href={paymentUrl({ ...query, page: page - 1 })} className="button-link button-secondary">{t.previous}</Link>}
      <span>{t.page} {page}</span>
      {sellers.length > size && <Link href={paymentUrl({ ...query, page: page + 1 })} className="button-link button-secondary">{t.next}</Link>}
    </nav>}
    {adding && <RouteDialog title={t.paymentCategoryAdd} closeLabel={t.close} closeUrl={paymentUrl({ ...query, page })}
      queryParam="payment" triggerId="payment-category-new" fallbackTriggerId="future-payments-heading"><PaymentCategoryForm locale={locale} /></RouteDialog>}
  </section>;
}
