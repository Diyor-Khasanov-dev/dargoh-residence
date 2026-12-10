"use server";

import { approvals } from "@/lib/approval-data";
import { requireSupplier } from "@/lib/supply-data";
import { unreadSupplyPermissions } from "@/lib/supplier-permission-data";

export async function markPermissionsRead(through: number) {
  const actor = await requireSupplier();
  const now = new Date();
  if (!Number.isSafeInteger(through) || through < 0 || through > now.valueOf()) return;
  await approvals().updateMany({
    ...unreadSupplyPermissions(actor._id),
    $or: [{ decidedAt: { $lte: new Date(through) } }, { decidedAt: { $exists: false } }],
  }, { $set: { supplierReadAt: now } });
}
