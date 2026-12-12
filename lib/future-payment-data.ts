import "server-only";

import { Decimal128, type Filter, type Sort } from "mongodb";
import type { PaymentMethod } from "./finance";
import { getDatabase } from "./database";
import { paymentAmountBound, paymentDeadlineIn, type PaymentQuery } from "./future-payments";

export type FuturePayment = {
  _id: string;
  purpose: string;
  payee: string;
  category: string;
  dueDate: string;
  amount: Decimal128;
  sourceAmount?: Decimal128 | null;
  usdRate?: number | null;
  paymentComment?: string;
  registeredDate?: string;
  method?: PaymentMethod;
  postedToFinance?: true;
  owner: string;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt?: Date;
};

export const activePayments = { deletedAt: { $exists: false } } as const;

export const editablePayments = { ...activePayments, postedToFinance: { $exists: false } } as const;

export function futurePayments() {
  return getDatabase().collection<FuturePayment>("future_payments");
}

export function findPayments(query: PaymentQuery, today: string) {
  const conditions: Filter<FuturePayment>[] = [activePayments];
  if (query.status === "paymentRegistered") conditions.push({ registeredDate: { $exists: true } });
  if (query.status === "paymentPlanned" || query.status === "paymentOverdue") {
    conditions.push({ registeredDate: { $exists: false }, dueDate: query.status === "paymentPlanned" ? { $gte: today } : { $lt: today } });
  }
  if (query.from || query.to) conditions.push({
    dueDate: { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lte: query.to } : {}) },
  });
  const min = paymentAmountBound(query.min), max = paymentAmountBound(query.max);
  if (min !== null || max !== null) conditions.push({ amount: {
    ...(min === null ? {} : { $gte: Decimal128.fromString(min.toString()) }),
    ...(max === null ? {} : { $lte: Decimal128.fromString(max.toString()) }),
  } });
  if (query.method) conditions.push({ method: query.method });
  if (query.seller) conditions.push({ payee: sellerPattern(query.seller) });
  if (query.purpose) conditions.push({ purpose: query.purpose });
  if (query.category) conditions.push({ category: query.category });
  if (query.q) {
    const literal = new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    conditions.push({ $or: [{ purpose: literal }, { payee: literal }] });
  }
  const order: Sort = query.order === "largest" ? { amount: -1, dueDate: 1, _id: 1 }
    : query.order === "deadlineDescending" ? { dueDate: -1, _id: -1 } : { dueDate: 1, _id: 1 };
  return futurePayments().find({ $and: conditions }).sort(order);
}

function reminderFilter(today: string): Filter<FuturePayment> {
  return { ...activePayments, registeredDate: { $exists: false }, dueDate: { $gte: today, $lte: paymentDeadlineIn(today, 3) } };
}

export function paymentReminders(today: string) {
  return futurePayments().find(reminderFilter(today)).sort({ dueDate: 1, _id: 1 }).limit(30).toArray();
}

export function countPaymentReminders(today: string) {
  return futurePayments().countDocuments(reminderFilter(today), { limit: 100 });
}

export async function plannedPaymentSummary(today: string, seller?: string) {
  const [summary] = await futurePayments().aggregate<{ total: Decimal128; overdue: number }>([
    { $match: { ...activePayments, registeredDate: { $exists: false }, ...(seller ? { payee: sellerPattern(seller) } : {}) } },
    { $group: { _id: null, total: { $sum: "$amount" },
      overdue: { $sum: { $cond: [{ $lt: ["$dueDate", today] }, 1, 0] } } } },
  ]).toArray();
  return { total: BigInt(summary?.total.toString() ?? "0"), overdue: summary?.overdue ?? 0 };
}

export async function plannedPaymentPurposes(seller?: string) {
  const rows = await futurePayments().aggregate<{ _id: string }>([
    { $match: { ...activePayments, ...(seller ? { payee: sellerPattern(seller) } : {}) } }, { $group: { _id: "$purpose" } }, { $sort: { _id: 1 } }, { $limit: 150 },
  ]).toArray();
  return rows.map(row => row._id);
}

function sellerPattern(name: string) {
  return new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
}

export function paymentSellers() {
  return getDatabase().collection<{ _id: string; name: string }>("future_payment_sellers");
}

export async function findPaymentSeller(name: string) {
  const stored = await paymentSellers().findOne({ _id: name.normalize("NFKC").toLowerCase() });
  if (stored) return stored.name;
  const legacy = await futurePayments().findOne({ ...activePayments, payee: sellerPattern(name) }, { projection: { payee: 1 } });
  return legacy?.payee;
}

export function listPaymentSellers(today: string) {
  const zero = Decimal128.fromString("0");
  return futurePayments().aggregate<{ _id: string; total: Decimal128; overdue: number }>([
    { $match: activePayments },
    { $project: { name: "$payee", total: { $cond: [{ $eq: [{ $type: "$registeredDate" }, "missing"] }, "$amount", zero] },
      overdue: { $cond: [{ $and: [{ $eq: [{ $type: "$registeredDate" }, "missing"] }, { $lt: ["$dueDate", today] }] }, 1, 0] } } },
    { $unionWith: { coll: paymentSellers().collectionName, pipeline: [{ $project: { name: 1, total: { $literal: zero }, overdue: { $literal: 0 } } }] } },
    { $group: { _id: "$name", total: { $sum: "$total" }, overdue: { $sum: "$overdue" } } },
    { $sort: { _id: 1 } },
  ], { collation: { locale: "en", strength: 2 } });
}
