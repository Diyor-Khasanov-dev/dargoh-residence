"use server";

import { Decimal128, MongoServerError, type ClientSession } from "mongodb";
import { revalidatePath } from "next/cache";
import { completeMutation } from "@/lib/mutation-result";
import { recordActivity } from "@/lib/activity";
import { approvalStatus, approvedMutation } from "@/lib/approval-data";
import { debts } from "@/lib/debt-data";
import { debtsPath } from "@/lib/debts";
import { ensureFactoryIndex, factories } from "@/lib/warehouse-factories";
import { ensureProductIndex, warehouseProducts } from "@/lib/warehouse-data";
import { randomUUID } from "node:crypto";
import { activeRequest, unassignedRequest, warehouseRequests } from "@/lib/request-data";
import { requestsPath } from "@/lib/warehouse-requests";
import { parseOperationAmount, toUzsMinorUnits } from "@/lib/finance";
import type { MessageKey } from "@/lib/messages";
import { parseQuantity, stockQuantity, units, unitScale } from "@/lib/quantity";
import { getRecipient, nextSupplyNumber, requireSupplier, requireSupplyAccess, supplyExpenses } from "@/lib/supply-data";
import { supplyAmount, supplyPath, supplyTotal, supplyUrl, type SupplyExpense, type SupplyInvoice } from "@/lib/supply";
import { deleteInvoice, prepareInvoice, uploadInvoice } from "@/lib/supply-invoices";
import { appendStock, removeSupplyStock, stockTransaction } from "@/lib/stock-write";
import { isWarehouseId, movementTransport, productName, scopedProductKey, warehousePath } from "@/lib/warehouse";
import { employmentToday, isEmploymentDate } from "@/lib/workers";

type State = { error?: MessageKey };
const active = { deletedAt: { $exists: false } };

function text(form: FormData, field: string) {
  const value = form.get(field);
  return typeof value === "string" ? value.trim() : "";
}

function submittedRevision(form: FormData) {
  const revision = text(form, "revision");
  return /^\d{1,12}$/.test(revision) ? Number(revision) : null;
}

function complete(form: FormData): never {
  revalidatePath(supplyPath);
  revalidatePath(debtsPath);
  revalidatePath(requestsPath);
  revalidatePath(warehousePath, "layout");
  revalidatePath("/dashboard");
  const page = text(form, "page");
  completeMutation(supplyUrl(/^\d{1,5}$/.test(page) ? Math.max(1, Number(page)) : 1));
}

class SupplyConflict extends Error {
  constructor(readonly code: MessageKey) { super(code); }
}

