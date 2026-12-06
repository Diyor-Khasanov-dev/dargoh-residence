import "server-only";

import type { Decimal128, Filter, Sort } from "mongodb";
import { getDatabase } from "./database";
import { financeEntries, financeVisible } from "./finance-data";
import { paymentMethods, type PaymentMethod } from "./finance";
import type { DebtQuery, DebtStatus } from "./debts";

export type DebtRecord = {
  _id: string;
  creditor: string;
  purpose: string;
  date: string;
  amount: Decimal128;
  paid: Decimal128;
  supplyId?: string;
  sourceAmount?: Decimal128 | null;
  usdRate?: number | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
  revision: number;
  deletedAt?: Date;
};

export const activeDebt = { deletedAt: { $exists: false } } as const;

export function debts() {
  return getDatabase().collection<DebtRecord>("debts");
}

const creditorCollation = { locale: "en", strength: 2 };

const categoryFilters: Record<DebtStatus, Filter<DebtRecord>> = {
  debtUnpaid: { $expr: { $eq: ["$paid", 0] } },
  debtPartial: { $expr: { $and: [{ $gt: ["$paid", 0] }, { $lt: ["$paid", "$amount"] }] } },
  debtSettled: { $expr: { $eq: ["$paid", "$amount"] } },
  debtOverpaid: { $expr: { $gt: ["$paid", "$amount"] } },
};

function debtFilter(query: DebtQuery) {
  const filter: Filter<DebtRecord> = { ...activeDebt, ...(query.status ? categoryFilters[query.status] : {}) };
  if (query.q) {
    const literal = new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ creditor: literal }, { purpose: literal }];
  }
  if (query.creditor) filter.creditor = query.creditor;
  return filter;
}

function debtOrder(query: DebtQuery): Sort {
  return query.order === "largest" ? { amount: -1, date: -1, _id: -1 }
    : query.order === "oldest" ? { date: 1, _id: 1 } : { date: -1, _id: -1 };
}

export function findDebts(query: DebtQuery) {
  return debts().find(debtFilter(query), { collation: creditorCollation }).sort(debtOrder(query));
}

export function listCreditors(query: DebtQuery, size: number) {
  const regex = query.q ? new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;
  return debts().aggregate<Pick<DebtRecord, "creditor" | "date" | "amount" | "paid"> & { _id: string }>([
    { $match: activeDebt },
    { $sort: { date: -1, _id: -1 } },
    { $group: { _id: "$creditor", creditor: { $first: "$creditor" }, date: { $first: "$date" },
      amount: { $sum: "$amount" }, paid: { $sum: "$paid" },
      ...(regex ? { matches: { $max: { $or: ["$creditor", "$purpose"].map(input => ({ $regexMatch: { input, regex } })) } } } : {}),
    } },
    ...(regex ? [{ $match: { matches: true } }] : []),
    ...(query.status ? [{ $match: categoryFilters[query.status] }] : []),
    { $sort: debtOrder(query) },
    { $skip: (query.page - 1) * size }, { $limit: size + 1 }, { $unset: "matches" },
  ], { collation: creditorCollation, allowDiskUse: true }).toArray();
}

export function creditorHistory(query: DebtQuery) {
  return debts().aggregate<DebtRecord & { breakdown: { _id: PaymentMethod; amount: Decimal128 }[] }>([
    { $match: debtFilter(query) }, { $sort: debtOrder(query) },
    { $lookup: { from: "finance_entries", localField: "_id", foreignField: "debtId", as: "breakdown", pipeline: [
      { $match: { ...financeVisible, method: { $in: [...paymentMethods] } } },
      { $group: { _id: "$method", amount: { $sum: { $ifNull: ["$settlementUzs", "$amount"] } } } },
    ] } },
  ], { collation: creditorCollation, allowDiskUse: true });
}

export function listDebts(query: DebtQuery, size: number) {
  return findDebts(query).skip((query.page - 1) * size).limit(size + 1).toArray();
}

export function findDebtPayments(id: string) {
  return financeEntries().find({ debtId: id, ...financeVisible },
    { projection: { amount: 1, date: 1, method: 1, currency: 1, usdRate: 1, paymentComment: 1, settlementUzs: 1 } }).sort({ date: -1, _id: -1 });
}

export function debtPayments(id: string) {
  return findDebtPayments(id).limit(25).toArray();
}
