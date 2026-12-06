import "server-only";

import type { Sort } from "mongodb";

import { getDatabase } from "./database";
import type { WarehouseRequest } from "./warehouse-requests";

const requestProjection = { product: 1, unit: 1, quantity: 1, note: 1, createdBy: 1, creatorName: 1, createdAt: 1, revision: 1 } as const;

export const activeRequest = { deletedAt: { $exists: false } } as const;

export function warehouseRequests() {
  return getDatabase().collection<WarehouseRequest>("warehouse_requests");
}

export function findRequest(id: string) {
  return warehouseRequests().findOne({ _id: id, ...activeRequest }, { projection: requestProjection });
}

export function findRequests(order?: string) {
  const sort: Sort = order === "name" ? { product: 1, createdAt: -1, _id: -1 }
    : order === "oldest" ? { createdAt: 1, _id: 1 } : { createdAt: -1, _id: -1 };
  return warehouseRequests().find(activeRequest, { projection: requestProjection }).sort(sort);
}
