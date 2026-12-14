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
import { isWarehouseId } from "@/lib/warehouse";
import { isEmploymentDate, isWorkerId } from "@/lib/workers";

type State = { error?: MessageKey };

export async function saveRosterWorker(operation: "add" | "edit" | "delete" | "block" | "unblock", _state: State, form: FormData): Promise<State> {
  const actor = await requireAccountant();
  const id = form.get("worker");
  if (typeof id !== "string" || !isWorkerId(id) || (operation === "add" && !isWarehouseId(id))) return { error: "checkFields" };
  const records = payrollWorkers();
  const rawName = form.get("fullName");
  const name = typeof rawName === "string" ? rawName.trim().replace(/\s+/gu, " ") : "";
  const rawPosition = form.get("position");
  const position = typeof rawPosition === "string" ? rawPosition.trim().replace(/\s+/gu, " ") : "";
  const startDate = form.get("startDate");
  const endDate = form.get("ongoing") === "on" ? null : form.get("endDate");
  let profile: { name: string; position: string; startDate: string; endDate: string | null } | undefined;
  if (operation === "add" || operation === "edit") {
    if (name.length > 120) return { error: "invalidName" };
    if (!position || position.length > 120) return { error: "checkFields" };
    if (typeof startDate !== "string" || !isEmploymentDate(startDate) ||
        (endDate !== null && (typeof endDate !== "string" || !isEmploymentDate(endDate) || endDate < startDate))) {
      return { error: "invalidDates" };
    }
    profile = { name, position, startDate, endDate };
  }
  try {
    if (operation === "add" && profile) {
      await records.insertOne({ _id: id, ...profile, revision: 0 });
    } else {
      const rawRevision = form.get("revision");
      if (typeof rawRevision !== "string" || !/^\d{1,10}$/.test(rawRevision)) return { error: "checkFields" };
      const revision = Number(rawRevision);
      const filter = { _id: id, revision, ...activePayrollWorker };
      if (operation === "block" || operation === "unblock") {
        const result = await records.updateOne(filter, { $set: { blocked: operation === "block" }, $inc: { revision: 1 } });
        if (!result.matchedCount) return { error: "approvalStale" };
      } else if (operation === "edit" || operation === "delete") {
        const error = await approvedMutation(actor._id, { scope: "payrollWorker", id, revision, operation }, async session => {
          const result = await records.updateOne(filter, {
            $set: operation === "edit" && profile ? profile : { deletedAt: new Date() }, $inc: { revision: 1 },
          }, { session });
          if (!result.matchedCount) return "approvalStale";
        });
        if (error) return { error };
      } else return { error: "checkFields" };
    }
  } catch (error) {
    if (operation === "add" && error instanceof MongoServerError && error.code === 11000) {
      if (!await records.findOne({ _id: id, ...profile, revision: 0, ...activePayrollWorker })) return { error: "payrollAlreadyEnrolled" };
    } else {
      console.error("Payroll roster save failed", error instanceof Error ? error.name : "Unknown error");
      return { error: "saveError" };
    }
  }
  for (const path of [payrollPath, approvalsPath, supplierPermissionsPath]) revalidatePath(path);
  const month = form.get("month");
  completeMutation(tableUrl(payrollPath, { month: typeof month === "string" ? month : undefined, worker: operation === "delete" ? undefined : id }));
}
