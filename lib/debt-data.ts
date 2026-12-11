import "server-only";

import { Decimal128, type Filter, type Sort } from "mongodb";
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

export const creditorCollation = { locale: "en", strength: 2 };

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

const zero = Decimal128.fromString("0");
type CreditorAccount = Pick<DebtRecord, "creditor" | "date" | "amount" | "paid"> & { _id: string };

function creditorAccounts(query: DebtQuery) {
  const regex = query.q ? new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : null;
  const creditor = query.creditor ? { creditor: query.creditor } : {};
  return debts().aggregate<CreditorAccount>([
    { $match: { ...creditor, $or: [activeDebt, { paid: { $gt: 0 } }] } },
    { $project: {
      creditor: 1, date: 1, paid: 1,
      amount: { $cond: [{ $eq: [{ $type: "$deletedAt" }, "missing"] }, "$amount", zero] },
      ...(regex ? { matches: { $or: ["$creditor", "$purpose"].map(input => ({ $regexMatch: { input, regex } })) } } : {}),
    } },
    { $unionWith: { coll: "finance_entries", pipeline: [
      { $match: { ...financeVisible, creditorPayment: query.creditor ?? { $exists: true } } },
      { $project: { creditor: "$creditorPayment", date: 1, paid: "$settlementUzs", amount: { $literal: zero },
        ...(regex ? { matches: { $regexMatch: { input: "$creditorPayment", regex } } } : {}),
      } },
    ] } },
    { $sort: { date: -1, _id: -1 } },
    { $group: { _id: "$creditor", creditor: { $first: "$creditor" }, date: { $first: "$date" },
      amount: { $sum: "$amount" }, paid: { $sum: "$paid" },
      ...(regex ? { matches: { $max: "$matches" } } : {}),
    } },
    ...(regex ? [{ $match: { matches: true } }] : []),
    ...(query.status ? [{ $match: categoryFilters[query.status] }] : []),
    { $unset: "matches" },
  ], { collation: creditorCollation, allowDiskUse: true });
}

export function findCreditors(query: DebtQuery) {
  return creditorAccounts(query).sort(debtOrder(query));
}

export function listCreditors(query: DebtQuery, size: number) {
  return findCreditors(query).skip((query.page - 1) * size).limit(size + 1).toArray();
}

export function creditorAccount(creditor: string) {
  return creditorAccounts({ creditor, page: 1, q: "" }).next();
}

export function creditorPayments(creditor: string) {
  return financeEntries().find({ creditorPayment: creditor, ...financeVisible },
    { collation: creditorCollation, projection: { amount: 1, date: 1, method: 1, currency: 1, usdRate: 1, paymentComment: 1, settlementUzs: 1 } })
    .sort({ date: -1, _id: -1 });
}

export async function creditorPaymentTotals(creditor: string) {
  const groups = await financeEntries().aggregate<{ _id: PaymentMethod; amount: Decimal128 }>([
    { $match: { ...financeVisible, method: { $in: [...paymentMethods] }, $or: [{ creditorPayment: creditor }, { debtId: { $exists: true } }] } },
    { $lookup: { from: "debts", localField: "debtId", foreignField: "_id", as: "linked", pipeline: [
      { $match: { creditor } }, { $project: { _id: 1 } },
    ] } },
    { $match: { $or: [{ creditorPayment: creditor }, { "linked.0": { $exists: true } }] } },
    { $group: { _id: "$method", amount: { $sum: { $ifNull: ["$settlementUzs", "$amount"] } } } },
  ], { collation: creditorCollation }).toArray();
  return paymentMethods.map(method => BigInt(groups.find(group => group._id === method)?.amount.toString() ?? "0"));
}

export async function allCreditorPayments() {
  const rows = await financeEntries().aggregate<{ _id: { creditor: string; method: PaymentMethod }; amount: Decimal128 }>([
    { $match: { ...financeVisible, method: { $in: [...paymentMethods] }, $or: [{ creditorPayment: { $exists: true } }, { debtId: { $exists: true } }] } },
    { $lookup: { from: "debts", localField: "debtId", foreignField: "_id", as: "linked", pipeline: [{ $project: { creditor: 1 } }] } },
    { $project: { creditor: { $ifNull: ["$creditorPayment", { $arrayElemAt: ["$linked.creditor", 0] }] },
      method: 1, amount: { $ifNull: ["$settlementUzs", "$amount"] } } },
    { $match: { creditor: { $type: "string" } } },
    { $group: { _id: { creditor: "$creditor", method: "$method" }, amount: { $sum: "$amount" } } },
  ], { collation: creditorCollation, allowDiskUse: true }).toArray();
  const payments = new Map<string, Partial<Record<PaymentMethod, bigint>>>();
  for (const { _id, amount } of rows) {
    const key = _id.creditor.toLocaleLowerCase("en");
    const methods = payments.get(key) ?? {};
    methods[_id.method] = BigInt(amount.toString());
    payments.set(key, methods);
  }
  return payments;
}

export async function creditorOutstandingTotal(query: DebtQuery) {
  const total = await creditorAccounts(query).group<{ amount: Decimal128 }>({
    _id: null, amount: { $sum: { $max: [zero, { $subtract: ["$amount", "$paid"] }] } },
  }).next();
  return BigInt(total?.amount.toString() ?? "0");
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
