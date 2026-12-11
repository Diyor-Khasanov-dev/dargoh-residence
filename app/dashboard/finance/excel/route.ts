import { exportFinance, getLegacyUsdRate, getOpeningBalances, requireAccountant, requireLedger } from "@/lib/finance-data";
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
  const entries = template ? null : exportFinance(query, locale, await getLegacyUsdRate());
  const opening = !template && !query.start && !query.end && !query.kind && !query.method ? await getOpeningBalances() : undefined;
  return financeWorkbook(request, entries, locale, opening);
}
