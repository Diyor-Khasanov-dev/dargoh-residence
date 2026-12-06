import "server-only";

import type { Decimal128 } from "mongodb";
import { debts } from "./debt-data";
import { paymentMethods, type PaymentMethod } from "./finance";

export async function supplySettlements(ids: string[]) {
  if (ids.length === 0) return new Map<string, { amount: bigint; paid: bigint; methods: PaymentMethod[] }>();
  const rows = await debts().aggregate<{
    _id: string; amount: Decimal128; paid: Decimal128; methods: { _id: PaymentMethod }[];
  }>([
    { $match: { _id: { $in: ids }, supplyId: { $exists: true }, deletedAt: { $exists: false } } },
    { $lookup: { from: "finance_entries", localField: "_id", foreignField: "debtId", as: "methods", pipeline: [
      { $match: { deletedAt: { $exists: false }, method: { $in: [...paymentMethods] } } },
      { $group: { _id: "$method" } },
    ] } },
    { $project: { amount: 1, paid: 1, methods: 1 } },
  ]).toArray();
  return new Map(rows.map(row => [row._id, {
    amount: BigInt(row.amount.toString()), paid: BigInt(row.paid.toString()),
    methods: paymentMethods.filter(method => row.methods.some(value => value._id === method)),
  }]));
}
