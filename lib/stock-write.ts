import "server-only";

import { randomUUID } from "node:crypto";
import { MongoServerError, type ClientSession } from "mongodb";
import { databaseTransaction } from "./database";
import type { MessageKey } from "./messages";
import { stockQuantity, units, type Unit } from "./quantity";
import { inventoryQuantity, scopedProductKey, transportFields, type Movement } from "./warehouse";
import { factories } from "./warehouse-factories";
import { ensureProductIndex, warehouseProducts } from "./warehouse-data";

// Two transactions can both try to create the first receipt for the same product.
export async function stockTransaction<T>(work: (session: ClientSession) => Promise<T>) {
  await ensureProductIndex();
  for (let attempt = 0; ; attempt++) {
    try {
      return await databaseTransaction(work);
    } catch (error) {
      if (attempt >= 4 || !(error instanceof MongoServerError) || error.code !== 11000 || !error.keyPattern?.nameKey) throw error;
    }
  }
}

export async function appendStock(name: { name: string; nameKey: string }, unit: Unit, movement: Movement, session: ClientSession, factor = "", targetUnit = "", factoryId?: string):
  Promise<{ error: MessageKey } | { productId: string; added: boolean; created: boolean; name: string }> {
  const products = warehouseProducts();
  const nameKey = scopedProductKey(name.nameKey, factoryId);
  const product = await products.findOne({ nameKey }, { session });
  if (!product) {
    if (movement.kind === "issue") return { error: "unknownStockProduct" };
    const stockUnit = factor ? units.find((candidate) => candidate === targetUnit) : unit;
    if (!stockUnit) return { error: "unitMismatch" };
    const normalized = stockQuantity(movement.quantity, unit, stockUnit, factor, targetUnit);
    if ("error" in normalized) return normalized;
    if (factoryId) {
      // Serialize first receipts against deletion of an empty factory.
      const factory = await factories().updateOne({ _id: factoryId }, { $inc: { stockVersion: 1 } }, { session });
      if (!factory.matchedCount) return { error: "warehouseChanged" };
    }
    const { insertedId } = await products.insertOne({
      _id: randomUUID(), name: name.name, nameKey, ...(factoryId ? { factoryId } : {}), unit: stockUnit, quantity: normalized.quantity,
      revision: 0, movements: [{ ...movement, ...normalized }],
    }, { session });
    return { productId: insertedId, added: true, created: true, name: name.name };
  }

  const normalized = stockQuantity(movement.quantity, unit, product.unit ?? "pieces", factor, targetUnit);
  if ("error" in normalized) return normalized;
  const stored = { ...movement, ...normalized };
  const existing = product.movements.find((entry) => entry.id === movement.id);
  if (existing) {
    if (existing.kind !== movement.kind || existing.quantity !== stored.quantity ||
        existing.createdBy !== movement.createdBy || existing.supplyId !== movement.supplyId ||
        existing.destination?.block !== stored.destination?.block || existing.destination?.floor !== stored.destination?.floor ||
        existing.destination?.recipient !== stored.destination?.recipient ||
        transportFields.some(key => existing.transport?.[key] !== stored.transport?.[key]) || existing.entered?.unit !== stored.entered?.unit ||
        existing.entered?.quantity !== stored.entered?.quantity || existing.entered?.factor !== stored.entered?.factor) {
      return { error: "warehouseChanged" };
    }
    return { productId: product._id, added: false, created: false, name: product.name };
  }
  if (product.movements.length >= 10_000) return { error: "movementLimit" };
  if (movement.kind === "issue" && stored.quantity > product.quantity) return { error: "negativeStock" };

  await products.updateOne({ _id: product._id }, {
    $push: { movements: stored },
    $inc: { revision: 1, quantity: movement.kind === "receipt" ? stored.quantity : -stored.quantity },
  }, { session });
  return { productId: product._id, added: true, created: false, name: product.name };
}

export async function removeSupplyStock(productId: string, supplyId: string, session: ClientSession) {
  const products = warehouseProducts();
  const product = await products.findOne({ _id: productId, "movements.supplyId": supplyId }, { session });
  if (!product) return { error: "warehouseChanged" as const };
  const movements = product.movements.filter((entry) => entry.supplyId !== supplyId);
  const quantity = inventoryQuantity(movements);
  if (quantity === null) return { error: "negativeStock" as const };
  await products.updateOne({ _id: productId }, {
    $set: { movements, quantity }, $inc: { revision: 1 },
  }, { session });
  return { name: product.name };
}
