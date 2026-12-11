import { findPayments } from "@/lib/future-payment-data";
import { requireFinance } from "@/lib/finance-data";
import { rateField, toUzsMinorUnits } from "@/lib/finance";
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
    { header: t.amount, width: 22 }, { header: t.usdRate, width: 20 },
    { header: t.paymentComment, width: 32 }, { header: t.paymentMethod, width: 23 }, { header: t.status, width: 18 }, { header: t.paymentActualDate, width: 20 },
  ], workbookRows(findPayments(query, today), (payment) => {
    const source = payment.sourceAmount == null ? null : BigInt(payment.sourceAmount.toString());
    const amount = payment.usdRate && source !== null ? toUzsMinorUnits(source, payment.usdRate) : BigInt(payment.amount.toString());
    return [
    payment.purpose, payment.payee, payment.category, payment.dueDate, excelMoney(amount),
    payment.usdRate ? source === null ? null : excelMoney(source, "USD") : excelMoney(amount),
    payment.usdRate ? { value: Number(rateField(payment.usdRate)), numFmt: '#,##0.00## "UZS"' } : null, payment.paymentComment ?? "",
    payment.method ? t[payment.method] : t.paymentMethodUnspecified, t[paymentStatus(payment, today)], payment.registeredDate ?? "",
    ];
  }));
}
