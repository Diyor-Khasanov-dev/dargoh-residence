import "server-only";

import type { Decimal128 } from "mongodb";
import { activeDebt, debts } from "./debt-data";
import { financeVisible, financeUzsAmount } from "./finance-data";
import { paymentMethods, type EntryKind, type PaymentMethod } from "./finance";

type SupplySettlement = {
  amount: bigint;
  paid: bigint;
  methods: PaymentMethod[];
  cash: Record<EntryKind, bigint | null>;
};

export async function supplySettlements(ids: string[]) {
  if (ids.length === 0) return new Map<string, SupplySettlement>();
  const rows = await debts().aggregate<{
    _id: string; amount: Decimal128; paid: Decimal128;
    payments: { _id: { method: PaymentMethod; kind: EntryKind }; uzs: Decimal128; missingRate: number }[];
  }>([
    { $match: { _id: { $in: ids }, supplyId: { $exists: true }, ...activeDebt } },
    { $lookup: { from: "finance_entries", localField: "_id", foreignField: "debtId", as: "payments", pipeline: [
      { $match: { ...financeVisible, method: { $in: [...paymentMethods] }, kind: { $in: ["income", "expense"] } } },
      { $set: { uzs: { $ifNull: ["$settlementUzs", financeUzsAmount(null)] } } },
      { $group: { _id: { method: "$method", kind: "$kind" }, uzs: { $sum: "$uzs" },
        missingRate: { $max: { $cond: [{ $eq: ["$uzs", null] }, 1, 0] } } } },
    ] } },
    { $project: { amount: 1, paid: 1, payments: 1 } },
  ]).toArray();
  return new Map(rows.map(row => {
    const cash: SupplySettlement["cash"] = { income: BigInt(0), expense: BigInt(0) };
    for (const payment of row.payments) {
      const kind = payment._id.kind;
      const previous = cash[kind];
      cash[kind] = payment.missingRate || previous === null ? null : previous + BigInt(payment.uzs.toString());
    }
    return [row._id, {
      amount: BigInt(row.amount.toString()), paid: BigInt(row.paid.toString()), cash,
      methods: paymentMethods.filter(method => row.payments.some(value => value._id.method === method)),
    }];
  }));
}
