import "server-only";
import { apiSession, findSession, issueSessionToken, revokeSessionToken, sessionLifetime } from "../session";
import { authenticate } from "../sign-in";
import { MutationCompleted } from "../mutation-result";
import { readJson } from "./body";
import { ApiError, requireRole, signedInRoles, type Endpoint } from "./contract";
import { reads } from "./reads";
import { writes } from "./writes";

const loginPath = "auth/login";
const loginReference = {
  method: "POST", path: loginPath, roles: "public",
  description: "Exchange existing company credentials for an eight-hour Bearer token. Blocked or inactive accounts cannot sign in.",
  example: '{"username":"your-login","password":"your-password"}',
} as const;

const endpoints: readonly Endpoint[] = [
  ...reads, ...writes,
  { method: "POST", path: "auth/logout", roles: signedInRoles, description: "Revoke the current token.", run: ({ token }) => revokeSessionToken(token) },
];

const indexReference = { method: "GET", path: "", roles: "public", description: "Discover the API version and reference.", example: undefined } as const;

export const apiReference = [indexReference, loginReference, ...endpoints.map(({ method, path, roles, description, example }) =>
  ({ method, path, roles, description, example }))];

const headers = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "Content-Disposition, WWW-Authenticate",
  "X-Content-Type-Options": "nosniff",
};

function json(data: unknown, status = 200, extra?: HeadersInit) {
  return new Response(JSON.stringify(data, (_key, value) => {
    if (typeof value === "bigint") return value.toString();
    if (value && typeof value === "object" && typeof value.$numberDecimal === "string") return value.$numberDecimal;
    return value;
  }), { status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8", ...extra } });
}

function failure(status: number, code: string, details?: { line?: number }) {
  return json({ error: { code, ...details } }, status, status === 401 ? { "WWW-Authenticate": 'Bearer realm="Dargoh Residence"' } : undefined);
}

async function login(request: Request) {
  const { username, password } = await readJson(request);
  const account = await authenticate(username, password);
  if (!account) return failure(401, "invalidLogin");
  const accessToken = await issueSessionToken(account._id, account.sessionVersion);
  return json({ accessToken, tokenType: "Bearer", expiresIn: sessionLifetime });
}

const conflicts = new Set(["approvalRequired", "approvalStale", "workerChanged", "financeChanged", "warehouseChanged", "paymentChanged", "profileConflict", "duplicateUsername", "duplicateProduct", "duplicateFactory", "factoryEmpty", "supplyPaidLocked", "supplyRecipientLocked", "excelDuplicate", "negativeStock"]);
const unavailable = new Set(["saveError", "excelUnavailable", "invoiceUploadFailed"]);

export async function handleApi(request: Request, path: string) {
  const reference = apiReference.find(item => item.path === path);
  if (!reference) return failure(404, "notFound");

  const allow = reference.method === "GET" ? "GET, HEAD, OPTIONS" : "POST, OPTIONS";
  if (request.method === "OPTIONS") return new Response(null, {
    status: 204,
    headers: { ...headers, Allow: allow, "Access-Control-Allow-Methods": allow,
      "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Max-Age": "600" },
  });
  if (request.method !== reference.method && !(request.method === "HEAD" && reference.method === "GET")) {
    return json({ error: { code: "methodNotAllowed" } }, 405, { Allow: allow });
  }

  try {
    if (path === loginPath) return await login(request);
    if (!path) return json({ data: { service: "Dargoh Residence", version: "v1", docs: "/api/docs", health: "/api/health" } });
    const endpoint = endpoints.find(item => item.path === path);
    if (!endpoint || endpoint.roles === "public") return failure(404, "notFound");

    const token = /^Bearer ([A-Za-z0-9._-]{1,2048})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!token) return failure(401, "authenticationRequired");
    const account = await findSession(token);
    if (!account) return failure(401, "invalidSession");
    requireRole(account.role, endpoint.roles);

    const query = Object.fromEntries(new URL(request.url).searchParams);
    const locale = query.locale === "uz" ? "uz" : "ru";
    const result = await apiSession.run({ account, locale }, () => endpoint.run({ request, query, account, token, locale }));
    if (result instanceof Response) {
      if (!result.ok) return failure(result.status, result.status === 404 ? "notFound" : "upstreamUnavailable");
      const responseHeaders = new Headers(result.headers);
      for (const [key, value] of Object.entries(headers)) responseHeaders.set(key, value);
      return new Response(result.body, { status: result.status, headers: responseHeaders });
    }
    if (result && typeof result === "object" && "error" in result && typeof result.error === "string") {
      const line = "line" in result && typeof result.line === "number" ? result.line : undefined;
      return failure(conflicts.has(result.error) ? 409 : unavailable.has(result.error) ? 503 : 422, result.error, { line });
    }
    return json({ data: result ?? { ok: true } });
  } catch (error) {
    if (error instanceof MutationCompleted) return json({ data: { ok: true, portalPath: error.portalPath } });
    if (error instanceof ApiError) return failure(error.status, error.code);
    console.error("API request failed", path, error instanceof Error ? error.name : "Unknown error");
    return failure(500, "internalError");
  }
}
