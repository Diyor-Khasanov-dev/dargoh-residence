import "server-only";

import { ObjectId, type AggregationCursor, type FindCursor } from "mongodb";
import { GET as invoice } from "@/app/api/supply/[id]/invoice/route";
import { GET as activityCount } from "@/app/api/activity-count/route";
import { GET as approvalCount } from "@/app/api/approval-count/route";
import { GET as financeExport } from "@/app/dashboard/finance/excel/route";
import { GET as debtExport } from "@/app/dashboard/debts/excel/route";
import { GET as paymentExport } from "@/app/dashboard/future-payments/excel/route";
import { GET as depositExport } from "@/app/dashboard/supply/excel/route";
import { GET as warehouseExport } from "@/app/dashboard/warehouse/excel/route";
import { GET as movementExport } from "@/app/dashboard/warehouse/[id]/excel/route";
import { GET as requestExport } from "@/app/dashboard/requests/excel/route";
import { GET as workerExport } from "@/app/dashboard/workers/excel/route";
import { activity } from "../activity";
import { approvals } from "../approval-data";
import { authCollections } from "../database";
import { activeDebt, creditorAccount, creditorPayments, findDebtPayments, debts, findDebts, listCreditors, type DebtRecord } from "../debt-data";
import { debtAmounts, parseDebtQuery } from "../debts";
import { financeSummary, parseFinanceQuery, kassaMethods, paymentMethods } from "../finance";
import { financeSummaryData, findFinance, getLegacyUsdRate, listFinanceLedger } from "../finance-data";
import { activePayments, findPayments, futurePayments, listPaymentCategories, paymentReminders } from "../future-payment-data";
import { parsePaymentQuery, paymentStatus } from "../future-payments";
import { findRequest, findRequests, pendingRequest, warehouseRequests } from "../request-data";
import { availableWarehousemen, countPendingReceipts, findSupply, listSupplySellers, supplierOverview, supplyExpenses, visibleSupply } from "../supply-data";
import { supplyReportAmounts } from "../supply-report";
import { supplySettlements } from "../supply-settlements";
import { canViewSupplyMoney, supplyQuery, supplyAmount, supplyMeasurements, type SupplyExpense } from "../supply";
import { tableOrder } from "../table-query";
import { factories } from "../warehouse-factories";
import { getMovementCounts, getProduct, getProducts, warehouseLedger, warehouseRows } from "../warehouse-data";
import { isWarehouseId, movementQuery, stockStatus, visibleMovements, warehouseOrders, warehouseView } from "../warehouse";
import { requestOrders } from "../warehouse-requests";
import { findWorker, findWorkers } from "../worker-data";
import { employmentToday, parseWorkerQuery, workerStatus } from "../workers";
import { accountants, ApiError, directors, financeRoles, ledgerRoles, signedInRoles, requireRole, staff, stockRoles, suppliers, supplyMoneyRoles, warehousemen, type ApiInput, type Endpoint } from "./contract";

const pageSize = 30;
function pageNumber(query: ApiInput["query"]) {
  return /^\d{1,4}$/.test(query.page ?? "") ? Math.max(1, Number(query.page)) : 1;
}

function pageOf<T>(rows: T[], page: number) {
  return { page, pageSize, hasMore: rows.length > pageSize, items: rows.slice(0, pageSize) };
}

function cursorPage<T>(cursor: FindCursor<T> | AggregationCursor<T>, page: number) {
  return cursor.skip((page - 1) * pageSize).limit(pageSize + 1).toArray();
}

function nonNull<T>(value: T | null | undefined): T {
  if (value == null) throw new ApiError(404, "notFound");
  return value;
}

function recordId(query: ApiInput["query"]) {
  if (!query.id || !isWarehouseId(query.id)) throw new ApiError(400, "invalidId");
  return query.id;
}

function debtInfo(debt: DebtRecord) {
  const amount = BigInt(debt.amount.toString()), paid = BigInt(debt.paid.toString());
  return { ...debt, amount, paid, ...debtAmounts(amount, paid) };
}

