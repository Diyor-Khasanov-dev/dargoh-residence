import "server-only";

import { excelDate, openWorkbook } from "./workbook-input";
import { amountField, currencies, entryKinds, parseAmount, parseOptionalPaymentComment, parseRate, rateField, kassaMethods, paymentMethods, financeSummary, type Currency, type FinanceTotals, type OpeningBalances } from "./finance";
import type { FinanceLedgerEntry } from "./finance-data";
import { messages, type Locale } from "./messages";
import { tableWorkbook } from "./table-export";
import { isEmploymentDate } from "./workers";

const excelRows = 1000;
const headers = ["name", "amount", "currency", "date", "kind", "method"];

function localizedHeaders(locale: Locale, rateHeader?: string, includeComment = false) {
  const t = messages[locale];
  return [t.entryName, t.amount, t.currency, t.date, t.entryKind, t.paymentMethod, ...(rateHeader ? [t.counterparty, rateHeader] : []), ...(includeComment ? [t.paymentComment] : [])];
}

function totalHeaders(locale: Locale) {
  const t = messages[locale];
  return [t.totalIncome, t.totalExpense, t.totalBalance].map((label) => `${label} (UZS)`);
}

export function excelMoney(minor: bigint, currency: Currency = "UZS") {
  const abs = minor < BigInt(0) ? -minor : minor;
  const value = (minor < BigInt(0) ? "-" : "") + amountField(abs.toString());
  // Excel keeps at most 15 significant decimal digits in a numeric cell.
  return abs < BigInt("1000000000000000")
    ? { value: Number(value), numFmt: `#,##0.00 "${currency}"` }
    : `${value} ${currency}`;
}

function ledgerHeaders(locale: Locale, legacy = false) {
  const t = messages[locale];
  return ["№", t.entryName, t.date, t.income, t.expense, legacy ? `${t.balance} (UZS)` : t.balance,
    ...(legacy ? [t.currency] : []), t.counterparty, t.paymentMethod, t.usdRate, t.paymentComment];
}

export function financeWorkbook(request: Request, entries: AsyncIterable<FinanceLedgerEntry> | null, locale: Locale, accountBalance?: { totals: FinanceTotals; opening: OpeningBalances; transferOnly?: boolean; treasury?: boolean }) {
  const t = messages[locale];
  const methods = accountBalance?.transferOnly ? ["transfer"] as const : paymentMethods;
  const moliya = Boolean(entries && !accountBalance?.treasury && !accountBalance?.transferOnly);
  const footerKeys = moliya ? [...methods, "totalLabel"] as const : ["totalLabel", ...methods] as const;
  const combinedMethods = accountBalance?.transferOnly ? ["transfer"] as const : kassaMethods;
  const totals = new Map(["totalLabel", ...methods].map(key => [key, {
    income: BigInt(0), expense: BigInt(0), missingIncome: false, missingExpense: false,
  }]));
  const columns = (entries ? ledgerHeaders(locale) : localizedHeaders(locale, t.usdRate, true))
    .map((header, index) => ({
      header,
      width: entries ? (index === 0 ? moliya ? 14 : 8 : index === 1 ? 36 : 22) : index === 0 ? 36 : 22,
    }));
  async function* rows() {
    if (!entries) return;
    let number = 0;
    for await (const entry of entries) {
      const { kind, currency, usdRate, amountUzs, balanceUzs } = entry;
      const amount = excelMoney(BigInt(entry.amount), currency);
      for (const key of entry.method === "other" ? [entry.method] : ["totalLabel", entry.method]) {
        const group = totals.get(key)!;
        if (amountUzs !== null) group[kind] += BigInt(amountUzs);
        else if (kind === "income") group.missingIncome = true;
        else group.missingExpense = true;
      }
      yield [++number, entry.name, entry.date, kind === "income" ? amount : null, kind === "expense" ? amount : null,
        balanceUzs === null ? "—" : excelMoney(BigInt(balanceUzs), "UZS"), entry.counterparty ?? "", t[entry.method],
        usdRate ? Number(rateField(usdRate)) : "", entry.paymentComment ?? ""];
    }
  }
  return tableWorkbook(request, entries ? accountBalance?.treasury ? "dargoh-bank" : "dargoh-finance" : "dargoh-finance-template", accountBalance?.treasury ? t.bank : t.finance, columns, rows(), {
    footer: () => entries ? [[], [t.paymentMethod, ...totalHeaders(locale), `${t.financeKassa} (UZS)`], ...footerKeys.map(key => {
      const total = totals.get(key)!;
      const balance = total.missingIncome || total.missingExpense ? null : total.income - total.expense;
      const kassa = accountBalance
        ? financeSummary(accountBalance.totals, "balance", key === "totalLabel" ? combinedMethods : [key], accountBalance.opening)
        : balance;
      const label = key === "totalLabel" && moliya ? t.totalLabel.toUpperCase()
        : key === "totalLabel" && !accountBalance?.transferOnly ? t.financeCashAndBank : t[key];
      return [label,
        total.missingIncome ? "—" : excelMoney(total.income, "UZS"),
        total.missingExpense ? "—" : excelMoney(total.expense, "UZS"),
        balance === null ? "—" : excelMoney(balance, "UZS"), kassa === null ? "—" : excelMoney(kassa, "UZS")];
    })] : [],
    footerCellStyle: moliya ? (column, row, rowCount) => ({
      fill: { type: "pattern", pattern: "solid", fgColor: {
        argb: column === 5 ? "FFFFFF00" : row === 1 || column === 1 ? "FFFBF1DB" : "FFFFFFFF",
      } },
      ...(row === rowCount - 1 ? { font: { name: "Calibri", size: 11, bold: true, color: { argb: "FFFF0000" } } } : {}),
    }) : undefined,
  });
}

