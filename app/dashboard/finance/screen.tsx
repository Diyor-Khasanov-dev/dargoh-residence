import { isFinanceEntryId } from "@/lib/finance-entry-id";
import { FilterPanel } from "@/app/ui/table-controls";
import { randomUUID } from "node:crypto";
import { ArrowDownLeft, ArrowUpRight, Banknote, ChevronRight, Download, Landmark, Upload, WalletCards } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApprovalGate } from "../approvals/approval-gate";
import { paymentUrl } from "@/lib/future-payments";
import { creditorUrl, debtUrl } from "@/lib/debts";
import { approvalStatus } from "@/lib/approval-data";
import { RouteDialog } from "@/app/ui/route-dialog";
import { financeSummaryData, financeTotals, findFinance, financeEntries, financeMutationFilter, getLegacyUsdRate, listFinanceLedger, requireLedger } from "@/lib/finance-data";
import { financeSummaryBounds, financePeriodBounds, financePeriods, financeUrl, financePath, bankPath, type FinanceQuery, parseFinanceQuery, kassaMethods, type PaymentMethod, rateField, financeMoney, financeSummary } from "@/lib/finance";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { employmentToday } from "@/lib/workers";
import { EntryDelete, EntryForm } from "./entry-form";
import { ExcelImport } from "./excel-tools";
import { OpeningBalanceForm } from "./opening-balance-form";
import { FinanceDateFilter, FinanceFilters } from "./finance-filters";
import { FinanceSearch } from "./finance-search";

const pageSize = 25;