function supplyInfo(item: SupplyExpense, showMoney: boolean, debt?: { amount: bigint; paid: bigint; methods: readonly string[] }) {
  const operations = {
    _id: item._id, number: item.number, supplierId: item.supplierId, date: item.date, product: item.product,
    quantity: item.quantity, unit: item.unit, transport: item.transport, conversionUnit: item.conversionUnit,
    factor: item.factor, note: item.note, from: item.from, recipientId: item.recipientId, recipientName: item.recipientName,
    revision: item.revision, createdAt: item.createdAt, updatedAt: item.updatedAt, verifiedAt: item.verifiedAt,
    confirmationRequired: item.confirmationRequired, stockProductId: item.stockProductId, requestId: item.requestId,
    verified: Boolean(item.verifiedAt), measurements: supplyMeasurements(item), hasInvoice: Boolean(item.invoice),
  };
  if (!showMoney) return operations;
  return {
    ...operations, currency: item.currency ?? "UZS", usdRate: item.usdRate,
    price: item.price, totalAmount: item.totalAmount, total: supplyAmount(item), totalUzs: supplyReportAmounts(item).uzs,
    debtId: item.debtId, debt: debt ? { amount: debt.amount, paid: debt.paid, methods: debt.methods, balance: debt.amount - debt.paid } : null,
    invoiceUrl: item.invoice ? `/api/v1/supply/invoice?id=${encodeURIComponent(item._id)}` : null,
  };
}

function read(path: string, roles: Endpoint["roles"], description: string, run: Endpoint["run"], example?: string): Endpoint {
  return { path, method: "GET", roles, description, run, example };
}

