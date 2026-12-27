import { ExcelImport } from "@/app/ui/excel-import";
import { importSupply } from "./actions";
import { SupplyExcelFields } from "./excel-fields";
import { findRequest, listApprovedOpenRequests } from "@/lib/request-data";
import { ExcelLink, TableChoices } from "@/app/ui/table-controls";
import { tablePage, tableUrl } from "@/lib/table-query";
import { SupplyTotals } from "./totals";
import { randomUUID } from "node:crypto";
import { ChevronRight, ClipboardCheck, Plus, Search, Truck } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApprovalGate } from "../approvals/approval-gate";
import { RouteDialog } from "@/app/ui/route-dialog";
import { approvalStatus } from "@/lib/approval-data";
import { authCollections } from "@/lib/database";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { formatQuantity } from "@/lib/quantity";
import { availableWarehousemen, countPendingReceipts, findSupply, findSupplySeller, listSupplySellers, requireSupplyAccess, supplyExpenses, visibleSupply } from "@/lib/supply-data";
import { canViewSupplyMoney, supplyOrders, supplyPath, supplyQuery, supplyStatuses } from "@/lib/supply";
import { financeMoney } from "@/lib/finance";
import { supplyReportRow } from "@/lib/supply-report";
import { getSupplyStockUnits } from "@/lib/warehouse-data";
import { creditorUrl } from "@/lib/debts";
import { supplySettlements } from "@/lib/supply-settlements";
import { isWarehouseId, transportFields } from "@/lib/warehouse";
import { requestsPath } from "@/lib/warehouse-requests";
import { employmentToday } from "@/lib/workers";
import { SupplyDelete, SupplyForm, SupplySellerForm, SupplyVerify } from "./form";
import { InvoiceViewer } from "./invoice-viewer";

const pageSize = 25;

export async function generateMetadata() {
  return { title: messages[await getLocale()].supply };
}

