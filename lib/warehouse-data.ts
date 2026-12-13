import "server-only";

import { notFound, redirect } from "next/navigation";
import type { Unit } from "./quantity";
import type { SupplyExpense } from "./supply";
import { factories } from "./warehouse-factories";
import { supplyExpenses } from "./supply-data";
import { getDatabase } from "./database";
import { getSession } from "./session";
import { canViewWarehouse, productName, scopedProductKey, stockStatus, type warehouseView, type Movement, type MovementKind, type Product, type ProductSummary } from "./warehouse";

export async function requireWarehouseAccess() {
  const session = await getSession();
  if (!session) redirect("/");
  if (!canViewWarehouse(session.role)) notFound();
  return session;
}

export async function requireWarehouseman() {
  const session = await requireWarehouseAccess();
  if (session.role !== "warehouseman") notFound();
  return session;
}

export function warehouseProducts() {
  return getDatabase().collection<Product>("warehouse_products");
}

let index: Promise<string> | undefined;
export function ensureProductIndex() {
  index ??= warehouseProducts().createIndex({ nameKey: 1 }, { unique: true }).catch((error: unknown) => {
    index = undefined;
    throw error;
  });
  return index;
}

function inventoryFilter(factoryId?: string | null) {
  return factoryId === undefined ? {} : factoryId === null ? { factoryId: { $exists: false } } : { factoryId };
}

const productFields = { name: 1, unit: 1, threshold: 1, quantity: 1, factoryId: 1 };
const movementTotal = (kind: MovementKind) => ({
  $sum: { $map: { input: { $ifNull: ["$movements", []] }, as: "movement",
    in: { $cond: [{ $eq: ["$$movement.kind", kind] }, "$$movement.quantity", 0] },
  } },
});
const inventoryFields = { ...productFields, received: movementTotal("receipt"), issued: movementTotal("issue") };

export function getProducts(factoryId?: string | null, withMovementTotals = false) {
  const filter = inventoryFilter(factoryId);
  return withMovementTotals
    ? warehouseProducts().aggregate<ProductSummary>([{ $match: filter }, { $project: inventoryFields }]).toArray()
    : warehouseProducts().find<ProductSummary>(filter, { projection: productFields }).toArray();
}

function stockAlertFilter(status: import("./warehouse").StockAlert) {
  return status === "outOfStock" ? { quantity: 0 } : {
    quantity: { $gt: 0 }, threshold: { $exists: true },
    $expr: { $lte: ["$quantity", "$threshold"] },
  };
}

export function countStockAlerts(status: import("./warehouse").StockAlert) {
  return warehouseProducts().countDocuments(stockAlertFilter(status));
}

export function stockAlertProducts(status: import("./warehouse").StockAlert) {
  return warehouseProducts().find<ProductSummary>(stockAlertFilter(status), { projection: productFields }).sort({ name: 1, _id: 1 });
}

export type WarehouseInventoryRow = ProductSummary & {
  purchase?: Pick<SupplyExpense, "quantity" | "unit" | "price" | "totalAmount" | "currency" | "usdRate">;
  purchasedQuantity?: number;
};

export function getWarehouseInventory(factoryId: string | null | undefined, showMoney: boolean) {
  if (!showMoney) return getProducts(factoryId, true);
  return warehouseProducts().aggregate<WarehouseInventoryRow>([
    { $match: inventoryFilter(factoryId) },
    { $project: { ...inventoryFields, lastPurchase: {
      $arrayElemAt: [{ $filter: {
        input: { $ifNull: ["$movements", []] },
        as: "movement",
        cond: { $and: [{ $eq: ["$$movement.kind", "receipt"] }, { $eq: [{ $type: "$$movement.supplyId" }, "string"] }] },
      } }, -1],
    } } },
    { $lookup: {
      from: supplyExpenses().collectionName,
      localField: "lastPurchase.supplyId",
      foreignField: "_id",
      pipeline: [
        { $match: { deletedAt: { $exists: false } } },
        { $project: { _id: 0, quantity: 1, unit: 1, price: 1, totalAmount: 1, currency: 1, usdRate: 1 } },
      ],
      as: "purchases",
    } },
    { $set: { purchase: { $arrayElemAt: ["$purchases", 0] }, purchasedQuantity: "$lastPurchase.quantity" } },
    { $unset: ["purchases", "lastPurchase"] },
  ]).toArray();
}

export function warehouseRows<T extends ProductSummary>(products: T[], locale: string, view?: ReturnType<typeof warehouseView>, order?: string) {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const rows = products.filter((product) => view === "lowStock" || view === "outOfStock"
    ? stockStatus(product) === view : view !== "minimumPending" || product.threshold === undefined);
  const statusOrder = { outOfStock: 0, lowStock: 1, minimumPending: 2, inStock: 3 };
  return rows.sort((a, b) => (order === "status" ? statusOrder[stockStatus(a)] - statusOrder[stockStatus(b)] : 0)
    || (order === "nameDescending" ? collator.compare(b.name, a.name) : collator.compare(a.name, b.name))
    || a._id.localeCompare(b._id));
}

