import "server-only";

import type { SupplyExpense } from "./supply";
import { supplyReportRow, supplyReportUnits } from "./supply-report";
import { supplySettlements } from "./supply-settlements";

function sum(current: bigint | null, next: bigint | null) {
  return current === null || next === null ? null : current + next;
}

export function supplyReport(entries: AsyncIterable<SupplyExpense>, showMoney: boolean) {
  const quantities = new Map(supplyReportUnits.map(unit => [unit, BigInt(0)]));
  const countedDebts = new Set<string>();
  const totals = {
    rows: 0, verified: 0, unverified: 0,
    purchases: BigInt(0) as bigint | null, paid: BigInt(0), payable: BigInt(0),
    income: BigInt(0) as bigint | null, expense: BigInt(0) as bigint | null,
  };

  async function* batchRows(batch: SupplyExpense[]) {
    const settlements = await supplySettlements(showMoney ? batch.flatMap(entry => entry.debtId ? [entry.debtId] : []) : []);
    for (const entry of batch) {
      const { amounts, measurements } = supplyReportRow(entry, showMoney);
      const debt = entry.debtId ? settlements.get(entry.debtId) : undefined;
      const status: "verified" | "unverified" = entry.verifiedAt ? "verified" : "unverified";
      totals.rows++;
      totals[status]++;
      for (const { unit, quantity } of measurements) {
        if (quantity !== null) quantities.set(unit, (quantities.get(unit) ?? BigInt(0)) + BigInt(quantity));
      }
      if (amounts) totals.purchases = sum(totals.purchases, amounts.uzs);
      if (debt && entry.debtId && !countedDebts.has(entry.debtId)) {
        countedDebts.add(entry.debtId);
        totals.paid += debt.paid;
        totals.payable += debt.amount - debt.paid;
        totals.income = sum(totals.income, debt.cash.income);
        totals.expense = sum(totals.expense, debt.cash.expense);
      }
      yield { entry, amounts, measurements, debt, status };
    }
  }

  async function* rows() {
    let batch: SupplyExpense[] = [];
    for await (const entry of entries) {
      batch.push(entry);
      if (batch.length === 50) {
        yield* batchRows(batch);
        batch = [];
      }
    }
    if (batch.length) yield* batchRows(batch);
  }

  return { rows: rows(), totals, quantities };
}
