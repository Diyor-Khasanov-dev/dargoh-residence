import { excelMoney } from "@/lib/finance-excel";
import { inventoryUnitColumns, inventoryUnitValues } from "@/lib/warehouse-inventory";
import { canViewSupplyMoney } from "@/lib/supply";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { unitScale } from "@/lib/quantity";
import { tableWorkbook, workbookRows } from "@/lib/table-export";
import { tableOrder } from "@/lib/table-query";
import { getFactories } from "@/lib/warehouse-factories";
import { movementQuery, stockStatus, transportFields, warehouseOrders, warehouseView } from "@/lib/warehouse";
import { getWarehouseInventory, requireWarehouseAccess, warehouseLedger, warehouseRows } from "@/lib/warehouse-data";

export async function GET(request: Request) {
  const actor = await requireWarehouseAccess();
  const params = new URL(request.url).searchParams;
  const factory = params.get("factory");
  const [locale, factories] = await Promise.all([getLocale(), getFactories()]);
  const names = new Map(factories.map(item => [item._id, item.name]));
  if (factory !== null && !names.has(factory)) return new Response(null, { status: 404 });
  const t = messages[locale];
  if (params.get("ledger") === "1") {
    const { kind, order } = movementQuery({ kind: params.get("kind"), order: params.get("order") });
    const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tashkent" });
    let number = 0;
    return tableWorkbook(request, "dargoh-warehouse-ledger", t.stockMovement, [
      { header: "№", width: 8 }, { header: t.productName, width: 32 }, { header: t.date, width: 16 },
      ...[t.receipt, t.issue, t.balance, t.unit, t.factoryName, ...transportFields.map(key => t[key]), t.movementKind, t.requestNote].map(header => ({ header, width: 22 })),
    ], workbookRows(warehouseLedger({ factory: factory ?? undefined, kind, order: order === "oldest" ? "oldest" : undefined }), row => {
      const unit = row.unit ?? "pieces";
      const scale = unitScale(unit);
      return [++number, row.name, date.format(row.movement.createdAt),
        row.movement.kind === "receipt" ? row.movement.quantity / scale : null,
        row.movement.kind === "issue" ? row.movement.quantity / scale : null,
        row.balance / scale, t[unit], row.factoryId ? names.get(row.factoryId) : t.unassignedStock,
        ...transportFields.map(key => row.movement.transport?.[key]), t[row.movement.opening ? "openingStock" : row.movement.kind], row.movement.note];
    }));
  }
  const showMoney = canViewSupplyMoney(actor.role);
  const products = await getWarehouseInventory(factory ?? (params.get("stock") === "unassigned" ? null : undefined), showMoney);
  const view = warehouseView(actor.role, params.get("view"));
  const order = tableOrder(warehouseOrders, params.get("order"));
  const entries = warehouseRows(products, locale === "ru" ? "ru-RU" : "uz-Latn-UZ", view, order);
  const unitColumns = inventoryUnitColumns(locale, showMoney, actor.role === "warehouseman");
  return tableWorkbook(request, "dargoh-warehouse", t.warehouse, [
    { header: "№", width: 8 }, { header: t.productName, width: 36 },
    ...[t.receipt, t.issue, t.balance].map(header => ({ header, width: 18 })),
    { header: t.lowThreshold, width: 22 }, { header: t.unit, width: 22 }, { header: t.status, width: 22 }, { header: t.factoryName, width: 28 },
    ...unitColumns.flatMap(({ headers }) => headers.map(header => ({ header, width: 22 }))),
  ], workbookRows(entries.entries(), ([index, product]) => {
    const { unit, quantity, uzs, usd } = inventoryUnitValues(product);
    const scale = unitScale(unit);
    return [index + 1, product.name, (product.received ?? 0) / scale, (product.issued ?? 0) / scale, quantity,
      product.threshold === undefined ? null : product.threshold / scale, t[unit], t[stockStatus(product)],
      product.factoryId ? names.get(product.factoryId) ?? "" : t.unassignedStock,
      ...unitColumns.flatMap(column => column.unit === unit
        ? [quantity, ...(showMoney ? [uzs === null ? null : excelMoney(uzs), usd === null ? null : excelMoney(usd, "USD")] : [])]
        : column.headers.map(() => null)),
    ];
  }));
}
