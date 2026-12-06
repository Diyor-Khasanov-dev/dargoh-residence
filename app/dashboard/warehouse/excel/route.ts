import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { unitScale } from "@/lib/quantity";
import { tableWorkbook, workbookRows } from "@/lib/table-export";
import { tableOrder } from "@/lib/table-query";
import { getFactories } from "@/lib/warehouse-factories";
import { stockStatus, warehouseOrders, warehouseView } from "@/lib/warehouse";
import { getProducts, requireWarehouseAccess, warehouseRows } from "@/lib/warehouse-data";

export async function GET(request: Request) {
  const actor = await requireWarehouseAccess();
  const params = new URL(request.url).searchParams;
  const factory = params.get("factory");
  const [locale, factories] = await Promise.all([getLocale(), getFactories()]);
  const names = new Map(factories.map(item => [item._id, item.name]));
  if (factory !== null && !names.has(factory)) return new Response(null, { status: 404 });
  const products = await getProducts(factory ?? (params.get("stock") === "unassigned" ? null : undefined));
  const t = messages[locale];
  const view = warehouseView(actor.role, params.get("view"));
  const order = tableOrder(warehouseOrders, params.get("order"));
  const entries = warehouseRows(products, locale === "ru" ? "ru-RU" : "uz-Latn-UZ", view, order);
  return tableWorkbook(request, "dargoh-warehouse", t.warehouse, [
    { header: t.productName, width: 36 }, { header: t.onHand, width: 18 },
    { header: t.lowThreshold, width: 22 }, { header: t.unit, width: 22 }, { header: t.status, width: 22 }, { header: t.factoryName, width: 28 },
  ], workbookRows(entries, (product) => {
    const unit = product.unit ?? "pieces";
    const scale = unitScale(unit);
    return [product.name, product.quantity / scale, product.threshold === undefined ? null : product.threshold / scale, t[unit], t[stockStatus(product)], product.factoryId ? names.get(product.factoryId) ?? "" : t.unassignedStock];
  }));
}
