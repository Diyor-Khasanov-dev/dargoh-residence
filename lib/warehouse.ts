import { tableOrder } from "./table-query";
import type { EnteredQuantity, Unit } from "./quantity";
import type { Role } from "./workers";

export const warehousePath = "/dashboard/warehouse";
export const stockAlertPaths = { lowStock: `${warehousePath}/low-stock`, outOfStock: `${warehousePath}/out-of-stock` } as const;
export type StockAlert = keyof typeof stockAlertPaths;

export const warehouseOverviewPath = `${warehousePath}/overview`;

export function canViewWarehouse(role: Role) {
  return role === "director" || role === "accountant" || role === "warehouseman";
}
export function canViewWarehouseOverview(role: Role) {
  return role === "warehouseman";
}

export const movementKinds = ["receipt", "issue"] as const;
export type MovementKind = typeof movementKinds[number];

export type StockDestination = { block: string; floor: string; recipient: string };

export function stockDestination(form: FormData): StockDestination | null {
  const read = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim().replace(/\s+/gu, " ") : "";
  };
  const block = read("block");
  const floor = read("floor");
  const recipient = read("recipient");
  return block && block.length <= 40 && floor && floor.length <= 40 && recipient.length >= 2 && recipient.length <= 120
    ? { block, floor, recipient } : null;
}

export const transportFields = ["registrationNumber", "vehicleType", "vehicleNumber"] as const;
export const transportFieldMaxLength = { registrationNumber: 40, vehicleType: 80, vehicleNumber: 40 } as const;
export type MovementTransport = Partial<Record<typeof transportFields[number], string>>;

export const warehouseRegistrationPrefix = "WH-";

export function movementTransport(form: FormData, includeRegistration = true): MovementTransport | null {
  const transport: MovementTransport = {};
  for (const key of transportFields) {
    if (key === "registrationNumber" && !includeRegistration) continue;
    const value = form.get(key);
    if (value === null) continue;
    if (typeof value !== "string" || /[\p{Cc}]/u.test(value)) return null;
    const normalized = value.trim().replace(/\s+/gu, " ");
    if (normalized.length > transportFieldMaxLength[key]) return null;
    if (normalized) transport[key] = normalized;
  }
  return transport;
}

export type Movement = {
  id: string;
  kind: MovementKind;
  quantity: number;
  day: string;
  createdAt: Date;
  createdBy: string;
  supplyId?: string;
  opening?: true;
  note?: string;
  destination?: StockDestination;
  transport?: MovementTransport;
  entered?: EnteredQuantity;
};

export type Product = {
  _id: string;
  name: string;
  nameKey: string | { factoryId: string; product: string };
  factoryId?: string;
  unit?: Unit;
  threshold?: number;
  quantity: number;
  revision: number;
  movements: Movement[];
};

export type ProductSummary = Pick<Product, "_id" | "name" | "threshold" | "quantity" | "factoryId" | "unit"> & { received?: number; issued?: number };

export const warehouseViews = ["products", "lowStock", "outOfStock"] as const;
export type WarehouseView = typeof warehouseViews[number];

export const warehouseOrders = ["name", "nameDescending", "status"] as const;
export const movementOrders = ["newest", "oldest", "largest", "smallest"] as const;

export function warehouseView(role: Role, value: unknown) {
  return role === "director" && value === "minimumPending" ? "minimumPending"
    : canViewWarehouseOverview(role) ? tableOrder(warehouseViews, value) : undefined;
}

export function movementQuery(params: { order?: unknown; kind?: unknown }) {
  return { order: tableOrder(movementOrders, params.order), kind: tableOrder(movementKinds, params.kind) };
}

export function visibleMovements<T extends Pick<Movement, "kind" | "quantity" | "createdAt">>(movements: T[], query: ReturnType<typeof movementQuery>) {
  let balance = 0;
  const rows = movements.map(movement => {
    balance += movement.kind === "receipt" ? movement.quantity : -movement.quantity;
    return { ...movement, balance };
  }).filter(movement => !query.kind || movement.kind === query.kind).reverse();
  if (query.order === "largest") return rows.sort((a, b) => b.quantity - a.quantity);
  if (query.order === "smallest") return rows.sort((a, b) => a.quantity - b.quantity);
  return rows.sort((a, b) => query.order === "oldest"
    ? a.createdAt.valueOf() - b.createdAt.valueOf() : b.createdAt.valueOf() - a.createdAt.valueOf());
}

export function productUrl(id: string, movement?: string, page = 1, query?: ReturnType<typeof movementQuery>) {
  const params = new URLSearchParams();
  if (page !== 1) params.set("page", String(page));
  if (query?.order) params.set("order", query.order);
  if (query?.kind) params.set("kind", query.kind);
  if (movement) params.set("movement", movement);
  return `${warehousePath}/${encodeURIComponent(id)}${params.size ? `?${params}` : ""}`;
}

export function isWarehouseId(value: string) {
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
}

export function stockStatus(product: Pick<Product, "quantity" | "threshold">) {
  if (product.quantity === 0) return "outOfStock";
  if (product.threshold === undefined) return "minimumPending";
  return product.quantity <= product.threshold ? "lowStock" : "inStock";
}

export function inventoryQuantity(movements: Movement[]) {
  let quantity = 0;
  for (const movement of movements) {
    quantity += movement.kind === "receipt" ? movement.quantity : -movement.quantity;
    if (quantity < 0) return null;
  }
  return quantity;
}

export function productName(value: string) {
  const name = value.trim().replace(/\s+/gu, " ");
  return name && name.length <= 120 ? { name, nameKey: name.normalize("NFKC").toLowerCase() } : null;
}

export function scopedProductKey(product: string, factoryId?: string): Product["nameKey"] {
  return factoryId ? { factoryId, product } : product;
}

export function factoryUrl(factoryId?: string) {
  return factoryId ? `${warehousePath}?factory=${encodeURIComponent(factoryId)}` : warehousePath;
}
