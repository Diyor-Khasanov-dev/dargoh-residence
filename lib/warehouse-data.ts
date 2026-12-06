import "server-only";

import { notFound, redirect } from "next/navigation";
import type { Unit } from "./quantity";
import { getDatabase } from "./database";
import { getSession } from "./session";
import { canViewWarehouse, stockStatus, type warehouseView, type Movement, type MovementKind, type Product, type ProductSummary } from "./warehouse";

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

export function getProducts(factoryId?: string | null, withMovementTotals = false) {
  const filter = factoryId === undefined ? {} : factoryId === null ? { factoryId: { $exists: false } } : { factoryId };
  if (withMovementTotals) {
    const sum = (kind: MovementKind) => ({
      $sum: { $map: { input: { $ifNull: ["$movements", []] }, as: "movement",
        in: { $cond: [{ $eq: ["$$movement.kind", kind] }, "$$movement.quantity", 0] },
      } },
    });
    return warehouseProducts().aggregate<ProductSummary>([
      { $match: filter }, { $project: {
        name: 1, unit: 1, threshold: 1, quantity: 1, factoryId: 1, received: sum("receipt"), issued: sum("issue"),
      } },
    ]).toArray();
  }
  return warehouseProducts().find<ProductSummary>(filter, {
    projection: { name: 1, unit: 1, threshold: 1, quantity: 1, factoryId: 1 },
  }).toArray();
}

export function warehouseRows(products: ProductSummary[], locale: string, view?: ReturnType<typeof warehouseView>, order?: string) {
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
  movements: Array<Pick<Movement, "id" | "kind" | "quantity" | "createdAt" | "supplyId" | "destination" | "entered" | "transport">>;
};

export function getProduct(id: string) {
  return warehouseProducts().findOne<ProductDetails>({ _id: id }, {
    projection: {
      name: 1, unit: 1, revision: 1, threshold: 1, quantity: 1, factoryId: 1,
      "movements.id": 1, "movements.kind": 1, "movements.quantity": 1, "movements.createdAt": 1, "movements.supplyId": 1, "movements.destination": 1, "movements.entered": 1, "movements.transport": 1,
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

export async function getStockUnits(nameKeys: string[]) {
  const products = await warehouseProducts().find<{ nameKey: string; unit?: Unit }>({ nameKey: { $in: nameKeys } }, {
    projection: { nameKey: 1, unit: 1 },
  }).toArray();
  return new Map(products.map(({ nameKey, unit }) => [nameKey, unit ?? "pieces"] as const));
}

export type WarehouseLedgerRow = Pick<Product, "name" | "unit" | "factoryId"> & {
  _id: string;
  movement: Pick<Movement, "id" | "createdAt" | "kind" | "quantity" | "destination" | "entered" | "transport">;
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
        quantity: "$movements.quantity", destination: "$movements.destination", entered: "$movements.entered", transport: "$movements.transport" },
    } },
  ], { allowDiskUse: true });
}
