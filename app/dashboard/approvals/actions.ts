"use server";

import { revalidatePath } from "next/cache";
import { approvalId, approvals, type Approval } from "@/lib/approval-data";
import { approvalReasonLimit, approvalsPath, parseApprovalTarget, supplierPermissionsPath, type ApprovalTarget } from "@/lib/approvals";
import { requireAccountant, requireLedger, financeEntries, financeMutationFilter } from "@/lib/finance-data";
import { amountField, financePath, bankPath, rateField, type Currency } from "@/lib/finance";
import type { MessageKey } from "@/lib/messages";
import { requireWarehouseman, warehouseProducts } from "@/lib/warehouse-data";
import { quantityField } from "@/lib/quantity";
import { isWarehouseId, warehousePath } from "@/lib/warehouse";
import { requireSupplier, supplyExpenses } from "@/lib/supply-data";
import { supplyAmount, supplyPath } from "@/lib/supply";
import { activeRequest, unassignedRequest, warehouseRequests } from "@/lib/request-data";
import { requestsPath } from "@/lib/warehouse-requests";
import { activeDebt, debts } from "@/lib/debt-data";
import { debtsPath } from "@/lib/debts";
import { paymentManagementFilter, futurePayments } from "@/lib/future-payment-data";
import { bankFuturePaymentsPath, futurePaymentsPath } from "@/lib/future-payments";
import { factories } from "@/lib/warehouse-factories";
import { activePayrollWorker, payrollWorkers } from "@/lib/payroll-data";
import { payrollPath } from "@/lib/payroll";
import { requireDirector } from "@/lib/worker-data";

type RequestState = { error?: MessageKey; submitted?: boolean };

function amount(value: { toString(): string }, currency: Currency | "USDT" = "UZS") {
  return `${amountField(value.toString())} ${currency}`;
}

