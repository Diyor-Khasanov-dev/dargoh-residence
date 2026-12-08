import "server-only";

import ExcelJS from "exceljs";
import { fromBuffer, type ZipFile, type Entry } from "yauzl";

export const excelBytes = 512 * 1024;

export async function openWorkbook(bytes: Buffer) {
  await checkArchive(bytes);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(new Uint8Array(bytes).buffer);
  return book;
}

export function excelText(value: ExcelJS.CellValue) {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

export function excelDate(value: ExcelJS.CellValue) {
  return value instanceof Date && Number.isFinite(value.valueOf()) && value.toISOString().endsWith("T00:00:00.000Z")
    ? value.toISOString().slice(0, 10) : excelText(value);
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
