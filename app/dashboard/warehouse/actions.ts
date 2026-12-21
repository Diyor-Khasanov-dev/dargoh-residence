"use server";

import { recordActivity } from "@/lib/activity";
import { approvedMutation } from "@/lib/approval-data";
import { MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { completeMutation } from "@/lib/mutation-result";
import { parseQuantity, stockQuantity, units } from "@/lib/quantity";
import type { MessageKey } from "@/lib/messages";
import { ensureProductIndex, requireWarehouseman, warehouseProducts } from "@/lib/warehouse-data";
import { appendStock, ensureRegistrationSequence, stockTransaction } from "@/lib/stock-write";
import { factoryUrl, inventoryQuantity, isWarehouseId, movementKinds, movementTransport, productName, productUrl, scopedProductKey, stockDestination, transportFields, warehousePath } from "@/lib/warehouse";
import { requireDirector } from "@/lib/worker-data";
import { employmentToday } from "@/lib/workers";

type State = { error?: MessageKey };

function text(form: FormData, key: string) {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

function fieldInt(value: string, min: number, max: number) {
  if (!/^\d{1,10}$/.test(value)) return null;
  const number = Number(value);
  return number >= min && number <= max ? number : null;
}

function productTarget(form: FormData) {
  const id = text(form, "id");
  const revision = fieldInt(text(form, "revision"), 0, 9_999_999_999);
  return isWarehouseId(id) && revision !== null ? { _id: id, revision } : null;
}

function updateViews() {
  revalidatePath(warehousePath, "layout");
  revalidatePath("/dashboard");
}

export async function saveProduct(_previous: State, form: FormData): Promise<State> {
  const account = await requireWarehouseman();
  const target = productTarget(form);
  const name = productName(text(form, "name"));
  if (!target || !name) return { error: "checkFields" };
  try {
    await ensureProductIndex();
    const error = await approvedMutation(account._id,
      { scope: "product", id: target._id, revision: target.revision, operation: "edit" }, async (dbSession) => {
        const products = warehouseProducts();
        const product = await products.findOne(target, { session: dbSession, projection: { factoryId: 1 } });
        if (!product) return "warehouseChanged";
        const { matchedCount } = await products.updateOne(target, {
          $set: { name: name.name, nameKey: scopedProductKey(name.nameKey, product.factoryId) }, $inc: { revision: 1 },
        }, { session: dbSession });
        if (!matchedCount) return "warehouseChanged";
        await recordActivity(account, { area: "warehouse", change: "activityEdited", title: name.name, productId: target._id }, dbSession);
      });
    if (error) return { error };
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return { error: "duplicateProduct" };
    console.error("Product save failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }

  updateViews();
  completeMutation(productUrl(target._id));
}

export async function saveStockMinimum(_previous: State, form: FormData): Promise<State> {
  await requireDirector();
  const id = text(form, "id");
  const previous = form.get("previousMinimum");
  if (!isWarehouseId(id) || typeof previous !== "string") return { error: "checkFields" };
  const expected = previous === "" ? undefined : fieldInt(previous, 0, 1_000_000_000);
  if (expected === null) return { error: "checkFields" };

  try {
    const products = warehouseProducts();
    const product = await products.findOne({ _id: id }, { projection: { unit: 1 } });
    if (!product) return { error: "warehouseChanged" };
    const threshold = parseQuantity(text(form, "threshold"), product.unit ?? "pieces", true);
    if (threshold === null) return { error: "checkFields" };
    // Compare the minimum independently so stock activity and pending approvals retain their revision.
    const { matchedCount } = await products.updateOne({
      _id: id, threshold: expected ?? { $exists: false },
    }, { $set: { threshold } });
    if (!matchedCount) return { error: "warehouseChanged" };
  } catch (error) {
    console.error("Stock minimum update failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }

  updateViews();
  revalidatePath(productUrl(id));
  const page = fieldInt(text(form, "page"), 1, 1000) ?? 1;
  completeMutation(productUrl(id, undefined, page));
}

export async function deleteProduct(_previous: State, form: FormData): Promise<State> {
  const account = await requireWarehouseman();
  const target = productTarget(form);
  if (!target) return { error: "checkFields" };

  let factoryId: string | undefined;
  try {
    const error = await approvedMutation(account._id,
      { scope: "product", id: target._id, revision: target.revision, operation: "delete" }, async (dbSession) => {
        const product = await warehouseProducts().findOneAndDelete({ ...target, movements: { $size: 0 } }, { session: dbSession });
        if (!product) return "warehouseChanged";
        factoryId = product.factoryId;
        await recordActivity(account, { area: "warehouse", change: "activityDeleted", title: product.name }, dbSession);
      });
    if (error) return { error };
  } catch (error) {
    console.error("Product deletion failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }

  updateViews();
  completeMutation(factoryUrl(factoryId));
}

export async function createOpeningStock(_previous: State, form: FormData): Promise<State> {
  return recordMovement(form, true);
}

export async function createMovement(_previous: State, form: FormData): Promise<State> {
  return recordMovement(form, false);
}

async function recordMovement(form: FormData, opening: boolean): Promise<State> {
  const account = await requireWarehouseman();
  const movementId = text(form, "movementId");
  const factoryId = text(form, "factoryId");
  const stockProductId = text(form, "stockProductId");
  if (stockProductId && !isWarehouseId(stockProductId)) return { error: "checkFields" };
  const name = productName(text(form, "name"));
  const kind = opening ? "receipt" : movementKinds.find((value) => value === form.get("kind"));
  const unit = units.find((value) => value === form.get("unit"));
  const quantity = unit ? parseQuantity(text(form, "quantity"), unit) : null;
  if ((factoryId && !isWarehouseId(factoryId)) || !isWarehouseId(movementId) || !name || !kind || !unit || quantity === null) return { error: "checkFields" };

  const destination = kind === "issue" ? stockDestination(form) : null;
  const note = opening ? "" : text(form, "note").trim();
  const transport = opening ? {} : movementTransport(form, false);
  if (!transport || note.length > 500 || (kind === "issue" && !destination)) return { error: "checkFields" };

  const movement = {
    id: movementId, kind, quantity, ...(note ? { note } : {}), ...(opening ? { opening: true as const } : {}), ...(Object.keys(transport).length ? { transport } : {}), ...(destination ? { destination } : {}), day: employmentToday(), createdAt: new Date(), createdBy: account._id,
  };
  let productId: string | undefined;

  try {
    if (!opening) await ensureRegistrationSequence();
    const result = await stockTransaction(async (dbSession) => {
      const result = await appendStock(name, unit, movement, dbSession, opening ? "" : text(form, "factor"),
        opening ? "" : text(form, "conversionUnit"), factoryId || undefined, !opening, stockProductId || undefined);
      if ("error" in result) return result;
      if (result.added) await recordActivity(account, {
        area: "warehouse", change: result.created ? "activityMinimumRequired" : "activityCreated", title: result.name, productId: result.productId,
      }, dbSession);
      return result;
    });
    if ("error" in result) return { error: result.error };
    productId = result.productId;
  } catch (error) {
    console.error("Stock movement creation failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }

  if (!productId) return { error: "warehouseChanged" };
  updateViews();
  completeMutation(productUrl(productId));
}

export async function changeMovement(_previous: State, form: FormData): Promise<State> {
  const session = await requireWarehouseman();
  const target = productTarget(form);
  const movementId = text(form, "movementId");
  const operation = text(form, "operation");
  if (!target || !isWarehouseId(movementId) || (operation !== "update" && operation !== "remove")) {
    return { error: "checkFields" };
  }
  const kind = movementKinds.find((value) => value === form.get("kind"));
  if (operation === "update" && !kind) return { error: "checkFields" };

  try {
    const products = warehouseProducts();
    const product = await products.findOne(target);
    const position = product?.movements.findIndex((entry) => entry.id === movementId) ?? -1;
    if (!product || position < 0 || product.movements[position].supplyId) return { error: "warehouseChanged" };

    const entries = product.movements;
    if (operation === "remove") entries.splice(position, 1);
    else {
      const stockUnit = product.unit ?? "pieces";
      const { opening } = entries[position];
      const unit = units.find((value) => value === form.get("unit"));
      const quantity = unit ? parseQuantity(text(form, "quantity"), unit) : null;
      const destination = kind === "issue" ? stockDestination(form) : null;
      const transport = movementTransport(form, false);
      const note = opening ? undefined : form.has("note") ? text(form, "note").trim() : entries[position].note;
      if ((note?.length ?? 0) > 500 || !transport || !kind || !unit || quantity === null || (kind === "issue" && !destination) ||
        (opening && (kind !== "receipt" || unit !== stockUnit || Object.keys(transport).length))) return { error: "checkFields" };
      const normalized = stockQuantity(quantity, unit, stockUnit, text(form, "factor"), text(form, "conversionUnit"));
      if ("error" in normalized) return { error: normalized.error };
      const { id, day, createdAt, createdBy, transport: previousTransport } = entries[position];
      const updatedTransport = { ...previousTransport };
      for (const key of transportFields) {
        if (key === "registrationNumber") continue;
        if (transport[key]) updatedTransport[key] = transport[key];
        else if (form.has(key)) delete updatedTransport[key];
      }
      entries[position] = { id, day, createdAt, createdBy, kind, ...(note ? { note } : {}), ...(opening ? { opening } : {}), ...normalized, ...(Object.keys(updatedTransport).length ? { transport: updatedTransport } : {}), ...(destination ? { destination } : {}) };
    }

    const onHand = inventoryQuantity(entries);
    if (onHand === null) return { error: "negativeStock" };

    const error = await approvedMutation(session._id, {
      scope: "movement", id: movementId, productId: target._id, revision: target.revision,
      operation: operation === "remove" ? "delete" : "edit",
    }, async (dbSession) => {
      const result = await products.updateOne(target, {
        $set: { movements: entries, quantity: onHand }, $inc: { revision: 1 },
      }, { session: dbSession });
      if (!result.matchedCount) return "warehouseChanged";
      await recordActivity(session, {
        area: "warehouse", change: operation === "remove" ? "activityDeleted" : "activityEdited",
        title: product.name, productId: product._id,
      }, dbSession);
    });
    if (error) return { error };
  } catch (error) {
    console.error("Stock movement update failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }

  updateViews();
  const page = fieldInt(text(form, "page"), 1, 1000) ?? 1;
  completeMutation(productUrl(target._id, undefined, page));
}
