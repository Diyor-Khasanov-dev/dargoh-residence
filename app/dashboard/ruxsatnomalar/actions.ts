"use server";

import { approvals } from "@/lib/approval-data";
import { requirePermissionRecipient, unreadPermissions } from "@/lib/permission-inbox";

export async function markPermissionRead(id: string) {
  const actor = await requirePermissionRecipient();
  if (typeof id !== "string" || id.length > 500) throw new Error("Invalid permission");
  await approvals().updateOne({ ...unreadPermissions(actor._id), _id: id },
    { $set: { supplierReadAt: new Date() } });
}
