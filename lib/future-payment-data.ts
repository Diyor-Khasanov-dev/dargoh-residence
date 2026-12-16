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
  startDate?: string;
  dueDate: string;
  amount: Decimal128;
  sourceAmount?: Decimal128 | null;
  usdRate?: number | null;
  paymentComment?: string;
  registeredDate?: string;
  method?: PaymentMethod;
  paidAmount?: Decimal128;
  postedToFinance?: true;
  splitAmounts?: { cash: Decimal128; transfer: Decimal128 };
  owner: string;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  updatedBy?: string;
  deletedAt?: Date;
};

export const activePayments = { deletedAt: { $exists: false } } as const;

export const editablePayments = { ...activePayments, postedToFinance: { $exists: false } } as const;

export const pendingBankPayments = { ...editablePayments, method: "transfer", registeredDate: { $exists: false } } as const;

export function paymentManagementFilter(actor: { _id: string; role: string }) {
  return actor.role === "treasurer" ? pendingBankPayments : { ...editablePayments, owner: actor._id };
}

export function remainingPaymentAmount(payment: Pick<FuturePayment, "amount" | "paidAmount">) {
  return BigInt(payment.amount.toString()) - BigInt(payment.paidAmount?.toString() ?? "0");
}

const remainingAmount = { $subtract: ["$amount", { $ifNull: ["$paidAmount", 0] }] };

export function futurePayments() {
  return getDatabase().collection<FuturePayment>("future_payments");
}

export function findPayments(query: PaymentQuery, today: string) {
  const conditions: Filter<FuturePayment>[] = [activePayments];
  if (query.status === "paymentDueSoon") conditions.push(reminderFilter(today));
  if (query.status === "paymentRegistered") conditions.push({ registeredDate: { $exists: true } });
  if (query.status === "paymentPlanned" || query.status === "paymentOverdue") {
    conditions.push({ registeredDate: { $exists: false }, dueDate: query.status === "paymentPlanned" ? { $gte: today } : { $lt: today } });
  }
  if (query.from) conditions.push({ dueDate: { $gte: query.from } });
  if (query.to) conditions.push({ $expr: { $lte: [{ $ifNull: ["$startDate", "$dueDate"] }, query.to] } });
  const min = paymentAmountBound(query.min), max = paymentAmountBound(query.max);
  if (min !== null || max !== null) conditions.push({ amount: {
    ...(min === null ? {} : { $gte: Decimal128.fromString(min.toString()) }),
    ...(max === null ? {} : { $lte: Decimal128.fromString(max.toString()) }),
  } });
  if (query.method === "cash") conditions.push({ $or: [{ method: "cash" }, { "splitAmounts.cash": { $exists: true } }] });
  else if (query.method) conditions.push({ method: query.method });
  if (query.seller) conditions.push({ payee: categoryPattern(query.seller) });
  if (query.purpose) conditions.push({ purpose: query.purpose });
  if (query.category) conditions.push({ category: categoryPattern(query.category) });
  if (query.q) {
    const literal = new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    conditions.push({ $or: [{ purpose: literal }, { payee: literal }] });
  }
  const order: Sort = query.order === "largest" ? { amount: -1, dueDate: 1, _id: 1 }
    : query.order === "deadlineDescending" ? { dueDate: -1, _id: -1 } : { dueDate: 1, _id: 1 };
  if (query.order === "startAscending" || query.order === "startDescending") {
    const direction = query.order === "startAscending" ? 1 : -1;
    return futurePayments().aggregate<FuturePayment>([
      { $match: { $and: conditions } },
      { $set: { periodStart: { $ifNull: ["$startDate", "$dueDate"] } } },
      { $sort: { periodStart: direction, dueDate: direction, _id: direction } },
      { $unset: "periodStart" },
    ]);
  }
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

export function countUrgentPayments(today: string, transferOnly = false) {
  return futurePayments().countDocuments({
    ...reminderFilter(today), dueDate: { $lte: paymentDeadlineIn(today, 3) },
    ...(transferOnly ? { method: "transfer" } : {}),
  });
}

export async function plannedPaymentSummary(today: string, category?: string, transferOnly = false) {
  const [summary] = await futurePayments().aggregate<{ total: Decimal128; overdue: number; dueSoon: number }>([
    { $match: { ...activePayments, registeredDate: { $exists: false }, ...(category ? { category: categoryPattern(category) } : {}), ...(transferOnly ? { method: "transfer" } : {}) } },
    { $group: { _id: null, total: { $sum: remainingAmount },
      overdue: { $sum: { $cond: [{ $lt: ["$dueDate", today] }, 1, 0] } },
      dueSoon: { $sum: { $cond: [{ $and: [{ $gte: ["$dueDate", today] }, { $lte: ["$dueDate", paymentDeadlineIn(today, 3)] }] }, 1, 0] } },
    } },
  ]).toArray();
  return { total: BigInt(summary?.total.toString() ?? "0"), overdue: summary?.overdue ?? 0, dueSoon: summary?.dueSoon ?? 0 };
}

export async function plannedPaymentPurposes(category?: string) {
  const rows = await futurePayments().aggregate<{ _id: string }>([
    { $match: { ...activePayments, ...(category ? { category: categoryPattern(category) } : {}) } }, { $group: { _id: "$purpose" } }, { $sort: { _id: 1 } }, { $limit: 150 },
  ]).toArray();
  return rows.map(row => row._id);
}

function categoryPattern(name: string) {
  return new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
}

export function paymentCategories() {
  return getDatabase().collection<{ _id: string; name: string }>("future_payment_categories");
}

export async function findPaymentCategory(name: string) {
  const stored = await paymentCategories().findOne({ _id: name.normalize("NFKC").toLowerCase() });
  if (stored) return stored.name;
  const legacy = await futurePayments().findOne({ ...activePayments, category: categoryPattern(name) }, { projection: { category: 1 } });
  return legacy?.category;
}

export function listPaymentCategories(today: string) {
  const zero = Decimal128.fromString("0");
  return futurePayments().aggregate<{ _id: string; total: Decimal128; overdue: number }>([
    { $match: activePayments },
    { $project: { name: "$category", total: { $cond: [{ $eq: [{ $type: "$registeredDate" }, "missing"] }, remainingAmount, zero] },
      overdue: { $cond: [{ $and: [{ $eq: [{ $type: "$registeredDate" }, "missing"] }, { $lt: ["$dueDate", today] }] }, 1, 0] } } },
    { $unionWith: { coll: paymentCategories().collectionName, pipeline: [{ $project: { name: 1, total: { $literal: zero }, overdue: { $literal: 0 } } }] } },
    { $group: { _id: "$name", total: { $sum: "$total" }, overdue: { $sum: "$overdue" } } },
    { $sort: { _id: 1 } },
  ], { collation: { locale: "en", strength: 2 } });
}
