"use server";

import { MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { approvedMutation } from "@/lib/approval-data";
import { approvalsPath, supplierPermissionsPath } from "@/lib/approvals";
import { requireAccountant } from "@/lib/finance-data";
import type { MessageKey } from "@/lib/messages";
import { completeMutation } from "@/lib/mutation-result";
import { payrollPath } from "@/lib/payroll";
import { activePayrollWorker, payrollWorkers } from "@/lib/payroll-data";
import { tableUrl } from "@/lib/table-query";
import { findWorker } from "@/lib/worker-data";
import { isWorkerId } from "@/lib/workers";

type State = { error?: MessageKey };

export async function saveRosterWorker(operation: "add" | "edit" | "delete" | "block" | "unblock", _state: State, form: FormData): Promise<State> {
  const actor = await requireAccountant();
  const id = form.get("worker");
  if (typeof id !== "string" || !isWorkerId(id)) return { error: "checkFields" };
  const records = payrollWorkers();
  try {
    if (operation === "add") {
      const worker = await findWorker(id);
      if (!worker) return { error: "checkFields" };
      const existing = await records.findOne({ _id: id });
      if (existing && !existing.deletedAt) return { error: "payrollAlreadyEnrolled" };
      if (existing) {
        const restored = await records.updateOne({ _id: id, revision: existing.revision, deletedAt: { $exists: true } },
          { $set: { name: worker.fullName, blocked: false }, $unset: { deletedAt: "" }, $inc: { revision: 1 } });
        if (!restored.matchedCount) return { error: "approvalStale" };
      } else await records.insertOne({ _id: id, name: worker.fullName, revision: 0 });
    } else {
      const rawRevision = form.get("revision");
      if (typeof rawRevision !== "string" || !/^\d{1,10}$/.test(rawRevision)) return { error: "checkFields" };
      const revision = Number(rawRevision);
      const filter = { _id: id, revision, ...activePayrollWorker };
      if (operation === "block" || operation === "unblock") {
        const result = await records.updateOne(filter, { $set: { blocked: operation === "block" }, $inc: { revision: 1 } });
        if (!result.matchedCount) return { error: "approvalStale" };
      } else if (operation === "edit" || operation === "delete") {
        const rawName = form.get("name");
        const name = typeof rawName === "string" ? rawName.trim().replace(/\s+/gu, " ") : "";
        if (operation === "edit" && (name.length < 2 || name.length > 120)) return { error: "invalidName" };
        const error = await approvedMutation(actor._id, { scope: "payrollWorker", id, revision, operation }, async session => {
          const result = await records.updateOne(filter, {
            $set: operation === "edit" ? { name } : { deletedAt: new Date() }, $inc: { revision: 1 },
          }, { session });
          if (!result.matchedCount) return "approvalStale";
        });
        if (error) return { error };
      } else return { error: "checkFields" };
    }
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return { error: "payrollAlreadyEnrolled" };
    console.error("Payroll roster save failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  for (const path of [payrollPath, approvalsPath, supplierPermissionsPath]) revalidatePath(path);
  const month = form.get("month");
  completeMutation(tableUrl(payrollPath, { month: typeof month === "string" ? month : undefined, worker: operation === "delete" ? undefined : id }));
}
