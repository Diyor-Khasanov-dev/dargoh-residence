import "server-only";

import { Decimal128, type Filter, type Sort } from "mongodb";
import { notFound, redirect } from "next/navigation";
import { authCollections, getDatabase } from "./database";
import { canViewFinance, canViewLedger, financeSummaryBounds, rateScale, toUzsMinorUnits, type OpeningBalances, type Currency, type EntryKind, type FinanceQuery, type FinanceSort, type PaymentMethod } from "./finance";
import { employmentToday } from "./workers";
import { getSession } from "./session";

type FinanceRecord = {
  _id: string;
  name: string;
  kind: EntryKind;
  method: PaymentMethod;
  paymentComment?: string;
  amount: Decimal128;
  currency?: Currency | "USDT";
  usdRate?: number | null;
  counterparty?: string;
  usdtRate?: number | null;
  date: string;
  revision: number;
  createdAt: Date;
  createdBy: string;
  treasury?: true;
  updatedAt: Date;
  updatedBy: string;
  debtId?: string;
  creditorPayment?: string;
  settlementUzs?: Decimal128;
  futurePaymentId?: string;
  payrollKey?: string;
  payrollKind?: "advance" | "salary";
  deletedAt?: Date;
  deletedBy?: string;
};

export type FinanceEntry = Pick<FinanceRecord, "_id" | "name" | "kind" | "method" | "paymentComment" | "date" | "revision" | "counterparty" | "debtId" | "creditorPayment" | "futurePaymentId" | "payrollKey" | "treasury"> & { amount: string; currency: Currency; usdRate: number | null };
const projection = { name: 1, kind: 1, method: 1, paymentComment: 1, amount: 1, currency: 1, counterparty: 1, usdRate: 1, usdtRate: 1, date: 1, revision: 1, debtId: 1, creditorPayment: 1, futurePaymentId: 1, payrollKey: 1, treasury: 1, createdBy: 1 } as const;
const sortOrders: Record<Exclude<FinanceSort, "largest" | "smallest">, Sort> = {
  newest: { date: -1, _id: -1 },
  oldest: { date: 1, _id: 1 },
  name: { name: 1, _id: 1 },
};

export const financeVisible = { deletedAt: { $exists: false } } as const;
const financeUnlinked = { ...financeVisible, debtId: { $exists: false }, creditorPayment: { $exists: false }, futurePaymentId: { $exists: false }, payrollKey: { $exists: false } } as const;

export async function financeMutationFilter(actor: { _id: string; role: string }): Promise<Filter<FinanceRecord>> {
  if (actor.role === "treasurer") return { ...financeUnlinked, method: "transfer", createdBy: actor._id };
  if (actor.role === "accountant") return { ...financeUnlinked, treasury: { $ne: true }, createdBy: { $nin: [...await treasuryActors()] } };
  return { _id: { $in: [] } };
}

export function financeEntries() {
  return getDatabase().collection<FinanceRecord>("finance_entries");
}

export async function requireLedger() {
  const session = await getSession();
  if (!session) redirect("/");
  if (!canViewLedger(session.role)) notFound();
  return session;
}

export async function requireFinance() {
  const session = await getSession();
  if (!session) redirect("/");
  if (!canViewFinance(session.role)) notFound();
  return session;
}

function toEntry({ _id, name, kind, method, paymentComment, amount, currency, counterparty, usdRate, usdtRate, date, revision, debtId, creditorPayment, futurePaymentId, payrollKey, treasury }: FinanceRecord, legacyUsdRate: number | null): FinanceEntry {
  const isLegacyUsdt = currency === "USDT";
  return {
    _id, name, kind, method, paymentComment, counterparty, date, revision, debtId, creditorPayment, futurePaymentId, payrollKey, treasury,
    amount: isLegacyUsdt && usdtRate ? toUzsMinorUnits(BigInt(amount.toString()), usdtRate).toString() : amount.toString(),
    currency: currency === "USD" ? "USD" : "UZS",
    usdRate: currency === "USD" ? usdRate ?? legacyUsdRate : null,
  };
}

// Only older USD operations can rely on the last shared rate.
export async function getLegacyUsdRate() {
  const settings = getDatabase().collection<{ _id: "USD_UZS"; rate: number }>("finance_settings");
  return (await settings.findOne({ _id: "USD_UZS" }))?.rate ?? null;
}

export function financeUzsAmount(legacyUsdRate: number | null) {
  const rate = {
    $switch: {
      branches: [
        { case: { $eq: ["$currency", "USDT"] }, then: "$usdtRate" },
        { case: { $eq: ["$currency", "USD"] }, then: { $ifNull: ["$usdRate", legacyUsdRate] } },
      ],
      default: rateScale,
    },
  };
  return { $floor: { $divide: [
    { $add: [{ $multiply: ["$amount", rate] }, rateScale / 2] },
    rateScale,
  ] } };
}

