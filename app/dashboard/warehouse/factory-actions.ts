"use server";

import { MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { approvedMutation } from "@/lib/approval-data";
import { approvalsPath } from "@/lib/approvals";
import type { MessageKey } from "@/lib/messages";
import { completeMutation } from "@/lib/mutation-result";
import { factoryUrl, isWarehouseId, productName, warehousePath } from "@/lib/warehouse";
import { requireWarehouseman, warehouseProducts } from "@/lib/warehouse-data";
import { ensureFactoryIndex, factories } from "@/lib/warehouse-factories";

type State = { error?: MessageKey };

export async function saveFactory(operation: "create" | "edit" | "delete", _previous: State, form: FormData): Promise<State> {
  const account = await requireWarehouseman();
  const id = form.get("id");
  const rawRevision = form.get("revision");
  const rawName = form.get("name");
  const name = typeof rawName === "string" ? productName(rawName) : null;
  if (typeof id !== "string" || !isWarehouseId(id)) return { error: "checkFields" };

  try {
    if (operation === "create" && name) {
      await ensureFactoryIndex();
      try {
        await factories().insertOne({ _id: id, ...name, revision: 0 });
      } catch (error) {
        if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
        if (!await factories().findOne({ _id: id, ...name, revision: 0 })) return { error: "duplicateFactory" };
      }
    } else if ((operation === "edit" && name || operation === "delete") &&
      typeof rawRevision === "string" && /^\d{1,10}$/.test(rawRevision)) {
      if (operation === "edit") await ensureFactoryIndex();
      const revision = Number(rawRevision);
      const target = { _id: id, revision };
      const error = await approvedMutation(account._id, { scope: "factory", id, revision, operation }, async session => {
        if (operation === "delete") {
          if (await warehouseProducts().findOne({ factoryId: id }, { session, projection: { _id: 1 } })) return "factoryEmpty";
          if (!(await factories().deleteOne(target, { session })).deletedCount) return "approvalStale";
        } else if (!(await factories().updateOne(target, { $set: name!, $inc: { revision: 1 } }, { session })).matchedCount) {
          return "approvalStale";
        }
      });
      if (error) return { error };
    } else {
      return { error: "checkFields" };
    }
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return { error: "duplicateFactory" };
    console.error("Factory change failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }

  revalidatePath(warehousePath, "layout");
  revalidatePath(approvalsPath);
  completeMutation(factoryUrl(operation === "delete" ? undefined : id));
}
