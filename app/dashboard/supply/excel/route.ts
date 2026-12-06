import { rateField, toUzsMinorUnits } from "@/lib/finance";
import { excelMoney } from "@/lib/finance-excel";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { unitScale } from "@/lib/quantity";
import { findSupply, requireSupplyAccess } from "@/lib/supply-data";
import { supplyOrders, supplyStatuses, supplyTotal } from "@/lib/supply";
import { tableWorkbook, workbookRows } from "@/lib/table-export";
import { tableOrder } from "@/lib/table-query";

export async function GET(request: Request) {
  const actor = await requireSupplyAccess();
  const t = messages[await getLocale()];
  const query = new URL(request.url).searchParams;
  const entries = findSupply(actor, tableOrder(supplyOrders, query.get("order")), tableOrder(supplyStatuses, query.get("status")));
  return tableWorkbook(request, "dargoh-supply", t.supply, [
    { header: t.supplyNumber, width: 12 }, { header: t.date, width: 16 }, { header: t.purchaseProduct, width: 30 },
    { header: t.quantity, width: 16 }, { header: t.unit, width: 18 }, { header: t.unitPrice, width: 25 },
    { header: t.supplyTotal, width: 23 }, { header: t.currency, width: 12 }, { header: t.usdRate, width: 18 }, { header: `${t.supplyTotal} (UZS)`, width: 23 }, { header: t.supplyFrom, width: 28 },
    { header: t.supplyRecipient, width: 25 }, { header: t.supplyInvoice, width: 20 }, { header: t.status, width: 20 },
  ], workbookRows(entries, (entry) => [
    entry.number, entry.date, entry.product, entry.quantity / unitScale(entry.unit), t[entry.unit],
    excelMoney(BigInt(entry.price)), excelMoney(supplyTotal(entry.quantity, unitScale(entry.unit), entry.price)),
    entry.currency ?? "UZS", entry.usdRate ? Number(rateField(entry.usdRate)) : "",
    excelMoney(entry.usdRate ? toUzsMinorUnits(supplyTotal(entry.quantity, unitScale(entry.unit), entry.price), entry.usdRate) : supplyTotal(entry.quantity, unitScale(entry.unit), entry.price)),
    entry.from, entry.recipientName, entry.invoice ? t.invoiceAttached : "", entry.verifiedAt ? t.verified : t.unverified,
  ]));
}
