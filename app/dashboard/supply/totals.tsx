import { financeMoney } from "@/lib/finance";
import { messages, type Locale } from "@/lib/messages";
import { formatQuantity } from "@/lib/quantity";
import type { SupplyExpense } from "@/lib/supply";
import { supplyReport } from "@/lib/supply-report-data";

export async function SupplyTotals({ entries, locale, showMoney }: {
  entries: AsyncIterable<SupplyExpense>; locale: Locale; showMoney: boolean;
}) {
  const t = messages[locale];
  const numberLocale = locale === "ru" ? "ru-RU" : "uz-Latn-UZ";
  const money = financeMoney(numberLocale);
  const number = new Intl.NumberFormat(numberLocale);
  const report = supplyReport(entries, showMoney);
  for await (const _ of report.rows) {
    // The same batched reader accumulates the Excel footer and these totals.
    void _;
  }
  const { totals, quantities } = report;
  const rows = (items: [string, string][]) => items.map(([label, value]) => (
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
  ));

  return <>
    <dl className="supply-detail-list">
      {rows([
        [t.supplyReportRows, number.format(totals.rows)], [t.verified, number.format(totals.verified)],
        [t.unverified, number.format(totals.unverified)],
        ...[...quantities].map(([unit, quantity]): [string, string] => [
          t.excelTotalUnit.replace("{unit}", t[unit]), formatQuantity(Number(quantity), unit, numberLocale),
        ]),
        ...(showMoney ? [
          [t.supplyPurchaseTotal, money(totals.purchases)], [t.legacyDebtPaid, money(totals.paid)], [t.legacyDebtBalance, money(totals.payable)],
        ] as [string, string][] : []),
      ])}
    </dl>
    {showMoney && <section aria-labelledby="supply-cash-flow-heading">
      <h3 className="supply-detail-number" id="supply-cash-flow-heading">{t.supplyCashFlow}</h3>
      <dl className="supply-detail-list">{rows([
        [t.totalIncome, money(totals.income)], [t.totalExpense, money(totals.expense)],
        [t.totalBalance, money(totals.income === null || totals.expense === null ? null : totals.income - totals.expense)],
      ])}</dl>
    </section>}
  </>;
}
