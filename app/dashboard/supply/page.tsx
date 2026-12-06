import { findRequest } from "@/lib/request-data";
import { ExcelLink, TableChoices } from "@/app/ui/table-controls";
import { tableOrder, tableUrl } from "@/lib/table-query";
import { randomUUID } from "node:crypto";
import { ChevronRight, Plus, Truck } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApprovalGate } from "../approvals/approval-gate";
import { RouteDialog } from "@/app/ui/route-dialog";
import { approvalStatus } from "@/lib/approval-data";
import { authCollections } from "@/lib/database";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { formatQuantity } from "@/lib/quantity";
import { availableWarehousemen, findSupply, requireSupplyAccess, supplyExpenses, visibleSupply } from "@/lib/supply-data";
import { supplyAmount, supplyMeasurements, supplyMoney, supplyOrders, supplyPath, supplyStatuses } from "@/lib/supply";
import { getStockUnits } from "@/lib/warehouse-data";
import { debtUrl } from "@/lib/debts";
import { supplySettlements } from "@/lib/supply-settlements";
import { isWarehouseId, productName, transportFields } from "@/lib/warehouse";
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
  const selection = canEdit && typeof params.operation === "string" ? params.operation : undefined;
  const page = typeof params.page === "string" && /^\d{1,5}$/.test(params.page) ? Math.max(1, Number(params.page)) : 1;
  const order = tableOrder(supplyOrders, params.order);
  const status = tableOrder(supplyStatuses, params.status);
  const context = { order, status };
  const url = (page: number, selection?: string) => tableUrl(supplyPath, { ...context, page, operation: selection });
  const filter = visibleSupply(actor);
  const records = supplyExpenses();
  const [entries, selected] = await Promise.all([
    findSupply(actor, order, status).skip((page - 1) * pageSize).limit(pageSize + 1).toArray(),
    selection && isWarehouseId(selection) ? records.findOne({ _id: selection, ...filter }) : null,
  ]);
  const closeUrl = url(page);
  const requestId = selection === "new" && typeof params.request === "string" ? params.request : undefined;
  const request = requestId && isWarehouseId(requestId) ? await findRequest(requestId, actor.role) : null;
  if (requestId && (!request || request.supplyId)) redirect(closeUrl);
  if (selection && selection !== "new" && !selected) redirect(closeUrl);
  const editTarget = selected ? { scope: "supply" as const, id: selected._id, revision: selected.revision, operation: "edit" as const } : null;
  const deleteTarget = editTarget && { ...editTarget, operation: "delete" as const };
  const [editApproval, deleteApproval, warehousemen] = await Promise.all([
    editTarget ? approvalStatus(actor._id, editTarget) : undefined,
    deleteTarget ? approvalStatus(actor._id, deleteTarget) : undefined,
    selection === "new" || selected ? authCollections().accounts.find(availableWarehousemen(), {
      projection: { fullName: 1 },
    }).sort({ fullName: 1, _id: 1 }).toArray() : [],
  ]);
  const stockUnits = canVerify ? await getStockUnits(entries.slice(0, pageSize).flatMap((entry) => {
    const name = productName(entry.product);
    return !entry.verifiedAt && name ? [name.nameKey] : [];
  })) : undefined;
  const recipients = warehousemen.flatMap(({ _id, fullName }) =>
    fullName ? [{ value: _id, label: fullName }] : []);
  const numberLocale = locale === "ru" ? "ru-RU" : "uz-Latn-UZ";
  const dateFormat = new Intl.DateTimeFormat(numberLocale, { dateStyle: "medium", timeZone: "UTC" });
  const canSeeDebt = actor.role !== "warehouseman";
  const settlements = await supplySettlements(canSeeDebt ? entries.slice(0, pageSize).flatMap(entry => entry.debtId ? [entry.debtId] : []) : []);
  const labels = [t.supplyNumber, t.date, t.purchaseProduct, ...transportFields.map(key => t[key]),
    t.quantity, t.supplyTotal, t.supplyFrom, t.supplyRecipient, t.requestNote, t.supplyInvoice, t.status,
    ...(canSeeDebt ? [t.paymentMethod, t.debtPaid, t.balance] : [])];

  return (
    <section aria-labelledby="supply-heading">
      <header className="dashboard-heading workers-heading">
        <div><h1 id="supply-heading">{t.supply}</h1><p className="intro">{t.supplyDescription}</p></div>
        <div className="finance-toolbar"><ExcelLink href={tableUrl(`${supplyPath}/excel`, context)} label={t.excelExport} />
        {canEdit && <Link id="supply-new" href={url(page, "new")} scroll={false} className="button-link button-primary">
          <Plus size={17} aria-hidden="true" /> {t.supplyAdd}
        </Link>}
        </div>
      </header>
      <TableChoices label={t.sort} options={supplyOrders.map((value) => ({
        label: t[value], href: tableUrl(supplyPath, { ...context, order: value }), active: (order ?? "newest") === value,
      }))} />
      <TableChoices label={t.status} options={[undefined, ...supplyStatuses].map((value) => ({
        label: value ? t[value] : t.allSuppliesStatus, href: tableUrl(supplyPath, { ...context, status: value }), active: status === value,
      }))} />
      {entries.length ? (
        <div className="records-table-wrap" role="region" aria-label={t.supply} tabIndex={0}>
          <table className="records-table supply-table" role="table">
            <thead role="rowgroup"><tr role="row">{labels.map((label) => <th key={label} scope="col" role="columnheader">{label}</th>)}</tr></thead>
            <tbody role="rowgroup">{entries.slice(0, pageSize).map((entry) => {
              const status = entry.verifiedAt ? "verified" : "unverified";
              const values = [
                dateFormat.format(new Date(entry.date)), entry.product, ...transportFields.map(key => entry.transport?.[key] ?? "—"),
                Object.entries(supplyMeasurements(entry)).map(([unit, quantity]) =>
                  `${formatQuantity(quantity, unit as typeof entry.unit, numberLocale)} ${t[unit as typeof entry.unit]}`).join(" / "),
                supplyMoney(supplyAmount(entry), numberLocale, entry.currency),
                entry.from, entry.recipientName, entry.note ?? "—",
              ];
              const debt = entry.debtId ? settlements.get(entry.debtId) : undefined;
              const remaining = debt ? debt.amount - debt.paid : BigInt(0);
              const verification = canVerify && !entry.verifiedAt
                ? <SupplyVerify id={entry._id} revision={entry.revision} page={page} locale={locale} unit={entry.unit}
                    quantity={entry.quantity} stockUnit={stockUnits?.get(productName(entry.product)?.nameKey ?? "")} />
                : undefined;
              return (
                <tr key={entry._id} role="row">
                  <th scope="row" role="rowheader">{canEdit ? (
                    <Link id={`supply-${entry._id}`} href={url(page, entry._id)} scroll={false} className="worker-name-link">
                      <span className="worker-name">#{entry.number}</span><ChevronRight size={15} aria-hidden="true" />
                    </Link>
                  ) : `#${entry.number}`}</th>
                  {values.map((value, index) => <td key={index} role="cell">
                    <span className="record-mobile-label" aria-hidden="true">{labels[index + 1]}</span>{value}
                  </td>)}
                  <td role="cell">
                    <span className="record-mobile-label" aria-hidden="true">{t.supplyInvoice}</span>
                    {entry.invoice ? <InvoiceViewer key={entry.revision} id={entry._id} revision={entry.revision} number={entry.number} locale={locale}
                      details={values.map((value, index) => ({ label: labels[index + 1], value }))} verification={verification} />
                      : <span className="field-help">—</span>}
                  </td>
                  <td role="cell">
                    <span className="record-mobile-label" aria-hidden="true">{t.status}</span>
                    <span className="worker-status" data-status={status}>{entry.debtId ? t.supplyPosted : t[status]}</span>
                    {!entry.invoice && verification}
                  </td>
                  {canSeeDebt && <>
                    <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.paymentMethod}</span>
                      {debt?.methods.map(method => t[method]).join(", ") || "—"}</td>
                    <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.debtPaid}</span>{debt ? supplyMoney(debt.paid, numberLocale) : "—"}</td>
                    <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.balance}</span>{debt ? supplyMoney(remaining, numberLocale) : "—"}
                      {actor.role === "accountant" && entry.debtId && remaining > BigInt(0) &&
                        <Link className="finance-entry-rate text-link" href={debtUrl(undefined, `pay-${entry.debtId}`)}>{t.payDebt}</Link>}
                    </td>
                  </>}
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      ) : <div className="workers-empty"><span className="workers-empty-icon"><Truck aria-hidden="true" /></span><p>{t.emptySupply}</p></div>}
      {(page > 1 || entries.length > pageSize) && <nav className="records-pagination" aria-label={t.page}>
        {page > 1 && <Link href={url(page - 1)} className="button-link button-secondary">{t.previous}</Link>}
        <span>{t.page} {page}</span>
        {entries.length > pageSize && <Link href={url(page + 1)} className="button-link button-secondary">{t.next}</Link>}
      </nav>}
      {selection && (
        <RouteDialog key={selection} title={selected ? t.supplyEdit : t.supplyAdd} closeLabel={t.close} closeUrl={closeUrl}
          queryParam="operation" triggerId={`supply-${selection}`} fallbackTriggerId="supply-new">
          {selected && editTarget && deleteTarget ? <>
            <ApprovalGate key={`edit-${selected.revision}`} status={editApproval} target={editTarget} locale={locale}>
              <SupplyForm id={selected._id} entry={{
                _id: selected._id, number: selected.number, date: selected.date, product: selected.product,
                quantity: selected.quantity, unit: selected.unit, price: selected.price, currency: selected.currency, usdRate: selected.usdRate, from: selected.from,
                recipientId: selected.recipientId, recipientName: selected.recipientName, revision: selected.revision,
                hasInvoice: Boolean(selected.invoice), requestId: selected.requestId, totalAmount: selected.totalAmount,
                transport: selected.transport, conversionUnit: selected.conversionUnit, factor: selected.factor, note: selected.note,
              }} locale={locale} today={employmentToday()} page={page} recipients={recipients} />
            </ApprovalGate>
            <ApprovalGate key={`delete-${selected.revision}`} status={deleteApproval} target={deleteTarget} locale={locale}>
              <SupplyDelete id={selected._id} revision={selected.revision} page={page} locale={locale} />
            </ApprovalGate>
          </> : <SupplyForm id={randomUUID()} request={request ?? undefined} locale={locale} today={employmentToday()} page={page} recipients={recipients} />}
        </RouteDialog>
      )}
    </section>
  );
}
