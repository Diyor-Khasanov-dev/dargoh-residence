import { tableOrder } from "./table-query";

export const bankDebtsPath = "/dashboard/bank/debts";
export const debtsPath = "/dashboard/debts";
export const debtStatuses = ["debtUnpaid", "debtPartial", "debtSettled", "debtOverpaid"] as const;
export type DebtStatus = typeof debtStatuses[number];
export const debtOrders = ["newest", "oldest", "largest"] as const;
export type DebtQuery = { page: number; status?: DebtStatus; q: string; creditor?: string; order?: typeof debtOrders[number] };

export function parseDebtQuery(values: { page?: unknown; status?: unknown; q?: unknown; creditor?: unknown; order?: unknown }): DebtQuery {
  return {
    page: typeof values.page === "string" && /^\d{1,5}$/.test(values.page) ? Math.max(1, Number(values.page)) : 1,
    order: tableOrder(debtOrders, values.order),
    status: debtStatuses.find((status) => status === values.status),
    creditor: typeof values.creditor === "string" && values.creditor.length <= 120 ? values.creditor.trim() || undefined : undefined,
    q: typeof values.q === "string" ? values.q.trim().slice(0, 80) : "",
  };
}

export function debtUrl(query?: DebtQuery, selection?: string) {
  const params = new URLSearchParams();
  if (query && query.page > 1) params.set("page", String(query.page));
  if (query?.status) params.set("status", query.status);
  if (query?.creditor) params.set("creditor", query.creditor);
  if (query?.q) params.set("q", query.q);
  if (query?.order) params.set("order", query.order);
  if (selection) params.set("debt", selection);
  return params.size ? `${debtsPath}?${params}` : debtsPath;
}

export function creditorUrl(creditor: string, selection?: string) {
  return debtUrl({ creditor, page: 1, q: "" }, selection);
}

export function debtAmounts(amount: bigint, paid: bigint) {
  const delta = amount - paid;
  const zero = BigInt(0);
  return {
    outstanding: delta > zero ? delta : zero,
    overpayment: delta < zero ? -delta : zero,
    status: delta < zero ? "debtOverpaid" : delta === zero ? "debtSettled" : paid === zero ? "debtUnpaid" : "debtPartial",
  } as const;
}
