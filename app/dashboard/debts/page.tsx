import { ExcelImport } from "@/app/ui/excel-import";
import { importDebts } from "./excel-action";
import { TableChoices } from "@/app/ui/table-controls";
import { randomUUID } from "node:crypto";
import { Download, Plus, Search, WalletCards } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RouteDialog } from "@/app/ui/route-dialog";
import type { ApprovalTarget } from "@/lib/approvals";
import { approvalStatus } from "@/lib/approval-data";
import { activeDebt, creditorOutstandingTotal, creditorAccount, creditorPayments, debtPayments, debts, listCreditors, listDebts } from "@/lib/debt-data";
import { debtAmounts, debtOrders, debtStatuses, debtUrl, debtsPath, parseDebtQuery } from "@/lib/debts";
import { requireFinance } from "@/lib/finance-data";
import { financeMoney } from "@/lib/finance";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { isWarehouseId } from "@/lib/warehouse";
import { employmentToday } from "@/lib/workers";
import { ApprovalGate } from "../approvals/approval-gate";
import { DebtDelete, DebtForm, CreditorPaymentForm } from "./forms";

export async function generateMetadata() {
  return { title: messages[await getLocale()].debts };
}

const size = 25;

export default async function DebtsPage({ searchParams }: PageProps<"/dashboard/debts">) {
  const actor = await requireFinance();
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const t = messages[locale];
  const canEdit = actor.role === "accountant";
  const query = parseDebtQuery(params);
  const listUrl = debtUrl(query);
  const selection = typeof params.debt === "string" ? params.debt : null;
  const adding = canEdit && selection === "new";
  const importing = canEdit && selection === "import";
  const paying = canEdit && selection === "pay" && Boolean(query.creditor);
  const mode = selection?.startsWith("edit-") ? "edit"
    : selection?.startsWith("delete-") ? "delete" : "view";
  const id = mode === "view" ? selection : selection?.slice(mode.length + 1);
  const [entries, debt, account, accountPayments, outstandingTotal] = await Promise.all([
    query.creditor ? listDebts({ ...query, status: undefined }, size) : listCreditors(query, size),
    id && isWarehouseId(id) && (mode === "view" || canEdit) ? debts().findOne({ _id: id, ...(mode === "view" ? {} : activeDebt) }) : null,
    query.creditor ? creditorAccount(query.creditor) : null,
    query.creditor ? creditorPayments(query.creditor).limit(size).toArray() : [],
    query.creditor ? null : creditorOutstandingTotal({ page: 1, q: "" }),
  ]);
  if (query.creditor && !account) redirect(debtsPath);
  if (selection && !adding && !importing && !paying && (!debt || (debt.deletedAt && BigInt(debt.paid.toString()) === BigInt(0)))) redirect(listUrl);
  const target: ApprovalTarget | null = debt && !debt.supplyId && canEdit && (mode === "edit" || mode === "delete")
    ? { scope: "debt" as const, id: debt._id, revision: debt.revision, operation: mode }
    : null;
  const [approval, payments] = await Promise.all([
    target ? approvalStatus(actor._id, target) : undefined,
    debt && mode === "view" ? debtPayments(debt._id) : [],
  ]);
  const today = employmentToday();
  const numberLocale = locale === "ru" ? "ru-RU" : "uz-Latn-UZ";
  const money = financeMoney(numberLocale);
  const dateFormat = new Intl.DateTimeFormat(numberLocale, { dateStyle: "medium", timeZone: "UTC" });
  const date = (value: string) => dateFormat.format(new Date(value));
  const exportQuery = debtUrl({ ...query, page: 1 }).split("?")[1];
  const categories = [undefined, ...debtStatuses];
  const detailUrl = debt ? debtUrl(query, debt._id) : listUrl;
  const amount = debt?.amount.toString() ?? "0";
  const paid = debt?.paid.toString() ?? "0";
  const accountAmount = BigInt(account?.amount.toString() ?? "0");
  const accountPaid = BigInt(account?.paid.toString() ?? "0");
  const accountTotals = debtAmounts(accountAmount, accountPaid);
  const title = importing ? t.excelImport : adding ? t.addDebt : paying ? t.payCreditor : mode === "edit" ? t.editDebt
    : mode === "delete" ? t.deleteDebt : debt?.purpose ?? t.debts;

  return (
    <section aria-labelledby="debts-heading">
      <header className="dashboard-heading workers-heading">
        <div><h1 id="debts-heading" tabIndex={-1}>{account?.creditor ?? t.debts}</h1><p className="intro">{query.creditor ? t.creditorHistory : t.debtsDescription}</p></div>
        <div className="finance-toolbar">
          {query.creditor && <Link className="button-link button-secondary" href={debtsPath}>{t.creditors}</Link>}
          <a href={`${debtsPath}/excel${exportQuery ? `?${exportQuery}` : ""}`} className="button-link button-secondary">
            <Download size={17} aria-hidden="true" />{t.excelExport}
          </a>
          {canEdit && <Link id="debt-import" href={debtUrl(query, "import")} scroll={false} className="button-link button-secondary">{t.excelImport}</Link>}
          {canEdit && account && <Link id="debt-pay" href={debtUrl(query, "pay")} scroll={false} className="button-link button-primary">
            <WalletCards size={17} aria-hidden="true" />{t.payCreditor}
          </Link>}
          {canEdit && <Link id="debt-new" href={debtUrl(query, "new")} scroll={false} className={`button-link ${account ? "button-secondary" : "button-primary"}`}>
            <Plus size={17} aria-hidden="true" />{t.addDebt}
          </Link>}
        </div>
      </header>
      {outstandingTotal !== null && <section className="finance-card creditor-balance" aria-labelledby="total-outstanding-heading">
        <h2 id="total-outstanding-heading">{t.totalOutstandingDebts}</h2>
        <p className="finance-total outstanding-balance">{money(outstandingTotal)}</p>
      </section>}
      {account && <section className="account-panel creditor-balance" aria-labelledby="creditor-balance-heading">
        <h2 id="creditor-balance-heading">{t.creditorBalance}</h2>
        <dl className="account-summary debt-details">
          {[[t.debtAmount, accountAmount], [t.debtPaid, accountPaid], [t.debtOutstanding, accountTotals.outstanding],
            ...(accountTotals.overpayment > BigInt(0) ? [[t.debtExcess, accountTotals.overpayment] as const] : []),
          ].map(([label, amount]) => <div key={label}><dt>{label}</dt><dd>{label === t.debtOutstanding ? <strong className="outstanding-balance">{money(BigInt(amount))}</strong> : money(BigInt(amount))}</dd></div>)}
        </dl>
      </section>}
      <form className="debt-search" action={debtsPath}>
        {query.creditor && <input type="hidden" name="creditor" value={query.creditor} />}
        {query.order && <input type="hidden" name="order" value={query.order} />}
        {!account && query.status && <input type="hidden" name="status" value={query.status} />}
        <div className="worker-search"><Search size={17} aria-hidden="true" />
          <input name="q" aria-label={t.searchDebts} placeholder={t.searchDebts} defaultValue={query.q} maxLength={80} />
        </div>
        <button className="button-secondary" type="submit">{t.applyFilters}</button>
        {query.q && <Link className="button-link button-secondary" href={debtUrl({ ...query, q: "", page: 1 })}>{t.clearFilters}</Link>}
      </form>
      {!account && <nav className="finance-periods debt-categories" aria-label={t.status}>
        {categories.map((status) => <Link key={status ?? "all"} href={debtUrl({ ...query, status, page: 1 })}
          aria-current={query.status === status ? "true" : undefined}>{status ? t[status] : t.allDebts}</Link>)}
      </nav>}
      <TableChoices label={t.sort} options={debtOrders.map((order) => ({
        label: t[order], href: debtUrl({ ...query, order, page: 1 }), active: (query.order ?? "newest") === order,
      }))} />
      {entries.length ? <div className="records-table-wrap" role="region" aria-label={t.debts} tabIndex={0}>
        <table className="records-table debt-table" role="table">
          <thead role="rowgroup"><tr role="row">
            {[query.creditor ? t.debtPurpose : t.creditor, t.date, t.debtAmount, ...(account ? [] : [t.debtPaid, t.debtOutstanding, t.status])].map((label) =>
              <th key={label} scope="col" role="columnheader">{label}</th>)}
          </tr></thead>
          <tbody role="rowgroup">
            {entries.slice(0, size).map((entry) => {
              const initial = BigInt(entry.amount.toString());
              const paymentsTotal = BigInt(entry.paid.toString());
              const { outstanding, overpayment, status } = debtAmounts(initial, paymentsTotal);
              return <tr key={entry._id} role="row">
                <th scope="row" role="rowheader">
                  {"purpose" in entry && typeof entry.purpose === "string"
                    ? <Link id={`debt-${entry._id}`} href={debtUrl(query, entry._id)} scroll={false} className="worker-name-link">{entry.purpose}</Link>
                    : <Link href={debtUrl({ page: 1, q: "", creditor: entry.creditor })} className="worker-name-link">{entry.creditor}</Link>}
                </th>
                <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.date}</span>{date(entry.date)}</td>
                <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.debtAmount}</span>{money(initial)}</td>
                {!account && <><td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.debtPaid}</span>{money(paymentsTotal)}</td>
                <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.debtOutstanding}</span><strong className="outstanding-balance">{money(outstanding)}</strong>
                  {overpayment > BigInt(0) && <small className="field-help finance-entry-rate">{t.debtExcess} {money(overpayment)}</small>}
                </td>
                <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.status}</span>
                  <span className="worker-status" data-debt-status={status}>{t[status]}</span>
                </td></>}
              </tr>;
            })}
          </tbody>
        </table>
      </div> : <div className="workers-empty"><WalletCards aria-hidden="true" /><p>{t.emptyDebts}</p></div>}
      {(query.page > 1 || entries.length > size) && <nav className="records-pagination" aria-label={t.page}>
        {query.page > 1 && <Link href={debtUrl({ ...query, page: query.page - 1 })} className="button-link button-secondary">{t.previous}</Link>}
        <span>{t.page} {query.page}</span>
        {entries.length > size && <Link href={debtUrl({ ...query, page: query.page + 1 })} className="button-link button-secondary">{t.next}</Link>}
      </nav>}
      {accountPayments.length > 0 && <section className="account-panel debt-payments" aria-labelledby="creditor-payments-heading">
        <h2 id="creditor-payments-heading">{t.creditorPayments}</h2>
        <ul>{accountPayments.map(payment => <li key={payment._id}>
          <span>{date(payment.date)} · {t[payment.method]}{payment.paymentComment && <> · {payment.paymentComment}</>}</span>
          <strong>{money(BigInt(payment.amount.toString()), payment.currency === "USD" ? "USD" : "UZS")}</strong>
        </li>)}</ul>
      </section>}
      {(adding || debt || paying || importing) && <RouteDialog key={selection} title={title} closeLabel={t.close} closeUrl={listUrl}
        queryParam="debt" triggerId={`debt-${paying ? "pay" : importing ? "import" : debt?._id ?? "new"}`} fallbackTriggerId="debts-heading">
        {importing && <ExcelImport locale={locale} template={`${debtsPath}/excel?template=1`} help="excelDebtHelp" submit={importDebts} />}
        {adding && <DebtForm id={randomUUID()} locale={locale} query={query} closeUrl={listUrl} today={today} />}
        {debt && mode === "view" && <>
          {debt.deletedAt && <p className="debt-payment-notice field-help">{t.archivedDebt}</p>}
          <dl className="account-summary debt-details">
            {[[t.creditor, debt.creditor], [t.date, date(debt.date)], [t.debtAmount, money(BigInt(amount))],
              ...(debt.sourceAmount ? [[t.currency, money(BigInt(debt.sourceAmount.toString()), "USD")]] : []),
              ...(BigInt(paid) > BigInt(0) ? [[t.legacyDebtPaid, money(BigInt(paid))]] : [])]
              .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          {payments.length > 0 && <section className="debt-payments" aria-labelledby="debt-payments-heading">
            <h3 id="debt-payments-heading">{t.recentDebtPayments}</h3>
            <ul>{payments.map((payment) => <li key={payment._id}>
              <span>{date(payment.date)} · {t[payment.method]}{payment.paymentComment && <> · {payment.paymentComment}</>}</span>
              <strong>{money(BigInt(payment.amount.toString()), payment.currency === "USD" ? "USD" : "UZS")}</strong>
            </li>)}</ul>
          </section>}
          {canEdit && !debt.deletedAt && !debt.supplyId && <div className="account-actions">
            <Link className="button-link button-secondary" href={debtUrl(query, `edit-${debt._id}`)} replace scroll={false}>{t.editDebt}</Link>
            <Link className="button-link button-secondary button-danger" href={debtUrl(query, `delete-${debt._id}`)} replace scroll={false}>{t.deleteDebt}</Link>
          </div>}
        </>}
        {paying && account && <CreditorPaymentForm creditor={account.creditor} locale={locale} query={query} closeUrl={listUrl} today={today}
          paymentId={randomUUID()} original={accountAmount.toString()} paid={accountPaid.toString()} />}
        {debt && target && <ApprovalGate key={`${mode}-${debt.revision}`} status={approval} target={target} locale={locale}>
          {mode === "edit" ? <DebtForm id={debt._id} locale={locale} query={query} closeUrl={detailUrl} today={today}
            debt={{ creditor: debt.creditor, purpose: debt.purpose, date: debt.date, amount: (debt.sourceAmount ?? debt.amount).toString(), usdRate: debt.usdRate, revision: debt.revision }} />
            : <DebtDelete id={debt._id} locale={locale} query={query} closeUrl={detailUrl} revision={debt.revision} />}
        </ApprovalGate>}
      </RouteDialog>}
    </section>
  );
}
