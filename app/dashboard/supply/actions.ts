"use server";

import { createHash, randomUUID } from "node:crypto";
import { Decimal128, MongoServerError, type ClientSession } from "mongodb";
import { revalidatePath } from "next/cache";
import { completeMutation } from "@/lib/mutation-result";
import { recordActivity } from "@/lib/activity";
import { approvalStatus, approvedMutation } from "@/lib/approval-data";
import { debts } from "@/lib/debt-data";
import { debtsPath } from "@/lib/debts";
import { ensureFactoryIndex, factories } from "@/lib/warehouse-factories";
import { ensureProductIndex, warehouseProducts } from "@/lib/warehouse-data";
import { databaseTransaction, getDatabase } from "@/lib/database";
import { messages } from "@/lib/messages";
import { tableUrl } from "@/lib/table-query";
import { operationRows, supplyImportBytes, type OperationImportState } from "@/lib/operation-workbook";
import { activeRequest, unassignedRequest, warehouseRequests } from "@/lib/request-data";
import { requestsPath } from "@/lib/warehouse-requests";
import { parseOperationAmount, toUzsMinorUnits } from "@/lib/finance";
import type { MessageKey } from "@/lib/messages";
import { parseQuantity, stockQuantity, units, unitScale } from "@/lib/quantity";
import { findSupplySeller, upsertSupplySeller, getRecipient, nextSupplyNumber, requireSupplier, requireSupplyAccess, supplyExpenses } from "@/lib/supply-data";
import { supplyAmount, supplyPath, supplyTotal, supplyQuery, type SupplyExpense, type SupplyInvoice } from "@/lib/supply";
import { deleteInvoice, prepareInvoice, uploadInvoice } from "@/lib/supply-invoices";
import { appendStock, removeSupplyStock, stockTransaction } from "@/lib/stock-write";
import { isWarehouseId, movementTransport, productName, scopedProductKey, warehousePath, warehouseRegistrationPrefix } from "@/lib/warehouse";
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

function refreshSupply() {
  revalidatePath(supplyPath);
  revalidatePath(debtsPath);
  revalidatePath(requestsPath);
  revalidatePath(warehousePath, "layout");
  revalidatePath("/dashboard");
}

function complete(form: FormData): never {
  refreshSupply();
  const page = text(form, "page");
  completeMutation(tableUrl(supplyPath, { ...supplyQuery(Object.fromEntries(form)), page: /^\d{1,5}$/.test(page) ? Math.max(1, Number(page)) : 1 }));
}

class SupplyConflict extends Error {
  constructor(readonly code: MessageKey) { super(code); }
}

async function postSupply(entry: SupplyExpense, actor: NonNullable<Awaited<ReturnType<typeof requireSupplyAccess>>>, session: ClientSession,
  options: { retainedProduct?: string; conversion?: { factor: string; unit: string } } = {}) {
  const { retainedProduct, conversion } = options;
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
    }, session, keepSourceUnit ? "" : conversion?.factor ?? entry.factor, keepSourceUnit ? "" : conversion?.unit ?? entry.conversionUnit ?? "", factory._id);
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
  return { stockProductId: stock.productId, debtId: entry._id };
}

export async function saveSupplySeller(_previous: State, form: FormData): Promise<State> {
  const actor = await requireSupplier();
  const seller = productName(text(form, "name"));
  if (!seller) return { error: "checkFields" };
  const name = await upsertSupplySeller(actor._id, seller.name);
  const request = text(form, "request");
  refreshSupply();
  completeMutation(tableUrl(supplyPath, { seller: name, ...(isWarehouseId(request) ? { operation: "new", request } : {}) }));
}

