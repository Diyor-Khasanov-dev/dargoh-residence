import "server-only";

import { messages, type Locale, type MessageKey } from "./messages";
import { tableWorkbook } from "./table-export";
import { excelBytes, excelDate, excelText, openWorkbook } from "./workbook-input";

const locales = ["ru", "uz"] as const;

const debtColumns = [
  ["creditor", "creditor"], ["purpose", "debtPurpose"], ["date", "date"],
  ["amount", "debtAmount"], ["currency", "currency"], ["usdRate", "usdRate"],
] as const satisfies readonly (readonly [string, MessageKey])[];

const supplyColumns = [
  ["date", "date"], ["product", "purchaseProduct"], ["from", "supplyFrom"], ["unit", "unit"], ["quantity", "quantity"],
  ["amount", "supplyTotal"], ["currency", "currency"], ["usdRate", "usdRate"],
  ["registrationNumber", "registrationNumber"], ["vehicleType", "vehicleType"], ["vehicleNumber", "vehicleNumber"],
  ["conversionUnit", "convertToStock"], ["factor", "conversionFactor"], ["note", "requestNote"], ["invoice", "excelInvoiceName"],
] as const satisfies readonly (readonly [string, MessageKey])[];

const formats = { debts: debtColumns, supply: supplyColumns };
type Area = keyof typeof formats;
export type OperationImportState = { error?: MessageKey; line?: number; count?: number };
export const supplyImportBytes = 4 * 1024 * 1024;

export function operationTemplate(request: Request, area: Area, locale: Locale) {
  const t = messages[locale];
  return tableWorkbook(request, `dargoh-${area}-template`, t[area],
    formats[area].map(([, label]) => ({ header: t[label], width: 26, style: { numFmt: "@" } })), []);
}

export async function operationRows(file: FormDataEntryValue | null, area: Area) {
  if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".xlsx") || !file.size || file.size > excelBytes) {
    return { error: "excelFormat" } as const;
  }
  const columns = formats[area];
  try {
    const book = await openWorkbook(Buffer.from(await file.arrayBuffer()));
    const [sheet] = book.worksheets;
    const maxRows = area === "supply" ? 25 : 1000;
    if (book.worksheets.length !== 1 || !sheet || sheet.actualColumnCount !== columns.length || sheet.rowCount > maxRows + 1 ||
      !locales.some(locale => columns.every(([, label], index) => sheet.getRow(1).getCell(index + 1).value === messages[locale][label]))) {
      return { error: "excelFormat" } as const;
    }
    const rows = [];
    for (let line = 2; line <= sheet.rowCount; line++) {
      const cells = columns.map((_, index) => sheet.getRow(line).getCell(index + 1).value);
      if (cells.every(value => value === null || value === "")) continue;
      const row = new FormData();
      for (const [index, [key]] of columns.entries()) {
        const value = cells[index];
        const text = key === "date" ? excelDate(value) : excelText(value);
        if (value !== null && value !== "" && !text) return { error: "excelRow", line } as const;
        row.set(key, text);
      }
      rows.push({ row, line });
    }
    return rows.length ? { rows } : { error: "excelFormat" } as const;
  } catch {
    return { error: "excelFormat" } as const;
  }
}