export const reads: readonly Endpoint[] = [
  read("profile", signedInRoles, "Read your identity, role and profile revision.", ({ account }) => ({
    id: account._id, fullName: account.fullName ?? null, username: account.username ?? "director", role: account.role, revision: account.revision ?? null,
  })),
  read("finance", ledgerRoles, "Read individual dated ledger entries with chronological UZS balances within the selected rows, separated into cash and bank transfers together and other payments. Filters are kind, method, start and end, with sort and page. Start alone matches one day. Pass id for one entry.",
    async ({ query, locale, account }) => {
      const rate = await getLegacyUsdRate();
      if (query.id) return nonNull(await findFinance(recordId(query), rate, account.role === "treasurer"));
      const page = pageNumber(query);
      return pageOf(await listFinanceLedger({ ...parseFinanceQuery(query), page, ...(account.role === "treasurer" ? { method: "transfer" as const } : {}) }, pageSize, locale === "ru" ? "ru-RU" : "uz-Latn-UZ", rate, account.role === "treasurer"), page);
    }, "?method=transfer&sort=newest&start=2026-12-01&end=2026-12-05&page=1"),
  read("finance/summary", ledgerRoles, "Get filtered UZS income, expenses and balance, plus current Kassa. Combined totals include cash and bank transfers, and the other method is reported separately. Period is all, daily, weekly or monthly. Unknown conversions return null for affected totals.",
    async ({ query, account }) => {
      const transferOnly = account.role === "treasurer";
      const parsed = parseFinanceQuery(query);
      const { totals, filteredTotals, opening } = await financeSummaryData(parsed, await getLegacyUsdRate(), transferOnly);
      function summarize(methods: readonly typeof paymentMethods[number][]) {
        return {
          income: financeSummary(filteredTotals, "income", methods),
          expense: financeSummary(filteredTotals, "expense", methods),
          balance: financeSummary(filteredTotals, "balance", methods),
          kassa: financeSummary(totals, "balance", methods, opening),
        };
      }
      return { period: parsed.period, currency: "UZS", totals: summarize(transferOnly ? ["transfer"] : kassaMethods),
        methods: transferOnly ? { transfer: summarize(["transfer"]) } : { cash: summarize(["cash"]), transfer: summarize(["transfer"]), other: summarize(["other"]) } };
    }, "?period=monthly"),
  read("debts/creditors", financeRoles, "List creditors grouped by name with combined UZS balances. Filter by q, status and order.",
    async ({ query }) => {
      const page = pageNumber(query);
      const rows = await listCreditors({ ...parseDebtQuery(query), page }, pageSize);
      return pageOf(rows.map(row => ({ ...row, ...debtAmounts(BigInt(row.amount.toString()), BigInt(row.paid.toString())) })), page);
    }),
  read("debts/creditor-payments", financeRoles, "Read a creditor’s account balance and paginated creditor-level payments. Use debts?creditor=NAME for product and purpose history.",
    async ({ query }) => {
      const { creditor } = parseDebtQuery(query);
      if (!creditor) throw new ApiError(400, "checkFields");
      const account = nonNull(await creditorAccount(creditor));
      const page = pageNumber(query);
      const amount = BigInt(account.amount.toString()), paid = BigInt(account.paid.toString());
      return { ...account, amount, paid, ...debtAmounts(amount, paid),
        payments: pageOf(await cursorPage(creditorPayments(creditor), page), page) };
    }, "?creditor=Supplier&page=1"),
  read("debts", financeRoles, "Get debts, paid amounts, balance and overpayments. Filter by creditor, q, status or order. Pass id for one debt and its paginated payments.",
    async ({ query }) => {
      if (query.id) {
        const id = recordId(query);
        const item = nonNull(await debts().findOne({ _id: id, ...activeDebt }));
        const page = pageNumber(query);
        return { ...debtInfo(item), payments: pageOf(await cursorPage(findDebtPayments(id), page), page) };
      }
      const page = pageNumber(query);
      return pageOf((await cursorPage(findDebts(parseDebtQuery(query)), page)).map(debtInfo), page);
    }, "?status=debtOverpaid&order=largest"),
  read("future-payments/categories", financeRoles, "List payment categories and their unpaid totals.", async ({ query }) => {
    const page = pageNumber(query);
    const items = await cursorPage(listPaymentCategories(employmentToday()), page);
    return pageOf(items.map(category => ({ name: category._id, total: category.total.toString(), overdue: category.overdue })), page);
  }),
  read("future-payments", financeRoles, "Get payment plans and status. Filter by q, category, status, method, from, to, min, max or order. Pass id for one active payment.",
    async ({ query }) => {
      const today = employmentToday();
      const cursor = findPayments(parsePaymentQuery(query), today);
      const page = pageNumber(query);
      if (query.id) {
        const payment = nonNull(await futurePayments().findOne({ _id: recordId(query), ...activePayments }));
        return { ...payment, status: paymentStatus(payment, today) };
      }
      return pageOf((await cursorPage(cursor, page)).map(payment => ({ ...payment, status: paymentStatus(payment, today) })), page);
    }, "?status=paymentPlanned&method=transfer&order=deadlineAscending"),
  read("warehouse/factories", stockRoles, "List named sellers. Use the factory id to filter stock and exports.",
    async ({ query }) => {
      const page = pageNumber(query);
      return pageOf(await cursorPage(factories().find({}, { projection: { name: 1, revision: 1 } }).sort({ name: 1, _id: 1 }), page), page);
    }),
  read("warehouse", stockRoles, "List stock quantity, minimum and status. Filter by factory, role-specific view and order. Pass id for one product and its paginated movements, filtered by kind and order.",
    async ({ query, account, locale }) => {
      const page = pageNumber(query);
      if (query.id) {
        const { movements, ...product } = nonNull(await getProduct(recordId(query)));
        const rows = visibleMovements(movements, movementQuery(query));
        return { ...product, status: stockStatus(product), movements: pageOf(rows.slice((page - 1) * pageSize, page * pageSize + 1), page) };
      }
      if (query.factory) nonNull(await factories().findOne({ _id: query.factory }, { projection: { _id: 1 } }));
      const rows = warehouseRows(await getProducts(query.factory || (query.stock === "unassigned" ? null : undefined), true), locale, warehouseView(account.role, query.view), tableOrder(warehouseOrders, query.order));
      return pageOf(rows.slice((page - 1) * pageSize, page * pageSize + 1).map(row => ({ ...row, status: stockStatus(row) })), page);
    }, "?view=lowStock&order=status"),
  read("warehouse/ledger", stockRoles, "Read dated stock movements with vehicle details and a quantity balance after each movement. Filter by factory, kind and newest or oldest order.",
    async ({ query }) => {
      const page = pageNumber(query);
      if (query.factory) nonNull(await factories().findOne({ _id: query.factory }, { projection: { _id: 1 } }));
      const { kind, order } = movementQuery(query);
      const rows = await warehouseLedger({ factory: query.factory, kind, order: order === "oldest" ? "oldest" : undefined },
        { skip: (page - 1) * pageSize, limit: pageSize + 1 }).toArray();
      return pageOf(rows, page);
    }, "?kind=receipt&order=oldest"),
  read("warehouse/overview", warehousemen, "Get stock counts and receipt/issue quantities grouped by day and unit for seven business-calendar dates.",
    async () => {
      const today = employmentToday();
      const first = new Date(`${today}T00:00:00Z`);
      first.setUTCDate(first.getUTCDate() - 6);
      const start = first.toISOString().slice(0, 10);
      const [products, movements] = await Promise.all([getProducts(), getMovementCounts(start, today)]);
      return { start, end: today, products: products.length, lowStock: products.filter(p => stockStatus(p) === "lowStock").length,
        outOfStock: products.filter(p => stockStatus(p) === "outOfStock").length, movements };
    }),
  read("requests", staff, "Read warehouse requests. Suppliers see approved requests only. Sort by order and paginate with page. Pass id for one request.",
    async ({ query, account }) => {
      if (query.id) return nonNull(await findRequest(recordId(query), account.role));
      const page = pageNumber(query);
      return pageOf(await cursorPage(findRequests(account.role, tableOrder(requestOrders, query.order)), page), page);
    }, "?order=newest&page=1"),
  read("supply", staff, "Read visible supplies. Prices, totals, payments, and invoice URLs are available to financial viewers. Suppliers can read all supplies, and warehousemen can read their assigned supplies. Search seller or product with q. Filter by status or order. Pass id for one supply.",
    async ({ query, account }) => {
      const page = pageNumber(query);
      const items = query.id ? [nonNull(await supplyExpenses().findOne({ ...visibleSupply(account), _id: recordId(query) }))]
        : await cursorPage(findSupply(account, supplyQuery(query)), page);
      const showMoney = canViewSupplyMoney(account.role);
      const settlements = await supplySettlements(showMoney ? items.flatMap(item => item.debtId ? [item.debtId] : []) : []);
      const visible = items.map(item => supplyInfo(item, showMoney, item.debtId ? settlements.get(item.debtId) : undefined));
      return query.id ? visible[0] : pageOf(visible, page);
    }, "?status=unverified&order=newest"),
  read("supply/sellers", suppliers, "List your sellers and their supply counts.", async ({ account, query }) => {
    const page = pageNumber(query);
    const items = await cursorPage(listSupplySellers(account._id), page);
    return pageOf(items.map(seller => ({ name: seller._id, count: seller.count })), page);
  }),
  read("supply/pending-receipts", warehousemen, "Count your assigned supplies awaiting confirmation.",
    async ({ account }) => ({ count: await countPendingReceipts(account._id) })),
  read("supply/summary", suppliers, "Get your pending and verified supply counts and five recent records.",
    ({ account }) => supplierOverview({ _id: account._id, role: "supplier" })),
  read("supply/recipients", suppliers, "List active warehousemen available for assignment.",
    async ({ query }) => {
      const page = pageNumber(query);
      const cursor = authCollections().accounts.find(availableWarehousemen(), { projection: { fullName: 1 } }).sort({ fullName: 1, _id: 1 });
      return pageOf(await cursorPage(cursor, page), page);
    }),
  read("supply/invoice", supplyMoneyRoles, "Stream an authorized private invoice as JPEG, PNG or WebP. Pass the supply id. A missing record is 404 and a storage failure is 502.",
    ({ request, query }) => invoice(request, { params: Promise.resolve({ id: recordId(query) }) }), "?id=<supply-uuid>"),
  read("workers", directors, "List workers by q, role, status, order and page. Pass id for one worker. Passwords are never returned.",
    async ({ query }) => {
      if (query.id) {
        const worker = nonNull(await findWorker(query.id));
        return { ...worker, status: workerStatus(worker), revision: worker.revision ?? 0 };
      }
      const page = pageNumber(query);
      const rows = await cursorPage(findWorkers(parseWorkerQuery(query)), page);
      return pageOf(rows.map(worker => ({ ...worker, status: workerStatus(worker), revision: worker.revision ?? 0 })), page);
    }, "?role=warehouseman&status=active"),
  read("approvals", signedInRoles, "Directors see all requests; staff see their own. Filter by status (pending, approved, rejected, used) and page. Keep the opaque _id for decisions.",
    async ({ account, query }) => {
      const page = pageNumber(query);
      const state = (["pending", "approved", "rejected", "used"] as const).find(status => status === query.status);
      return pageOf(await cursorPage(approvals().find({
        ...(account.role === "director" ? {} : { actor: account._id }), ...(state ? { status: state } : {}),
      }).sort({ requestedAt: -1, _id: -1 }), page), page);
    }, "?status=pending"),
  read("approvals/count", directors, "Get the pending director approval count.", approvalCount),
  read("notifications", financeRoles, "Get payment reminders and, for the director, pending warehouse requests and paginated operational activity.",
    async ({ account, query }) => {
      const page = pageNumber(query);
      const [events, reminders, requests] = await Promise.all([
        account.role === "director" ? cursorPage(activity().find().sort({ _id: -1 }), page) : [],
        paymentReminders(employmentToday()),
        account.role === "director" ? warehouseRequests().find(pendingRequest, { projection: { product: 1, createdAt: 1, revision: 1 } }).sort({ createdAt: -1 }).limit(30).toArray() : [],
      ]);
      return { ...pageOf(events.map(({ _id, ...event }) => ({ ...event, id: _id instanceof ObjectId ? _id.toHexString() : String(_id) })), page), reminders, requests };
    }),
  read("notifications/count", financeRoles, "Get activity and reminder badge counts for your role.", activityCount),
  read("finance/export", ledgerRoles, "Download matching finance rows, with income, expense and balance totals. template=1 is accountant-only.",
    ({ request, query, account }) => {
      if (query.template === "1") requireRole(account.role, accountants);
      return financeExport(request);
    }, "?method=transfer&sort=newest"),
  read("debts/export", financeRoles, "Download the sorted, filtered creditor list, or pass creditor for a detailed statement. template=1 is accountant-only.", ({ request, query, account }) => {
      if (query.template === "1") requireRole(account.role, accountants);
      return debtExport(request);
    }, "?creditor=Supplier&status=debtUnpaid"),
  read("future-payments/export", financeRoles, "Download matching payment plans. Filters match the plans list.", ({ request }) => paymentExport(request), "?status=paymentPlanned"),
  read("warehouse/export", stockRoles, "Download filtered inventory for your role. Pass factory for one factory, stock=unassigned for legacy stock, or ledger=1 for dated rows (supports kind and order).", ({ request }) => warehouseExport(request), "?order=status"),
  read("warehouse/movements/export", stockRoles, "Download movements for a product. Require id; supports kind and order.",
    async ({ request, query }) => {
      const id = recordId(query);
      nonNull(await getProduct(id));
      return movementExport(request, { params: Promise.resolve({ id }) });
    }, "?id=<product-uuid>&kind=receipt"),
  read("requests/export", staff, "Download warehouse requests.", ({ request }) => requestExport(request), "?order=newest"),
  read("supply/export", staff, "Download visible supplies with q, status, and order filters. template=1 is supplier-only.", ({ request, account, query }) => {
    if (query.template === "1") requireRole(account.role, suppliers);
    return depositExport(request);
  }, "?status=verified"),
  read("workers/export", directors, "Download matching workers.", ({ request }) => workerExport(request), "?status=active"),
];
