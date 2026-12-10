import "server-only";

import type { Filter } from "mongodb";
import { approvals, type Approval } from "./approval-data";

export function grantedSupplyPermissions(supplierId: string): Filter<Approval> {
  return { actor: supplierId, scope: "supply", status: { $in: ["approved", "used"] } };
}

export function unreadSupplyPermissions(supplierId: string): Filter<Approval> {
  return { ...grantedSupplyPermissions(supplierId), supplierReadAt: { $exists: false } };
}

export function countUnreadSupplyPermissions(supplierId: string) {
  return approvals().countDocuments(unreadSupplyPermissions(supplierId), { limit: 100 });
}

export async function listGrantedSupplyPermissions(supplierId: string, skip: number, limit: number) {
  const through = Date.now();
  const entries = await approvals().find({
    ...grantedSupplyPermissions(supplierId),
    $or: [{ decidedAt: { $lte: new Date(through) } }, { decidedAt: { $exists: false } }],
  }).sort({ decidedAt: -1, _id: -1 }).skip(skip).limit(limit).toArray();
  return { through, entries };
}
