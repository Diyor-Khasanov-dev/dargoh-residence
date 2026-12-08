"use server";

import { createHash, randomUUID } from "node:crypto";
import { Decimal128, MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { databaseTransaction, getDatabase } from "@/lib/database";
import { recordActivity } from "@/lib/activity";
import { financeEntries, requireAccountant } from "@/lib/finance-data";
import { readWorkbook } from "@/lib/finance-excel";
import { excelBytes } from "@/lib/workbook-input";
import { financePath } from "@/lib/finance";
import type { MessageKey } from "@/lib/messages";

type ImportState = { error?: MessageKey; line?: number; count?: number };

export async function importWorkbook(_previous: ImportState, form: FormData): Promise<ImportState> {
  const account = await requireAccountant();
  const file = form.get("workbook");
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".xlsx") || !file.size || file.size > excelBytes) {
    return { error: "excelFormat" as const };
  }

  let parsed;
  try {
    parsed = await readWorkbook(Buffer.from(await file.arrayBuffer()));
  } catch {
    return { error: "excelFormat" as const };
  }
  if (!parsed.entries) return { error: parsed.error, line: parsed.line };

  const entries = parsed.entries;
  const digest = createHash("sha256").update(JSON.stringify(entries.map((entry) => JSON.stringify(entry)).sort())).digest("hex");
  const imports = getDatabase().collection<{ _id: string; importedAt: Date; importedBy: string }>("finance_imports");
  const now = new Date();
  try {
    await databaseTransaction(async (session) => {
      await imports.insertOne({ _id: digest, importedAt: now, importedBy: account._id }, { session });
      await financeEntries().insertMany(entries.map((entry) => ({
        ...entry, _id: randomUUID(), amount: Decimal128.fromString(entry.amount), revision: 0,
        createdAt: now, createdBy: account._id, updatedAt: now, updatedBy: account._id,
      })), { session });
      await recordActivity(account, { area: "finance", change: "activityImported", title: "", count: entries.length }, session);
    });
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return { error: "excelDuplicate" as const };
    console.error("Finance import failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "excelUnavailable" as const };
  }

  revalidatePath(financePath);
  return { count: entries.length };
}
