import { exportFinance, getLegacyUsdRate, getOpeningBalances, financeTotals, requireAccountant, requireLedger } from "@/lib/finance-data";
import { financeWorkbook } from "@/lib/finance-excel";
import { parseFinanceQuery } from "@/lib/finance";
import { getLocale } from "@/lib/locale";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const template = params.get("template") === "1";
  if (template) await requireAccountant();
  else await requireLedger();
  const locale = await getLocale();
  const query = parseFinanceQuery(Object.fromEntries(params));
  if (template) return financeWorkbook(request, null, locale);
  const rate = await getLegacyUsdRate();
  const [totals, opening] = await Promise.all([financeTotals(null, rate), getOpeningBalances()]);
  return financeWorkbook(request, exportFinance(query, locale, rate), locale, { totals, opening });
}
