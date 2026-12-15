import { isEmploymentDate, type Role } from "./workers";

export const currencies = ["UZS", "USD"] as const;
export type Currency = typeof currencies[number];
export const rateScale = 10000;

export const entryKinds = ["income", "expense"] as const;
export const kassaMethods = ["cash", "transfer"] as const;
export const paymentMethods = [...kassaMethods, "other"] as const;
export const financePeriods = ["all", "daily", "weekly", "monthly"] as const;
export type FinancePeriod = typeof financePeriods[number];

export const financeSorts = ["newest", "oldest", "largest", "smallest", "name"] as const;
export type EntryKind = typeof entryKinds[number];
export type PaymentMethod = typeof paymentMethods[number];
export type FinanceSort = typeof financeSorts[number];

export const financeSearchLimit = 120;

export type FinanceQuery = { q?: string; balanceDate?: string; balancePeriod?: FinancePeriod; page: number; sort: FinanceSort; kind?: EntryKind; method?: PaymentMethod; period: FinancePeriod; start?: string; end?: string };

export function canViewFinance(role: Role) {
  return role === "director" || role === "accountant";
}

export function canViewLedger(role: Role) {
  return canViewFinance(role) || role === "treasurer";
}

export function parseFinanceQuery(values: { balancePeriod?: unknown; balanceDate?: unknown; q?: unknown; page?: unknown; sort?: unknown; kind?: unknown; method?: unknown; period?: unknown; start?: unknown; end?: unknown }): FinanceQuery {
  return {
    balancePeriod: financePeriods.find(period => period !== "all" && values.balancePeriod === period),
    balanceDate: typeof values.balanceDate === "string" && isEmploymentDate(values.balanceDate) ? values.balanceDate : undefined,
    q: typeof values.q === "string" ? values.q.trim().slice(0, financeSearchLimit) || undefined : undefined,
    page: typeof values.page === "string" && /^\d{1,5}$/.test(values.page) ? Math.max(1, Number(values.page)) : 1,
    sort: financeSorts.find((value) => value === values.sort) ?? "newest",
    kind: entryKinds.find((value) => value === values.kind),
    method: paymentMethods.find((value) => value === values.method),
    period: financePeriods.find((period) => period === values.period) ?? "all",
    start: typeof values.start === "string" && isEmploymentDate(values.start) ? values.start : undefined,
    end: typeof values.end === "string" && isEmploymentDate(values.end) ? values.end : undefined,
  };
}

export const financePath = "/dashboard/finance";

export const bankPath = "/dashboard/bank";

export function financeUrl(query?: FinanceQuery, entry?: string, path = financePath) {
  const params = new URLSearchParams();
  if (query?.balancePeriod) params.set("balancePeriod", query.balancePeriod);
  if (query?.balanceDate) params.set("balanceDate", query.balanceDate);
  if (query?.q) params.set("q", query.q);
  if (query && query.page !== 1) params.set("page", String(query.page));
  if (query && query.sort !== "newest") params.set("sort", query.sort);
  if (query?.kind) params.set("kind", query.kind);
  if (query?.method) params.set("method", query.method);
  if (query && query.period !== "all") params.set("period", query.period);
  if (query?.start) params.set("start", query.start);
  if (query?.end) params.set("end", query.end);
  if (entry) params.set("entry", entry);
  return params.size ? `${path}?${params}` : path;
}

