import "server-only";

import ExcelJS from "exceljs";
import { fromBuffer, type ZipFile, type Entry } from "yauzl";
import { amountField, currencies, entryKinds, parseAmount, parsePaymentComment, parseRate, rateField, paymentMethods } from "./finance";
import type { FinanceLedgerEntry } from "./finance-data";
import { messages, type Locale } from "./messages";
import { tableWorkbook } from "./table-export";
import { isEmploymentDate } from "./workers";

const excelRows = 1000;
export const excelBytes = 512 * 1024;
const headers = ["name", "amount", "currency", "date", "kind", "method"];

function localizedHeaders(locale: Locale, rateHeader?: string, includeComment = false) {
  const t = messages[locale];
  return [t.entryName, t.amount, t.currency, t.date, t.entryKind, t.paymentMethod, ...(rateHeader ? [t.counterparty, rateHeader] : []), ...(includeComment ? [t.paymentComment] : [])];
}

function totalHeaders(locale: Locale) {
  const t = messages[locale];
  return [t.totalIncome, t.totalExpense, t.totalBalance].map((label) => `${label} (UZS)`);
}

export function excelMoney(minor: bigint) {
  const abs = minor < BigInt(0) ? -minor : minor;
  const value = (minor < BigInt(0) ? "-" : "") + amountField(abs.toString());
  // Excel keeps at most 15 significant decimal digits in a numeric cell.
  return abs < BigInt("1000000000000000") ? Number(value) : value;
}

function ledgerHeaders(locale: Locale) {
  const t = messages[locale];
  return ["№", t.entryName, t.date, t.income, t.expense, `${t.balance} (UZS)`,
    t.currency, t.counterparty, t.paymentMethod, t.usdRate, t.paymentComment];
}

export function financeWorkbook(request: Request, entries: AsyncIterable<FinanceLedgerEntry> | null, locale: Locale) {
  const totals = { income: BigInt(0), expense: BigInt(0) };
  const missing = { income: false, expense: false };
  const columns = (entries ? ledgerHeaders(locale) : localizedHeaders(locale, messages[locale].usdRate, true))
    .map((header, index) => ({
      header,
      width: entries ? (index === 0 ? 8 : index === 1 ? 36 : 22) : index === 0 ? 36 : 22,
      ...((entries ? [3, 4, 5].includes(index) : index === 1) ? { style: { numFmt: "#,##0.00" } } : {}),
    }));
  async function* rows() {
    if (!entries) return;
    let number = 0;
    for await (const entry of entries) {
      const { kind, currency, usdRate, amountUzs, balanceUzs } = entry;
      const amount = excelMoney(BigInt(entry.amount));
      if (amountUzs === null) missing[kind] = true;
      else totals[kind] += BigInt(amountUzs);
      yield [++number, entry.name, entry.date, kind === "income" ? amount : null, kind === "expense" ? amount : null,
        balanceUzs === null ? "—" : excelMoney(BigInt(balanceUzs)), currency, entry.counterparty ?? "", entry.method,
        usdRate ? Number(rateField(usdRate)) : "", entry.paymentComment ?? ""];
    }
  }
  return tableWorkbook(request, entries ? "dargoh-finance" : "dargoh-finance-template", "Transactions", columns, rows(), {
    footer: () => entries ? [[], totalHeaders(locale), [
      missing.income ? "—" : excelMoney(totals.income),
      missing.expense ? "—" : excelMoney(totals.expense),
      missing.income || missing.expense ? "—" : excelMoney(totals.income - totals.expense),
    ]] : [],
  });
}

async function checkArchive(bytes: Buffer) {
  const zip = await new Promise<ZipFile>((resolve, reject) => {
    fromBuffer(bytes, { lazyEntries: true, validateEntrySizes: true }, (error, file) =>
      error ? reject(error) : resolve(file));
  });
  try {
    if (zip.entryCount > 500) throw new Error("Too many workbook parts");
    let total = 0;
    const limit = 8 * 1024 * 1024;
    await new Promise<void>((resolve, reject) => {
      zip.once("error", reject);
      zip.once("end", resolve);
      zip.on("entry", (entry: Entry) => {
        if (entry.uncompressedSize > limit - total) {
          reject(new Error("Workbook exceeds expanded size limit"));
          return;
        }
        zip.openReadStream(entry, (error, stream) => {
          if (error) { reject(error); return; }
          stream.on("error", reject);
          stream.on("data", (chunk: Buffer) => {
            total += chunk.length;
            if (total > limit) {
              stream.destroy(new Error("Workbook exceeds expanded size limit"));
            }
          });
          stream.once("end", () => zip.readEntry());
        });
      });
      zip.readEntry();
    });
  } finally {
    zip.close();
  }
}

