import { findPayments, listPaymentCategories, remainingPaymentAmount } from "@/lib/future-payment-data";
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
  if (!query.category && !query.seller && !query.status && !query.q && !query.purpose && !query.method && !query.from && !query.to && !query.min && !query.max && !query.order) {
    return tableWorkbook(request, "dargoh-payment-categorys", t.paymentCategories, [
      { header: t.paymentCategory, width: 38 }, { header: t.paymentUnpaidTotal, width: 24 }, { header: t.status, width: 24 },
    ], workbookRows(listPaymentCategories(today), seller => {
      const total = BigInt(seller.total.toString());
      return [seller._id, excelMoney(total), t[seller.overdue ? "paymentOverdue" : total > BigInt(0) ? "paymentPlanned" : "paymentCategoryClear"]];
    }));
  }
  return tableWorkbook(request, "dargoh-future-payments", t.futurePayments, [
    { header: t.paymentPurpose, width: 38 }, { header: t.paymentPayee, width: 28 },
    { header: t.paymentCategory, width: 22 }, { header: t.paymentStartDate, width: 18 }, { header: t.paymentEndDate, width: 18 },
    { header: `${t.amount} (UZS)`, width: 22, style: { numFmt: "#,##0.00" } },
    { header: t.amount, width: 22 }, { header: t.usdRate, width: 20 },
    { header: t.paymentComment, width: 32 }, { header: t.paymentMethod, width: 23 }, { header: t.status, width: 18 }, { header: t.paymentActualDate, width: 20 },
    { header: t.paymentPaidSoFar, width: 22 }, { header: t.paymentRemaining, width: 22 },
  ], workbookRows(findPayments(query, today), (payment) => {
    const source = payment.sourceAmount == null ? null : BigInt(payment.sourceAmount.toString());
    const amount = payment.usdRate && source !== null ? toUzsMinorUnits(source, payment.usdRate) : BigInt(payment.amount.toString());
    return [
    payment.purpose, payment.payee, payment.category, payment.startDate ?? payment.dueDate, payment.dueDate, excelMoney(amount),
    payment.usdRate ? source === null ? null : excelMoney(source, "USD") : excelMoney(amount),
    payment.usdRate ? { value: Number(rateField(payment.usdRate)), numFmt: '#,##0.00## "UZS"' } : null, payment.paymentComment ?? "",
    payment.splitAmounts ? t.splitPayment : payment.method ? t[payment.method] : t.paymentMethodUnspecified, t[paymentStatus(payment, today)], payment.registeredDate ?? "",
    excelMoney(payment.paidAmount ? BigInt(payment.paidAmount.toString()) : payment.registeredDate ? amount : BigInt(0)),
    excelMoney(payment.registeredDate ? BigInt(0) : remainingPaymentAmount(payment)),
    ];
  }));
}
