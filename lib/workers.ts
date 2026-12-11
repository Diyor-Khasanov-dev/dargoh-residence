import { tableOrder } from "./table-query";

export const workerRoles = ["accountant", "supplier", "warehouseman", "treasurer"] as const;
export type WorkerRole = typeof workerRoles[number];
export type Role = "director" | WorkerRole;

export function isWorkerRole(value: unknown): value is WorkerRole {
  return workerRoles.some((role) => role === value);
}

export function isWorkerId(value: string) {
  return /^[A-Za-z0-9_-]{1,128}$/.test(value) && value !== "new" && value !== "director";
}

export function employmentToday() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tashkent" }).format(new Date());
}

export function isEmploymentDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "1900-01-01") return false;
  const date = new Date(value);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function workerStatus(
  worker: { blocked?: boolean; startDate?: string; endDate?: string | null },
  today = employmentToday(),
) {
  if (worker.blocked) return "blocked";
  if (!worker.startDate || worker.startDate > today) return "scheduled";
  if (worker.endDate && worker.endDate < today) return "ended";
  return "active";
}

export const workerStatuses = ["active", "blocked", "scheduled", "ended"] as const;
export type WorkerStatus = typeof workerStatuses[number];

export const workerOrders = ["name", "nameDescending", "newest"] as const;

export type WorkerQuery = { page: number; q: string; role?: WorkerRole; status?: WorkerStatus; order?: typeof workerOrders[number] };

export function parseWorkerQuery(values: { page?: unknown; q?: unknown; role?: unknown; status?: unknown; order?: unknown }): WorkerQuery {
  return {
    page: typeof values.page === "string" && /^\d{1,5}$/.test(values.page) ? Math.max(1, Number(values.page)) : 1,
    q: typeof values.q === "string" ? values.q.trim().slice(0, 80) : "",
    role: isWorkerRole(values.role) ? values.role : undefined,
    order: tableOrder(workerOrders, values.order),
    status: workerStatuses.find((status) => status === values.status),
  };
}

export function workerListUrl(query: WorkerQuery = { page: 1, q: "" }, worker?: string) {
  const params = new URLSearchParams();
  if (query.page !== 1) params.set("page", String(query.page));
  if (query.q) params.set("q", query.q);
  if (query.role) params.set("role", query.role);
  if (query.status) params.set("status", query.status);
  if (query.order) params.set("order", query.order);
  if (worker) params.set("worker", worker);
  return `/dashboard/workers${params.size ? `?${params}` : ""}`;
}