type ProductDetails = ProductSummary & {
  revision: number;
  movements: Array<Pick<Movement, "id" | "kind" | "quantity" | "createdAt" | "opening" | "note" | "supplyId" | "destination" | "entered" | "transport">>;
};

export function getProduct(id: string) {
  return warehouseProducts().findOne<ProductDetails>({ _id: id }, {
    projection: {
      name: 1, unit: 1, revision: 1, threshold: 1, quantity: 1, factoryId: 1,
      "movements.id": 1, "movements.kind": 1, "movements.quantity": 1, "movements.createdAt": 1, "movements.opening": 1, "movements.note": 1, "movements.supplyId": 1, "movements.destination": 1, "movements.entered": 1, "movements.transport": 1,
    },
  });
}

export function getMovementCounts(start: string, end: string) {
  const range = { $gte: start, $lte: end };
  return warehouseProducts().aggregate<{ _id: { day: string; kind: MovementKind; unit: Unit }; quantity: number }>([
    { $match: { movements: { $elemMatch: { day: range } } } },
    { $unwind: "$movements" },
    { $match: { "movements.day": range } },
    { $group: { _id: { day: "$movements.day", kind: "$movements.kind", unit: { $ifNull: ["$unit", "pieces"] } }, quantity: { $sum: "$movements.quantity" } } },
  ]).toArray();
}

export async function getSupplyStockUnits(entries: SupplyExpense[]) {
  const pending = entries.filter(entry => !entry.verifiedAt);
  if (!pending.length) return new Map<string, Unit>();
  const sellers = pending.flatMap(entry => {
    const seller = entry.confirmationRequired && productName(entry.from);
    return seller ? [seller.nameKey] : [];
  });
  const matchingFactories = sellers.length ? await factories().find({ nameKey: { $in: sellers } },
    { projection: { nameKey: 1 } }).toArray() : [];
  const factoryIds = new Map(matchingFactories.map(entry => [entry.nameKey, entry._id]));
  const keys = pending.flatMap(entry => {
    const product = productName(entry.product);
    const seller = entry.confirmationRequired && productName(entry.from);
    const factoryId = seller ? factoryIds.get(seller.nameKey) : undefined;
    return product && (!entry.confirmationRequired || factoryId)
      ? [{ id: entry._id, nameKey: scopedProductKey(product.nameKey, factoryId) }] : [];
  });
  if (!keys.length) return new Map<string, Unit>();
  const products = await warehouseProducts().find<Pick<Product, "nameKey" | "unit">>(
    { nameKey: { $in: keys.map(entry => entry.nameKey) } }, { projection: { nameKey: 1, unit: 1 } },
  ).toArray();
  const byKey = new Map(products.map(({ nameKey, unit }) => [JSON.stringify(nameKey), unit ?? "pieces"]));
  return new Map(keys.flatMap(({ id, nameKey }) => {
    const unit = byKey.get(JSON.stringify(nameKey));
    return unit ? [[id, unit] as const] : [];
  }));
}

export type WarehouseLedgerRow = Pick<Product, "name" | "unit" | "factoryId"> & {
  _id: string;
  movement: Pick<Movement, "id" | "createdAt" | "kind" | "quantity" | "opening" | "note" | "destination" | "entered" | "transport">;
  balance: number;
};

export function warehouseLedger(query: { factory?: string; kind?: MovementKind; order?: "oldest" | "newest" }, page?: { skip: number; limit: number }) {
  const direction = query.order === "oldest" ? 1 : -1;
  return warehouseProducts().aggregate<WarehouseLedgerRow>([
    ...(query.factory ? [{ $match: { factoryId: query.factory } }] : []),
    { $unwind: { path: "$movements", includeArrayIndex: "position" } },
    { $setWindowFields: {
      partitionBy: "$_id",
      sortBy: { position: 1 },
      output: { balance: {
        $sum: { $cond: [{ $eq: ["$movements.kind", "issue"] }, { $multiply: [-1, "$movements.quantity"] }, "$movements.quantity"] },
        window: { documents: ["unbounded", "current"] },
      } },
    } },
    ...(query.kind ? [{ $match: { "movements.kind": query.kind } }] : []),
    { $sort: { "movements.createdAt": direction, _id: direction, position: direction } },
    ...(page ? [{ $skip: page.skip }, { $limit: page.limit }] : []),
    { $project: {
      name: 1, unit: 1, factoryId: 1, balance: 1,
      movement: { id: "$movements.id", createdAt: "$movements.createdAt", kind: "$movements.kind",
        quantity: "$movements.quantity", opening: "$movements.opening", note: "$movements.note", destination: "$movements.destination", entered: "$movements.entered", transport: "$movements.transport" },
    } },
  ], { allowDiskUse: true });
}