export async function FinanceScreen({ searchParams, treasury = false }: { searchParams: PageProps<"/dashboard/finance">["searchParams"]; treasury?: boolean }) {
  const account = await requireLedger();
  const path = treasury ? bankPath : financePath;
  const url = (query?: FinanceQuery, entry?: string) => financeUrl(query, entry, path);
  const canImport = !treasury && account.role === "accountant";
  const canEdit = treasury ? account.role === "treasurer" : canImport;
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const t = messages[locale];
  if (!treasury && account.role === "treasurer") redirect(financeUrl(parseFinanceQuery(params), typeof params.entry === "string" ? params.entry : undefined, bankPath));
  const transferOnly = treasury;
  const methods = transferOnly ? ["transfer"] as const : kassaMethods;
  const query = parseFinanceQuery(transferOnly ? { ...params, method: "transfer" } : params);
  const today = employmentToday();
  const bounds = financePeriodBounds(query.period, today);
  const numberLocale = locale === "uz" ? "uz-Latn-UZ" : "ru-RU";
  const selection = typeof params.entry === "string" && canEdit ? params.entry : null;
  const initialKind = selection === "new-income" ? "income" : selection === "new-expense" ? "expense" : undefined;
  const adding = selection === "new" || Boolean(initialKind);
  const addTitle = initialKind === "income" ? t.addIncome : initialKind === "expense" ? t.addExpense : t.addEntry;
  const addTriggerId = "finance-trigger-new-income";
  const openingOpen = !treasury && account.role === "director" && params.entry === "opening";
  const byDate = Boolean(query.start || query.end);
  const hasDateFilter = byDate || query.period !== "all";
  const closeUrl = url(query);
  const legacyUsdRate = await getLegacyUsdRate();
  const importOpen = canImport && selection === "import";
  const balanceDate = !treasury && query.balanceDate && query.balanceDate <= today ? query.balanceDate : undefined;
  const balancePeriod = !treasury ? query.balancePeriod : undefined;
  const snapshotDate = balanceDate ?? (balancePeriod ? today : undefined);
  const cardBounds = balanceDate ? financeSummaryBounds({ period: "daily", start: balanceDate }, today)
    : balancePeriod ? financePeriodBounds(balancePeriod, today) : null;
  const [entries, summary, entry, historicalTotals, cardTotals] = await Promise.all([
    listFinanceLedger(query, pageSize, locale, legacyUsdRate, transferOnly, account.role === "treasurer" ? account._id : undefined),
    financeSummaryData(query, legacyUsdRate, transferOnly),
    selection && isFinanceEntryId(selection) ? findFinance(selection, legacyUsdRate, transferOnly) : null,
    snapshotDate ? financeTotals(financeSummaryBounds({ period: "all", end: snapshotDate }, today), legacyUsdRate, false) : null,
    cardBounds ? financeTotals(cardBounds, legacyUsdRate) : null,
  ]);
  if (entry && (treasury
    ? !await financeEntries().findOne({ _id: entry._id, ...await financeMutationFilter(account) }, { projection: { _id: 1 } })
    : entry.treasury)) redirect(closeUrl);
  if (!treasury && entry?.futurePaymentId) redirect(paymentUrl(undefined, entry.futurePaymentId));
  if (!treasury && entry?.creditorPayment) redirect(creditorUrl(entry.creditorPayment));
  if (!treasury && entry?.payrollKey) redirect(closeUrl);
  if (entry?.debtId) redirect(debtUrl(undefined, entry.debtId));
  if (selection && !adding && !importOpen && !entry) redirect(closeUrl);
  const editTarget = entry ? { scope: "finance" as const, id: entry._id, revision: entry.revision, operation: "edit" as const } : null;
  const deleteTarget = editTarget && { ...editTarget, operation: "delete" as const };
  const [editApproval, deleteApproval] = await Promise.all([
    editTarget ? approvalStatus(account._id, editTarget) : undefined,
    deleteTarget ? approvalStatus(account._id, deleteTarget) : undefined,
  ]);
  const exportQuery = url({ ...query, page: 1 }).split("?")[1];
  const exportUrl = `${path}/excel${exportQuery ? `?${exportQuery}` : ""}`;

  const dateFormat = new Intl.DateTimeFormat(numberLocale, { dateStyle: "medium", timeZone: "UTC" });
  const periodLabel = !byDate && bounds && dateFormat.formatRange(new Date(bounds.start), new Date(new Date(bounds.end).valueOf() - 86_400_000));
  const money = financeMoney(numberLocale);
  const { totals, opening, filteredTotals } = summary;
  const displaySummary = (key: "income" | "expense" | "balance", methods: readonly PaymentMethod[]) =>
    financeSummary(treasury ? filteredTotals : cardTotals ?? totals, key, methods);
  const kassaBalance = (methods: readonly PaymentMethod[]) => money(financeSummary(historicalTotals ?? totals, "balance", methods, opening));
  const currentBalance = (methods: readonly PaymentMethod[]) => money(financeSummary(totals, "balance", methods, opening));
  const cardBalance = (method: PaymentMethod) => cardTotals ? money(displaySummary("balance", [method])) : currentBalance([method]);
  const balanceLabel = cardBounds ? t.financePeriodMovement : t.financeCurrentBalance;
  const otherHistory = !treasury && query.method === "other";
  const summaries = [
    { key: "income", icon: ArrowDownLeft },
    { key: "expense", icon: ArrowUpRight },
    { key: "balance", icon: WalletCards },
  ] as const;
  const displayedTotals = [totals.cash, totals.transfer, ...Object.values(historicalTotals ?? totals), ...Object.values(cardTotals ?? {})];
  const hasUnratedEntries = displayedTotals.some(({ income, expense }) => income.missingRates || expense.missingRates);

  return (
    <section aria-labelledby="finance-heading">
      <header className="dashboard-heading workers-heading">
        <div>
          <h1 id="finance-heading">{treasury ? t.bank : t.finance}</h1>
          <p className="intro">{treasury ? t.bankDescription : t.financeDescription}</p>
        </div>
        <div className="finance-toolbar">
            <a href={exportUrl} className="button-link button-secondary"><Download size={17} aria-hidden="true" /> {t.excelExport}</a>
          {!treasury && account.role === "director" && <Link id="finance-trigger-opening" href={url(query, "opening")} scroll={false} className="button-link button-secondary">{t.financeOpeningBalance}</Link>}
          {canImport && <Link id="finance-trigger-import" href={url(query, "import")} scroll={false} className="button-link button-secondary">
              <Upload size={17} aria-hidden="true" /> {t.excelImport}
            </Link>}
          {canEdit && <>
            <Link id="finance-trigger-new-income" href={url(query, "new-income")} scroll={false} className="button-link button-primary">
              <ArrowDownLeft size={17} aria-hidden="true" /> {t.addIncome}
            </Link>
            <Link id="finance-trigger-new-expense" href={url(query, "new-expense")} scroll={false} className="button-link button-secondary">
              <ArrowUpRight size={17} aria-hidden="true" /> {t.addExpense}
            </Link>
          </>}
        </div>
      </header>
      <section className="finance-summary" aria-labelledby="finance-summary-heading">
        <div className="finance-summary-header">
          <h2 id="finance-summary-heading">{(treasury ? hasDateFilter : cardBounds) ? t.financePeriodTotals : t.financeCurrentBalance}{!treasury && ` · ${t.financeByMethod}`} · UZS</h2>
          {treasury && periodLabel && <p className="field-help">{periodLabel}</p>}
        </div>
        {treasury && <nav className="finance-periods" aria-label={t.financePeriod}>
          {financePeriods.map((period) => (
            <Link key={period} href={url({ ...query, page: 1, period, start: undefined, end: undefined })} scroll={false}
              aria-current={!byDate && query.period === period ? "true" : undefined}>
              {t[period]}
            </Link>
          ))}
        </nav>}
        {!treasury && <nav className="finance-periods" aria-label={t.financePeriod}>
          {financePeriods.map(period => <Link key={period}
            href={url({ ...query, balanceDate: undefined, balancePeriod: period === "all" ? undefined : period })} scroll={false}
            aria-current={!balanceDate && (balancePeriod ?? "all") === period ? "true" : undefined}>{t[period]}</Link>)}
        </nav>}
        {!treasury && <FinanceDateFilter key={url({ ...query, page: 1 })} locale={locale} query={query} today={today} />}
        {hasUnratedEntries && <p className="finance-rate-note field-help">{t.financeMissingRates}</p>}
        {treasury ? <div className="finance-cards">
          {summaries.map(({ key, icon: Icon }) => (
            <div key={key} className="finance-card" data-summary={key}>
              <div className="finance-card-heading"><Icon size={19} aria-hidden="true" /><h3>{t[key]}</h3></div>
              <p className="finance-total">{money(displaySummary(key, methods))}</p>
              <dl>
                {methods.map((method) => (
                  <div key={method}><dt>{t[method]}</dt><dd>{money(displaySummary(key, [method]))}</dd></div>
                ))}
              </dl>
            </div>
          ))}
          <div className="finance-card" data-summary="kassa">
            <div className="finance-card-heading"><WalletCards size={19} aria-hidden="true" /><h3>{t.financeKassa}</h3></div>
            <p className="finance-total">{currentBalance(methods)}</p>
            <p className="field-help">{t.financeCurrentBalance}</p>
          </div>
        </div> : <div className="finance-cards finance-method-cards">
          {([{ method: "cash", icon: Banknote }, { method: "transfer", icon: Landmark }] as const).map(({ method, icon: Icon }) => (
            <article key={method} className="finance-card" data-payment-balance={method}>
              <div className="finance-card-heading"><Icon size={19} aria-hidden="true" /><h3>{t[method]}</h3></div>
              <p className="finance-total">{cardBalance(method)}</p>
              <p className="field-help finance-method-caption">{balanceLabel}</p>
              <dl>
                <div><dt>{t.income}</dt><dd>{money(displaySummary("income", [method]))}</dd></div>
                <div><dt>{t.expense}</dt><dd>{money(displaySummary("expense", [method]))}</dd></div>
              </dl>
            </article>
          ))}
          <article className="finance-card finance-method-kassa" data-payment-balance="kassa">
            <div className="finance-card-heading"><WalletCards size={19} aria-hidden="true" /><h3>{t.financeKassa}</h3></div>
            <p className="finance-total">{kassaBalance(kassaMethods)}</p>
            <p className="field-help finance-method-caption">{snapshotDate ? `${t.financeBalanceAsOf} · ${dateFormat.format(new Date(snapshotDate))}` : t.financeCurrentBalance}</p>
            <dl>{kassaMethods.map(method => <div key={method}><dt>{t[method]}</dt><dd>{kassaBalance([method])}</dd></div>)}</dl>
          </article>
          <article className="finance-card finance-method-other" data-payment-balance="other">
            <div className="finance-card-heading"><h3>{t.other}</h3></div>
            <Link className="finance-total finance-other-link" href={`${url({ ...query, page: 1, method: "other" })}#finance-entries-heading`}>
              {money(financeSummary(historicalTotals ?? totals, "balance", ["other"], opening))}
              <span>{t.financeShowOther}<ChevronRight size={16} aria-hidden="true" /></span>
            </Link>
            <dl>
              <div><dt>{t.income}</dt><dd>{money(displaySummary("income", ["other"]))}</dd></div>
              <div><dt>{t.expense}</dt><dd>{money(displaySummary("expense", ["other"]))}</dd></div>
            </dl>
          </article>
        </div>}
      </section>
      <section aria-labelledby="finance-entries-heading">
        {!treasury && <FinanceSearch key={url({ ...query, q: undefined, page: 1 })} query={query} locale={locale} />}
        <FilterPanel label={t.filterEntries} activeLabel={(query.kind || query.method || query.start || query.end || query.sort !== "newest") ? t.filtersActive : undefined}>
          <FinanceFilters key={url({ ...query, page: 1, period: "all" })} query={query} locale={locale} transferOnly={transferOnly} path={path} />
        </FilterPanel>
        {query.start && query.end && query.start > query.end && <p className="form-error" role="alert">{t.invalidDateRange}</p>}
        <div className="finance-history-heading">
          <h2 id="finance-entries-heading" className="finance-section-title">{otherHistory ? t.financeOtherHistory : t.operationHistory}</h2>
          {otherHistory && <Link className="text-link" href={`${url({ ...query, page: 1, method: undefined })}#finance-entries-heading`}>{t.allMethods}</Link>}
        </div>
        {entries.length > 0 && <p className="field-help finance-rate-note">{treasury ? t.financeBalanceHelp : t.financeSeparateBalance}</p>}
        {entries.length ? (
          <div className="records-table-wrap" role="region" aria-label={t.entries} tabIndex={0}>
            <table className="records-table finance-table" role="table">
              <thead role="rowgroup"><tr role="row">
                {(["№", t.entryName, t.date, t.income, t.expense, `${t.balance} (UZS)`, t.counterparty, t.paymentMethod]).map((label) =>
                  <th key={label} scope="col" role="columnheader">{label}</th>)}
              </tr></thead>
              <tbody role="rowgroup">
                {entries.slice(0, pageSize).map((item, index) => (
                  <tr key={item._id} role="row">
                    <td role="cell" className="ledger-number"><span className="record-mobile-label" aria-hidden="true">№</span>{(query.page - 1) * pageSize + index + 1}</td>
                    <th scope="row" role="rowheader">
                      {!treasury && item.futurePaymentId ? <>
                        <Link href={paymentUrl(undefined, item.futurePaymentId)} className="worker-name-link">{item.name}</Link>
                        <small className="field-help finance-entry-rate">{t.futurePayments}</small>
                      </> : !treasury && item.creditorPayment ? <>
                        <Link href={creditorUrl(item.creditorPayment)} className="worker-name-link">{item.name}</Link>
                        <small className="field-help finance-entry-rate">{t.creditorPaymentRow}</small>
                      </> : !treasury && item.debtId ? <>
                        <Link href={debtUrl(undefined, item.debtId)} className="worker-name-link">{item.name}</Link>
                        <small className="field-help finance-entry-rate">{t.activityDebtPaid}</small>
                      </> : item.treasury && !transferOnly ? <>{item.name}<small className="field-help finance-entry-rate">{t.treasurer}</small></> : canEdit && (treasury ? item.editableByTreasurer : !item.payrollKey && !item.treasury) ? <Link id={`finance-trigger-${item._id}`} href={url(query, item._id)} scroll={false} className="worker-name-link">
                        <span className="worker-name">{item.name}</span><ChevronRight size={15} aria-hidden="true" />
                      </Link> : item.name}
                    </th>
                    <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.date}</span>{dateFormat.format(new Date(item.date))}</td>
                    {(["income", "expense"] as const).map(kind => (
                      <td key={kind} role="cell" className="finance-amount ledger-amount" data-kind={kind} data-empty={item.kind !== kind}>
                        {item.kind === kind && <>
                          <span className="record-mobile-label" aria-hidden="true">{t[kind]}</span>
                          <span>{money(BigInt(item.amount), item.currency)}</span>
                          {item.currency === "USD" && <small className="field-help finance-entry-rate">
                            {item.usdRate ? `1 USD = ${rateField(item.usdRate)} UZS` : t.financeRateMissing}
                          </small>}
                        </>}
                      </td>
                    ))}
                    <td role="cell" className="ledger-amount">
                      <span className="record-mobile-label" aria-hidden="true">{t.balance} (UZS)</span>
                      {money(item.balanceUzs === null ? null : BigInt(item.balanceUzs))}
                    </td>
                    <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.counterparty}</span>{item.counterparty ?? "—"}</td>
                    <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.paymentMethod}</span>{t[item.method]}{item.paymentComment && <small className="field-help finance-entry-rate">{item.paymentComment}</small>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="workers-empty"><span className="workers-empty-icon"><WalletCards aria-hidden="true" /></span><p>{t.emptyFinance}</p></div>}
        {(query.page > 1 || entries.length > pageSize) && (
          <nav className="records-pagination" aria-label={t.page}>
            {query.page > 1 && <Link className="button-link button-secondary" href={url({ ...query, page: query.page - 1 })}>{t.previous}</Link>}
            <span>{t.page} {query.page}</span>
            {entries.length > pageSize && <Link className="button-link button-secondary" href={url({ ...query, page: query.page + 1 })}>{t.next}</Link>}
          </nav>
        )}
      </section>
      {openingOpen && <RouteDialog title={t.financeOpeningBalance} closeLabel={t.close} closeUrl={closeUrl} queryParam="entry"
        triggerId="finance-trigger-opening" fallbackTriggerId="finance-trigger-opening">
        <OpeningBalanceForm locale={locale} amounts={opening} closeUrl={closeUrl} />
      </RouteDialog>}
      {importOpen && (
        <RouteDialog title={t.excelImport} closeLabel={t.close} closeUrl={closeUrl} queryParam="entry"
          triggerId="finance-trigger-import" fallbackTriggerId={addTriggerId}>
          <ExcelImport locale={locale} />
        </RouteDialog>
      )}
      {(adding || entry) && (
        <RouteDialog key={selection} title={entry ? t.editEntry : addTitle} closeLabel={t.close} closeUrl={closeUrl}
          queryParam="entry" triggerId={`finance-trigger-${selection}`} fallbackTriggerId={addTriggerId}>
          {entry && editTarget && deleteTarget ? (
            <>
              <ApprovalGate key={`edit-${entry.revision}`} status={editApproval} target={editTarget} locale={locale}>
                <EntryForm locale={locale} id={entry._id} entry={entry} transferOnly={transferOnly} closeUrl={closeUrl} query={query} today={today} />
              </ApprovalGate>
              <ApprovalGate key={`delete-${entry.revision}`} status={deleteApproval} target={deleteTarget} locale={locale}>
                <EntryDelete locale={locale} entry={entry} query={query} />
              </ApprovalGate>
            </>
          ) : <EntryForm locale={locale} id={randomUUID()} initialKind={initialKind} transferOnly={transferOnly} closeUrl={closeUrl} query={query} today={today} />}
        </RouteDialog>
      )}
    </section>
  );
}
