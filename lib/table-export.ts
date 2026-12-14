import "server-only";

import { PassThrough, Readable } from "node:stream";
import ExcelJS from "exceljs";

type Cell = string | number | boolean | null | undefined | { value: number; numFmt: string };
const white = "FFFFFFFF";
const alternate = "FFFAF9F6";
const ink = "FF252A34";
const edge = { style: "thin", color: { argb: "FF8B8374" } } as const;
const borders = { top: edge, right: edge, bottom: edge, left: edge };
type Column = { header: string; width?: number; style?: Partial<ExcelJS.Style> };

export function tableWorkbook(request: Request, filename: string, title: string, columns: Column[],
  rows: AsyncIterable<readonly Cell[]> | Iterable<readonly Cell[]>, options?: {
    groups?: readonly { start: number; end: number; label: string }[];
    mergeUngroupedHeaders?: boolean;
    footer?: () => readonly (readonly Cell[])[];
    footerCellStyle?: (column: number, row: number, rowCount: number) => Partial<ExcelJS.Style>;
  }) {
  const output = new PassThrough();
  const body = Readable.toWeb(output) as ReadableStream<Uint8Array>;
  const book = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: true });
  let sheetCount = 0;
  let rowCount = 0;
  const groups = options?.groups ?? [];
  function styleRow(row: ExcelJS.Row, background: string, heading = false, width = columns.length) {
    for (let column = 1; column <= width; column++) {
      const cell = row.getCell(column);
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: background } };
      cell.border = borders;
      cell.font = { name: "Calibri", size: 11, bold: heading, color: { argb: heading ? white : ink } };
      cell.alignment = { vertical: "middle", ...(heading ? { wrapText: true } : {}), ...cell.alignment };
    }
  }
  function addRow(sheet: ExcelJS.Worksheet, values: readonly Cell[]) {
    const row = sheet.addRow(values.map(value => typeof value === "object" && value ? value.value : value));
    values.forEach((value, index) => {
      if (typeof value === "object" && value) row.getCell(index + 1).numFmt = value.numFmt;
    });
    return row;
  }
  const newSheet = () => {
    sheetCount++;
    const sheet = book.addWorksheet(sheetCount === 1 ? title : `${title.slice(0, 23)} ${sheetCount}`,
      { views: [{ state: "frozen", ySplit: groups.length ? 2 : 1 }] });
    if (groups.length) {
      sheet.columns = columns.map(({ width, style }) => ({ width, style }));
      const groupRow = sheet.getRow(1);
      styleRow(groupRow, ink, true);
      groupRow.height = 24;
      for (const { start, end, label } of groups) {
        sheet.mergeCells(1, start, 1, end);
        groupRow.getCell(start).value = label;
        groupRow.getCell(start).alignment = { horizontal: "center" };
      }
      if (options?.mergeUngroupedHeaders) {
        for (let column = 1; column <= columns.length; column++) {
          if (groups.some(group => column >= group.start && column <= group.end)) continue;
          sheet.mergeCells(1, column, 2, column);
          groupRow.getCell(column).value = columns[column - 1].header;
        }
      }
      groupRow.commit();
    } else {
      sheet.columns = columns;
    }
    rowCount = groups.length ? 2 : 1;
    const header = sheet.getRow(rowCount);
    if (groups.length) columns.forEach((column, index) => {
      if (!options?.mergeUngroupedHeaders || groups.some(group => index + 1 >= group.start && index + 1 <= group.end)) {
        header.getCell(index + 1).value = column.header;
      }
    });
    styleRow(header, ink, true);
    header.height = 32;
    header.commit();
    return sheet;
  };
  function applyEditableBorders(sheet: ExcelJS.Worksheet) {
    const header = groups.length ? 2 : 1;
    const lastRow = Math.min(1_048_576, rowCount + 1024);
    const lastColumn = sheet.getColumn(Math.min(16_384, columns.length + 32)).letter;
    // Cover the table and nearby space for appends without formatting the entire worksheet.
    sheet.addConditionalFormatting({
      ref: `A${header}:${lastColumn}${lastRow}`,
      rules: [{ type: "expression", priority: 1, formulae: [`AND($A${header}<>"",A$${header}<>"")`], style: { border: borders } }],
    });
  }

  const abort = () => output.destroy();
  request.signal.addEventListener("abort", abort, { once: true });
  output.once("close", () => request.signal.removeEventListener("abort", abort));

  void (async () => {
    try {
      let sheet = newSheet();
      for await (const values of rows) {
        if (output.destroyed || request.signal.aborted) break;
        if (rowCount >= 1_048_560) {
          applyEditableBorders(sheet);
          sheet.commit();
          sheet = newSheet();
        }
        const row = addRow(sheet, values);
        styleRow(row, (rowCount - (groups.length ? 2 : 1)) % 2 ? alternate : white);
        row.commit();
        rowCount++;
        if (output.writableNeedDrain) await new Promise<void>((resolve) => {
          const resume = () => { output.off("drain", resume); output.off("close", resume); resolve(); };
          output.once("drain", resume);
          output.once("close", resume);
        });
      }
      if (!output.destroyed) {
        const footer = options?.footer?.() ?? [];
        for (const [index, values] of footer.entries()) {
          const row = addRow(sheet, values);
          if (values.length) {
            styleRow(row, "FFFBF1DB", false, options?.footerCellStyle ? values.length : columns.length);
            row.height = 30;
            row.eachCell({ includeEmpty: true }, (cell, column) => {
              cell.font = { ...cell.font, bold: true };
              cell.alignment = { ...cell.alignment, wrapText: true };
              Object.assign(cell.style, options?.footerCellStyle?.(column, index, footer.length));
            });
          }
          row.commit();
        }
        applyEditableBorders(sheet);
        await book.commit();
      }
    } catch (error) {
      output.destroy(error instanceof Error ? error : new Error("Excel export failed"));
    }
  })();

  return new Response(body, { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="${filename}.xlsx"`,
    "Cache-Control": "private, no-store",
  } });
}

export async function* workbookRows<T>(entries: AsyncIterable<T> | Iterable<T>, row: (value: T) => readonly Cell[]) {
  for await (const entry of entries) yield row(entry);
}
