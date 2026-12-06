"use server";

import { revalidatePath } from "next/cache";
import { approvalId, approvals } from "@/lib/approval-data";
import { approvalsPath, type ApprovalTarget } from "@/lib/approvals";
import { requireAccountant, financeEntries, financeEditable } from "@/lib/finance-data";
import { financePath } from "@/lib/finance";
import type { MessageKey } from "@/lib/messages";
import { requireWarehouseman, warehouseProducts } from "@/lib/warehouse-data";
import { quantityField } from "@/lib/quantity";
import { isWarehouseId, warehousePath } from "@/lib/warehouse";
import { requireSupplier, supplyExpenses } from "@/lib/supply-data";
import { supplyPath } from "@/lib/supply";
import { activeRequest, unassignedRequest, warehouseRequests } from "@/lib/request-data";
import { requestsPath } from "@/lib/warehouse-requests";
import { activeDebt, debts } from "@/lib/debt-data";
import { debtsPath } from "@/lib/debts";
import { editablePayments, futurePayments } from "@/lib/future-payment-data";
import { futurePaymentsPath } from "@/lib/future-payments";
import { factories } from "@/lib/warehouse-factories";
import { requireDirector } from "@/lib/worker-data";

type RequestState = { error?: MessageKey; submitted?: boolean };

export async function requestApproval(target: ApprovalTarget): Promise<RequestState> {
  if (!target || !["finance", "supply", "product", "movement", "request", "debt", "futurePayment", "factory"].includes(target.scope) ||
    !["edit", "delete"].includes(target.operation) || !isWarehouseId(target.id) ||
    !Number.isSafeInteger(target.revision) || target.revision < 0) return { error: "checkFields" };

  const account = (target.scope === "finance" || target.scope === "debt" || target.scope === "futurePayment") ? await requireAccountant()
    : target.scope === "supply" ? await requireSupplier() : await requireWarehouseman();
  try {
    let title: string | undefined;
    if (target.scope === "finance") {
      const entry = await financeEntries().findOne({ _id: target.id, revision: target.revision, ...financeEditable }, { projection: { name: 1 } });
      title = entry?.name;
    } else if (target.scope === "supply") {
      const expense = await supplyExpenses().findOne({
        _id: target.id, revision: target.revision, supplierId: account._id, deletedAt: { $exists: false },
      }, { projection: { number: 1, product: 1 } });
      title = expense ? `#${expense.number} · ${expense.product}` : undefined;
    } else if (target.scope === "debt") {
      const debt = await debts().findOne({ _id: target.id, revision: target.revision, supplyId: { $exists: false }, ...activeDebt },
        { projection: { purpose: 1, creditor: 1 } });
      title = debt ? `${debt.purpose} · ${debt.creditor}` : undefined;
    } else if (target.scope === "futurePayment") {
      const payment = await futurePayments().findOne({
        _id: target.id, owner: account._id, revision: target.revision, ...editablePayments,
      }, { projection: { purpose: 1, payee: 1 } });
      title = payment ? `${payment.purpose} · ${payment.payee}` : undefined;
    } else if (target.scope === "request") {
      const request = await warehouseRequests().findOne({ _id: target.id, revision: target.revision, ...activeRequest, ...unassignedRequest },
        { projection: { product: 1 } });
      title = request?.product;
    } else if (target.scope === "factory") {
      const factory = await factories().findOne({ _id: target.id, revision: target.revision }, { projection: { name: 1 } });
      if (factory && (target.operation === "edit" || !await warehouseProducts().findOne({ factoryId: target.id }, { projection: { _id: 1 } }))) {
        title = factory.name;
      }
    } else {
      const id = target.scope === "product" ? target.id : target.productId;
      if (!id || !isWarehouseId(id)) return { error: "checkFields" };
      const product = await warehouseProducts().findOne({
        _id: id, revision: target.revision,
        ...(target.scope === "movement" ? { "movements.id": target.id } : {}),
        ...(target.scope === "product" && target.operation === "delete" ? { movements: { $size: 0 } } : {}),
      }, { projection: { name: 1, factoryId: 1, unit: 1, ...(target.scope === "movement" ? { movements: { $elemMatch: { id: target.id } } } : {}) } });
      const movement = product?.movements?.[0];
      if (product && !movement?.supplyId) {
        const factory = product.factoryId ? await factories().findOne({ _id: product.factoryId }, { projection: { name: 1 } }) : null;
        title = [factory?.name, product.name, ...(movement ? [movement.day, quantityField(movement.quantity, product.unit)] : [])]
          .filter(Boolean).join(" · ");
      }
    }
    if (!title) return { error: "approvalStale" };

    const sanitized = { scope: target.scope, id: target.id, revision: target.revision, operation: target.operation,
      ...(target.scope === "movement" ? { productId: target.productId } : {}) };
    await approvals().updateOne({ _id: approvalId(account._id, sanitized) }, {
      $setOnInsert: {
        ...sanitized, actor: account._id, actorName: account.fullName ?? account.username ?? account.role,
        title, status: "pending", requestedAt: new Date(),
      },
    }, { upsert: true });
  } catch (error) {
    console.error("Approval request failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  revalidatePath(approvalsPath);
  if (target.scope === "request") revalidatePath(requestsPath);
  else if (target.scope === "debt") revalidatePath(debtsPath);
  else if (target.scope === "futurePayment") revalidatePath(futurePaymentsPath);
  else revalidatePath(target.scope === "finance" ? financePath : target.scope === "supply" ? supplyPath : warehousePath, "layout");
  return { submitted: true };
}

export async function decideApproval(form: FormData) {
  await requireDirector();
  const id = form.get("id");
  const decision = form.get("decision");
  if (typeof id !== "string" || id.length > 500 || (decision !== "approved" && decision !== "rejected")) return;

  await approvals().updateOne({ _id: id, status: "pending" }, { $set: { status: decision, decidedAt: new Date() } });
  revalidatePath(approvalsPath);
}