export async function saveSupply(_previous: State, form: FormData): Promise<State> {
  const actor = await requireSupplier();
  const _id = text(form, "id");
  const editing = form.has("revision");
  const revision = submittedRevision(form);
  const requestId = text(form, "requestId");
  const date = text(form, "date");
  const product = text(form, "product").replace(/\s+/gu, " ");
  const submittedSeller = text(form, "from");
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
    !product || product.length > 120 || !submittedSeller || submittedSeller.length > 120 || !unit || quantity === null || !transport || note.length > 500 || Boolean(factor) !== Boolean(conversionUnit)) return { error: "checkFields" };

  if (!transport.registrationNumber) return { error: "supplyRegistrationRequired" };
  if ("error" in price) return { error: price.error };
  if (conversionUnit && (conversionUnit === unit || "error" in stockQuantity(quantity, unit, conversionUnit, factor, conversionUnit))) {
    return { error: "invalidConversion" };
  }
  const total = usingTotal ? price.amount : supplyTotal(quantity, unitScale(unit), price.amount.toString());
  if (total <= BigInt(0)) return { error: "invalidAmount" };
  const unitPrice = usingTotal ? (total * BigInt(unitScale(unit)) + BigInt(quantity) / BigInt(2)) / BigInt(quantity) : price.amount;
  const file = form.get("invoice");
  const hasInvoice = file instanceof File && file.size > 0;
  const prepared = hasInvoice ? await prepareInvoice(file) : null;
  if (hasInvoice && !prepared) return { error: "invalidInvoice" };

  let uploaded: SupplyInvoice | undefined;
  try {
    const records = supplyExpenses();
    const prior = await records.findOne({ _id });
    const from = editing && prior?.supplierId === actor._id && prior.from === submittedSeller
      ? prior.from : !editing ? await findSupplySeller(actor._id, submittedSeller) : undefined;
    if (!from) return { error: editing ? "approvalStale" : "paymentSellerRequired" };
    const confirmed = editing && prior?.supplierId === actor._id && prior.verifiedAt ? prior : undefined;
    if (confirmed && confirmed.recipientId !== recipientId) return { error: "supplyRecipientLocked" };
    const recipientName = confirmed?.recipientName ?? (await getRecipient(recipientId))?.fullName;
    if (!recipientName) return { error: "warehouseRecipientUnavailable" };
    const now = new Date();
    const fields = { date, product, from, recipientId, recipientName, unit, quantity,
      price: unitPrice.toString(), totalAmount: total.toString(), transport, note, factor, conversionUnit: conversionUnit ?? null };
    const currency = price.currency === "USD" ? { currency: "USD" as const, usdRate: price.usdRate } : {};
    const identity = { _id, supplierId: actor._id, ...active };
    const editTarget = revision !== null ? { scope: "supply" as const, id: _id, revision, operation: "edit" as const } : null;
    if (transport.registrationNumber?.toUpperCase().startsWith(warehouseRegistrationPrefix)
        && transport.registrationNumber !== prior?.transport?.registrationNumber) return { error: "checkFields" };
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
    const retryFilter = { ...identity, ...fields, ...(price.usdRate ? currency : { currency: { $ne: "USD" as const } }), requestId: requestId || { $exists: false }, revision: 0, "invoice.digest": prepared?.digest ?? { $exists: false } };
    if (editTarget && prior?.verifiedAt) {
      await ensureFactoryIndex();
      await ensureProductIndex();
    }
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
          const current = await records.findOne({ ...identity, revision: editTarget.revision }, { session });
          if (!current) throw new SupplyConflict("approvalStale");
          if (current.verifiedAt && current.recipientId !== recipientId) throw new SupplyConflict("supplyRecipientLocked");
          const retainedProduct = current.debtId && current.product === product && current.from === from &&
            current.unit === unit && current.quantity === quantity && (current.factor ?? "") === factor &&
            (current.conversionUnit ?? null) === (conversionUnit ?? null) ? current.stockProductId : undefined;
          if (current.stockProductId && !retainedProduct) {
            const removed = await removeSupplyStock(current.stockProductId, _id, session);
            if (removed.error) throw new SupplyConflict(removed.error);
            await recordActivity(actor, {
              area: "warehouse", change: "activityReversed", title: removed.name, productId: current.stockProductId,
            }, session);
          }
          const posting = current.verifiedAt ? await postSupply({
            ...current, ...fields, currency: price.currency, usdRate: price.usdRate,
          }, actor, session, { retainedProduct }) : {};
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
            ...fields, ...currency, ...(uploaded ? { invoice: uploaded } : {}), _id, number: await nextSupplyNumber(), supplierId: actor._id,
            ...(requestId ? { requestId } : {}), confirmationRequired: true as const, revision: 0, createdAt: now, updatedAt: now,
          };
          const saved = await databaseTransaction(async session => {
            if (requestId) {
              const claim = await warehouseRequests().updateOne({ ...requestMatch, ...unassignedRequest }, {
                $set: { supplyId: _id }, $inc: { revision: 1 },
              }, { session });
              if (!claim.matchedCount) return false;
            }
            await records.insertOne(record, { session });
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

async function receiveLegacySupply(expense: SupplyExpense, actor: NonNullable<Awaited<ReturnType<typeof requireSupplyAccess>>>,
  session: ClientSession, factor: string, unit: string) {
  const name = productName(expense.product);
  if (!name) throw new SupplyConflict("checkFields");
  const result = await appendStock(name, expense.unit, {
    id: expense._id, supplyId: expense._id, kind: "receipt", quantity: expense.quantity,
    day: employmentToday(), createdAt: new Date(), createdBy: actor._id,
  }, session, factor, unit);
  if ("error" in result) throw new SupplyConflict(result.error);
  await recordActivity(actor, {
    area: "warehouse", change: result.created ? "activityMinimumRequired" : "activityReceived", title: result.name, productId: result.productId,
  }, session);
  return { stockProductId: result.productId };
}

export async function verifySupply(_previous: State, form: FormData): Promise<State> {
  const actor = await requireSupplyAccess();
  const _id = text(form, "id");
  const revision = submittedRevision(form);
  if (actor.role !== "warehouseman" || !isWarehouseId(_id) || revision === null) return { error: "checkFields" };

  try {
    const now = new Date();
    await ensureFactoryIndex();
    const error = await stockTransaction(async (session) => {
      const records = supplyExpenses();
      const target = { _id, revision, recipientId: actor._id, verifiedAt: null, ...active };
      const expense = await records.findOne(target, { session });
      if (!expense) return "approvalStale";
      const factor = text(form, "factor");
      const unit = text(form, "conversionUnit");
      const posting = expense.confirmationRequired
        ? await postSupply(expense, actor, session, { conversion: factor || unit ? { factor, unit } : undefined })
        : await receiveLegacySupply(expense, actor, session, factor, unit);
      const updated = await records.updateOne(target, {
        $set: { ...posting, verifiedAt: now, updatedAt: now }, $inc: { revision: 1 },
      }, { session });
      if (!updated.matchedCount) throw new SupplyConflict("approvalStale");
    });
    if (error) return { error };
  } catch (error) {
    if (error instanceof SupplyConflict) return { error: error.code };
    console.error("Supply verification failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  complete(form);
}

export async function importSupply(_previous: OperationImportState, form: FormData): Promise<OperationImportState> {
  const actor = await requireSupplier();
  const parsed = await operationRows(form.get("workbook"), "supply");
  if (!parsed.rows) return parsed;
  const recipientId = text(form, "recipient");
  if (!isWarehouseId(recipientId)) return { error: "warehouseRecipientUnavailable" };
  const recipient = await getRecipient(recipientId);
  if (!recipient?.fullName) return { error: "warehouseRecipientUnavailable" };
  const files = form.getAll("invoices").filter((file): file is File => file instanceof File && file.size > 0);
  if (files.length > 25 || files.reduce((sum, file) => sum + file.size, 0) + (form.get("workbook") as File).size > supplyImportBytes) {
    return { error: "excelFormat" };
  }
  const fileByName = new Map(files.map(file => [file.name, file]));
  if (fileByName.size !== files.length) return { error: "invalidInvoice" };
  const invoices = new Map<string, NonNullable<Awaited<ReturnType<typeof prepareInvoice>>>>();

  function unitOf(value: string) {
    return units.find(unit => unit === value || messages.ru[unit] === value || messages.uz[unit] === value);
  }

  const recipientName = recipient.fullName;
  const entries: { line: number; invoiceName: string; fields: Pick<SupplyExpense,
    "date" | "product" | "from" | "recipientId" | "unit" | "quantity" | "price" | "totalAmount" |
    "currency" | "usdRate" | "transport" | "note" | "factor" | "conversionUnit"> }[] = [];
  const seller = text(form, "seller");
  const sellers = new Map<string, string | undefined>();
  for (const { row, line } of parsed.rows) {
    const date = text(row, "date");
    const product = productName(text(row, "product"))?.name;
    const suppliedName = productName(text(row, "from"))?.name;
    if (seller && suppliedName && productName(seller)?.nameKey !== productName(suppliedName)?.nameKey) return { error: "excelRow", line };
    const name = seller || suppliedName;
    if (!name) return { error: "paymentSellerRequired", line };
    if (!sellers.has(name)) sellers.set(name, await findSupplySeller(actor._id, name));
    const from = sellers.get(name);
    if (!from) return { error: "paymentSellerRequired", line };
    const unit = unitOf(text(row, "unit"));
    const quantity = unit ? parseQuantity(text(row, "quantity"), unit) : null;
    const price = parseOperationAmount(row);
    const transport = movementTransport(row);
    const note = text(row, "note");
    const factor = text(row, "factor").replace(",", ".");
    const alternate = text(row, "conversionUnit");
    const conversionUnit = unitOf(alternate);
    const invoiceName = text(row, "invoice");
    if (!product || !from || !unit || quantity === null || !isEmploymentDate(date) || "error" in price ||
        !transport || transport.registrationNumber?.toUpperCase().startsWith(warehouseRegistrationPrefix) ||
        note.length > 500 || Boolean(alternate) !== Boolean(conversionUnit) || Boolean(factor) !== Boolean(conversionUnit) ||
        (conversionUnit && (unit === conversionUnit || "error" in stockQuantity(quantity, unit, conversionUnit, factor, conversionUnit)))) {
      return { error: "excelRow", line };
    }
    if (!transport.registrationNumber) return { error: "supplyRegistrationRequired", line };
    const file = fileByName.get(invoiceName);
    if (invoiceName && !file) return { error: "invoiceRequired", line };
    if (file && !invoices.has(invoiceName)) {
      const invoice = await prepareInvoice(file);
      if (!invoice) return { error: "invalidInvoice", line };
      invoices.set(invoiceName, invoice);
    }
    const unitPrice = (price.amount * BigInt(unitScale(unit)) + BigInt(quantity) / BigInt(2)) / BigInt(quantity);
    entries.push({ line, invoiceName, fields: {
      date, product, from, recipientId, unit, quantity,
      price: unitPrice.toString(), totalAmount: price.amount.toString(), currency: price.currency, usdRate: price.usdRate,
      transport, note, factor, conversionUnit: conversionUnit ?? null,
    } });
  }

  // Use a separate object per operation because editing or deleting one supply removes its invoice.
  const digest = createHash("sha256").update(JSON.stringify(entries.map(({ fields, invoiceName }) =>
    JSON.stringify([fields, invoices.get(invoiceName)?.digest ?? null])).sort())).digest("hex");
  const _id = `${actor._id}:${digest}`;
  const attempt = randomUUID();
  const imports = getDatabase().collection<{ _id: string; attempt: string; importedAt: Date }>("supply_imports");
  const uploads: SupplyInvoice[] = [];
  let line: number | undefined;
  let uploading = false;
  try {
    if (await imports.findOne({ _id })) return { error: "excelDuplicate" };
    uploading = true;
    const results = await Promise.allSettled(entries.map(async entry => {
      const prepared = invoices.get(entry.invoiceName);
      if (!prepared) return undefined;
      const invoice = await uploadInvoice(prepared);
      uploads.push(invoice);
      return invoice;
    }));
    const records = results.map((result, index) => {
      if (result.status === "rejected") {
        line = entries[index].line;
        throw result.reason;
      }
      return { ...entries[index], invoice: result.value, id: randomUUID() };
    });
    uploading = false;
    const firstNumber = await nextSupplyNumber(records.length) - records.length + 1;
    const now = new Date();
    await databaseTransaction(async session => {
      await imports.insertOne({ _id, attempt, importedAt: now }, { session });
      for (const [index, row] of records.entries()) {
        line = row.line;
        const entry: SupplyExpense = {
          ...row.fields, recipientName, _id: row.id, number: firstNumber + index, ...(row.invoice ? { invoice: row.invoice } : {}),
          supplierId: actor._id, confirmationRequired: true, revision: 0, createdAt: now, updatedAt: now,
        };
        await supplyExpenses().insertOne(entry, { session });
      }
    });
  } catch (error) {
    const committed = await imports.findOne({ _id }).catch(() => undefined);
    if (committed?.attempt !== attempt) {
      // An unknown commit outcome requires confirmation before removing referenced invoices.
      if (committed !== undefined || uploading) await Promise.all(uploads.map(invoice => deleteInvoice(invoice.key)));
      if (committed || (error instanceof MongoServerError && error.code === 11000)) return { error: "excelDuplicate" };
      if (uploading) return { error: "invoiceUploadFailed", line };
      if (error instanceof SupplyConflict) return { error: error.code, line };
      console.error("Supply import failed", error instanceof Error ? error.name : "Unknown error");
      return { error: "excelUnavailable" };
    }
  }

  refreshSupply();
  return { count: entries.length };
}
