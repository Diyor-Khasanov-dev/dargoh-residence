import "server-only";

import type { Filter, Sort } from "mongodb";

import { getDatabase } from "./database";
import type { Role } from "./workers";
import type { WarehouseRequest } from "./warehouse-requests";

const requestProjection = { product: 1, unit: 1, quantity: 1, note: 1, createdBy: 1, creatorName: 1, createdAt: 1, revision: 1, status: 1, supplyId: 1 } as const;

export const activeRequest = { deletedAt: { $exists: false } } as const;

export const unassignedRequest = { supplyId: { $exists: false } } as const;
export const pendingRequest: Filter<WarehouseRequest> = { ...activeRequest, $or: [{ status: "pending" }, { status: { $exists: false } }] };

export const approvedOpenRequest = { ...activeRequest, ...unassignedRequest, status: "approved" } as const;

export function listApprovedOpenRequests(limit: number) {
  return warehouseRequests().find(approvedOpenRequest, { projection: requestProjection })
    .sort({ decidedAt: -1, createdAt: -1, _id: -1 }).limit(limit).toArray();
}

function visibleRequests(role: Role) {
  return { ...activeRequest, ...(role === "supplier" ? { status: "approved" as const } : {}) };
}

export function warehouseRequests() {
  return getDatabase().collection<WarehouseRequest>("warehouse_requests");
}

export function findRequest(id: string, role: Role) {
  return warehouseRequests().findOne({ _id: id, ...visibleRequests(role) }, { projection: requestProjection });
}

export function findRequests(role: Role, order?: string) {
  const sort: Sort = order === "name" ? { product: 1, createdAt: -1, _id: -1 }
    : order === "oldest" ? { createdAt: 1, _id: 1 } : { createdAt: -1, _id: -1 };
  return warehouseRequests().find(visibleRequests(role), { projection: requestProjection }).sort(sort);
}