async function postSupply(entry: SupplyExpense, actor: Awaited<ReturnType<typeof requireSupplier>>, session: ClientSession, retainedProduct?: string) {
  const seller = productName(entry.from);
  const material = productName(entry.product);
  if (!seller || !material) throw new SupplyConflict("checkFields");
  const factory = await factories().findOneAndUpdate({ nameKey: seller.nameKey }, {
    $setOnInsert: { _id: randomUUID(), ...seller, revision: 0 },
  }, { upsert: true, returnDocument: "after", session });
  if (!factory) throw new Error("Missing seller");
  const now = new Date();
  const product = await warehouseProducts().findOne({ nameKey: scopedProductKey(material.nameKey, factory._id) }, { session, projection: { unit: 1 } });
  let stock;
  if (retainedProduct) {
    const update = await warehouseProducts().updateOne({ _id: retainedProduct, "movements.supplyId": entry._id }, {
      $set: { "movements.$.transport": entry.transport ?? {}, "movements.$.day": entry.date }, $inc: { revision: 1 },
    }, { session });
    if (!update.matchedCount) throw new SupplyConflict("warehouseChanged");
    stock = { productId: retainedProduct, created: false, name: entry.product };
  } else {
    const keepSourceUnit = product && (product.unit ?? "pieces") === entry.unit;
    stock = await appendStock(material, entry.unit, {
      id: entry._id, supplyId: entry._id, kind: "receipt", quantity: entry.quantity,
      day: entry.date, createdAt: now, createdBy: actor._id, transport: entry.transport,
    }, session, keepSourceUnit ? "" : entry.factor, keepSourceUnit ? "" : entry.conversionUnit ?? "", factory._id);
    if ("error" in stock) throw new SupplyConflict(stock.error);
  }
  const original = supplyAmount(entry);
  const amount = entry.usdRate ? toUzsMinorUnits(original, entry.usdRate) : original;
  if (amount <= BigInt(0)) throw new SupplyConflict("invalidAmount");
  const debtFields = {
    supplyId: entry._id, creditor: entry.from, purpose: entry.product, date: entry.date,
    amount: Decimal128.fromString(amount.toString()),
    sourceAmount: entry.usdRate ? Decimal128.fromString(original.toString()) : null, usdRate: entry.usdRate ?? null,
    updatedAt: now,
  };
  const existingDebt = await debts().findOne({ _id: entry._id }, { session });
  if (existingDebt) {
    if (existingDebt.supplyId !== entry._id || existingDebt.deletedAt) throw new SupplyConflict("approvalStale");
    if (BigInt(existingDebt.paid.toString()) > BigInt(0) && productName(existingDebt.creditor)?.nameKey !== seller.nameKey) {
      throw new SupplyConflict("supplyPaidLocked");
    }
    await debts().updateOne({ _id: entry._id }, { $set: debtFields, $inc: { revision: 1 } }, { session });
  } else {
    await debts().insertOne({ _id: entry._id, ...debtFields, paid: Decimal128.fromString("0"),
      createdBy: actor._id, createdAt: now, revision: 0 }, { session });
  }
  await recordActivity(actor, { area: "warehouse", change: retainedProduct ? "activityEdited" : stock.created ? "activityMinimumRequired" : "activityReceived",
    title: stock.name, productId: stock.productId }, session);
  await recordActivity(actor, { area: "debts", change: "activityCreated", title: entry.product, debtId: entry._id }, session);
  return { stockProductId: stock.productId, verifiedAt: now, debtId: entry._id };
}

