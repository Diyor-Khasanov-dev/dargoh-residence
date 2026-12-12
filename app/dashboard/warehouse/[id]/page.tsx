import { ExcelLink, TableChoices } from "@/app/ui/table-controls";
import { tableUrl } from "@/lib/table-query";
import { randomUUID } from "node:crypto";
import { ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApprovalGate } from "../../approvals/approval-gate";
import { approvalStatus } from "@/lib/approval-data";
import type { ApprovalTarget } from "@/lib/approvals";
import { RouteDialog } from "@/app/ui/route-dialog";
import { getLocale } from "@/lib/locale";
import { formatQuantity } from "@/lib/quantity";
import { messages } from "@/lib/messages";
import { getProduct, requireWarehouseAccess } from "@/lib/warehouse-data";
import { factories } from "@/lib/warehouse-factories";
import { factoryUrl, isWarehouseId, movementKinds, movementOrders, movementQuery, productUrl, stockStatus, visibleMovements } from "@/lib/warehouse";
import { TransportDetails } from "../transport";
import { MovementForm, ProductForm, StockDelete, StockMinimumForm } from "../forms";

const pageSize = 25;

export async function generateMetadata() {
  return { title: messages[await getLocale()].warehouse };
}

export default async function ProductPage({ params, searchParams }: PageProps<"/dashboard/warehouse/[id]">) {
  const session = await requireWarehouseAccess();
  const canSetMinimum = session.role === "director";
  const canEdit = session.role === "warehouseman";
  const [locale, { id }, query] = await Promise.all([getLocale(), params, searchParams]);
  if (!isWarehouseId(id)) notFound();
  const product = await getProduct(id);
  if (!product) notFound();
  const t = messages[locale];
  const factory = product.factoryId ? await factories().findOne({ _id: product.factoryId }) : null;
  const numberLocale = locale === "ru" ? "ru-RU" : "uz-Latn-UZ";
  const unit = product.unit ?? "pieces";
  const quantity = (value: number) => `${formatQuantity(value, unit, numberLocale)} ${t[unit]}`;
  const date = new Intl.DateTimeFormat(numberLocale, { dateStyle: "medium", timeZone: "Asia/Tashkent" });
  const filters = movementQuery(query);
  const movements = visibleMovements(product.movements, filters);
  const pages = Math.max(1, Math.ceil(movements.length / pageSize));
  const url = (movement?: string, page = 1) => productUrl(id, movement, page, filters);
  const parsedPage = typeof query.page === "string" && /^\d{1,3}$/.test(query.page) ? Number(query.page) : 1;
  const page = Math.min(pages, Math.max(1, parsedPage));
  const closeUrl = url(undefined, page);
  const minimumOpen = canSetMinimum && query.movement === "minimum";
  const selection = canEdit && typeof query.movement === "string" ? query.movement : null;
  const removing = selection?.startsWith("delete-");
  const current = product.movements.find((movement) => movement.id === (removing ? selection?.slice(7) : selection));
  const deletingProduct = selection === "remove" && product.movements.length === 0;
  if (selection && selection !== "new" && selection !== "product" && (!current || current.supplyId) && !deletingProduct) redirect(closeUrl);
  const details = { _id: id, name: product.name, unit, threshold: product.threshold, revision: product.revision };
  const movement = current && { id: current.id, kind: current.kind, quantity: current.quantity, opening: current.opening, note: current.note, destination: current.destination, transport: current.transport, entered: current.entered };
  const approvalTarget: ApprovalTarget | null = deletingProduct || selection === "product"
    ? { scope: "product", id, revision: product.revision, operation: deletingProduct ? "delete" : "edit" }
    : current ? { scope: "movement", id: current.id, productId: id, revision: product.revision, operation: removing ? "delete" : "edit" }
      : null;
  const approval = approvalTarget ? await approvalStatus(session._id, approvalTarget) : undefined;
  const visible = movements.slice((page - 1) * pageSize, page * pageSize);
  const status = stockStatus(product);

  return (
    <section aria-labelledby="product-heading">
      <Link href={factoryUrl(product.factoryId)} className="text-link">{factory?.name ?? t.warehouse}</Link>
      <header className="dashboard-heading workers-heading">
        <div><h1 id="product-heading">{product.name}</h1></div>
        {canSetMinimum && <Link id="stock-minimum-trigger" href={url("minimum", page)} scroll={false}
          className={`button-link ${product.threshold === undefined ? "button-primary" : "button-secondary"}`}>
          {product.threshold === undefined ? t.setMinimum : t.editMinimum}
        </Link>}
        {canEdit && <div className="finance-toolbar">
          <Link id="movement-product-edit" href={url("product", page)} scroll={false} className="button-link button-secondary">{t.editProduct}</Link>
          {!product.movements.length && <Link id="movement-product-delete" href={url("remove", page)} scroll={false}
            className="button-link button-secondary button-danger">{t.deleteProduct}</Link>}
          <Link id="movement-new" href={url("new", page)} scroll={false} className="button-link button-primary">
            <Plus size={17} aria-hidden="true" /> {t.addMovement}
          </Link>
        </div>}
      </header>
      <dl className="finance-card stock-product-summary">
        {([[t.onHand, quantity(product.quantity)], [t.lowThreshold, product.threshold === undefined ? t.minimumPending : quantity(product.threshold)],
          [t.status, t[status]]] as const).map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      <section aria-labelledby="product-movements-heading">
        <h2 id="product-movements-heading" className="finance-section-title">{t.stockMovement}</h2>
        <div className="finance-toolbar">
          <ExcelLink href={tableUrl(`${productUrl(id)}/excel`, filters)} label={t.excelExport} />
        </div>
        <TableChoices label={t.sort} options={movementOrders.map((order) => ({
          label: t[order], href: productUrl(id, undefined, 1, { ...filters, order }), active: (filters.order ?? "newest") === order,
        }))} />
        <TableChoices label={t.movementKind} options={[undefined, ...movementKinds].map((kind) => ({
          label: kind ? t[kind] : t.allMovements, href: productUrl(id, undefined, 1, { ...filters, kind }), active: filters.kind === kind,
        }))} />
        {visible.length ? (
          <div className="records-table-wrap" role="region" aria-label={t.stockMovement} tabIndex={0}>
            <table className="records-table" role="table">
              <thead role="rowgroup"><tr role="row">
                {["№", t.productName, t.date, t.receipt, t.issue, t.balance, t.stockDestination, t.movementTransport, t.requestNote].map((title) => <th key={title} scope="col" role="columnheader">{title}</th>)}
              </tr></thead>
              <tbody role="rowgroup">
                {visible.map((item, index) => (
                  <tr key={item.id} role="row">
                    <td role="cell" className="ledger-number"><span className="record-mobile-label" aria-hidden="true">№</span>{(page - 1) * pageSize + index + 1}</td>
                    <th scope="row" role="rowheader">{canEdit && !item.supplyId ? <Link id={`movement-${item.id}`} href={url(item.id, page)} scroll={false} className="worker-name-link">
                      <span className="worker-name">{product.name}</span><ChevronRight size={15} aria-hidden="true" />
                    </Link> : product.name} {(item.supplyId || item.opening) && <small className="field-help">{item.opening ? t.openingStock : t.supply}</small>}</th>
                    <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.date}</span>{date.format(item.createdAt)}</td>
                    {movementKinds.map(kind => (
                      <td key={kind} role="cell" className="ledger-amount" data-empty={item.kind !== kind}>
                        {item.kind === kind && <>
                          <span className="record-mobile-label" aria-hidden="true">{t[kind]}</span>{quantity(item.quantity)}
                          {item.entered && <small className="field-help finance-entry-rate">
                            {formatQuantity(item.entered.quantity, item.entered.unit, numberLocale)} {t[item.entered.unit]} × {item.entered.factor}
                          </small>}
                        </>}
                      </td>
                    ))}
                    <td role="cell" className="ledger-amount"><span className="record-mobile-label" aria-hidden="true">{t.balance}</span>{quantity(item.balance)}</td>
                    <td role="cell">
                      <span className="record-mobile-label" aria-hidden="true">{t.stockDestination}</span>
                      {item.destination ? <>{item.destination.recipient}<small className="field-help finance-entry-rate">
                        {t.destinationBlock} {item.destination.block} · {t.destinationFloor} {item.destination.floor}
                      </small></> : "—"}
                    </td>
                    <td role="cell" className="transport-cell">
                      <span className="record-mobile-label" aria-hidden="true">{t.movementTransport}</span>
                      <TransportDetails locale={locale} transport={item.transport} />
                    </td>
                    <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.requestNote}</span>{item.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="workers-empty"><p>{t.noMovements}</p></div>}
        {pages > 1 && <nav className="records-pagination" aria-label={t.page}>
          {page > 1 && <Link href={url(undefined, page - 1)} className="button-link button-secondary">{t.previous}</Link>}
          <span>{t.page} {page}</span>
          {page < pages && <Link href={url(undefined, page + 1)} className="button-link button-secondary">{t.next}</Link>}
        </nav>}
      </section>
      {minimumOpen && (
        <RouteDialog title={product.threshold === undefined ? t.setMinimum : t.editMinimum} closeLabel={t.close}
          closeUrl={closeUrl} queryParam="movement" triggerId="stock-minimum-trigger" fallbackTriggerId="stock-minimum-trigger">
          <StockMinimumForm locale={locale} product={details} page={page} closeUrl={closeUrl} />
        </RouteDialog>
      )}
      {selection && (
        <RouteDialog key={selection} title={deletingProduct ? t.deleteProduct : removing ? t.deleteMovement
          : selection === "product" ? t.editProduct : current ? t.editMovement : t.addMovement}
          closeLabel={t.close} closeUrl={closeUrl} queryParam="movement" fallbackTriggerId="movement-new"
          triggerId={deletingProduct ? "movement-product-delete" : selection === "product" ? "movement-product-edit" : `movement-${current?.id ?? "new"}`}>
          {approvalTarget ? (
            <>
              <ApprovalGate key={product.revision} status={approval} target={approvalTarget} locale={locale}>
                {deletingProduct || removing ? <StockDelete locale={locale} product={details} page={page} movement={movement} />
                  : selection === "product" ? <ProductForm locale={locale} product={details} closeUrl={closeUrl} />
                  : movement && <MovementForm locale={locale} id={movement.id} product={details} movement={movement} page={page} closeUrl={closeUrl} />}
              </ApprovalGate>
              {current && !removing && approval !== "approved" && (
                <div className="account-actions">
                  <Link href={url(`delete-${current.id}`, page)} replace scroll={false} className="button-link button-secondary button-danger">{t.deleteMovement}</Link>
                </div>
              )}
            </>
          ) : <MovementForm locale={locale} id={randomUUID()} factoryId={product.factoryId} product={details} closeUrl={closeUrl} />}
        </RouteDialog>
      )}
    </section>
  );
}
