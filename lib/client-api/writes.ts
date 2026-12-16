import "server-only";

import { decideApproval, requestApproval } from "@/app/dashboard/approvals/actions";
import { importDebts } from "@/app/dashboard/debts/excel-action";
import { deleteDebt, payCreditor, saveDebt } from "@/app/dashboard/debts/actions";
import { deleteEntry, saveEntry } from "@/app/dashboard/finance/actions";
import { importWorkbook } from "@/app/dashboard/finance/excel-action";
import { manageFuturePayment, saveFuturePayment, savePaymentCategory } from "@/app/dashboard/future-payments/actions";
import { markActivityRead } from "@/app/dashboard/notifications/actions";
import { decideRequest, deleteRequest, saveRequest } from "@/app/dashboard/requests/actions";
import { updateProfile } from "@/app/dashboard/settings/actions";
import { deleteSupply, importSupply, saveSupply, saveSupplySeller, verifySupply } from "@/app/dashboard/supply/actions";
import { saveFactory } from "@/app/dashboard/warehouse/factory-actions";
import { changeMovement, createMovement, deleteProduct, saveProduct, saveStockMinimum } from "@/app/dashboard/warehouse/actions";
import { manageWorker, saveWorker } from "@/app/dashboard/workers/actions";
import type { ApprovalTarget } from "../approvals";
import { parsePaymentQuery } from "../future-payments";
import { readFields, readJson } from "./body";
import { accountants, ApiError, directors, financeRoles, ledgerCreators, requireRole, signedInRoles, suppliers, warehousemen, type ApiInput, type Endpoint } from "./contract";

type FormAction = (form: FormData) => Promise<unknown>;

function write(path: string, roles: Endpoint["roles"], description: string, example: string, action: FormAction,
  upload?: "invoice" | "workbook" | "supplyWorkbook"): Endpoint {
  return { path, method: "POST", roles, description, example, run: async ({ request }) => action(await readFields(request, upload)) };
}

const paymentQuery = parsePaymentQuery({});
const id = "11111111-1111-4111-8111-111111111111";
const reference = JSON.stringify({ id, revision: 0 });
const destination = { block: "A", floor: "2", recipient: "Worker Full Name" };
const money = { amount: "150000.00", date: "2026-12-06", currency: "UZS", method: "cash" };

async function submitApproval({ request, account }: ApiInput) {
  const data = await readJson(request);
  const roleByScope = new Map<unknown, Exclude<Endpoint["roles"], "public">>([
    ["payrollWorker", accountants], ["finance", ledgerCreators], ["debt", accountants], ["futurePayment", ledgerCreators], ["supply", suppliers],
    ["movement", warehousemen], ["factory", warehousemen], ["product", warehousemen], ["request", warehousemen],
  ]);
  const roles = roleByScope.get(data.scope);
  if (!roles || typeof data.id !== "string" || typeof data.revision !== "number" ||
      (data.operation !== "edit" && data.operation !== "delete") ||
      (data.scope === "movement" && typeof data.productId !== "string")) throw new ApiError(400, "checkFields");

  requireRole(account.role, roles);
  return requestApproval({
    id: data.id, revision: data.revision, operation: data.operation, scope: data.scope,
    ...(data.scope === "movement" ? { productId: data.productId } : {}),
  } as ApprovalTarget, data.reason);
}