export async function saveSupply(_previous: State, form: FormData): Promise<State> {
  const actor = await requireSupplier();
  const _id = text(form, "id");
  const editing = form.has("revision");
  const revision = submittedRevision(form);
  const requestId = text(form, "requestId");
  const date = text(form, "date");
  const product = text(form, "product").replace(/\s+/gu, " ");
  const from = productName(text(form, "from"))?.name ?? "";
  const recipientId = text(form, "recipient");
  const unit = units.find((value) => value === form.get("unit"));
  const quantity = unit ? parseQuantity(text(form, "quantity"), unit) : null;
  const usingTotal = form.has("amount");
  const price = parseOperationAmount(form, usingTotal ? "amount" : "price");
  const transport = movementTransport(form);
  const note = text(form, "note");
  const factor = text(form, "factor").replace(",", ".");
  const conversionUnit = units.find(value => value === form.get("conversionUnit"));
  if (!isWarehouseId(_id) || (requestId && (editing || !isWarehouseId(requestId))) || (editing && revision === null) || !isWarehouseId(recipientId) || !isEmploymentDate(date) ||
    !product || product.length > 120 || !from || from.length > 120 || !unit || quantity === null || !transport || note.length > 500 || Boolean(factor) !== Boolean(conversionUnit)) return { error: "checkFields" };

  if ("error" in price) return { error: price.error };
  if (conversionUnit && (conversionUnit === unit || "error" in stockQuantity(quantity, unit, conversionUnit, factor, conversionUnit))) {
    return { error: "invalidConversion" };
  }
  const total = usingTotal ? price.amount : supplyTotal(quantity, unitScale(unit), price.amount.toString());
  if (total <= BigInt(0)) return { error: "invalidAmount" };
  const unitPrice = usingTotal ? (total * BigInt(unitScale(unit)) + BigInt(quantity) / BigInt(2)) / BigInt(quantity) : price.amount;
  const file = form.get("invoice");
  const hasInvoice = file instanceof File && file.size > 0;
  if (!editing && !hasInvoice) return { error: "invoiceRequired" };
  const prepared = hasInvoice ? await prepareInvoice(file) : null;
  if (hasInvoice && !prepared) return { error: "invalidInvoice" };

  let uploaded: SupplyInvoice | undefined;
  try {
    const recipient = await getRecipient(recipientId);
    if (!recipient?.fullName) return { error: "warehouseRecipientUnavailable" };

    const records = supplyExpenses();
    const now = new Date();
    const fields = { date, product, from, recipientId, recipientName: recipient.fullName, unit, quantity,
      price: unitPrice.toString(), totalAmount: total.toString(), transport, note, factor, conversionUnit: conversionUnit ?? null };
    const currency = price.currency === "USD" ? { currency: "USD" as const, usdRate: price.usdRate } : {};
    const identity = { _id, supplierId: actor._id, ...active };
    const editTarget = revision !== null ? { scope: "supply" as const, id: _id, revision, operation: "edit" as const } : null;
    const prior = await records.findOne({ _id });
    if (editTarget && (prior?.supplierId !== actor._id || prior.revision !== editTarget.revision)) {
      return { error: "approvalStale" };
    }
    if (editTarget && await approvalStatus(actor._id, editTarget) !== "approved") return { error: "approvalRequired" };

    if (editTarget && prior?.requestId && (prior.product !== product || prior.quantity !== quantity || prior.unit !== unit)) {
      return { error: "checkFields" };
    }
    const requestMatch = { _id: requestId, status: "approved" as const, product, quantity, unit, ...activeRequest };
    if (requestId && !prior && !await warehouseRequests().findOne({ ...requestMatch, ...unassignedRequest })) {
      return { error: "approvalStale" };
    }
    const retryFilter = { ...identity, ...fields, ...(price.usdRate ? currency : { currency: { $ne: "USD" as const } }), requestId: requestId || { $exists: false }, revision: 0, "invoice.digest": prepared?.digest };
    await ensureFactoryIndex();
    await ensureProductIndex();
    if (!editTarget && prior) {
      if (!await records.findOne(retryFilter, { projection: { _id: 1 } })) return { error: "approvalStale" };
    } else {
      if (prepared && prepared.digest !== prior?.invoice?.digest) {
        try {
          uploaded = await uploadInvoice(prepared);
        } catch (error) {
          console.error("Supply invoice upload failed", error instanceof Error ? error.name : "Unknown error");
          return { error: "invoiceUploadFailed" };
        }
      }
      if (editTarget) {
        const error = await approvedMutation(actor._id, editTarget, async (session) => {
          if (!prior) throw new SupplyConflict("approvalStale");
          const retainedProduct = prior.debtId && prior.product === product && prior.from === from &&
            prior.unit === unit && prior.quantity === quantity && (prior.factor ?? "") === factor &&
            (prior.conversionUnit ?? null) === (conversionUnit ?? null) ? prior.stockProductId : undefined;
          if (prior.stockProductId && !retainedProduct) {
            const removed = await removeSupplyStock(prior.stockProductId, _id, session);
            if (removed.error) throw new SupplyConflict(removed.error);
            await recordActivity(actor, {
              area: "warehouse", change: "activityReversed", title: removed.name, productId: prior.stockProductId,
            }, session);
          }
          const posting = await postSupply({ ...prior, ...fields, ...currency, currency: price.currency, usdRate: price.usdRate }, actor, session, retainedProduct);
          const result = await records.updateOne({ ...identity, revision: editTarget.revision }, {
            $set: { ...fields, ...currency, ...posting, ...(uploaded ? { invoice: uploaded } : {}), updatedAt: now },
            $unset: { ...(price.usdRate ? {} : { currency: "", usdRate: "" }) }, $inc: { revision: 1 },
          }, { session });
          if (!result.matchedCount) throw new SupplyConflict("approvalStale");
          return undefined;
        });
        if (error) {
          if (uploaded) await deleteInvoice(uploaded.key);
          return { error };
        }
        if (uploaded && prior?.invoice) await deleteInvoice(prior.invoice.key);
      } else {
        try {
          const record = {
            ...fields, ...currency, invoice: uploaded, _id, number: await nextSupplyNumber(), supplierId: actor._id,
            ...(requestId ? { requestId } : {}), revision: 0, createdAt: now, updatedAt: now,
          };
          const saved = await stockTransaction(async session => {
            if (requestId) {
              const claim = await warehouseRequests().updateOne({ ...requestMatch, ...unassignedRequest }, {
                $set: { supplyId: _id }, $inc: { revision: 1 },
              }, { session });
              if (!claim.matchedCount) return false;
            }
            const posting = await postSupply(record, actor, session);
            await records.insertOne({ ...record, ...posting }, { session });
            return true;
          });
          if (!saved) {
            if (uploaded) await deleteInvoice(uploaded.key);
            if (!await records.findOne(retryFilter, { projection: { _id: 1 } })) return { error: "approvalStale" };
          }
        } catch (error) {
          if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
          if (uploaded) await deleteInvoice(uploaded.key);
          if (!await records.findOne(retryFilter, { projection: { _id: 1 } })) return { error: "approvalStale" };
        }
      }
    }
  } catch (error) {
    if (error instanceof SupplyConflict) {
      if (uploaded) await deleteInvoice(uploaded.key);
      return { error: error.code };
    }
    // A database error can have an unknown commit result. Keep the uploaded file in that case.
    console.error("Supply expense save failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  complete(form);
}

export async function deleteSupply(_previous: State, form: FormData): Promise<State> {
  const actor = await requireSupplier();
  const _id = text(form, "id");
  const revision = submittedRevision(form);
  if (!isWarehouseId(_id) || revision === null) return { error: "checkFields" };
  try {
    const error = await approvedMutation(actor._id, { scope: "supply", id: _id, revision, operation: "delete" }, async (session) => {
      const records = supplyExpenses();
      const target = { _id, revision, supplierId: actor._id, ...active };
      const entry = await records.findOne(target, { session });
      if (!entry) return "approvalStale";
      if (entry.stockProductId) {
        const removed = await removeSupplyStock(entry.stockProductId, _id, session);
        if (removed.error) return removed.error;
        await recordActivity(actor, {
          area: "warehouse", change: "activityReversed", title: removed.name, productId: entry.stockProductId,
        }, session);
      }
      const result = await records.updateOne(target, {
        $set: { deletedAt: new Date(), updatedAt: new Date() }, $inc: { revision: 1 },
      }, { session });
      if (!result.matchedCount) throw new Error("Supply changed during deletion");
      if (entry.debtId) await debts().updateOne({ _id: entry.debtId }, {
        $set: { deletedAt: new Date(), updatedAt: new Date() }, $inc: { revision: 1 },
      }, { session });
      if (entry.requestId) {
        await warehouseRequests().updateOne({ _id: entry.requestId, supplyId: _id }, {
          $unset: { supplyId: "" }, $inc: { revision: 1 },
        }, { session });
      }
    });
    if (error) return { error };
  } catch (error) {
    console.error("Supply expense deletion failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  complete(form);
}

export async function verifySupply(_previous: State, form: FormData): Promise<State> {
  const actor = await requireSupplyAccess();
  const _id = text(form, "id");
  const revision = submittedRevision(form);
  if (actor.role !== "warehouseman" || !isWarehouseId(_id) || revision === null) return { error: "checkFields" };

  try {
    const now = new Date();
    const error = await stockTransaction(async (session) => {
      const records = supplyExpenses();
      const target = { _id, revision, recipientId: actor._id, verifiedAt: { $exists: false }, ...active };
      const expense = await records.findOne(target, { session });
      if (!expense) return "approvalStale";
      const name = productName(expense.product);
      if (!name) return "checkFields";
      const result = await appendStock(name, expense.unit, {
        id: _id, supplyId: _id, kind: "receipt", quantity: expense.quantity,
        day: employmentToday(), createdAt: now, createdBy: actor._id,
      }, session, text(form, "factor"), text(form, "conversionUnit"));
      if ("error" in result) return result.error;
      const updated = await records.updateOne(target, {
        $set: { verifiedAt: now, updatedAt: now, stockProductId: result.productId }, $inc: { revision: 1 },
      }, { session });
      if (!updated.matchedCount) throw new Error("Supply changed during receipt");
      await recordActivity(actor, {
        area: "warehouse", change: result.created ? "activityMinimumRequired" : "activityReceived", title: result.name, productId: result.productId,
      }, session);
    });
    if (error) return { error };
  } catch (error) {
    console.error("Supply verification failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  complete(form);
}
