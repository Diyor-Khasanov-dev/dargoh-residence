import { isEmploymentDate } from "./workers";
import { tableOrder } from "./table-query";
import { financeMoney, type Currency } from "./finance";
import type { MovementTransport } from "./warehouse";
import type { Role } from "./workers";
import { stockQuantity, unitScale, type Unit } from "./quantity";

export const invoiceMaxBytes = 4 * 1024 * 1024;
export const invoiceTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export type InvoiceType = typeof invoiceTypes[number];
export type SupplyInvoice = { key: string; type: InvoiceType; digest: string };

export const supplyPath = "/dashboard/supply";

export function canViewSupply(role: Role) {
  return role === "director" || role === "accountant" || role === "warehouseman" || role === "supplier";
}

export function canViewSupplyMoney(role: Role) {
  return role === "director" || role === "accountant" || role === "supplier";
}

export function supplyUrl(page: number, operation?: string) {
  const params = new URLSearchParams();
  if (page > 1) params.set("page", String(page));
  if (operation) params.set("operation", operation);
  return params.size ? `${supplyPath}?${params}` : supplyPath;
}

export type SupplyExpense = {
  _id: string;
  number: number;
  supplierId: string;
  date: string;
  product: string;
  quantity: number;
  unit: Unit;
  price: string;
  totalAmount?: string;
  transport?: MovementTransport;
  conversionUnit?: Unit | null;
  factor?: string;
  note?: string;
  debtId?: string;
  currency?: Currency;
  usdRate?: number | null;
  from: string;
  recipientId: string;
  recipientName: string;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  invoice?: SupplyInvoice;
  verifiedAt?: Date | null;
  confirmationRequired?: true;
  stockProductId?: string;
  requestId?: string;
  deletedAt?: Date;
};

export function supplyTotal(quantity: number, scale: number, price: string) {
  const denominator = BigInt(scale);
  return (BigInt(quantity) * BigInt(price) + denominator / BigInt(2)) / denominator;
}

export function supplyAmount(entry: Pick<SupplyExpense, "quantity" | "unit" | "price" | "totalAmount">) {
  return entry.totalAmount !== undefined ? BigInt(entry.totalAmount) : supplyTotal(entry.quantity, unitScale(entry.unit), entry.price);
}

export function supplyMoney(value: bigint, locale: string, currency: Currency = "UZS") {
  return financeMoney(locale)(value, currency);
}

export const supplyOrders = ["newest", "oldest", "name", "seller"] as const;
export const supplyStatuses = ["verified", "unverified"] as const;

export function supplyQuery(params: { q?: unknown; order?: unknown; status?: unknown; seller?: unknown; start?: unknown; end?: unknown }) {
  const q = typeof params.q === "string" ? params.q.slice(0, 120).replace(/[\s\p{Cc}]+/gu, " ").trim() : "";
  const seller = typeof params.seller === "string" ? params.seller.slice(0, 120).trim() : "";
  const start = typeof params.start === "string" && isEmploymentDate(params.start) ? params.start : undefined;
  const end = typeof params.end === "string" && isEmploymentDate(params.end) ? params.end : undefined;
  return { start, end, q: q || undefined, seller: seller || undefined, order: tableOrder(supplyOrders, params.order), status: tableOrder(supplyStatuses, params.status) };
}

export function supplyMeasurements(entry: Pick<SupplyExpense, "quantity" | "unit" | "conversionUnit" | "factor">) {
  const values: Partial<Record<Unit, number>> = { [entry.unit]: entry.quantity };
  if (entry.conversionUnit && entry.factor) {
    const converted = stockQuantity(entry.quantity, entry.unit, entry.conversionUnit, entry.factor, entry.conversionUnit);
    if (!("error" in converted)) values[entry.conversionUnit] = converted.quantity;
  }
  return values;
}
