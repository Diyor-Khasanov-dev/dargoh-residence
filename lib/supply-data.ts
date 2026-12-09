import "server-only";

import type { Sort } from "mongodb";

import { notFound, redirect } from "next/navigation";
import { authCollections, getDatabase } from "./database";
import { getSession } from "./session";
import { canViewSupply, type SupplyExpense, type supplyQuery } from "./supply";
import { employmentToday, type Role } from "./workers";

export function supplyExpenses() {
  return getDatabase().collection<SupplyExpense>("supply_expenses");
}

export function visibleSupply(actor: { _id: string; role: Role }) {
  return {
    deletedAt: { $exists: false },
    ...(actor.role === "supplier" ? { supplierId: actor._id } : {}),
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


export function findSupply(actor: { _id: string; role: Role }, { order, status, q }: ReturnType<typeof supplyQuery>) {
  const sort: Sort = order === "name" ? { product: 1, date: -1, _id: -1 }
    : order === "seller" ? { from: 1, date: -1, _id: -1 }
      : order === "oldest" ? { date: 1, number: 1, _id: 1 } : { date: -1, number: -1, _id: -1 };
  const search = q ? new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : undefined;
  return supplyExpenses().find({
    ...visibleSupply(actor),
    ...(status === "verified" ? { verifiedAt: { $type: "date" } } : status === "unverified" ? { verifiedAt: { $not: { $type: "date" } } } : {}),
    ...(search ? { $or: [{ product: search }, { from: search }] } : {}),
  }).sort(sort);
}
