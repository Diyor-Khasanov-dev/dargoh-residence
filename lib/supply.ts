import type { Role } from "./workers";
import type { Unit } from "./quantity";

export const invoiceMaxBytes = 4 * 1024 * 1024;
export const invoiceTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export type InvoiceType = typeof invoiceTypes[number];
export type SupplyInvoice = { key: string; type: InvoiceType; digest: string };

export const supplyPath = "/dashboard/supply";

export function canViewSupply(role: Role) {
  return role === "director" || role === "accountant" || role === "warehouseman" || role === "supplier";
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
  from: string;
  recipientId: string;
  recipientName: string;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  invoice?: SupplyInvoice;
  verifiedAt?: Date;
  stockProductId?: string;
  requestId?: string;
  deletedAt?: Date;
};

export function supplyTotal(quantity: number, scale: number, price: string) {
  const denominator = BigInt(scale);
  return (BigInt(quantity) * BigInt(price) + denominator / BigInt(2)) / denominator;
}

export function supplyMoney(value: bigint, locale: string) {
  const hundred = BigInt(100);
  const fraction = String(value % hundred).padStart(2, "0");
  return new Intl.NumberFormat(locale, {
    style: "currency", currency: "UZS", minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).formatToParts(value / hundred).map((part) => part.type === "fraction" ? fraction : part.value).join("");
}


export const supplyOrders = ["newest", "oldest", "name"] as const;
export const supplyStatuses = ["verified", "unverified"] as const;
