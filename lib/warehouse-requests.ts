import type { Unit } from "./quantity";

export const requestOrders = ["newest", "oldest", "name"] as const;
export const requestsPath = "/dashboard/requests";

export type WarehouseRequest = {
  _id: string;
  product: string;
  unit: Unit;
  quantity: number;
  note: string;
  createdBy: string;
  creatorName?: string;
  createdAt: Date;
  revision: number;
  deletedAt?: Date;
};

export function requestsUrl(page = 1, selection?: string) {
  const params = new URLSearchParams();
  if (page > 1) params.set("page", String(page));
  if (selection) params.set("request", selection);
  return params.size ? `${requestsPath}?${params}` : requestsPath;
}