export async function requireAccountant() {
  const session = await requireFinance();
  if (session.role !== "accountant") notFound();
  return session;
}

function financeFilter(query: FinanceQuery): Filter<FinanceRecord> {
  const search = query.q ? new RegExp(query.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") : undefined;
  const bounds = financeSummaryBounds(query, employmentToday());
  const date = bounds ? { ...(bounds.start ? { $gte: bounds.start } : {}), ...(bounds.end ? { $lt: bounds.end } : {}) } : undefined;
  return {
    ...financeVisible, ...(query.kind ? { kind: query.kind } : {}),
    ...(query.method ? { method: query.method } : {}), ...(date ? { date } : {}),
    ...(search ? { $or: [{ name: search }, { counterparty: search }, { paymentComment: search }] } : {}),
  };
}

function financeCursor(query: FinanceQuery, locale: string, legacyUsdRate: number | null, size?: number) {
  const filter = financeFilter(query);
  const skip = size === undefined ? 0 : (query.page - 1) * size;
  if (query.sort === "largest" || query.sort === "smallest") {
    const direction = query.sort === "largest" ? -1 : 1;
    return financeEntries().aggregate<FinanceRecord>([
      { $match: filter },
      { $set: { sortAmount: financeUzsAmount(legacyUsdRate) } },
      { $set: { missingRate: { $eq: ["$sortAmount", null] } } },
      { $sort: { missingRate: 1, sortAmount: direction, date: -1, _id: -1 } },
      ...(size === undefined ? [] : [{ $skip: skip }, { $limit: size + 1 }]),
      { $project: projection },
    ], { allowDiskUse: true });
  }
  const cursor = financeEntries().find(filter, { projection }).sort(sortOrders[query.sort]);
  if (query.sort === "name") cursor.collation({ locale, strength: 2 });
  if (size !== undefined) cursor.skip(skip).limit(size + 1);
  return cursor;
}

export async function listFinance(query: FinanceQuery, size: number, locale: string, legacyUsdRate: number | null) {
  return (await financeCursor(query, locale, legacyUsdRate, size).toArray()).map((entry) => toEntry(entry, legacyUsdRate));
}

export type FinanceLedgerEntry = FinanceEntry & { editableByTreasurer?: true; balanceUzs: string | null; amountUzs: string | null };

function ledgerCursor(query: FinanceQuery, locale: string, legacyUsdRate: number | null, size?: number, transferOnly = false) {
  const byAmount = query.sort === "largest" || query.sort === "smallest";
  const oldest = query.sort === "oldest";
  const dateOrder = { date: oldest ? 1 : -1, createdAt: oldest ? 1 : -1, _id: oldest ? 1 : -1 } as const;
  const sort: Sort = byAmount ? { missingRate: 1, sortAmount: query.sort === "largest" ? -1 : 1, ...dateOrder }
    : query.sort === "name" ? { name: 1, ...dateOrder } : dateOrder;
  const window = { documents: ["unbounded", "current"] };
  return financeEntries().aggregate<FinanceRecord & { sortAmount: Decimal128 | null; balanceUzs: Decimal128 | null }>([
    { $match: { ...financeFilter(query), ...(transferOnly ? { method: "transfer" } : {}) } },
    { $set: { sortAmount: financeUzsAmount(legacyUsdRate) } },
    { $set: { missingRate: { $eq: ["$sortAmount", null] } } },
    { $setWindowFields: {
      partitionBy: { $eq: ["$method", "other"] },
      sortBy: { date: 1, createdAt: 1, _id: 1 },
      output: {
        cumulative: { $sum: { $cond: [{ $eq: ["$kind", "expense"] }, { $multiply: [-1, "$sortAmount"] }, "$sortAmount"] }, window },
        unrated: { $sum: { $cond: ["$missingRate", 1, 0] }, window },
      },
    } },
    { $sort: sort },
    ...(size === undefined ? [] : [{ $skip: (query.page - 1) * size }, { $limit: size + 1 }]),
    { $project: { ...projection, sortAmount: 1, balanceUzs: { $cond: [{ $gt: ["$unrated", 0] }, null, "$cumulative"] } } },
  ], { allowDiskUse: true, ...(query.sort === "name" ? { collation: { locale, strength: 2 } } : {}) });
}

function ledgerEntry(entry: FinanceRecord & { sortAmount: Decimal128 | null; balanceUzs: Decimal128 | null }, rate: number | null, treasurerId?: string): FinanceLedgerEntry {
  const balance = entry.balanceUzs?.toString().replace(/\.0+$/, "");
  const editableByTreasurer = treasurerId && entry.createdBy === treasurerId && entry.method === "transfer" &&
    !entry.debtId && !entry.futurePaymentId && !entry.creditorPayment && !entry.payrollKey;
  return { ...toEntry(entry, rate), ...(editableByTreasurer ? { editableByTreasurer: true as const } : {}), amountUzs: entry.sortAmount?.toString().replace(/\.0+$/, "") ?? null,
    balanceUzs: balance ?? null };
}


export async function listFinanceLedger(query: FinanceQuery, size: number, locale: string, rate: number | null, transferOnly = false, treasurerId?: string) {
  const [entries, treasurers] = await Promise.all([
    ledgerCursor(query, locale, rate, size, transferOnly).toArray(), treasuryActors(),
  ]);
  return entries.map(entry => ledgerEntry(treasurers.has(entry.createdBy) ? { ...entry, treasury: true } : entry, rate, treasurerId));
}

export async function* exportFinance(query: FinanceQuery, locale: string, rate: number | null, transferOnly = false) {
  for await (const entry of ledgerCursor(query, locale, rate, undefined, transferOnly)) yield ledgerEntry(entry, rate);
}

export async function findFinance(id: string, legacyUsdRate: number | null, transferOnly = false) {
  const entry = await financeEntries().findOne({ _id: id, ...financeVisible, ...(transferOnly ? { method: "transfer" as const } : {}) }, { projection });
  return entry ? toEntry((await treasuryActors()).has(entry.createdBy) ? { ...entry, treasury: true } : entry, legacyUsdRate) : null;
}

export async function financeTotals(bounds: { start?: string; end?: string } | null, legacyUsdRate: number | null, transferOnly = false, filters?: Pick<FinanceQuery, "kind" | "method">) {
  const method = transferOnly ? "transfer" : filters?.method;
  const totals = await financeEntries().aggregate<{
    _id: { kind: EntryKind; method: PaymentMethod }; total: Decimal128 | number; missingRates: number;
  }>([
    { $match: { ...financeVisible, ...(method ? { method } : {}), ...(filters?.kind ? { kind: filters.kind } : {}), ...(bounds ? { date: { ...(bounds.start ? { $gte: bounds.start } : {}), ...(bounds.end ? { $lt: bounds.end } : {}) } } : {}) } },
    { $set: { uzsAmount: financeUzsAmount(legacyUsdRate) } },
    { $group: {
      _id: { kind: "$kind", method: "$method" },
      total: { $sum: "$uzsAmount" },
      missingRates: { $sum: { $cond: [{ $eq: ["$uzsAmount", null] }, 1, 0] } },
    } },
  ]).toArray();

  const empty = () => ({ income: { total: BigInt(0), missingRates: 0 }, expense: { total: BigInt(0), missingRates: 0 } });
  const result = { cash: empty(), transfer: empty(), other: empty() };
  for (const { _id, total, missingRates } of totals) {
    result[_id.method][_id.kind] = { total: BigInt(total.toString().replace(/\.0+$/, "")), missingRates };
  }
  return result;
}

function openingBalanceSettings() {
  return getDatabase().collection<{ _id: "opening_balance"; amounts: Record<PaymentMethod, string> }>("finance_settings");
}

export async function getOpeningBalances(): Promise<OpeningBalances> {
  const record = await openingBalanceSettings().findOne({ _id: "opening_balance" });
  return { cash: BigInt(record?.amounts.cash ?? "0"), transfer: BigInt(record?.amounts.transfer ?? "0"), other: BigInt(record?.amounts.other ?? "0") };
}

export async function setOpeningBalances(amounts: Record<PaymentMethod, string>) {
  await openingBalanceSettings().updateOne({ _id: "opening_balance" }, { $set: { amounts } }, { upsert: true });
}

export async function financeSummaryData(query: FinanceQuery, rate: number | null, transferOnly = false) {
  const bounds = financeSummaryBounds(query, employmentToday());
  const filtered = Boolean(bounds || (!transferOnly && (query.kind || query.method)));
  const [totals, opening, filteredTotals] = await Promise.all([
    financeTotals(null, rate, transferOnly), getOpeningBalances(),
    filtered ? financeTotals(bounds, rate, transferOnly, transferOnly ? undefined : query) : undefined,
  ]);
  return { totals, opening, filtered, filteredTotals: filteredTotals ?? totals };
}

export async function treasuryActors() {
  const accounts = await authCollections().accounts.find({ role: "treasurer" }, { projection: { _id: 1 } }).toArray();
  return new Set(accounts.map(account => account._id));
}
