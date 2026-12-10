export const approvalReasonLimit = 500;

export const approvalsPath = "/dashboard/approvals";
export type ApprovalTarget = {
  scope: "finance" | "supply" | "product" | "movement" | "request" | "debt" | "futurePayment" | "factory";
  id: string;
  productId?: string;
  revision: number;
  operation: "edit" | "delete";
};
export type ApprovalStatus = "pending" | "approved" | "rejected" | "used";

export const supplierPermissionsPath = "/dashboard/ruxsatnomalar";
export const supplierPermissionReadEvent = "supplier-permissions-read";
