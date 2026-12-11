import type { Role } from "../workers";

export const directors = ["director"] as const;
export const accountants = ["accountant"] as const;
export const warehousemen = ["warehouseman"] as const;
export const suppliers = ["supplier"] as const;
export const financeRoles = ["director", "accountant"] as const;
export const ledgerRoles = [...financeRoles, "treasurer"] as const;
export const ledgerCreators = [...accountants, "treasurer"] as const;
export const signedInRoles = ["director", "accountant", "warehouseman", "supplier", "treasurer"] as const;
export const supplyMoneyRoles = [...financeRoles, ...suppliers] as const;
export const stockRoles = ["director", "accountant", "warehouseman"] as const;
export const staff = ["director", "accountant", "warehouseman", "supplier"] as const;

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export type ApiInput = Readonly<{
  request: Request;
  query: Record<string, string>;
  account: { _id: string; role: Role; fullName?: string; username?: string; revision?: number };
  token: string;
  locale: "ru" | "uz";
}>;

export type Endpoint = Readonly<{
  path: string;
  method: "GET" | "POST";
  roles: readonly Role[] | "public";
  description: string;
  example?: string;
  run: (input: ApiInput) => unknown | Promise<unknown>;
}>;

export function requireRole(role: Role, roles: readonly Role[]) {
  if (!roles.includes(role)) throw new ApiError(403, "forbidden");
}