export default async function SupplyPage({ searchParams }: PageProps<"/dashboard/supply">) {
  const actor = await requireSupplyAccess();
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const t = messages[locale];
  const canEdit = actor.role === "supplier";
  const director = actor.role === "director";
  const canBrowseSellers = canEdit || director;
  const canVerify = actor.role === "warehouseman";
  const selection = typeof params.operation === "string" ? params.operation : undefined;
  const showingTotals = selection === "totals";
  const wantsAdd = canEdit && selection === "new";
  const wantsManage = canEdit && selection?.startsWith("manage-");
  const selectedId = wantsManage ? selection?.slice(7) : selection;
  const page = tablePage(params.page);
  const context = supplyQuery(params);
  const { q, order, status, seller, start, end } = context;
  const view = canBrowseSellers && !seller ? "all" : undefined;
  const requestedPurchase = typeof params.request === "string" && isWarehouseId(params.request) ? params.request : undefined;
  const choosingSeller = canEdit && (wantsAdd || selection === "seller-new");
  const browseSellers = !selection && (params.view === "sellers" ||
    (director && params.view !== "all" && !q && !order && !status && !start && !end));
  if (canBrowseSellers && (canEdit && params.view === "sellers" && !selection || !seller && (choosingSeller || browseSellers))) {
    return <SupplySellerDirectory supplierId={canEdit ? actor._id : undefined} locale={locale} page={page}
      adding={canEdit && selection === "seller-new"} purchasing={wantsAdd} request={requestedPurchase} />;
  }
  const ownSeller = canEdit && seller ? await findSupplySeller(actor._id, seller) : undefined;
  const adding = wantsAdd && Boolean(ownSeller);
  const importing = Boolean(ownSeller) && selection === "import";
  const url = (page: number, selection?: string) => tableUrl(supplyPath, { ...context, view, page, operation: selection });
  const filter = visibleSupply(actor);
  const records = supplyExpenses();
  const [entries, selected, approvedRequests, pendingReceipts] = await Promise.all([
    findSupply(actor, context).skip((page - 1) * pageSize).limit(pageSize + 1).toArray(),
    selectedId && isWarehouseId(selectedId) ? records.findOne({ _id: selectedId, ...filter }) : null,
    canEdit && (!seller || ownSeller) ? listApprovedOpenRequests(5) : [],
    canVerify ? countPendingReceipts(actor._id) : 0,
  ]);
  if (seller && selected && seller.toLowerCase() !== selected.from.toLowerCase()) redirect(url(page));
  const closeUrl = url(page);
  const requestId = adding && typeof params.request === "string" ? params.request : undefined;
  const request = requestId && isWarehouseId(requestId) ? await findRequest(requestId, actor.role) : null;
  if (requestId && (!request || request.supplyId)) redirect(closeUrl);
  if (selection && !adding && !importing && !showingTotals && !selected) redirect(closeUrl);
  const ownsSelected = canEdit && selected?.supplierId === actor._id;
  if (wantsManage && !ownsSelected) redirect(selected ? url(page, selected._id) : closeUrl);
  const managing = wantsManage && ownsSelected;
  const editTarget = selected && managing ? { scope: "supply" as const, id: selected._id, revision: selected.revision, operation: "edit" as const } : null;
  const deleteTarget = editTarget && { ...editTarget, operation: "delete" as const };
  const [editApproval, deleteApproval, warehousemen] = await Promise.all([
    editTarget ? approvalStatus(actor._id, editTarget) : undefined,
    deleteTarget ? approvalStatus(actor._id, deleteTarget) : undefined,
    adding || importing || managing ? authCollections().accounts.find(availableWarehousemen(), {
      projection: { fullName: 1 },
    }).sort({ fullName: 1, _id: 1 }).toArray() : [],
  ]);
  const visible = entries.slice(0, pageSize);
  const stockUnits = canVerify ? await getSupplyStockUnits([...visible, ...(selected ? [selected] : [])]) : undefined;
  function verification(entry: (typeof entries)[number]) {
    return canVerify && !entry.verifiedAt ? <SupplyVerify id={entry._id} revision={entry.revision} page={page} query={context}
      locale={locale} unit={entry.unit} quantity={entry.quantity} stockUnit={stockUnits?.get(entry._id)}
      conversionFactor={entry.confirmationRequired && entry.conversionUnit === stockUnits?.get(entry._id) ? entry.factor : undefined} /> : undefined;
  }
  const recipients = warehousemen.flatMap(({ _id, fullName }) =>
    fullName ? [{ value: _id, label: fullName }] : []);
  const numberLocale = locale === "ru" ? "ru-RU" : "uz-Latn-UZ";
  const dateFormat = new Intl.DateTimeFormat(numberLocale, { dateStyle: "medium", timeZone: "UTC" });
  const showMoney = canViewSupplyMoney(actor.role);
  const money = financeMoney(numberLocale);
  const settlementIds = [...visible, ...(selected ? [selected] : [])].flatMap(entry => entry.debtId ? [entry.debtId] : []);
  const settlements = await supplySettlements(showMoney ? [...new Set(settlementIds)] : []);
  function describe(entry: (typeof entries)[number]) {
    const { amounts, measurements } = supplyReportRow(entry, showMoney);
    const quantities = measurements.flatMap(({ unit, quantity }) =>
      quantity === null ? [] : [`${formatQuantity(quantity, unit, numberLocale)} ${t[unit]}`]);
    const debt = entry.debtId ? settlements.get(entry.debtId) : undefined;
    const status = entry.verifiedAt ? "verified" : "unverified";
    return { amounts, measurements, quantities, debt, status, statusLabel: t[status], date: dateFormat.format(new Date(entry.date)) };
  }
  function details(entry: (typeof entries)[number], display: ReturnType<typeof describe>) {
    const { amounts, debt } = display;
    return [
      { label: t.date, value: display.date }, { label: t.status, value: display.statusLabel },
      { label: t.supplyFrom, value: entry.from }, { label: t.supplyRecipient, value: entry.recipientName },
      ...transportFields.map(key => ({ label: t[key], value: entry.transport?.[key] || "—" })),
      { label: t.requestNote, value: entry.note || "—" },
      ...(amounts ? [
        { label: `${t.supplyTotal} (UZS)`, value: money(amounts.uzs) },
        { label: `${t.supplyTotal} (USD)`, value: money(amounts.usd, "USD") },
        { label: t.paymentMethod, value: debt?.methods.map(method => t[method]).join(", ") || "—" },
        { label: `${t.legacyDebtPaid} (UZS)`, value: money(debt?.paid ?? null) },
        { label: `${t.legacyDebtBalance} (UZS)`, value: money(debt ? debt.amount - debt.paid : null) },
      ] : []),
      { label: t.supplyInvoice, value: entry.invoice ? t.invoiceAttached : t.supplyInvoiceUnavailable },
    ];
  }
  const selectedDisplay = selected && describe(selected);
  const labels = [t.purchaseProduct, t.supplyParties, t.quantity, ...(showMoney ? [t.supplyTotal] : []), t.status, t.supplyActions];

  return (
    <section aria-labelledby="supply-heading">
      <header className="dashboard-heading workers-heading">
        <div>{canBrowseSellers && (canEdit ? <a className="text-link" href={tableUrl(supplyPath, { view: "sellers" })}>{t.paymentSellers}</a> : <Link className="text-link" href={tableUrl(supplyPath, { view: "sellers" })}>{t.paymentSellers}</Link>)}<h1 id="supply-heading" tabIndex={-1}>{canBrowseSellers && seller ? seller : t.supply}</h1><p className="intro">{t.supplyDescription}</p></div>
        <div className="finance-toolbar"><Link id="supply-totals" href={url(page, "totals")} scroll={false}
          className="button-link button-secondary">{t.supplyReportTotals}</Link>
        <ExcelLink href={tableUrl(`${supplyPath}/excel`, context)} label={t.excelExport} />
        {ownSeller && <Link id="supply-import" href={url(page, "import")} scroll={false} className="button-link button-secondary">{t.excelImport}</Link>}
        {canEdit && (ownSeller || !seller) && <Link id="supply-new" href={url(page, "new")} scroll={false} className="button-link button-primary">
          <Plus size={17} aria-hidden="true" /> {t.supplyAdd}
        </Link>}
        </div>
      </header>
      {canVerify && <Link className="finance-card supply-receipt-counter" href={tableUrl(supplyPath, { status: "unverified" })}>
        <h2><Truck size={18} aria-hidden="true" /> {t.pendingSupplyReceipts}</h2>
        <p className="finance-total">{pendingReceipts}</p>
      </Link>}
      {approvedRequests.length > 0 && <section className="finance-card supply-request-queue" aria-labelledby="supply-requests-heading">
        <header>
          <h2 id="supply-requests-heading"><ClipboardCheck size={19} aria-hidden="true" />{t.approvedSupplyRequests}</h2>
          <Link className="text-link" href={requestsPath}>{t.requests}</Link>
        </header>
        <ul>
          {approvedRequests.map(item => <li key={item._id}>
            <div><strong>{item.product}</strong>
              <span className="field-help">{formatQuantity(item.quantity, item.unit, numberLocale)} {t[item.unit]}</span>
            </div>
            <Link id={`supply-procure-${item._id}`}
              href={tableUrl(supplyPath, { ...context, page, operation: "new", request: item._id })}
              scroll={false} className="button-link button-secondary">{t.procureRequest}</Link>
          </li>)}
        </ul>
      </section>}
      <form action={supplyPath} className="supply-search" role="search" aria-label={t.supplySearch} key={url(1)}>
        {seller && <input type="hidden" name="seller" value={seller} />}
        {view && <input type="hidden" name="view" value={view} />}
        {order && <input type="hidden" name="order" value={order} />}
        {status && <input type="hidden" name="status" value={status} />}
        <div className="worker-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" name="q" maxLength={120} defaultValue={q} aria-label={t.supplySearch} placeholder={t.supplySearch} />
        </div>
        {canBrowseSellers && <div className="supply-date-range">
          <label className="field">{t.dateFrom}<input type="date" name="start" defaultValue={start} /></label>
          <label className="field">{t.dateTo}<input type="date" name="end" defaultValue={end} /></label>
        </div>}
        <button type="submit" className="button-secondary">{t.applyFilters}</button>
        {(q || order || status || start || end) && <Link href={tableUrl(supplyPath, { seller, view })} className="button-link button-secondary">{t.clearFilters}</Link>}
      </form>
      {start && end && start > end && <p className="form-error" role="alert">{t.invalidDateRange}</p>}
      <div className="supply-filters">
        <TableChoices label={t.sort} options={supplyOrders.map((value) => ({
          label: t[value], href: tableUrl(supplyPath, { ...context, view, order: value }), active: (order ?? "newest") === value,
        }))} />
        <TableChoices label={t.status} options={[undefined, ...supplyStatuses].map((value) => ({
          label: value ? t[value] : t.allSuppliesStatus, href: tableUrl(supplyPath, { ...context, view, status: value }), active: status === value,
        }))} />
      </div>
      {entries.length ? (
        <div className="records-table-wrap" role="region" aria-label={t.supply} tabIndex={0}>
          <table className="records-table supply-table" role="table">
            <thead role="rowgroup"><tr role="row">{labels.map((label) => <th key={label} scope="col" role="columnheader" className={label === t.supplyTotal ? "supply-amount" : undefined}>{label}</th>)}</tr></thead>
            <tbody role="rowgroup">{visible.map(entry => {
              const display = describe(entry);
              const accountUrl = (actor.role === "accountant" || actor.role === "director") && display.debt
                ? creditorUrl(entry.from) : null;
              const needsConfirmation = canVerify && !entry.verifiedAt;
              return (
                <tr key={entry._id} role="row">
                  <th scope="row" role="rowheader" className="supply-item">
                    <Link id={`supply-${entry._id}`} href={url(page, entry._id)} scroll={false} className="worker-name-link" aria-describedby={`supply-meta-${entry._id}`}>
                      <span>{entry.product}</span><ChevronRight size={16} aria-hidden="true" />
                    </Link>
                    <div className="supply-meta" id={`supply-meta-${entry._id}`}><span>#{entry.number}</span><time dateTime={entry.date}>{display.date}</time></div>
                  </th>
                  <td role="cell" className="supply-parties">
                    <span className="record-mobile-label" aria-hidden="true">{t.supplyParties}</span>
                    <dl><div><dt>{t.supplyFrom}</dt><dd>{entry.from}</dd></div>
                      <div><dt>{t.supplyRecipient}</dt><dd>{entry.recipientName}</dd></div></dl>
                  </td>
                  <td role="cell" className="supply-quantity">
                    <span className="record-mobile-label" aria-hidden="true">{t.quantity}</span>
                    <div>{display.quantities.map(value => <span key={value}>{value}</span>)}</div>
                  </td>
                  {display.amounts && <td role="cell" className="supply-amount">
                    <span className="record-mobile-label" aria-hidden="true">{t.supplyTotal}</span>
                    <strong>{money(display.amounts.uzs)}</strong>
                    {display.amounts.usd !== null && <small>{money(display.amounts.usd, "USD")}</small>}
                  </td>}
                  <td role="cell" className="supply-status">
                    <span className="record-mobile-label" aria-hidden="true">{t.status}</span>
                    <span className="worker-status" data-status={display.status}>{display.statusLabel}</span>
                  </td>
                  <td role="cell" className="supply-row-actions">
                    <div>
                      {entry.invoice && (showMoney
                        ? <InvoiceViewer key={entry.revision} id={entry._id} revision={entry.revision} number={entry.number} locale={locale} />
                        : <span className="field-help">{t.supplyInvoice} · {t.invoiceAttached}</span>)}
                      {accountUrl && <Link className="button-link button-secondary supply-pay" href={accountUrl}>{t.creditorBalance}</Link>}
                      {needsConfirmation && <Link href={url(page, entry._id)} scroll={false} className="button-link button-primary">
                        {t.verifySupply}
                      </Link>}
                      {!entry.invoice && !needsConfirmation && !accountUrl &&
                        <span className="field-help">—</span>}
                    </div>
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      ) : <div className="workers-empty"><span className="workers-empty-icon"><Truck aria-hidden="true" /></span><p>{q || status ? t.supplyNoMatches : t.emptySupply}</p></div>}
      {(page > 1 || entries.length > pageSize) && <nav className="records-pagination" aria-label={t.page}>
        {page > 1 && <Link href={url(page - 1)} className="button-link button-secondary">{t.previous}</Link>}
        <span>{t.page} {page}</span>
        {entries.length > pageSize && <Link href={url(page + 1)} className="button-link button-secondary">{t.next}</Link>}
      </nav>}
      {(selected || adding || importing || showingTotals) && (
        <RouteDialog key={selection} title={showingTotals ? t.supplyReportTotals : importing ? t.excelImport : selected ? (managing ? t.supplyEdit : selected.product) : t.supplyAdd} closeLabel={t.close} closeUrl={closeUrl}
          queryParam="operation" triggerId={showingTotals ? "supply-totals" : request ? `supply-procure-${request._id}` : `supply-${selected?._id ?? (importing ? "import" : "new")}`} fallbackTriggerId="supply-heading">
          {showingTotals && <SupplyTotals entries={findSupply(actor, context)} locale={locale} showMoney={showMoney} />}
          {importing && <ExcelImport locale={locale} template={`${supplyPath}/excel?template=1`} help="excelSupplyHelp" submit={importSupply}>
            {seller && <input type="hidden" name="seller" value={seller} />}
            <SupplyExcelFields locale={locale} recipients={recipients} />
          </ExcelImport>}
          {selected && editTarget && deleteTarget ? <>
            <ApprovalGate key={`edit-${selected.revision}`} status={editApproval} target={editTarget} locale={locale}>
              <SupplyForm id={selected._id} entry={{
                _id: selected._id, number: selected.number, date: selected.date, product: selected.product,
                quantity: selected.quantity, unit: selected.unit, price: selected.price, currency: selected.currency, usdRate: selected.usdRate, from: selected.from,
                recipientId: selected.recipientId, recipientName: selected.recipientName, revision: selected.revision,
                hasInvoice: Boolean(selected.invoice), requestId: selected.requestId, totalAmount: selected.totalAmount,
                transport: selected.transport, conversionUnit: selected.conversionUnit, factor: selected.factor, note: selected.note,
              }} locale={locale} today={employmentToday()} page={page} query={context} closeUrl={closeUrl}
                lockedRecipient={Boolean(selected.verifiedAt)} recipients={recipients} />
            </ApprovalGate>
            <ApprovalGate key={`delete-${selected.revision}`} status={deleteApproval} target={deleteTarget} locale={locale}>
              <SupplyDelete id={selected._id} revision={selected.revision} page={page} query={context} locale={locale} />
            </ApprovalGate>
          </> : selected && selectedDisplay ? <>
            <p className="supply-detail-number">#{selected.number}</p>
            <dl className="supply-detail-list">
              {details(selected, selectedDisplay).map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
            <div className="supply-measurements">
              <table aria-label={t.quantity}>
                <thead><tr>
                  <th scope="col">{t.unit}</th>
                  <th scope="col">{t.quantity}</th>
                  {showMoney && (["USD", "UZS"] as const).map(currency =>
                    <th scope="col" key={currency}>{t.supplyUnitPrice} ({currency})</th>)}
                </tr></thead>
                <tbody>{selectedDisplay.measurements.map(({ unit, quantity, usd, uzs }) => <tr key={unit}>
                  <th scope="row">{t[unit]}</th>
                  <td>{quantity === null ? "—" : formatQuantity(quantity, unit, numberLocale)}</td>
                  {showMoney && <><td>{money(usd, "USD")}</td><td>{money(uzs)}</td></>}
                </tr>)}</tbody>
              </table>
            </div>
            {showMoney && selected.invoice && <div className="account-actions">
              <InvoiceViewer id={selected._id} revision={selected.revision} number={selected.number} locale={locale} />
            </div>}
            {verification(selected)}
            {ownsSelected && <div className="account-actions">
              <Link href={url(page, `manage-${selected._id}`)} replace scroll={false} className="button-link button-secondary">{t.supplyManage}</Link>
            </div>}
          </> : adding && <SupplyForm id={randomUUID()} request={request ?? undefined} locale={locale} today={employmentToday()} page={page} query={context} closeUrl={closeUrl} recipients={recipients} />}
        </RouteDialog>
      )}
    </section>
  );
}

async function SupplySellerDirectory({ supplierId, locale, page, adding, purchasing, request }: {
  supplierId?: string; locale: Awaited<ReturnType<typeof getLocale>>; page: number; adding: boolean; purchasing: boolean; request?: string;
}) {
  const t = messages[locale];
  const [sellers, requests] = await Promise.all([
    listSupplySellers(purchasing || adding ? supplierId : undefined).skip((page - 1) * pageSize).limit(pageSize + 1).toArray(),
    !supplierId || request ? [] : listApprovedOpenRequests(5),
  ]);
  const directory = (page: number, operation?: string) => tableUrl(supplyPath, { page, view: "sellers", operation: operation ?? (purchasing || request ? "new" : undefined), request });
  return <section aria-labelledby="supply-heading">
    <header className="dashboard-heading workers-heading">
      <div><h1 id="supply-heading" tabIndex={-1}>{t.supply}</h1><p className="intro">{request ? t.supplyChooseSeller : t.paymentSellers}</p></div>
      <div className="finance-toolbar">
        <Link href={tableUrl(supplyPath, { view: "all" })} className="button-link button-secondary">{t.supplyAllRecords}</Link>
        {supplierId && <Link href={directory(page, "seller-new")} id="supply-seller-new" scroll={false} className="button-link button-primary">
          <Plus size={17} aria-hidden="true" />{t.paymentSellerAdd}
        </Link>}
      </div>
    </header>
    {requests.length > 0 && <section className="finance-card supply-request-queue" aria-labelledby="supply-requests-heading">
      <header><h2 id="supply-requests-heading"><ClipboardCheck size={19} aria-hidden="true" />{t.approvedSupplyRequests}</h2>
        <Link className="text-link" href={requestsPath}>{t.requests}</Link></header>
      <ul>{requests.map(item => <li key={item._id}>
        <strong>{item.product}</strong>
        <Link href={tableUrl(supplyPath, { operation: "new", request: item._id })} className="button-link button-secondary">{t.procureRequest}</Link>
      </li>)}</ul>
    </section>}
    {sellers.length ? <div className="records-table-wrap" role="region" aria-label={t.paymentSellers} tabIndex={0}>
      <table className="records-table">
        <thead><tr><th scope="col">{t.paymentSeller}</th><th scope="col">{t.supplyReportRows}</th></tr></thead>
        <tbody>{sellers.slice(0, pageSize).map(({ _id: seller, count }) => <tr key={seller}>
          <th scope="row"><Link className="worker-name-link" href={tableUrl(supplyPath, { seller, ...(purchasing || request ? { operation: "new", request } : {}) })}>{seller}</Link></th>
          <td><span className="record-mobile-label">{t.supplyReportRows}</span>{count}</td>
        </tr>)}</tbody>
      </table>
    </div> : <div className="workers-empty"><p>{t.paymentSellerEmpty}</p></div>}
    {(page > 1 || sellers.length > pageSize) && <nav className="records-pagination" aria-label={t.page}>
      {page > 1 && <Link href={directory(page - 1)} className="button-link button-secondary">{t.previous}</Link>}
      <span>{t.page} {page}</span>
      {sellers.length > pageSize && <Link href={directory(page + 1)} className="button-link button-secondary">{t.next}</Link>}
    </nav>}
    {adding && <RouteDialog title={t.paymentSellerAdd} closeLabel={t.close} closeUrl={directory(page)}
      queryParam="operation" triggerId="supply-seller-new" fallbackTriggerId="supply-heading">
      <SupplySellerForm locale={locale} request={request} />
    </RouteDialog>}
  </section>;
}
