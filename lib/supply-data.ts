import "server-only";

import type { Sort } from "mongodb";

import { notFound, redirect } from "next/navigation";
import { authCollections, getDatabase } from "./database";
import { getSession } from "./session";
import { canViewSupply, type SupplyExpense, type supplyQuery } from "./supply";
import { productName } from "./warehouse";
import { employmentToday, type Role } from "./workers";

export function supplyExpenses() {
  return getDatabase().collection<SupplyExpense>("supply_expenses");
}

export function visibleSupply(actor: { _id: string; role: Role }) {
  return {
    deletedAt: { $exists: false },
    ...(actor.role === "warehouseman" ? { recipientId: actor._id } : {}),
  };
}

export async function requireSupplyAccess() {
  const session = await getSession();
  if (!session) redirect("/");
  if (!canViewSupply(session.role)) notFound();
  return session;
}

export async function requireSupplier() {
  const session = await requireSupplyAccess();
  if (session.role !== "supplier") notFound();
  return session;
}

export async function nextSupplyNumber(count = 1) {
  const sequence = await getDatabase().collection<{ _id: string; number: number }>("supply_sequences")
    .findOneAndUpdate({ _id: "expenses" }, { $inc: { number: count } }, { upsert: true, returnDocument: "after" });
  if (!sequence) throw new Error("Supply expense sequence unavailable");
  return sequence.number;
}

export function availableWarehousemen() {
  const today = employmentToday();
  return { role: "warehouseman" as const, blocked: { $ne: true }, startDate: { $lte: today },
    $or: [{ endDate: null }, { endDate: { $gte: today } }] };
}

export async function getRecipient(id: string) {
  return authCollections().accounts.findOne({ _id: id, ...availableWarehousemen() }, { projection: { fullName: 1 } });
}

export async function supplierOverview(actor: { _id: string; role: "supplier" }) {
  const [result] = await supplyExpenses().aggregate<{
    counts: { _id: boolean; count: number }[];
    recent: Pick<SupplyExpense, "_id" | "number" | "product" | "date" | "recipientName" | "price" | "totalAmount" | "currency" | "usdRate" | "quantity" | "unit" | "verifiedAt">[];
  }>([
    { $match: visibleSupply(actor) },
    { $facet: {
      counts: [{ $group: { _id: { $ne: [{ $ifNull: ["$verifiedAt", null] }, null] }, count: { $sum: 1 } } }],
      recent: [
        { $sort: { createdAt: -1, number: -1 } }, { $limit: 5 },
        { $project: { number: 1, product: 1, date: 1, recipientName: 1, price: 1, totalAmount: 1, currency: 1, usdRate: 1, quantity: 1, unit: 1, verifiedAt: 1 } },
      ],
    } },
  ]).toArray();
  return {
    pending: result?.counts.find(({ _id }) => !_id)?.count ?? 0,
    verified: result?.counts.find(({ _id }) => _id)?.count ?? 0,
    recent: result?.recent ?? [],
  };
}


export function findSupply(actor: { _id: string; role: Role }, { order, status, q, seller, start, end }: ReturnType<typeof supplyQuery>) {
  const sort: Sort = order === "name" ? { product: 1, date: -1, _id: -1 }
    : order === "seller" ? { from: 1, date: -1, _id: -1 }
      : order === "oldest" ? { date: 1, number: 1, _id: 1 } : { date: -1, number: -1, _id: -1 };
  const search = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : undefined;
  return supplyExpenses().find({
    ...visibleSupply(actor),
    ...(start || end ? { date: { ...(start ? { $gte: start } : {}), ...(end ? { $lte: end } : {}) } } : {}),
    ...(seller ? { from: exactSeller(seller) } : {}),
    ...(status === "verified" ? { verifiedAt: { $type: "date" } } : status === "unverified" ? { verifiedAt: { $not: { $type: "date" } } } : {}),
    ...(search ? { $or: [{ product: search }, { from: search }] } : {}),
  }).sort(sort);
}

function exactSeller(name: string) {
  return new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
}

function supplySellers() {
  return getDatabase().collection<{ _id: string; supplierId: string; name: string }>("supply_sellers");
}

function sellerKey(supplierId: string, name: string) {
  return `${supplierId}:${productName(name)?.nameKey}`;
}

export async function findSupplySeller(supplierId: string, name: string) {
  const stored = await supplySellers().findOne({ _id: sellerKey(supplierId, name), supplierId });
  if (stored) return stored.name;
  const legacy = await supplyExpenses().findOne({ supplierId, from: exactSeller(name), deletedAt: { $exists: false } }, { projection: { from: 1 }, sort: { _id: 1 } });
  return legacy?.from;
}

export async function upsertSupplySeller(supplierId: string, name: string) {
  const existing = await findSupplySeller(supplierId, name);
  if (existing) return existing;
  const seller = await supplySellers().findOneAndUpdate({ _id: sellerKey(supplierId, name), supplierId },
    { $setOnInsert: { name } }, { upsert: true, returnDocument: "after" });
  return seller?.name ?? name;
}

export function listSupplySellers(supplierId?: string) {
  return supplySellers().aggregate<{ _id: string; count: number }>([
    { $match: supplierId ? { supplierId } : {} },
    { $project: { name: 1, count: { $literal: 0 } } },
    { $unionWith: { coll: supplyExpenses().collectionName, pipeline: [
      { $match: { ...(supplierId ? { supplierId } : {}), deletedAt: { $exists: false } } },
      { $project: { name: "$from", count: { $literal: 1 } } },
    ] } },
    { $group: { _id: "$name", count: { $sum: "$count" } } },
    { $sort: { _id: 1 } },
  ], { collation: { locale: "en", strength: 2 } });
}

export function countPendingReceipts(recipientId: string) {
  return supplyExpenses().countDocuments({ ...visibleSupply({ _id: recipientId, role: "warehouseman" }), verifiedAt: null });
}
