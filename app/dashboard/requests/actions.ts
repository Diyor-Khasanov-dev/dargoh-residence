"use server";

import { MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { completeMutation } from "@/lib/mutation-result";
import { approvedMutation } from "@/lib/approval-data";
import { approvalsPath } from "@/lib/approvals";
import type { MessageKey } from "@/lib/messages";
import { parseQuantity, units } from "@/lib/quantity";
import { activeRequest, warehouseRequests } from "@/lib/request-data";
import { isWarehouseId, productName } from "@/lib/warehouse";
import { requireWarehouseman } from "@/lib/warehouse-data";
import { requestsPath, requestsUrl } from "@/lib/warehouse-requests";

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
  revalidatePath(approvalsPath);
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
        const result = await entries.updateOne({ _id: id, revision, ...activeRequest }, {
          $set: fields, $inc: { revision: 1 },
        }, { session });
        if (!result.matchedCount) return "approvalStale";
      });
      if (error) return { error };
    } else {
      try {
        await entries.insertOne({ _id: id, ...fields, createdBy: actor._id, creatorName: actor.fullName ?? actor.username,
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
      const result = await warehouseRequests().updateOne({ _id: id, revision, ...activeRequest }, {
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
