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

export async function plannedPaymentSummary(today: string) {
  const [summary] = await futurePayments().aggregate<{ total: Decimal128; overdue: number }>([
    { $match: { ...activePayments, registeredDate: { $exists: false } } },
    { $group: { _id: null, total: { $sum: "$amount" },
      overdue: { $sum: { $cond: [{ $lt: ["$dueDate", today] }, 1, 0] } } } },
  ]).toArray();
  return { total: BigInt(summary?.total.toString() ?? "0"), overdue: summary?.overdue ?? 0 };
}

export async function plannedPaymentPurposes() {
  const rows = await futurePayments().aggregate<{ _id: string }>([
    { $match: activePayments }, { $group: { _id: "$purpose" } }, { $sort: { _id: 1 } }, { $limit: 150 },
  ]).toArray();
  return rows.map(row => row._id);
}
