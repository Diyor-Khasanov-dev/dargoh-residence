import { ExcelLink, TableChoices } from "@/app/ui/table-controls";
import { tableOrder, tableUrl } from "@/lib/table-query";
import { randomUUID } from "node:crypto";
import { ClipboardList, Plus } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { RouteDialog } from "@/app/ui/route-dialog";
import { approvalStatus } from "@/lib/approval-data";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { formatQuantity } from "@/lib/quantity";
import { findRequest, findRequests } from "@/lib/request-data";
import { getSession } from "@/lib/session";
import { isWarehouseId } from "@/lib/warehouse";
import { requestOrders, requestsPath, requestStatusLabels } from "@/lib/warehouse-requests";
import { ApprovalGate } from "../approvals/approval-gate";
import { supplyPath } from "@/lib/supply";
import { RequestDecision, RequestDelete, RequestForm } from "./forms";

const size = 25;

export async function generateMetadata() {
  return { title: messages[await getLocale()].requests };
}

export default async function RequestsPage({ searchParams }: PageProps<"/dashboard/requests">) {
  const [actor, locale, params] = await Promise.all([getSession(), getLocale(), searchParams]);
  if (!actor) redirect("/");
  if (actor.role === "treasurer") notFound();
  const t = messages[locale];
  const canEdit = actor.role === "warehouseman";
  const page = typeof params.page === "string" && /^\d{1,5}$/.test(params.page) ? Math.max(1, Number(params.page)) : 1;
  const selection = typeof params.request === "string" ? params.request : null;
  const adding = canEdit && selection === "new";
  const order = tableOrder(requestOrders, params.order);
  const url = (page: number, selection?: string) => tableUrl(requestsPath, { order, page, request: selection });
  const closeUrl = url(page);
  const [entries, selected] = await Promise.all([
    findRequests(actor.role, order).skip((page - 1) * size).limit(size + 1).toArray(),
    selection && isWarehouseId(selection) ? findRequest(selection, actor.role) : null,
  ]);
  if (selection && !adding && !selected) redirect(closeUrl);
  const editTarget = canEdit && selected && !selected.supplyId ? { scope: "request" as const, id: selected._id, revision: selected.revision, operation: "edit" as const } : null;
  const deleteTarget = editTarget && { ...editTarget, operation: "delete" as const };
  const [editApproval, deleteApproval] = await Promise.all([
    editTarget ? approvalStatus(actor._id, editTarget) : undefined,
    deleteTarget ? approvalStatus(actor._id, deleteTarget) : undefined,
  ]);
  const numberLocale = locale === "ru" ? "ru-RU" : "uz-Latn-UZ";
  const date = new Intl.DateTimeFormat(numberLocale, { dateStyle: "medium", timeZone: "Asia/Tashkent" });
  const labels = [t.productName, t.quantity, t.status, t.date];
  const statusLabel = (entry: { status?: keyof typeof requestStatusLabels; supplyId?: string }) =>
    t[entry.supplyId ? "requestSubmitted" : requestStatusLabels[entry.status ?? "pending"]];
  const amount = ({ quantity, unit }: Pick<NonNullable<typeof selected>, "quantity" | "unit">) =>
    `${formatQuantity(quantity, unit, numberLocale)} ${t[unit]}`;

  return (
    <section aria-labelledby="requests-heading">
      <header className="dashboard-heading workers-heading">
        <div><h1 id="requests-heading" tabIndex={-1}>{t.requests}</h1><p className="intro">{t.requestsDescription}</p></div>
        <div className="finance-toolbar"><ExcelLink href={tableUrl(`${requestsPath}/excel`, { order })} label={t.excelExport} />
        {canEdit && <Link id="request-new" href={url(page, "new")} scroll={false} className="button-link button-primary">
          <Plus size={17} aria-hidden="true" />{t.addRequest}
        </Link>}
        </div>
      </header>
      <TableChoices label={t.sort} options={requestOrders.map((value) => ({
        label: t[value], href: tableUrl(requestsPath, { order: value }), active: (order ?? "newest") === value,
      }))} />
      {entries.length ? <div className="records-table-wrap" role="region" aria-label={t.requests} tabIndex={0}>
        <table className="records-table" role="table">
          <thead role="rowgroup"><tr role="row">{labels.map((label) => <th key={label} scope="col" role="columnheader">{label}</th>)}</tr></thead>
          <tbody role="rowgroup">{entries.slice(0, size).map((entry) => (
            <tr key={entry._id} role="row">
              <th scope="row" role="rowheader"><Link id={`request-${entry._id}`}
                className="worker-name-link" href={url(page, entry._id)} scroll={false}>{entry.product}</Link></th>
              <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.quantity}</span>{amount(entry)}</td>
              <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.status}</span>
                <span className="worker-status" data-status={entry.supplyId || entry.status === "approved" ? "active" : entry.status === "cancelled" ? "blocked" : "scheduled"}>{statusLabel(entry)}</span>
              </td>
              <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.date}</span>{date.format(entry.createdAt)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div> : <div className="workers-empty"><ClipboardList aria-hidden="true" /><p>{t.noWarehouseRequests}</p></div>}
      {(page > 1 || entries.length > size) && <nav className="records-pagination" aria-label={t.page}>
        {page > 1 && <Link href={url(page - 1)} className="button-link button-secondary">{t.previous}</Link>}
        <span>{t.page} {page}</span>
        {entries.length > size && <Link href={url(page + 1)} className="button-link button-secondary">{t.next}</Link>}
      </nav>}
      {(selected || adding) && <RouteDialog key={selection} title={selected?.product ?? t.addRequest}
        closeLabel={t.close} closeUrl={closeUrl} queryParam="request" triggerId={`request-${selection}`} fallbackTriggerId="requests-heading">
        {selected ? <>
          <dl className="account-summary request-summary">
            {[[t.quantity, amount(selected)], [t.status, statusLabel(selected)], [t.date, date.format(selected.createdAt)], [t.requestCreatedBy, selected.creatorName ?? t.warehouseman],
              ...(selected.note ? [[t.requestNote, selected.note]] : [])].map(([label, value]) =>
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          {actor.role === "director" && !selected.supplyId && selected.status !== "cancelled" &&
            <RequestDecision key={selected.revision} id={selected._id} revision={selected.revision} page={page} locale={locale} pending={selected.status !== "approved"} />}
          {actor.role === "supplier" && !selected.supplyId && <div className="account-actions">
            <Link className="button-link button-primary" href={tableUrl(supplyPath, { operation: "new", request: selected._id })}>{t.procureRequest}</Link>
          </div>}
          {editTarget && deleteTarget && <>
            <ApprovalGate key={`edit-${selected.revision}`} status={editApproval} target={editTarget} locale={locale}>
              <RequestForm id={selected._id} page={page} locale={locale} closeUrl={closeUrl}
                request={{ product: selected.product, unit: selected.unit, quantity: selected.quantity,
                  note: selected.note, revision: selected.revision }} />
            </ApprovalGate>
            <ApprovalGate key={`delete-${selected.revision}`} status={deleteApproval} target={deleteTarget} locale={locale}>
              <RequestDelete id={selected._id} page={page} locale={locale} revision={selected.revision} />
            </ApprovalGate>
          </>}
        </> : <RequestForm id={randomUUID()} page={page} locale={locale} closeUrl={closeUrl} />}
      </RouteDialog>}
    </section>
  );
}
