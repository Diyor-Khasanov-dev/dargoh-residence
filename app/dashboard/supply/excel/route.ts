import { operationTemplate } from "@/lib/operation-workbook";
import { excelMoney } from "@/lib/finance-excel";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { unitScale, type Unit } from "@/lib/quantity";
import { findSupply, requireSupplier, requireSupplyAccess } from "@/lib/supply-data";
import { canViewSupplyMoney, supplyQuery, type SupplyExpense } from "@/lib/supply";
import { supplyReportRow, supplyReportUnits } from "@/lib/supply-report";
import { supplySettlements } from "@/lib/supply-settlements";
import { tableWorkbook } from "@/lib/table-export";
import { transportFields } from "@/lib/warehouse";

function money(value: bigint | null) {
  return value === null ? null : excelMoney(value);
}

function footerMoney(value: bigint | null) {
  const amount = money(value);
  return typeof amount === "number" ? { value: amount, numFmt: "#,##0.00" } : amount ?? "—";
}

function sum(current: bigint | null, next: bigint | null) {
  return current === null || next === null ? null : current + next;
}

function excelQuantity(value: bigint, unit: Unit) {
  const scale = BigInt(unitScale(unit));
  if (value < BigInt("1000000000000000")) return Number(value) / Number(scale);
  if (scale === BigInt(1)) return value.toString();
  return `${value / scale}.${(value % scale).toString().padStart(3, "0")}`;
}

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  if (query.get("template") === "1") {
    await requireSupplier();
    return operationTemplate(request, "supply", await getLocale());
  }
  const actor = await requireSupplyAccess();
  const t = messages[await getLocale()];
  const entries = findSupply(actor, supplyQuery(Object.fromEntries(query)));
  const showMoney = canViewSupplyMoney(actor.role);
  const totalQuantity = new Map(supplyReportUnits.map(unit => [unit, BigInt(0)]));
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
      const status = entry.verifiedAt ? "verified" : "unverified";
      totals.rows++;
      totals[status]++;
      if (amounts) totals.purchases = sum(totals.purchases, amounts.uzs);
      if (debt && entry.debtId && !countedDebts.has(entry.debtId)) {
        countedDebts.add(entry.debtId);
        totals.paid += debt.paid;
        totals.payable += debt.amount - debt.paid;
        totals.income = sum(totals.income, debt.cash.income);
        totals.expense = sum(totals.expense, debt.cash.expense);
      }
      yield [entry.number, entry.date, entry.product, ...transportFields.map(key => entry.transport?.[key]),
        ...measurements.flatMap(({ unit, quantity, usd, uzs }) => {
          if (quantity !== null) totalQuantity.set(unit, (totalQuantity.get(unit) ?? BigInt(0)) + BigInt(quantity));
          return [quantity === null ? null : quantity / unitScale(unit), ...(showMoney ? [money(usd), money(uzs)] : [])];
        }),
        ...(amounts ? [money(amounts.uzs), money(amounts.usd), debt?.methods.map(method => t[method]).join(", "),
          debt ? excelMoney(debt.paid) : null, debt ? excelMoney(debt.amount - debt.paid) : null] : []),
        entry.note, entry.from, entry.recipientName, entry.invoice ? t.invoiceAttached : "", t[status],
      ];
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
    if (batch.length > 0) yield* batchRows(batch);
  }

  const unitLabel = (unit: Unit) => t.excelTotalUnit.replace("{unit}", t[unit]);
  const measures = supplyReportUnits.flatMap(unit => [
    { header: unitLabel(unit), width: 18 },
    ...(showMoney ? (["USD", "UZS"] as const).map(currency => ({
      header: t.excelUnitPrice.replace("{unit}", t[unit]).replace("{currency}", currency), width: 18,
    })) : []),
  ]);
  const footerRow = (label: string, value?: string | number | ReturnType<typeof footerMoney>) => [null, null, label, value];
  const uzsLabel = (label: string) => `${label} (UZS)`;

  return tableWorkbook(request, "dargoh-supply", t.supply, [
    { header: "№", width: 10 }, { header: t.date, width: 16 }, { header: t.purchaseProduct, width: 42 },
    ...transportFields.map(key => ({ header: t[key], width: 22 })),
    ...measures,
    ...(showMoney ? [uzsLabel(t.supplyTotal), `${t.supplyTotal} (USD)`, t.paymentMethod,
      uzsLabel(t.legacyDebtPaid), uzsLabel(t.legacyDebtBalance)].map(header => ({ header, width: 22 })) : []),
    ...[t.requestNote, t.supplyFrom, t.supplyRecipient, t.supplyInvoice, t.status].map(header => ({ header, width: 24 })),
  ], rows(), {
    groups: [{ start: 7, end: 6 + measures.length, label: t.quantity }],
    footer: () => [
      [], footerRow(t.supplyReportTotals), footerRow(t.supplyReportMeasure, t.supplyReportAmount),
      footerRow(t.supplyReportRows, totals.rows), footerRow(t.verified, totals.verified), footerRow(t.unverified, totals.unverified),
      ...supplyReportUnits.map(unit => footerRow(unitLabel(unit), excelQuantity(totalQuantity.get(unit) ?? BigInt(0), unit))),
      ...(showMoney ? [
        footerRow(uzsLabel(t.supplyPurchaseTotal), footerMoney(totals.purchases)),
        footerRow(uzsLabel(t.legacyDebtPaid), footerMoney(totals.paid)),
        footerRow(uzsLabel(t.legacyDebtBalance), footerMoney(totals.payable)),
        [], footerRow(t.supplyCashFlow),
        footerRow(uzsLabel(t.totalIncome), footerMoney(totals.income)),
        footerRow(uzsLabel(t.totalExpense), footerMoney(totals.expense)),
        footerRow(uzsLabel(t.totalBalance), footerMoney(totals.income === null || totals.expense === null ? null : totals.income - totals.expense)),
      ] : []),
    ],
  });
}
