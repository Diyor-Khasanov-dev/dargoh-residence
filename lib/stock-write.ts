import "server-only";

import { randomUUID } from "node:crypto";
import { MongoServerError, type ClientSession } from "mongodb";
import { databaseTransaction, getDatabase } from "./database";
import type { MessageKey } from "./messages";
import { stockQuantity, units, type Unit } from "./quantity";
import { inventoryQuantity, scopedProductKey, transportFields, warehouseRegistrationPrefix, type Movement } from "./warehouse";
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

function registrationSequence() {
  return getDatabase().collection<{ _id: string; number: number }>("warehouse_sequences");
}

export async function ensureRegistrationSequence() {
  await registrationSequence().updateOne({ _id: "registration" }, { $setOnInsert: { number: 0 } }, { upsert: true });
}

async function registerMovement<T extends Movement>(movement: T, session: ClientSession): Promise<T> {
  for (;;) {
    const sequence = await registrationSequence().findOneAndUpdate({ _id: "registration" },
      { $inc: { number: 1 } }, { returnDocument: "after", session });
    if (!sequence || !Number.isSafeInteger(sequence.number)) throw new Error("Warehouse registration sequence unavailable");
    const registrationNumber = `${warehouseRegistrationPrefix}${String(sequence.number).padStart(6, "0")}`;
    // Never reuse an identifier that already exists in transport data created before sequencing.
    const legacy = await warehouseProducts().findOne({ "movements.transport.registrationNumber": registrationNumber },
      { session, projection: { _id: 1 } });
    if (!legacy) return { ...movement, transport: { ...movement.transport, registrationNumber } };
  }
}

export async function appendStock(name: { name: string; nameKey: string }, unit: Unit, movement: Movement, session: ClientSession, factor = "", targetUnit = "", factoryId?: string, automaticRegistration = false, stockProductId?: string):
  Promise<{ error: MessageKey } | { productId: string; added: boolean; created: boolean; name: string }> {
  const products = warehouseProducts();
  const nameKey = scopedProductKey(name.nameKey, factoryId);
  const scope = factoryId ? { factoryId } : { factoryId: { $exists: false } };
  const product = await products.findOne(stockProductId
    ? { _id: stockProductId, ...scope }
    : factoryId ? { "nameKey.factoryId": factoryId, "nameKey.product": name.nameKey, ...scope } : { nameKey, ...scope }, { session });
  if (stockProductId && (!product || product.name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase() !== name.nameKey)) return { error: "warehouseChanged" };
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
    const registered = automaticRegistration ? await registerMovement(movement, session) : movement;
    const { insertedId } = await products.insertOne({
      _id: randomUUID(), name: name.name, nameKey, ...(factoryId ? { factoryId } : {}), unit: stockUnit, quantity: normalized.quantity,
      revision: 0, movements: [{ ...registered, ...normalized }],
    }, { session });
    return { productId: insertedId, added: true, created: true, name: name.name };
  }

  const existing = product.movements.find(entry => entry.id === movement.id);
  const normalized = stockQuantity(movement.quantity, unit, product.unit ?? "pieces", factor, targetUnit);
  if ("error" in normalized) return normalized;
  const stored = { ...movement, ...normalized };
  if (existing) {
    if (existing.note !== movement.note || existing.kind !== movement.kind || existing.quantity !== stored.quantity ||
        existing.createdBy !== movement.createdBy || existing.supplyId !== movement.supplyId || existing.opening !== movement.opening ||
        existing.destination?.block !== stored.destination?.block || existing.destination?.floor !== stored.destination?.floor ||
        existing.destination?.recipient !== stored.destination?.recipient ||
        transportFields.some(key => (!automaticRegistration || key !== "registrationNumber") && existing.transport?.[key] !== stored.transport?.[key]) || existing.entered?.unit !== stored.entered?.unit ||
        existing.entered?.quantity !== stored.entered?.quantity || existing.entered?.factor !== stored.entered?.factor) {
      return { error: "warehouseChanged" };
    }
    return { productId: product._id, added: false, created: false, name: product.name };
  }
  if (product.movements.length >= 10_000) return { error: "movementLimit" };
  if (movement.kind === "issue" && stored.quantity > product.quantity) return { error: "negativeStock" };

  const registered = automaticRegistration ? await registerMovement(stored, session) : stored;
  await products.updateOne({ _id: product._id }, {
    $push: { movements: registered },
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
