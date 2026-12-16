import { isFinanceEntryId } from "./finance-entry-id";
import { isWorkerId } from "./workers";

export const approvalReasonLimit = 500;

export const approvalsPath = "/dashboard/approvals";
export type ApprovalTarget = {
  scope: "finance" | "supply" | "product" | "movement" | "request" | "debt" | "futurePayment" | "factory" | "payrollWorker";
  id: string;
  productId?: string;
  revision: number;
  operation: "edit" | "delete";
};
export type ApprovalStatus = "pending" | "approved" | "rejected" | "used";

export const supplierPermissionsPath = "/dashboard/ruxsatnomalar";
export const supplierPermissionReadEvent = "supplier-permissions-read";

const approvalScopes = ["finance", "supply", "product", "movement", "request", "debt", "futurePayment", "factory", "payrollWorker"] as const;

export function parseApprovalTarget(fields: Record<string, unknown>): ApprovalTarget | null {
  const scope = approvalScopes.find(value => value === fields.scope);
  const { id, operation, productId } = fields;
  const revision = typeof fields.revision === "string" && /^\d+$/.test(fields.revision) ? Number(fields.revision) : fields.revision;
  const validId = (value: unknown): value is string => typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
  if (!scope || typeof id !== "string" || !(scope === "payrollWorker" ? isWorkerId(id) : scope === "finance" ? isFinanceEntryId(id) : validId(id)) || (operation !== "edit" && operation !== "delete") ||
    typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) return null;
  if (scope === "movement") return validId(productId) ? { scope, id, revision, operation, productId } : null;

  return { scope, id, revision, operation };
}