export async function requestApproval(input: ApprovalTarget, reason: unknown): Promise<RequestState> {
  const target = input && parseApprovalTarget(input);
  if (!target) return { error: "checkFields" };

  const account = (target.scope === "finance" || target.scope === "futurePayment") ? await requireLedger()
    : (target.scope === "debt" || target.scope === "payrollWorker") ? await requireAccountant()
    : target.scope === "supply" ? await requireSupplier() : await requireWarehouseman();
  if (account.role === "director") return { error: "checkFields" };
  const comment = typeof reason === "string" ? reason.trim() : "";
  if (!comment || comment.length > approvalReasonLimit) return { error: "approvalReasonRequired" };

  try {
    const details: NonNullable<Approval["details"]> = [];
    const field = (label: MessageKey, value: string | undefined | null) => {
      if (value) details.push({ label, value });
    };
    let title: string | undefined;
    if (target.scope === "finance") {
      const entry = await financeEntries().findOne({ _id: target.id, revision: target.revision, ...await financeMutationFilter(account) });
      title = entry?.name;
      if (entry) {
        field("date", entry.date);
        field("counterparty", entry.counterparty);
        field(entry.kind, amount(entry.amount, entry.currency));
        field("paymentComment", entry.paymentComment);
      }
    } else if (target.scope === "supply") {
      const expense = await supplyExpenses().findOne({
        _id: target.id, revision: target.revision, supplierId: account._id, deletedAt: { $exists: false },
      });
      title = expense ? `#${expense.number} · ${expense.product}` : undefined;
      if (expense) {
        field("date", expense.date);
        field("supplyFrom", expense.from);
        field("supplyRecipient", expense.recipientName);
        field("registrationNumber", expense.transport?.registrationNumber);
        field("vehicleType", expense.transport?.vehicleType);
        field("vehicleNumber", expense.transport?.vehicleNumber);
        field("quantity", `${quantityField(expense.quantity, expense.unit)} ${expense.unit}`);
        field("supplyTotal", amount(supplyAmount(expense), expense.currency));
        field("usdRate", expense.usdRate ? rateField(expense.usdRate) : undefined);
        field("requestNote", expense.note);
      }
    } else if (target.scope === "debt") {
      const debt = await debts().findOne({ _id: target.id, revision: target.revision, supplyId: { $exists: false }, ...activeDebt });
      title = debt ? `${debt.purpose} · ${debt.creditor}` : undefined;
      if (debt) {
        field("date", debt.date);
        field("debtAmount", amount(debt.amount));
        field("legacyDebtPaid", amount(debt.paid));
      }
    } else if (target.scope === "futurePayment") {
      const payment = await futurePayments().findOne({
        _id: target.id, revision: target.revision, ...paymentManagementFilter(account),
      });
      title = payment ? `${payment.purpose} · ${payment.payee}` : undefined;
      if (payment) {
        field("paymentStartDate", payment.startDate ?? payment.dueDate);
        field("paymentEndDate", payment.dueDate);
        field("paymentCategory", payment.category);
        field("amount", amount(payment.sourceAmount ?? payment.amount, payment.usdRate ? "USD" : "UZS"));
        if (payment.paidAmount) field("paymentPaidSoFar", amount(payment.paidAmount));
        field("paymentComment", payment.paymentComment);
      }
    } else if (target.scope === "request") {
      const request = await warehouseRequests().findOne({ _id: target.id, revision: target.revision, ...activeRequest, ...unassignedRequest });
      title = request?.product;
      if (request) {
        field("quantity", `${quantityField(request.quantity, request.unit)} ${request.unit}`);
        field("requestCreatedBy", request.creatorName);
        field("requestNote", request.note);
      }
    } else if (target.scope === "payrollWorker") {
      const worker = await payrollWorkers().findOne({ _id: target.id, revision: target.revision, ...activePayrollWorker });
      title = worker ? worker.name || worker._id : undefined;
      if (worker) {
        field("role", worker.position);
        field("startDate", worker.startDate);
        field("endDate", worker.endDate ?? undefined);
      }
    } else if (target.scope === "factory") {
      const factory = await factories().findOne({ _id: target.id, revision: target.revision }, { projection: { name: 1 } });
      if (factory && (target.operation === "edit" || !await warehouseProducts().findOne({ factoryId: target.id }, { projection: { _id: 1 } }))) {
        title = factory.name;
        field("factoryName", factory.name);
      }
    } else {
      const id = target.scope === "product" ? target.id : target.productId;
      if (!id || !isWarehouseId(id)) return { error: "checkFields" };
      const product = await warehouseProducts().findOne({
        _id: id, revision: target.revision,
        ...(target.scope === "movement" ? { "movements.id": target.id } : {}),
        ...(target.scope === "product" && target.operation === "delete" ? { movements: { $size: 0 } } : {}),
      }, { projection: { name: 1, factoryId: 1, unit: 1, quantity: 1, ...(target.scope === "movement" ? { movements: { $elemMatch: { id: target.id } } } : {}) } });
      const movement = product?.movements?.[0];
      if (product && !movement?.supplyId) {
        const factory = product.factoryId ? await factories().findOne({ _id: product.factoryId }, { projection: { name: 1 } }) : null;
        title = [factory?.name, product.name, ...(movement ? [movement.day, quantityField(movement.quantity, product.unit)] : [])]
          .filter(Boolean).join(" · ");
        const unit = product.unit ?? "pieces";
        field("factoryName", factory?.name);
        field("balance", `${quantityField(product.quantity, unit)} ${unit}`);
        if (movement) {
          field("date", movement.day);
          field(movement.kind, `${quantityField(movement.quantity, unit)} ${unit}`);
          field("registrationNumber", movement.transport?.registrationNumber);
          field("requestNote", movement.note);
          field("destinationRecipient", movement.destination?.recipient);
          field("destinationBlock", movement.destination?.block);
          field("destinationFloor", movement.destination?.floor);
        }
      }
    }
    if (!title) return { error: "approvalStale" };

    await approvals().updateOne({ _id: approvalId(account._id, target) }, {
      $setOnInsert: {
        ...target, actor: account._id, actorName: account.fullName ?? account.username ?? account.role,
        title, reason: comment, details, status: "pending", requestedAt: new Date(),
      },
    }, { upsert: true });
  } catch (error) {
    console.error("Approval request failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "saveError" };
  }
  revalidateApprovalViews(target.scope);
  return { submitted: true };
}

function revalidateApprovalViews(scope: ApprovalTarget["scope"]) {
  revalidatePath(approvalsPath);
  revalidatePath(supplierPermissionsPath);
  if (scope === "request") revalidatePath(requestsPath);
  else if (scope === "debt") revalidatePath(debtsPath);
  else if (scope === "payrollWorker") revalidatePath(payrollPath);
  else if (scope === "futurePayment") {
    revalidatePath(futurePaymentsPath);
    revalidatePath(bankFuturePaymentsPath);
  }
  else if (scope === "finance") {
    revalidatePath(financePath);
    revalidatePath(bankPath);
  } else revalidatePath(scope === "supply" ? supplyPath : warehousePath, "layout");
}

export async function decideApproval(form: FormData) {
  await requireDirector();
  const id = form.get("id");
  const decision = form.get("decision");
  if (typeof id !== "string" || id.length > 500 || (decision !== "approved" && decision !== "rejected")) return;

  const result = await approvals().findOneAndUpdate({ _id: id, status: "pending" },
    { $set: { status: decision, decidedAt: new Date() } }, { projection: { scope: 1 } });
  if (result) revalidateApprovalViews(result.scope);
  else revalidatePath(approvalsPath);
}
