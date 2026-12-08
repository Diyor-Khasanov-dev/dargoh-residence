import { ExcelLink, TableChoices } from "@/app/ui/table-controls";
import { tableOrder, tableUrl } from "@/lib/table-query";
import { randomUUID } from "node:crypto";
import { ChevronRight, Factory, PackageOpen, Plus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { approvalStatus } from "@/lib/approval-data";
import { getFactories } from "@/lib/warehouse-factories";
import { ApprovalGate } from "../approvals/approval-gate";
import { FactoryForm } from "./factory-form";
import { RouteDialog } from "@/app/ui/route-dialog";
import { getLocale } from "@/lib/locale";
import { formatQuantity } from "@/lib/quantity";
import { messages } from "@/lib/messages";
import { getProducts, requireWarehouseAccess, warehouseRows } from "@/lib/warehouse-data";
import { canViewWarehouseOverview, factoryUrl, productUrl, stockStatus, warehouseOverviewPath, warehousePath, warehouseOrders, warehouseView } from "@/lib/warehouse";
import { WarehouseLedger } from "./ledger";
import { MovementForm } from "./forms";

export async function generateMetadata() {
  return { title: messages[await getLocale()].warehouse };
}

export default async function WarehousePage({ searchParams }: PageProps<"/dashboard/warehouse">) {
  const session = await requireWarehouseAccess();
  const canEdit = session.role === "warehouseman";
  const [locale, params, factories] = await Promise.all([getLocale(), searchParams, getFactories()]);
  const t = messages[locale];
  const numberLocale = locale === "ru" ? "ru-RU" : "uz-Latn-UZ";
  const canSeeOverview = canViewWarehouseOverview(session.role);
  const director = session.role === "director";
  const view = warehouseView(session.role, params.view);
  const factoryNames = new Map(factories.map(item => [item._id, item.name]));
  const factory = factories.find(item => item._id === params.factory);
  if (params.factory !== undefined && !factory) notFound();
  const factoryId = factory?._id;
  const ledger = session.role === "accountant";
  const products = ledger ? [] : await getProducts(factoryId ?? (view ? undefined : null), true);
  const factoryOperation = params.operation === "factory-new" && !factory && !view ? "create"
    : params.operation === "factory-edit" && factory ? "edit"
      : params.operation === "factory-delete" && factory && !products.length ? "delete" : null;
  const factoryTarget = canEdit && factory && factoryOperation && factoryOperation !== "create"
    ? { scope: "factory", id: factory._id, operation: factoryOperation, revision: factory.revision } as const : null;
  const factoryApproval = factoryTarget ? await approvalStatus(session._id, factoryTarget) : undefined;
  const order = tableOrder(warehouseOrders, params.order);
  const url = tableUrl(warehousePath, { factory: factoryId, view, order });
  const visible = warehouseRows(products, numberLocale, view, order);
  const pendingCount = director && !factory && !view ? (await getProducts()).filter(({ threshold }) => threshold === undefined).length : 0;
  const explanations = { products: t.productsExplanation, lowStock: t.lowExplanation, outOfStock: t.outExplanation, minimumPending: t.minimumPendingDescription };
  const columns = ["№", t.productName, t.receipt, t.issue, t.balance, t.lowThreshold, t.status];

  return (
    <section aria-labelledby="warehouse-heading">
      <header className="dashboard-heading workers-heading">
        <div>
          {factory && <Link className="text-link" href={warehousePath}>{t.factories}</Link>}
          <h1 id="warehouse-heading" tabIndex={-1}>{factory?.name ?? (view ? t[view] : t.warehouse)}</h1>
          <p className="intro">{factory ? t.factoryDescription : view ? explanations[view] : t.warehouseDescription}</p>
        </div>
        <div className="finance-toolbar">
          {!ledger && <ExcelLink href={tableUrl(`${warehousePath}/excel`, { factory: factoryId, stock: !factory && !view ? "unassigned" : undefined, view, order })} label={t.excelExport} />}
          {director && pendingCount > 0 && !view && !factory && <Link href={tableUrl(warehousePath, { view: "minimumPending", order })} className="button-link button-secondary">
            {t.minimumPending} · {pendingCount}
          </Link>}
          {view && <Link href={tableUrl(warehousePath, { order })} className="button-link button-secondary">{t.warehouse}</Link>}
          {canSeeOverview && <Link href={warehouseOverviewPath} className="button-link button-secondary">{t.warehouseOverview}</Link>}
          {canEdit && !factory && !view && <Link id="factory-create" href={tableUrl(warehousePath, { order, operation: "factory-new" })} scroll={false} className="button-link button-primary">
            <Plus size={17} aria-hidden="true" />{t.addFactory}
          </Link>}
          {canEdit && factory && <Link id="factory-edit" href={tableUrl(warehousePath, { factory: factoryId, order, operation: "factory-edit" })} scroll={false} className="button-link button-secondary">{t.editFactory}</Link>}
          {canEdit && factory && !products.length && <Link id="factory-delete" href={tableUrl(warehousePath, { factory: factoryId, order, operation: "factory-delete" })} scroll={false} className="button-link button-secondary button-danger">{t.deleteFactory}</Link>}
          {canEdit && factory && <Link id="movement-create" href={tableUrl(warehousePath, { factory: factoryId, view, order, operation: "new" })} scroll={false} className="button-link button-primary">
            <Plus size={17} aria-hidden="true" /> {t.addMovement}
          </Link>}
        </div>
      </header>
      {!factory && !view && <>
        <section className="finance-summary" aria-labelledby="factories-heading">
          <h2 id="factories-heading">{t.factories}</h2>
          {factories.length > 0 ? <div className={canEdit ? "stock-metrics seller-grid" : "stock-metrics"}>
            {factories.map(item => <Link key={item._id} href={factoryUrl(item._id)} className="finance-card stock-metric">
              <span className="finance-card-heading"><Factory size={19} aria-hidden="true" />{item.name}<ChevronRight size={17} aria-hidden="true" /></span>
            </Link>)}
          </div> : <p className="field-help">{t.warehouseEmpty}</p>}
        </section>
        {!ledger && <h2 className="finance-section-title">{t.unassignedStock}</h2>}
      </>}
      {ledger ? <WarehouseLedger locale={locale} params={params} factory={factoryId} factoryNames={factoryNames} /> : <>
      <TableChoices label={t.sort} options={warehouseOrders.map((value) => ({
        label: t[value], href: tableUrl(warehousePath, { factory: factoryId, view, order: value }), active: (order ?? "name") === value,
      }))} />
      {visible.length ? (
        <div className="records-table-wrap" role="region" aria-label={t.warehouse} tabIndex={0}>
          <table className="records-table" role="table">
            <thead role="rowgroup"><tr role="row">{columns.map((column) => <th key={column} scope="col" role="columnheader">{column}</th>)}</tr></thead>
            <tbody role="rowgroup">
              {visible.map((product, index) => {
                const status = stockStatus(product);
                const unit = product.unit ?? "pieces";
                const quantity = (value: number) => `${formatQuantity(value, unit, numberLocale)} ${t[unit]}`;
                return (
                  <tr key={product._id} role="row">
                    <td role="cell" className="ledger-number"><span className="record-mobile-label" aria-hidden="true">№</span>{index + 1}</td>
                    <th scope="row" role="rowheader"><Link href={productUrl(product._id)} className="worker-name-link">
                      <span className="worker-name">{product.name}</span><ChevronRight size={15} aria-hidden="true" />
                    </Link>{!factory && view && product.factoryId && <small className="field-help finance-entry-rate">{factoryNames.get(product.factoryId)}</small>}</th>
                    <td role="cell" className="ledger-amount"><span className="record-mobile-label" aria-hidden="true">{t.receipt}</span>{quantity(product.received ?? 0)}</td>
                    <td role="cell" className="ledger-amount"><span className="record-mobile-label" aria-hidden="true">{t.issue}</span>{quantity(product.issued ?? 0)}</td>
                    <td role="cell" className="ledger-amount"><span className="record-mobile-label" aria-hidden="true">{t.balance}</span>{quantity(product.quantity)}</td>
                    <td role="cell">
                      <span className="record-mobile-label" aria-hidden="true">{t.lowThreshold}</span>
                      {product.threshold === undefined
                        ? director ? <Link className="text-link" href={productUrl(product._id, "minimum")}>{t.setMinimum}</Link> : t.minimumPending
                        : `${formatQuantity(product.threshold, product.unit ?? "pieces", numberLocale)} ${t[product.unit ?? "pieces"]}`}
                    </td>
                    <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.status}</span><span className="worker-status" data-status={status}>{t[status]}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <div className="workers-empty"><span className="workers-empty-icon"><PackageOpen aria-hidden="true" /></span><p>{view ? t.warehouseNoMatches : t.warehouseEmpty}</p></div>}
      </>}
      {canEdit && (params.operation === "new" || params.item === "new") && (
        <RouteDialog title={t.addMovement} closeLabel={t.close} closeUrl={url} queryParam="operation" triggerId="movement-create" fallbackTriggerId="movement-create">
          <MovementForm id={randomUUID()} factoryId={factoryId} locale={locale} closeUrl={url} suggestedProducts={products.filter(item => item.factoryId === factoryId).map(({ name, unit }) => ({ name, unit }))} />
        </RouteDialog>
      )}
      {canEdit && factoryOperation && <RouteDialog title={factoryOperation === "create" ? t.addFactory : factoryOperation === "edit" ? t.editFactory : t.deleteFactory}
        closeLabel={t.close} closeUrl={url} queryParam="operation" triggerId={`factory-${factoryOperation}`} fallbackTriggerId="warehouse-heading">
        {factoryTarget ? <ApprovalGate key={`${factoryOperation}-${factoryTarget.revision}`} status={factoryApproval} target={factoryTarget} locale={locale}>
          <FactoryForm operation={factoryOperation} id={factoryTarget.id} name={factory?.name} revision={factoryTarget.revision} locale={locale} closeUrl={url} />
        </ApprovalGate> : <FactoryForm operation="create" id={randomUUID()} locale={locale} closeUrl={url} />}
      </RouteDialog>}
    </section>
  );
}
