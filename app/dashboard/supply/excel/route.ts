import { operationTemplate } from "@/lib/operation-workbook";
import { toUzsMinorUnits } from "@/lib/finance";
import { excelMoney } from "@/lib/finance-excel";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { unitScale } from "@/lib/quantity";
import { findSupply, requireSupplier, requireSupplyAccess } from "@/lib/supply-data";
import { supplyAmount, supplyMeasurements, supplyOrders, supplyStatuses, type SupplyExpense } from "@/lib/supply";
import { supplySettlements } from "@/lib/supply-settlements";
import { tableWorkbook } from "@/lib/table-export";
import { tableOrder } from "@/lib/table-query";
import { transportFields } from "@/lib/warehouse";

const measures = ["kg", "meter", "liter", "cubicMeter", "pieces"] as const;

export async function GET(request: Request) {
  if (new URL(request.url).searchParams.get("template") === "1") {
    await requireSupplier();
    return operationTemplate(request, "supply", await getLocale());
  }
  const actor = await requireSupplyAccess();
  const t = messages[await getLocale()];
  const query = new URL(request.url).searchParams;
  const entries = findSupply(actor, tableOrder(supplyOrders, query.get("order")), tableOrder(supplyStatuses, query.get("status")));
  const showDebt = actor.role !== "warehouseman";

  async function* batchRows(batch: SupplyExpense[]) {
    const settlements = await supplySettlements(showDebt ? batch.flatMap(entry => entry.debtId ? [entry.debtId] : []) : []);
    for (const entry of batch) {
      const total = supplyAmount(entry);
      const usd = entry.currency === "USD" ? total : null;
      const uzs = entry.usdRate ? toUzsMinorUnits(total, entry.usdRate) : total;
      const quantities = supplyMeasurements(entry);
      const debt = entry.debtId ? settlements.get(entry.debtId) : undefined;
      yield [entry.number, entry.date, entry.product, ...transportFields.map(key => entry.transport?.[key]),
        ...measures.flatMap(unit => {
          const quantity = quantities[unit];
          if (quantity === undefined) return [null, null, null];
          const unitPrice = (amount: bigint) => excelMoney((amount * BigInt(unitScale(unit)) + BigInt(quantity) / BigInt(2)) / BigInt(quantity));
          return [quantity / unitScale(unit), usd === null ? null : unitPrice(usd), unitPrice(uzs)];
        }),
        excelMoney(uzs), usd === null ? null : excelMoney(usd),
        ...(showDebt ? [debt?.methods.map(method => t[method]).join(", "), debt ? excelMoney(debt.paid) : null,
          debt ? excelMoney(debt.amount - debt.paid) : null] : []),
        entry.note, entry.from, entry.recipientName, entry.invoice ? t.invoiceAttached : "", entry.debtId ? t.supplyPosted : entry.verifiedAt ? t.verified : t.unverified,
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

  return tableWorkbook(request, "dargoh-supply", t.supply, [
    { header: "№", width: 10 }, { header: t.date, width: 16 }, { header: t.purchaseProduct, width: 30 },
    ...transportFields.map(key => ({ header: t[key], width: 22 })),
    ...measures.flatMap(unit => [t.excelTotalUnit.replace("{unit}", t[unit]), ...["USD", "UZS"].map(currency => t.excelUnitPrice.replace("{unit}", t[unit]).replace("{currency}", currency))].map(header => ({ header, width: 18 }))),
    { header: `${t.supplyTotal} (UZS)`, width: 22 }, { header: `${t.supplyTotal} (USD)`, width: 22 },
    ...(showDebt ? [t.paymentMethod, `${t.legacyDebtPaid} (UZS)`, `${t.legacyDebtBalance} (UZS)`].map(header => ({ header, width: 22 })) : []),
    ...[t.requestNote, t.supplyFrom, t.supplyRecipient, t.supplyInvoice, t.status].map(header => ({ header, width: 24 })),
  ], rows(), { groups: [{ start: 7, end: 21, label: t.quantity }] });
}
