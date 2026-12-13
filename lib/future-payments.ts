import { tableOrder } from "./table-query";
import { parseAmount, paymentMethods } from "./finance";
import { isEmploymentDate } from "./workers";

export const bankFuturePaymentsPath = "/dashboard/bank/future-payments";
export const futurePaymentsPath = "/dashboard/future-payments";
export const futurePaymentOrders = ["deadlineAscending", "deadlineDescending", "startAscending", "startDescending", "largest"] as const;
export const paymentStatuses = ["paymentPlanned", "paymentOverdue", "paymentDueSoon", "paymentRegistered"] as const;
export type FuturePaymentStatus = typeof paymentStatuses[number];

export function paymentAmountBound(value: string) {
  if (/^0{1,12}(?:[.,]0{1,2})?$/.test(value)) return BigInt(0);
  return parseAmount(value);
}

export function parsePaymentQuery(params: Record<string, unknown>) {
  const text = (key: string) => typeof params[key] === "string" ? params[key].trim() : "";
  const date = (key: string) => isEmploymentDate(text(key)) ? text(key) : "";
  const amount = (key: string) => paymentAmountBound(text(key)) !== null ? text(key) : "";
  return {
    page: /^\d{1,5}$/.test(text("page")) ? Math.max(1, Number(text("page"))) : 1,
    q: text("q").slice(0, 80), purpose: text("purpose").slice(0, 120), seller: text("seller").slice(0, 120), category: text("category").slice(0, 80),
    from: date("from"), to: date("to"), min: amount("min"), max: amount("max"),
    order: tableOrder(futurePaymentOrders, params.order),
    method: paymentMethods.find((value) => value === params.method),
    status: paymentStatuses.find((value) => value === params.status),
  };
}

export type PaymentQuery = ReturnType<typeof parsePaymentQuery>;

export function paymentUrl(query?: PaymentQuery, id?: string) {
  const params = new URLSearchParams();
  if (query) for (const [key, value] of Object.entries(query)) {
    if (value && (key !== "page" || value !== 1)) params.set(key, String(value));
  }
  if (id) params.set("payment", id);
  return params.size ? `${futurePaymentsPath}?${params}` : futurePaymentsPath;
}

export function paymentStatus(payment: { dueDate: string; registeredDate?: string }, today: string): FuturePaymentStatus {
  return payment.registeredDate ? "paymentRegistered" : payment.dueDate < today ? "paymentOverdue" : "paymentPlanned";
}

export function paymentDeadlineIn(today: string, days: number) {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
