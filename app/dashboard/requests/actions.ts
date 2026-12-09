"use server";

import { MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { supplyPath } from "@/lib/supply";
import { completeMutation } from "@/lib/mutation-result";
import { approvedMutation } from "@/lib/approval-data";
import { approvalsPath } from "@/lib/approvals";
import type { MessageKey } from "@/lib/messages";
import { parseQuantity, units } from "@/lib/quantity";
import { activeRequest, pendingRequest, unassignedRequest, warehouseRequests } from "@/lib/request-data";
import { isWarehouseId, productName } from "@/lib/warehouse";
import { requireWarehouseman } from "@/lib/warehouse-data";
import { requireDirector } from "@/lib/worker-data";
import { requestDecisions, requestsPath, requestsUrl } from "@/lib/warehouse-requests";

type State = { error?: MessageKey };

function text(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

function readRevision(form: FormData) {
  const revision = text(form, "revision");
  return /^\d{1,12}$/.test(revision) ? Number(revision) : null;
}

function complete(form: FormData): never {
  const page = text(form, "page");
  revalidatePath(requestsPath);
  revalidatePath(supplyPath);
  revalidatePath(approvalsPath);
  revalidatePath("/dashboard/notifications");
  completeMutation(requestsUrl(/^\d{1,5}$/.test(page) ? Math.max(1, Number(page)) : 1));
}

export async function saveRequest(_previous: State, form: FormData): Promise<State> {
  const actor = await requireWarehouseman();
  const id = text(form, "id");
  const revision = readRevision(form);
  const name = productName(text(form, "product"));
  const unit = units.find((item) => item === form.get("unit"));
  const quantity = unit ? parseQuantity(text(form, "quantity"), unit) : null;
  const note = text(form, "note").trim();
  if (!isWarehouseId(id) || (form.has("revision") && revision === null) || !name || !unit ||
      quantity === null || note.length > 500) return { error: "checkFields" };

  const entries = warehouseRequests();
  const fields = { product: name.name, unit, quantity, note };
  try {
    if (revision !== null) {
      const error = await approvedMutation(actor._id, { scope: "request", id, revision, operation: "edit" }, async (session) => {
        const result = await entries.updateOne({ _id: id, revision, ...activeRequest, ...unassignedRequest }, {
          $set: { ...fields, status: "pending" }, $unset: { decidedAt: "", decidedBy: "" }, $inc: { revision: 1 },
        }, { session });
        if (!result.matchedCount) return "approvalStale";
      });
      if (error) return { error };
    } else {
      try {
        await entries.insertOne({ _id: id, ...fields, status: "pending", createdBy: actor._id, creatorName: actor.fullName ?? actor.username,
          createdAt: new Date(), revision: 0 });
      } catch (error) {
        if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
        if (!await entries.findOne({ _id: id, ...fields, createdBy: actor._id, revision: 0, ...activeRequest })) {
          return { error: "approvalStale" };
        }
      }
    }
  } catch (error) {
    console.error("Warehouse request save failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  complete(form);
}

export async function deleteRequest(_previous: State, form: FormData): Promise<State> {
  const actor = await requireWarehouseman();
  const id = text(form, "id");
  const revision = readRevision(form);
  if (!isWarehouseId(id) || revision === null) return { error: "checkFields" };

  try {
    const error = await approvedMutation(actor._id, { scope: "request", id, revision, operation: "delete" }, async (session) => {
      const result = await warehouseRequests().updateOne({ _id: id, revision, ...activeRequest, ...unassignedRequest }, {
        $set: { deletedAt: new Date() }, $inc: { revision: 1 },
      }, { session });
      if (!result.matchedCount) return "approvalStale";
    });
    if (error) return { error };
  } catch (error) {
    console.error("Warehouse request deletion failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  complete(form);
}

export async function decideRequest(_previous: State, form: FormData): Promise<State> {
  const actor = await requireDirector();
  const id = text(form, "id");
  const revision = readRevision(form);
  const status = requestDecisions.find(value => value === form.get("status"));
  if (!isWarehouseId(id) || revision === null || !status) return { error: "checkFields" };

  const eligible = status === "cancelled"
    ? { ...activeRequest, status: { $ne: "cancelled" as const } }
    : pendingRequest;
  const result = await warehouseRequests().updateOne({ _id: id, revision, ...eligible, ...unassignedRequest }, {
    $set: { status, decidedBy: actor._id, decidedAt: new Date() }, $inc: { revision: 1 },
  });
  if (!result.matchedCount) return { error: "approvalStale" };
  complete(form);
}