export function financePeriodBounds(period: FinancePeriod, today: string) {
  if (period === "all") return null;

  // The ISO date is the local Tashkent day. UTC here is used only for calendar arithmetic.
  const start = new Date(`${today}T00:00:00Z`);
  if (period === "weekly") start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  if (period === "monthly") start.setUTCDate(1);

  const end = new Date(start);
  if (period === "monthly") {
    end.setUTCMonth(end.getUTCMonth() + 1);
  } else {
    end.setUTCDate(end.getUTCDate() + (period === "weekly" ? 7 : 1));
  }

  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

export function financeSummaryBounds(query: Pick<FinanceQuery, "start" | "end" | "period">, today: string) {
  if (!query.start && !query.end) return financePeriodBounds(query.period, today);
  const last = query.end ?? query.start;
  const end = last ? new Date(new Date(last).valueOf() + 86_400_000).toISOString().slice(0, 10) : undefined;
  return { start: query.start, end };
}

export type OpeningBalances = Record<PaymentMethod, bigint>;

export function parseAmount(value: string) {
  const match = /^(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;

  const minorUnits = BigInt(match[1]) * BigInt(100) + BigInt((match[2] ?? "").padEnd(2, "0"));
  return minorUnits > BigInt(0) ? minorUnits : null;
}

export function amountField(minorUnits: string) {
  const value = BigInt(minorUnits);
  return `${value / BigInt(100)}.${(value % BigInt(100)).toString().padStart(2, "0")}`;
}

export function parseRate(value: string) {
  const match = /^(\d{1,9})(?:[.,](\d{1,4}))?$/.exec(value.trim());
  if (!match) return null;
  const scaled = Number(match[1]) * rateScale + Number((match[2] ?? "").padEnd(4, "0"));
  return scaled > 0 ? scaled : null;
}

export function rateField(scaled: number) {
  return (scaled / rateScale).toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
}

// Ledger amounts are positive. Round each converted operation to the nearest minor unit.
export function toUzsMinorUnits(amount: bigint, rate: number) {
  const scale = BigInt(rateScale);
  return (amount * BigInt(rate) + scale / BigInt(2)) / scale;
}

export type FinanceTotals = Record<PaymentMethod, Record<EntryKind, { total: bigint; missingRates: number }>>;

export function financeMoney(numberLocale: string) {
  const formatters = {
    UZS: new Intl.NumberFormat(numberLocale, { style: "currency", currency: "UZS", minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    USD: new Intl.NumberFormat(numberLocale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  };
  return function money(minor: bigint | null, currency: Currency = "UZS") {
    if (minor === null) return "—";
    const hundred = BigInt(100);
    const whole = minor / hundred;
    const remainder = minor % hundred;
    return formatters[currency].formatToParts(whole === BigInt(0) && minor < BigInt(0) ? -0 : whole)
      .map((part) => part.type === "fraction" ? (remainder < BigInt(0) ? -remainder : remainder).toString().padStart(2, "0") : part.value)
      .join("");
  };
}

export function financeSummary(totals: FinanceTotals, key: EntryKind | "balance", methods: readonly PaymentMethod[], opening?: OpeningBalances) {
  let total = BigInt(0);
  for (const method of methods) {
    const { income, expense } = totals[method];
    if (key === "balance") {
      if (income.missingRates || expense.missingRates) return null;
      total += income.total - expense.total + (opening?.[method] ?? BigInt(0));
    } else {
      if (totals[method][key].missingRates) return null;
      total += totals[method][key].total;
    }
  }
  return total;
}

export function parseOperationAmount(form: FormData, amountName = "amount") {
  const rawCurrency = form.get("currency") ?? "UZS";
  const currency = currencies.find(value => value === rawCurrency);
  const input = form.get(amountName);
  const rate = form.get("usdRate");
  const amount = typeof input === "string" ? parseAmount(input) : null;
  if (!amount) return { error: "invalidAmount" } as const;
  if (!currency) return { error: "checkFields" } as const;
  const usdRate = currency === "USD" && typeof rate === "string" ? parseRate(rate) : null;
  if (currency === "USD" && usdRate === null) return { error: "invalidRate" } as const;
  const uzs = usdRate === null ? amount : toUzsMinorUnits(amount, usdRate);
  if (uzs === BigInt(0)) return { error: "invalidAmount" } as const;
  return { amount, currency, usdRate, uzs };
}

export function parsePaymentComment(method: PaymentMethod | undefined, raw: FormDataEntryValue | null) {
  return method === "other" ? parseOptionalPaymentComment(raw) : "";
}

export const paymentCommentLimit = 240;

export function parseOptionalPaymentComment(raw: FormDataEntryValue | null) {
  if (raw === null) return "";
  if (typeof raw !== "string") return null;
  const comment = raw.trim();
  return comment.length <= paymentCommentLimit ? comment : null;
}

export function parseSplitAmounts(form: FormData) {
  const cash = form.get("cashAmount");
  const transfer = form.get("transferAmount");
  const cashAmount = typeof cash === "string" ? parseAmount(cash) : null;
  const transferAmount = typeof transfer === "string" ? parseAmount(transfer) : null;
  if (!cashAmount || !transferAmount) return null;

  return { cash: cashAmount, transfer: transferAmount, total: cashAmount + transferAmount };
}
