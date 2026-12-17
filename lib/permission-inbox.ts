import "server-only";

import { notFound, redirect } from "next/navigation";
import { getSession } from "./session";
import type { Filter } from "mongodb";
import { approvals, type Approval } from "./approval-data";
import { activeDebt, debts } from "./debt-data";
import { financeMutationFilter, financeEntries } from "./finance-data";
import { paymentManagementFilter, futurePayments } from "./future-payment-data";
import { activeRequest, unassignedRequest, warehouseRequests } from "./request-data";
import { supplyExpenses } from "./supply-data";
import { warehouseProducts } from "./warehouse-data";
import { activePayrollWorker, payrollWorkers } from "./payroll-data";
import { factories } from "./warehouse-factories";

export function grantedPermissions(recipientId: string): Filter<Approval> {
  return { actor: recipientId, status: { $in: ["approved", "used"] } };
}

export function unreadPermissions(recipientId: string): Filter<Approval> {
  return { ...grantedPermissions(recipientId), supplierReadAt: { $exists: false } };
}

export function countGrantedPermissions(recipientId: string) {
  return approvals().countDocuments(grantedPermissions(recipientId));
}

export function countUnreadPermissions(recipientId: string) {
  return approvals().countDocuments(unreadPermissions(recipientId));
}

export async function listGrantedPermissions(recipientId: string, skip: number, limit: number) {
  const through = Date.now();
  const entries = await approvals().find({
    ...grantedPermissions(recipientId),
    $or: [{ decidedAt: { $lte: new Date(through) } }, { decidedAt: { $exists: false } }],
  }).sort({ decidedAt: -1, _id: -1 }).skip(skip).limit(limit).toArray();
  return { through, entries };
}

export async function requirePermissionRecipient() {
  const session = await getSession();
  if (!session) redirect("/");
  if (session.role === "director") notFound();
  return session;
}

export async function permissionStillAvailable(entry: Approval, actor: { _id: string; role: string }) {
  if (entry.status !== "approved") return false;
  const target = { _id: entry.id, revision: entry.revision };
  const projection = { projection: { _id: 1 } };
  switch (entry.scope) {
    case "payrollWorker": return Boolean(await payrollWorkers().findOne({ ...target, ...activePayrollWorker }, projection));
    case "finance": return Boolean(await financeEntries().findOne({ ...target, ...await financeMutationFilter(actor) }, projection));
    case "debt": return Boolean(await debts().findOne({ ...target, ...activeDebt, supplyId: { $exists: false } }, projection));
    case "futurePayment": return Boolean(await futurePayments().findOne({ ...target, ...paymentManagementFilter(actor) }, projection));
    case "request": return Boolean(await warehouseRequests().findOne({ ...target, ...activeRequest, ...unassignedRequest }, projection));
    case "factory": {
      if (!await factories().findOne(target, projection)) return false;
      return entry.operation === "edit" || !await warehouseProducts().findOne({ factoryId: entry.id }, projection);
    }
    case "product": return Boolean(await warehouseProducts().findOne({
      ...target, ...(entry.operation === "delete" ? { movements: { $size: 0 } } : {}),
    }, projection));
    case "movement": return Boolean(entry.productId && await warehouseProducts().findOne({
      _id: entry.productId, revision: entry.revision,
      movements: { $elemMatch: { id: entry.id, supplyId: { $exists: false } } },
    }, projection));
    case "supply": return Boolean(await supplyExpenses().findOne({
      ...target, supplierId: entry.actor, deletedAt: { $exists: false },
    }, projection));
  }
}