export async function readWorkbook(bytes: Buffer) {
  await checkArchive(bytes);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(new Uint8Array(bytes).buffer);
  const [sheet] = book.worksheets;
  const ledgerFormats = [ledgerHeaders("ru"), ledgerHeaders("uz")];
  const formats = [...ledgerFormats, headers, localizedHeaders("ru"), localizedHeaders("uz"),
    localizedHeaders("ru", messages.ru.usdRate), localizedHeaders("uz", messages.uz.usdRate),
    localizedHeaders("ru", messages.ru.usdRate, true), localizedHeaders("uz", messages.uz.usdRate, true),
    localizedHeaders("ru", "Курс USDT в UZS"), localizedHeaders("uz", "USDT ning UZS kursi"),
  ];
  const columns = sheet && formats.find((format) => sheet.actualColumnCount === format.length &&
    format.every((name, index) => sheet.getRow(1).getCell(index + 1).value === name));
  if (!sheet || book.worksheets.length !== 1 || !columns) return { error: "excelFormat" as const };

  let lastDataRow = sheet.rowCount;
  if (sheet.rowCount >= 4) {
    const label = sheet.getRow(sheet.rowCount - 1);
    const total = sheet.getRow(sheet.rowCount);
    const headerMatches = (["ru", "uz"] as const).some((locale) =>
      totalHeaders(locale).every((value, i) => label.getCell(i + 1).value === value));
    const validValues = [1, 2, 3].every((i) => {
      const value = total.getCell(i).value;
      return typeof value === "number" || (typeof value === "string" && (value === "—" || /^-?\d+\.\d{2}$/.test(value)));
    });
    if (headerMatches && validValues && label.actualCellCount === 3 && total.actualCellCount === 3 &&
        sheet.getRow(sheet.rowCount - 2).actualCellCount === 0) lastDataRow -= 3;
  }
  if (lastDataRow > excelRows + 1) return { error: "excelFormat" as const };
  const entries = [];
  for (let line = 2; line <= lastDataRow; line++) {
    const cells = columns.map((_, i) => sheet.getRow(line).getCell(i + 1).value);
    if (cells.every((value) => value === null || value === "")) continue;
    let values = cells;
    if (ledgerFormats.includes(columns)) {
      const [, name, date, income, expense, , currency, counterparty, method, rate, comment] = cells;
      const hasIncome = income !== null && income !== "";
      const hasExpense = expense !== null && expense !== "";
      if (hasIncome === hasExpense) return { error: "excelRow" as const, line };
      values = [name, hasIncome ? income : expense, currency, date, hasIncome ? "income" : "expense", method, counterparty, rate, comment];
    }
    const [rawName, rawAmount, rawCurrency, rawDate, rawKind, rawMethod, rawCounterparty, rawRate, rawComment] = values;
    const name = typeof rawName === "string" ? rawName.trim().replace(/\s+/gu, " ") : "";
    const amount = typeof rawAmount === "string" || typeof rawAmount === "number" ? parseAmount(String(rawAmount)) : null;
    const date = rawDate instanceof Date && Number.isFinite(rawDate.valueOf()) && rawDate.toISOString().endsWith("T00:00:00.000Z")
      ? rawDate.toISOString().slice(0, 10) : typeof rawDate === "string" ? rawDate.trim() : "";
    const currency = currencies.find((value) => value === rawCurrency);
    const kind = entryKinds.find((value) => value === rawKind);
    const method = paymentMethods.find((value) => value === rawMethod);
    const counterparty = typeof rawCounterparty === "string" ? rawCounterparty.trim().replace(/\s+/gu, " ") : "";
    const usdRate = currency === "USD" && (typeof rawRate === "string" || typeof rawRate === "number")
      ? parseRate(String(rawRate)) : null;
    if (rawComment != null && typeof rawComment !== "string") return { error: "excelRow" as const, line };
    const paymentComment = parsePaymentComment(method, rawComment ?? null);
    if (paymentComment === null || (currency === "USD" && usdRate === null) || counterparty.length > 120 ||
        (rawCounterparty != null && typeof rawCounterparty !== "string")) return { error: "excelRow" as const, line };
    if (!name || name.length > 120 || !amount || !currency || !kind || !method || !isEmploymentDate(date)) {
      return { error: "excelRow" as const, line };
    }
    entries.push({ name, amount: amount.toString(), currency, date, kind, method, ...(counterparty ? { counterparty } : {}), ...(usdRate ? { usdRate } : {}), ...(paymentComment ? { paymentComment } : {}) });
  }
  return entries.length ? { entries } : { error: "excelFormat" as const };
}