const previousTransferLabels = { ru: "Перевод", uz: "O‘tkazma" } satisfies Record<Locale, string>;

export async function readWorkbook(bytes: Buffer) {
  const book = await openWorkbook(bytes);
  const [sheet] = book.worksheets;
  const ledgerFormats = [ledgerHeaders("ru"), ledgerHeaders("uz")];
  const legacyLedgerFormats = [ledgerHeaders("ru", true), ledgerHeaders("uz", true)];
  const formats = [...ledgerFormats, ...legacyLedgerFormats, headers, localizedHeaders("ru"), localizedHeaders("uz"),
    localizedHeaders("ru", messages.ru.usdRate), localizedHeaders("uz", messages.uz.usdRate),
    localizedHeaders("ru", messages.ru.usdRate, true), localizedHeaders("uz", messages.uz.usdRate, true),
    localizedHeaders("ru", "Курс USDT в UZS"), localizedHeaders("uz", "USDT ning UZS kursi"),
  ];
  const columns = sheet && formats.find((format) => sheet.actualColumnCount === format.length &&
    format.every((name, index) => sheet.getRow(1).getCell(index + 1).value === name));
  if (!sheet || book.worksheets.length !== 1 || !columns) return { error: "excelFormat" as const };

  let lastDataRow = sheet.rowCount;
  if (ledgerFormats.includes(columns)) {
    for (const keys of [[...paymentMethods, "totalLabel"], ["totalLabel", ...paymentMethods], ["totalLabel", "transfer"]] as const) {
      const footerStart = sheet.rowCount - keys.length;
      if (footerStart < 3 || sheet.getRow(footerStart - 1).actualCellCount !== 0) continue;
      const hasFooter = (["ru", "uz"] as const).some(locale => {
        const t = messages[locale];
        return [t.paymentMethod, ...totalHeaders(locale)].every((label, index) => sheet.getRow(footerStart).getCell(index + 1).value === label)
          && keys.every((key, index) => {
            const value = sheet.getRow(footerStart + index + 1).getCell(1).value;
            return value === t[key] || (key === "totalLabel" && (value === t.financeCashAndBank || value === t.totalLabel.toUpperCase())) ||
              (key === "transfer" && value === previousTransferLabels[locale]);
          });
      });
      if (hasFooter) {
        lastDataRow = footerStart - 2;
        break;
      }
    }
  } else if (sheet.rowCount >= 4) {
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
    if (ledgerFormats.includes(columns) || legacyLedgerFormats.includes(columns)) {
      const [, name, date, income, expense] = cells;
      const legacy = legacyLedgerFormats.includes(columns);
      const [counterparty, method, rate, comment] = cells.slice(legacy ? 7 : 6);
      const hasIncome = income !== null && income !== "";
      const hasExpense = expense !== null && expense !== "";
      if (hasIncome === hasExpense) return { error: "excelRow" as const, line };
      const cell = sheet.getRow(line).getCell(hasIncome ? 4 : 5);
      const embedded = typeof cell.value === "string" ? /^(.+) (USD|UZS)$/.exec(cell.value) : null;
      const currency = legacy ? cells[6] : embedded?.[2] ?? /"(USD|UZS)"/.exec(cell.numFmt ?? "")?.[1];
      values = [name, embedded?.[1] ?? cell.value, currency, date, hasIncome ? "income" : "expense", method, counterparty, rate, comment];
    }
    const [rawName, rawAmount, rawCurrency, rawDate, rawKind, rawMethod, rawCounterparty, rawRate, rawComment] = values;
    const name = typeof rawName === "string" ? rawName.trim().replace(/\s+/gu, " ") : "";
    const amount = typeof rawAmount === "string" || typeof rawAmount === "number" ? parseAmount(String(rawAmount)) : null;
    const date = excelDate(rawDate);
    const currency = currencies.find((value) => value === rawCurrency);
    const kind = entryKinds.find((value) => value === rawKind || messages.ru[value] === rawKind || messages.uz[value] === rawKind);
    const method = rawMethod === previousTransferLabels.ru || rawMethod === previousTransferLabels.uz
      ? "transfer"
      : paymentMethods.find((value) => value === rawMethod || messages.ru[value] === rawMethod || messages.uz[value] === rawMethod);
    const counterparty = typeof rawCounterparty === "string" ? rawCounterparty.trim().replace(/\s+/gu, " ") : "";
    const usdRate = currency === "USD" && (typeof rawRate === "string" || typeof rawRate === "number")
      ? parseRate(String(rawRate)) : null;
    if (rawComment != null && typeof rawComment !== "string") return { error: "excelRow" as const, line };
    const paymentComment = parseOptionalPaymentComment(rawComment ?? null);
    if (paymentComment === null || (currency === "USD" && usdRate === null) || counterparty.length > 120 ||
        (rawCounterparty != null && typeof rawCounterparty !== "string")) return { error: "excelRow" as const, line };
    if (!name || name.length > 120 || !amount || !currency || !kind || !method || !isEmploymentDate(date)) {
      return { error: "excelRow" as const, line };
    }
    entries.push({ name, amount: amount.toString(), currency, date, kind, method, ...(counterparty ? { counterparty } : {}), ...(usdRate ? { usdRate } : {}), ...(paymentComment ? { paymentComment } : {}) });
  }
  return entries.length ? { entries } : { error: "excelFormat" as const };
}
