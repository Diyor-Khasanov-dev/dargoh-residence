import "server-only";
import { ApiError } from "./contract";

async function readBody(request: Request, limit: number) {
  if (Number(request.headers.get("content-length")) > limit) throw new ApiError(413, "payloadTooLarge");
  if (!request.body) throw new ApiError(400, "invalidBody");

  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw new ApiError(413, "payloadTooLarge");
      }
      chunks.push(Uint8Array.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  return new Response(new Blob(chunks), { headers: { "Content-Type": request.headers.get("content-type") ?? "" } });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    throw new ApiError(415, "unsupportedMediaType");
  }
  const body = await readBody(request, 16 * 1024);
  const value: unknown = await body.json().catch(() => null);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ApiError(400, "invalidBody");
  return value as Record<string, unknown>;
}

export async function readFields(request: Request, upload?: "invoice" | "workbook" | "supplyWorkbook") {
  if (upload && /^multipart\/form-data(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    const limit = upload === "workbook" ? 512 * 1024 + 16 * 1024 : 4 * 1024 * 1024 + 32 * 1024;
    const body = await readBody(request, limit);
    const form = await body.formData().catch(() => null);
    if (!form) throw new ApiError(400, "invalidBody");
    for (const [key, value] of form) {
      if (upload === "supplyWorkbook" && key === "invoices" && value instanceof File) continue;
      const fileKey = upload === "supplyWorkbook" ? "workbook" : upload;
      if (form.getAll(key).length !== 1 || (typeof value !== "string" && key !== fileKey)) {
        throw new ApiError(400, "invalidBody");
      }
    }
    return form;
  }

  const form = new FormData();
  for (const [key, value] of Object.entries(await readJson(request))) {
    if (typeof value === "string" || (typeof value === "number" && Number.isSafeInteger(value))) {
      form.set(key, String(value));
    } else if (key === "revision" && value === null) {
      form.set(key, "");
    } else {
      throw new ApiError(400, "invalidBody");
    }
  }
  return form;
}