export const writes: readonly Endpoint[] = [
  write("finance/save", ledgerCreators, "Create a ledger entry. Include revision to edit with approval. For USD include usdRate, the UZS price of one USD. With method other, paymentComment is optional.",
    JSON.stringify({ id, ...money, name: "Materials", kind: "expense", currency: "UZS", counterparty: "Supplier" }), f => saveEntry({}, f)),
  write("finance/delete", ledgerCreators, "Delete a ledger entry with director approval. Treasurers can correct their own posted transfers, including linked planned payments, creditor payments, and payroll.", reference, f => deleteEntry({}, f)),
  write("finance/import", accountants, "Import an Excel workbook atomically. Duplicate workbooks are rejected. Limit 512 KiB and 1,000 rows.",
    "multipart/form-data: workbook=@finance.xlsx", f => importWorkbook({}, f), "workbook"),
  write("debts/import", accountants, "Import debt records atomically using the localized debt workbook template. Up to 1,000 rows and 512 KiB.",
    "multipart/form-data: workbook=@debts.xlsx", f => importDebts({}, f), "workbook"),
  write("debts/save", accountants, "Create a debt in UZS or USD. Use usdRate with USD; the debt groups under the existing creditor name. Include revision to edit with approval.", JSON.stringify({ id, creditor: "Supplier", purpose: "Materials", amount: money.amount, date: money.date }), f => saveDebt({}, f)),
  write("debts/pay", ledgerCreators, "Post a creditor payment as a finance expense. Treasurers may use transfer only. Accountants may send splitPayment, cashAmount and transferAmount for a split in UZS. Send creditor instead of a debt id. Use a new paymentId for each payment and reuse it on retry. Excess remains visible as overpayment. Supports currency and usdRate. Optional paymentComment is accepted for treasurer transfers and for method other.",
    JSON.stringify({ creditor: "Supplier", paymentId: "22222222-2222-4222-8222-222222222222", ...money }), f => payCreditor({}, f)),
  write("debts/delete", accountants, "Archive a debt with approval. Posted payments remain in Finance.", reference, f => deleteDebt({}, f)),
  write("future-payments/categories/save", financeRoles, "Create a planned-payment category.", JSON.stringify({ name: "Rent" }), f => savePaymentCategory({}, f)),
  write("future-payments/save", [...financeRoles, "treasurer"], "Schedule a payment in UZS or USD under an existing category. Send startDate and dueDate for its date range. Use usdRate with USD and paymentComment with method other. To edit an owned payment before posting to Finance, include revision and obtain director approval.",
    JSON.stringify({ id, purpose: "Rent", payee: "Landlord", category: "Rent", startDate: "2026-12-01", dueDate: "2026-12-10", amount: money.amount, method: "transfer" }), f => saveFuturePayment(paymentQuery, {}, f)),
  write("future-payments/register", [...financeRoles, "treasurer"], "Register a payment and atomically post the expense. Treasurers can pay a transfer plan in installments up to its remaining balance. Directors and accountants may send splitPayment, cashAmount and transferAmount for a split in UZS. Pass amount, currency and usdRate for the actual payment, and optional paymentComment with method other.",
    JSON.stringify({ id, revision: 0, registeredDate: money.date, method: "transfer" }), f => manageFuturePayment(paymentQuery, "register", {}, f)),
  write("future-payments/delete", ledgerCreators, "Archive a pending payment with director approval. Treasurers manage transfer plans. Posted installments remain in Finance.", reference, f => manageFuturePayment(paymentQuery, "delete", {}, f)),
  write("warehouse/factories/create", warehousemen, "Create a named seller (the warehouse factory record).", JSON.stringify({ id, name: "Cement Factory" }), f => saveFactory("create", {}, f)),
  write("warehouse/factories/rename", warehousemen, "Rename a seller with director approval.", JSON.stringify({ id, revision: 0, name: "New Factory Name" }), f => saveFactory("edit", {}, f)),
  write("warehouse/factories/delete", warehousemen, "Delete an empty seller inventory with director approval.", reference, f => saveFactory("delete", {}, f)),
  write("warehouse/movements/create", warehousemen, "Receive or issue stock. Include factoryId to use the seller’s stock. Registration numbers are generated automatically. Optional fields are note, vehicleType and vehicleNumber. Issues require block, floor and recipient. Use conversionUnit and factor when entering a different unit from stock.",
    JSON.stringify({ movementId: id, factoryId: "22222222-2222-4222-8222-222222222222", name: "Cement", kind: "issue", unit: "kg", quantity: "25.5", vehicleType: "Truck", vehicleNumber: "01 A 123 BC", ...destination }), f => createMovement({}, f)),
  write("warehouse/movements/change", warehousemen, "Update or remove a movement with approval. Use the enclosing product id and revision. An update includes kind, unit, quantity and any required destination or conversion. Registration numbers are preserved. Omitted vehicle fields are retained; send an empty string to clear a field.",
    JSON.stringify({ id, revision: 2, movementId: "22222222-2222-4222-8222-222222222222", operation: "remove" }), f => changeMovement({}, f)),
  write("warehouse/products/rename", warehousemen, "Rename a product with approval.", JSON.stringify({ id, revision: 0, name: "Cement" }), f => saveProduct({}, f)),
  write("warehouse/products/delete", warehousemen, "Delete a product with no movements and with approval.", reference, f => deleteProduct({}, f)),
  write("warehouse/products/minimum", directors, "Set the minimum in the product's unit. Pass the previous stored threshold, or an empty string if unset.",
    JSON.stringify({ id, previousMinimum: "", threshold: "5" }), f => saveStockMinimum({}, f)),
  write("requests/save", warehousemen, "Create a request. Creates a pending request. Editing with approval resets the request to pending.",
    JSON.stringify({ id, product: "Cement", unit: "kg", quantity: "25", note: "For repairs" }), f => saveRequest({}, f)),
  write("requests/decide", directors, "Approve or cancel a procurement request with its current revision. Only approved requests are visible to suppliers.", JSON.stringify({ id, revision: 0, status: "approved" }), f => decideRequest({}, f)),
  write("requests/delete", warehousemen, "Delete a warehouse request with approval.", reference, f => deleteRequest({}, f)),
  write("supply/import", suppliers, "Import up to 25 supply rows using the localized template. Assign one warehouseman and include a registration number on every row and attach any named invoice. The workbook and invoices together may be up to 4 MiB.",
    "multipart/form-data: workbook=@supply.xlsx, recipient=<worker-id>, invoices=@invoice-a.jpg, invoices=@invoice-b.png", f => importSupply({}, f), "supplyWorkbook"),
  write("supply/sellers/save", suppliers, "Create a seller for your supplies.", JSON.stringify({ name: "Cement Supplier" }), f => saveSupplySeller({}, f)),
  write("supply/save", suppliers, "Create a purchase under your registered seller (from) with amount as the UZS or USD total, and usdRate for USD. The assigned warehouseman must confirm before the seller receipt and debt are posted. Registration number is required. Vehicle details, note, conversion with factor, and a JPEG, PNG or WebP invoice up to 4 MiB are optional. Send the assigned warehouseman's id as recipient. Include requestId to fulfill an approved request with its product and unit and the actual supplied quantity. Editing with revision requires approval and may keep the existing invoice.",
    `multipart/form-data: id=${id}, date=${money.date}, product=Cement, unit=kg, quantity=25, amount=62500, currency=UZS, registrationNumber=00027, vehicleType=Truck, vehicleNumber=01 A 123 BC, from=Merchant, recipient=<worker-id>, invoice=@invoice.jpg`, f => saveSupply({}, f), "invoice"),
  write("supply/delete", suppliers, "Delete an owned supply with approval. A linked receipt is reversed if stock allows.", reference, f => deleteSupply({}, f)),
  write("supply/verify", warehousemen, "Confirm an assigned supply. New purchases post one seller receipt and one creditor debt atomically. Include conversionUnit and factor when required for stock.", reference, f => verifySupply({}, f)),
  write("workers/save", directors, "Create or update a worker. For update include id and revision; password may be omitted. Pass ongoing as on, or supply endDate.",
    JSON.stringify({ fullName: "Worker Full Name", username: "worker", password: "replace-with-unique-password", role: "warehouseman", startDate: money.date, ongoing: "on" }), f => saveWorker({}, f)),
  write("workers/manage", directors, "Block, unblock, or delete a worker. Access changes invalidate existing sessions.",
    JSON.stringify({ id, revision: 0, operation: "block" }), f => manageWorker({}, f)),
  write("profile/update", directors, "Update personal details. Send null for an initial profile revision and empty password and confirmation to keep the password. Credentials changes require a new API login.",
    JSON.stringify({ revision: null, fullName: "Director Name", username: "director", currentPassword: "current-password", password: "", confirmation: "" }),
    f => {
      const value = f.get("revision");
      if (value !== "" && (typeof value !== "string" || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) throw new ApiError(400, "checkFields");
      return updateProfile(value === "" ? null : Number(value), {}, f);
    }),
  { method: "POST", path: "approvals/request", roles: signedInRoles, description: "Request permission for your role's edit or delete. Include a reason explaining why and, for edits, what you intend to change. Scope is finance, debt, supply, request, product, movement, factory, payrollWorker, or futurePayment. For movement include productId and use the product revision.",
    example: JSON.stringify({ scope: "finance", id, revision: 0, operation: "edit", reason: "Correct the invoice date" }), run: submitApproval },
  write("approvals/decide", directors, "Approve or reject a pending request. Use the opaque _id returned by the approvals list.",
    JSON.stringify({ id: "<approval-id>", decision: "approved" }), async f => {
      const key = f.get("id");
      if (typeof key !== "string" || !key || key.length > 500 || !["approved", "rejected"].some(value => value === f.get("decision"))) {
        throw new ApiError(400, "checkFields");
      }
      await decideApproval(f);
    }),
  write("notifications/read", directors, "Mark director activity as read through an inclusive UTC timestamp.", '{"through":"2026-12-05T09:00:00.000Z"}', async f => {
      const through = f.get("through");
      if (typeof through !== "string" || !Number.isFinite(Date.parse(through)) || Date.parse(through) > Date.now()) {
        throw new ApiError(400, "checkFields");
      }
      await markActivityRead(f);
    }),
];
