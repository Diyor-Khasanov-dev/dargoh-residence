"use server";

import { createHash, randomUUID } from "node:crypto";
import { Decimal128, MongoServerError } from "mongodb";
import { revalidatePath } from "next/cache";
import { recordActivity } from "@/lib/activity";
import { databaseTransaction, getDatabase } from "@/lib/database";
import { debts } from "@/lib/debt-data";
import { debtsPath } from "@/lib/debts";
import { parseOperationAmount } from "@/lib/finance";
import { requireAccountant } from "@/lib/finance-data";
import { operationRows, type OperationImportState } from "@/lib/operation-workbook";
import { isEmploymentDate } from "@/lib/workers";

export async function importDebts(_previous: OperationImportState, form: FormData): Promise<OperationImportState> {
  const actor = await requireAccountant();
  const parsed = await operationRows(form.get("workbook"), "debts");
  if (!parsed.rows) return parsed;
  const entries: { creditor: string; purpose: string; date: string; amount: string; sourceAmount: string | null; usdRate: number | null }[] = [];
  for (const { row, line } of parsed.rows) {
    const creditor = String(row.get("creditor")).replace(/\s+/gu, " ");
    const purpose = String(row.get("purpose")).replace(/\s+/gu, " ");
    const date = String(row.get("date"));
    const amount = parseOperationAmount(row);
    if (!creditor || creditor.length > 120 || !purpose || purpose.length > 120 || !isEmploymentDate(date) || "error" in amount) {
      return { error: "excelRow", line };
    }
    entries.push({ creditor, purpose, date, amount: amount.uzs.toString(),
      sourceAmount: amount.usdRate ? amount.amount.toString() : null, usdRate: amount.usdRate });
  }

  const digest = createHash("sha256").update(JSON.stringify(entries.map(entry => JSON.stringify(entry)).sort())).digest("hex");
  const now = new Date();
  try {
    await databaseTransaction(async session => {
      await getDatabase().collection<{ _id: string; importedAt: Date; importedBy: string }>("debt_imports")
        .insertOne({ _id: digest, importedAt: now, importedBy: actor._id }, { session });
      await debts().insertMany(entries.map(entry => ({
        ...entry, _id: randomUUID(), amount: Decimal128.fromString(entry.amount), paid: Decimal128.fromString("0"),
        sourceAmount: entry.sourceAmount ? Decimal128.fromString(entry.sourceAmount) : null,
        revision: 0, createdBy: actor._id, createdAt: now, updatedAt: now,
      })), { session });
      await recordActivity(actor, { area: "debts", change: "activityImported", title: "", count: entries.length }, session);
    });
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) return { error: "excelDuplicate" };
    console.error("Debt import failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "excelUnavailable" };
  }

  revalidatePath(debtsPath);
  return { count: entries.length };
}
