import { creditorHistory } from "@/lib/debt-data";
import { debtAmounts, parseDebtQuery } from "@/lib/debts";
import { paymentMethods } from "@/lib/finance";
import { requireFinance } from "@/lib/finance-data";
import { excelMoney } from "@/lib/finance-excel";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { tableWorkbook } from "@/lib/table-export";

export async function GET(request: Request) {
  await requireFinance();
  const t = messages[await getLocale()];
  const query = parseDebtQuery(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.creditor) return new Response(null, { status: 400 });
  const headings = [t.debtAmount, t.debtPaid, ...paymentMethods.map(method => `${t.debtPaid} · ${t[method]}`), t.debtOutstanding, t.debtExcess];
  const totals = { amount: BigInt(0), paid: BigInt(0), cash: BigInt(0), transfer: BigInt(0), other: BigInt(0) };
  async function* rows() {
    for await (const entry of creditorHistory(query)) {
      const amount = BigInt(entry.amount.toString());
      const paid = BigInt(entry.paid.toString());
      const debt = debtAmounts(amount, paid);
      const breakdown = paymentMethods.map(method => {
        const amount = BigInt(entry.breakdown.find(group => group._id === method)?.amount.toString() ?? "0");
        totals[method] += amount;
        return amount;
      });
      totals.amount += amount;
      totals.paid += paid;
      yield [entry.creditor, entry.purpose, entry.date,
        ...[amount, paid, ...breakdown, debt.outstanding, debt.overpayment].map(excelMoney), t[debt.status]];
    }
  }

  return tableWorkbook(request, "dargoh-creditor-history", t.creditorHistory, [
    { header: t.creditor, width: 28 }, { header: t.debtPurpose, width: 35 }, { header: t.date, width: 14 },
    ...headings.map(header => ({ header: `${header} (UZS)`, width: 28, style: { numFmt: "#,##0.00" } })),
    { header: t.status, width: 20 },
  ], rows(), { footer: () => {
    const debt = debtAmounts(totals.amount, totals.paid);
    return [[], [t.totalLabel, query.creditor, "", ...[
      totals.amount, totals.paid, ...paymentMethods.map(method => totals[method]), debt.outstanding, debt.overpayment,
    ].map(excelMoney)]];
  } });
}
