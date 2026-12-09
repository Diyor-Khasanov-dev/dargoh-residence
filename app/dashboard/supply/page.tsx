import { ExcelImport } from "@/app/ui/excel-import";
import { importSupply } from "./actions";
import { SupplyExcelFields } from "./excel-fields";
import { findRequest, listApprovedOpenRequests } from "@/lib/request-data";
import { ExcelLink, TableChoices } from "@/app/ui/table-controls";
import { tablePage, tableUrl } from "@/lib/table-query";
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
import { formatQuantity, units } from "@/lib/quantity";
import { availableWarehousemen, findSupply, requireSupplyAccess, supplyExpenses, visibleSupply } from "@/lib/supply-data";
import { supplyAmount, supplyMeasurements, supplyMoney, supplyOrders, supplyPath, supplyQuery, supplyStatuses } from "@/lib/supply";
import { getSupplyStockUnits } from "@/lib/warehouse-data";
import { creditorUrl } from "@/lib/debts";
import { supplySettlements } from "@/lib/supply-settlements";
import { isWarehouseId, transportFields } from "@/lib/warehouse";
import { requestsPath } from "@/lib/warehouse-requests";
import { employmentToday } from "@/lib/workers";
import { SupplyDelete, SupplyForm, SupplyVerify } from "./form";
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
  const canVerify = actor.role === "warehouseman";
  const selection = typeof params.operation === "string" ? params.operation : undefined;
  const adding = canEdit && selection === "new";
  const importing = canEdit && selection === "import";
  const managing = canEdit && selection?.startsWith("manage-");
  const selectedId = managing ? selection?.slice(7) : selection;
  const page = tablePage(params.page);
  const context = supplyQuery(params);
  const { q, order, status } = context;
  const url = (page: number, selection?: string) => tableUrl(supplyPath, { ...context, page, operation: selection });
  const filter = visibleSupply(actor);
  const records = supplyExpenses();
  const [entries, selected, approvedRequests] = await Promise.all([
    findSupply(actor, context).skip((page - 1) * pageSize).limit(pageSize + 1).toArray(),
    selectedId && isWarehouseId(selectedId) ? records.findOne({ _id: selectedId, ...filter }) : null,
    canEdit ? listApprovedOpenRequests(5) : [],
  ]);
  const closeUrl = url(page);
  const requestId = adding && typeof params.request === "string" ? params.request : undefined;
  const request = requestId && isWarehouseId(requestId) ? await findRequest(requestId, actor.role) : null;
  if (requestId && (!request || request.supplyId)) redirect(closeUrl);
  if (selection && !adding && !importing && !selected) redirect(closeUrl);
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
  const canSeeDebt = actor.role !== "warehouseman";
  const settlementIds = [...visible, ...(selected ? [selected] : [])].flatMap(entry => entry.debtId ? [entry.debtId] : []);
  const settlements = await supplySettlements(canSeeDebt ? [...new Set(settlementIds)] : []);
  function describe(entry: (typeof entries)[number]) {
    const measurements = supplyMeasurements(entry);
    const quantities = units.flatMap(unit => {
      const quantity = measurements[unit];
      return quantity === undefined ? [] : [`${formatQuantity(quantity, unit, numberLocale)} ${t[unit]}`];
    });
    const debt = entry.debtId ? settlements.get(entry.debtId) : undefined;
    const status = entry.verifiedAt ? "verified" : "unverified";
    return {
      quantities, debt, status, statusLabel: t[status],
      date: dateFormat.format(new Date(entry.date)),
      total: supplyMoney(supplyAmount(entry), numberLocale, entry.currency),
      paid: debt ? supplyMoney(debt.paid, numberLocale) : "—",
      balance: debt ? supplyMoney(debt.amount - debt.paid, numberLocale) : "—",
      methods: debt?.methods.map(method => t[method]).join(", ") || "—",
    };
  }
  function details(entry: (typeof entries)[number], display: ReturnType<typeof describe>) {
    return [
      { label: t.date, value: display.date }, { label: t.status, value: display.statusLabel },
      { label: t.quantity, value: display.quantities.join(" / ") }, { label: t.supplyTotal, value: display.total },
      { label: t.supplyFrom, value: entry.from }, { label: t.supplyRecipient, value: entry.recipientName },
      ...transportFields.flatMap(key => {
        const value = entry.transport?.[key];
        return value ? [{ label: t[key], value }] : [];
      }),
      ...(entry.note ? [{ label: t.requestNote, value: entry.note }] : []),
      ...(display.debt ? [{ label: t.paymentMethod, value: display.methods }, { label: t.legacyDebtPaid, value: display.paid }, { label: t.legacyDebtBalance, value: display.balance }] : []),
    ];
  }
  const selectedDisplay = selected && describe(selected);
  const labels = [t.purchaseProduct, t.supplyParties, t.quantity, t.supplyTotal, t.status, t.supplyActions];

  return (
    <section aria-labelledby="supply-heading">
      <header className="dashboard-heading workers-heading">
        <div><h1 id="supply-heading" tabIndex={-1}>{t.supply}</h1><p className="intro">{t.supplyDescription}</p></div>
        <div className="finance-toolbar"><ExcelLink href={tableUrl(`${supplyPath}/excel`, context)} label={t.excelExport} />
        {canEdit && <Link id="supply-import" href={url(page, "import")} scroll={false} className="button-link button-secondary">{t.excelImport}</Link>}
        {canEdit && <Link id="supply-new" href={url(page, "new")} scroll={false} className="button-link button-primary">
          <Plus size={17} aria-hidden="true" /> {t.supplyAdd}
        </Link>}
        </div>
      </header>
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
      <form action={supplyPath} className="supply-search" role="search" aria-label={t.supplySearch} key={q ?? ""}>
        {order && <input type="hidden" name="order" value={order} />}
        {status && <input type="hidden" name="status" value={status} />}
        <div className="worker-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" name="q" maxLength={120} defaultValue={q} aria-label={t.supplySearch} placeholder={t.supplySearch} />
        </div>
        <button type="submit" className="button-secondary">{t.applyFilters}</button>
        {(q || order || status) && <Link href={supplyPath} className="button-link button-secondary">{t.clearFilters}</Link>}
      </form>
      <div className="supply-filters">
        <TableChoices label={t.sort} options={supplyOrders.map((value) => ({
          label: t[value], href: tableUrl(supplyPath, { ...context, order: value }), active: (order ?? "newest") === value,
        }))} />
        <TableChoices label={t.status} options={[undefined, ...supplyStatuses].map((value) => ({
          label: value ? t[value] : t.allSuppliesStatus, href: tableUrl(supplyPath, { ...context, status: value }), active: status === value,
        }))} />
      </div>
      {entries.length ? (
        <div className="records-table-wrap" role="region" aria-label={t.supply} tabIndex={0}>
          <table className="records-table supply-table" role="table">
            <thead role="rowgroup"><tr role="row">{labels.map((label) => <th key={label} scope="col" role="columnheader">{label}</th>)}</tr></thead>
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
                  <td role="cell" className="supply-amount">
                    <span className="record-mobile-label" aria-hidden="true">{t.supplyTotal}</span>
                    <strong>{display.total}</strong>
                  </td>
                  <td role="cell" className="supply-status">
                    <span className="record-mobile-label" aria-hidden="true">{t.status}</span>
                    <span className="worker-status" data-status={display.status}>{display.statusLabel}</span>
                  </td>
                  <td role="cell" className="supply-row-actions">
                    <div>
                      {entry.invoice && <InvoiceViewer key={entry.revision} id={entry._id} revision={entry.revision} number={entry.number} locale={locale}
                        details={details(entry, display)} verification={verification(entry)} />}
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
      {(selected || adding || importing) && (
        <RouteDialog key={selection} title={importing ? t.excelImport : selected ? (managing ? t.supplyEdit : selected.product) : t.supplyAdd} closeLabel={t.close} closeUrl={closeUrl}
          queryParam="operation" triggerId={request ? `supply-procure-${request._id}` : `supply-${selected?._id ?? (importing ? "import" : "new")}`} fallbackTriggerId="supply-heading">
          {importing && <ExcelImport locale={locale} template={`${supplyPath}/excel?template=1`} help="excelSupplyHelp" submit={importSupply}>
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
            {verification(selected)}
            {canEdit && <div className="account-actions">
              <Link href={url(page, `manage-${selected._id}`)} replace scroll={false} className="button-link button-secondary">{t.supplyManage}</Link>
            </div>}
          </> : adding && <SupplyForm id={randomUUID()} request={request ?? undefined} locale={locale} today={employmentToday()} page={page} query={context} closeUrl={closeUrl} recipients={recipients} />}
        </RouteDialog>
      )}
    </section>
  );
}
