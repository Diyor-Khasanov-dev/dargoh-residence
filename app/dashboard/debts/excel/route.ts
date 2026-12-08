import { operationTemplate } from "@/lib/operation-workbook";
import { creditorAccount, creditorHistory, creditorPayments, creditorPaymentTotals } from "@/lib/debt-data";
import { debtAmounts, parseDebtQuery } from "@/lib/debts";
import { paymentMethods } from "@/lib/finance";
import { requireAccountant, requireFinance } from "@/lib/finance-data";
import { excelMoney } from "@/lib/finance-excel";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { tableWorkbook } from "@/lib/table-export";

export async function GET(request: Request) {
  if (new URL(request.url).searchParams.get("template") === "1") {
    await requireAccountant();
    return operationTemplate(request, "debts", await getLocale());
  }
  await requireFinance();
  const t = messages[await getLocale()];
  const query = parseDebtQuery(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.creditor) return new Response(null, { status: 400 });
  const headings = [t.debtAmount, t.debtPaid, ...paymentMethods.map(method => `${t.debtPaid} · ${t[method]}`), t.debtOutstanding, t.debtExcess];
  const [account, methodTotals] = await Promise.all([creditorAccount(query.creditor), creditorPaymentTotals(query.creditor)]);
  if (!account) return new Response(null, { status: 404 });
  const creditor = account.creditor;
  const amount = BigInt(account.amount.toString());
  const paid = BigInt(account.paid.toString());
  const balance = debtAmounts(amount, paid);
  async function* rows() {
    for await (const entry of creditorHistory(query)) {
      const amount = BigInt(entry.amount.toString());
      const paid = BigInt(entry.paid.toString());
      const breakdown = paymentMethods.map(method => BigInt(entry.breakdown.find(group => group._id === method)?.amount.toString() ?? "0"));
      yield [entry.creditor, entry.purpose, entry.date,
        ...[amount, paid, ...breakdown].map(excelMoney)];
    }
    for await (const payment of creditorPayments(creditor)) {
      const value = BigInt(payment.settlementUzs?.toString() ?? "0");
      yield [creditor, t.creditorPaymentRow, payment.date, null, excelMoney(value),
        ...paymentMethods.map(method => method === payment.method ? excelMoney(value) : null),
        null, null, payment.paymentComment ?? ""];
    }
  }

  return tableWorkbook(request, "dargoh-creditor-history", t.creditorHistory, [
    { header: t.creditor, width: 28 }, { header: t.debtPurpose, width: 35 }, { header: t.date, width: 14 },
    ...headings.map(header => ({ header: `${header} (UZS)`, width: 28, style: { numFmt: "#,##0.00" } })),
    { header: t.paymentComment, width: 30 },
  ], rows(), { footer: () => {
    return [[], [t.creditorTotals, creditor, "", ...[
      amount, paid, ...methodTotals, balance.outstanding, balance.overpayment,
    ].map(excelMoney)]];
  } });
}
