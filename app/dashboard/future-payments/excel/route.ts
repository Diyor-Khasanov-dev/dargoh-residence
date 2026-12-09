import { findPayments } from "@/lib/future-payment-data";
import { requireFinance } from "@/lib/finance-data";
import { rateField } from "@/lib/finance";
import { excelMoney } from "@/lib/finance-excel";
import { parsePaymentQuery, paymentStatus } from "@/lib/future-payments";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { tableWorkbook, workbookRows } from "@/lib/table-export";
import { employmentToday } from "@/lib/workers";

export async function GET(request: Request) {
  await requireFinance();
  const t = messages[await getLocale()];
  const today = employmentToday();
  const query = parsePaymentQuery(Object.fromEntries(new URL(request.url).searchParams));
  return tableWorkbook(request, "dargoh-future-payments", t.futurePayments, [
    { header: t.paymentPurpose, width: 38 }, { header: t.paymentPayee, width: 28 },
    { header: t.paymentCategory, width: 22 }, { header: t.paymentDeadline, width: 18 },
    { header: `${t.amount} (UZS)`, width: 22, style: { numFmt: "#,##0.00" } },
    { header: t.currency, width: 12 }, { header: t.amount, width: 20 }, { header: t.usdRate, width: 20 },
    { header: t.paymentComment, width: 32 }, { header: t.paymentMethod, width: 23 }, { header: t.status, width: 18 }, { header: t.paymentActualDate, width: 20 },
  ], workbookRows(findPayments(query, today), (payment) => [
    payment.purpose, payment.payee, payment.category, payment.dueDate, excelMoney(BigInt(payment.amount.toString())),
    payment.usdRate ? "USD" : "UZS", excelMoney(BigInt((payment.sourceAmount ?? payment.amount).toString()), payment.usdRate ? "USD" : "UZS"),
    payment.usdRate ? Number(rateField(payment.usdRate)) : "", payment.paymentComment ?? "",
    payment.method ? t[payment.method] : t.paymentMethodUnspecified, t[paymentStatus(payment, today)], payment.registeredDate ?? "",
  ]));
}
