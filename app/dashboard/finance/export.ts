import { exportFinance, getLegacyUsdRate, getOpeningBalances, financeTotals, requireAccountant, requireLedger } from "@/lib/finance-data";
import { financeWorkbook } from "@/lib/finance-excel";
import { parseFinanceQuery } from "@/lib/finance";
import { getLocale } from "@/lib/locale";

export async function exportLedger(request: Request, treasury = false) {
  const params = new URL(request.url).searchParams;
  const template = !treasury && params.get("template") === "1";
  const actor = template ? await requireAccountant() : await requireLedger();
  const transferOnly = treasury || actor.role === "treasurer";
  const locale = await getLocale();
  const query = parseFinanceQuery({ ...Object.fromEntries(params), ...(transferOnly ? { method: "transfer" } : {}) });
  if (template) return financeWorkbook(request, null, locale);
  const rate = await getLegacyUsdRate();
  const [totals, opening] = await Promise.all([financeTotals(null, rate, transferOnly), getOpeningBalances()]);
  return financeWorkbook(request, exportFinance(query, locale, rate, transferOnly), locale, { totals, opening, transferOnly, treasury });
}
