import { paymentUrl } from "@/lib/future-payments";
import { debtUrl } from "@/lib/debts";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, ClipboardCheck, Clock3, Download, Plus, Truck, Upload, WalletCards, Warehouse } from "lucide-react";
import Link from "next/link";
import { financeTotals, getLegacyUsdRate, listFinance } from "@/lib/finance-data";
import { financeMoney, financePath, financePeriodBounds, financeSummary, parseFinanceQuery, paymentMethods } from "@/lib/finance";
import { messages, type Locale } from "@/lib/messages";
import { unitScale } from "@/lib/quantity";
import { supplyMoney, supplyPath, supplyTotal, supplyUrl } from "@/lib/supply";
import { supplierOverview } from "@/lib/supply-data";
import { warehousePath } from "@/lib/warehouse";
import { employmentToday } from "@/lib/workers";

export async function AccountantOverview({ locale, name }: { locale: Locale; name: string }) {
  const t = messages[locale];
  const query = parseFinanceQuery({});
  const today = employmentToday();
  const bounds = financePeriodBounds("monthly", today);
  const legacyRate = await getLegacyUsdRate();
  const [totals, entries] = await Promise.all([
    financeTotals(bounds, legacyRate),
    listFinance(query, 5, locale, legacyRate),
  ]);
  const numericLocale = locale === "uz" ? "uz-Latn-UZ" : "ru-RU";
  const money = financeMoney(numericLocale);
  const month = new Intl.DateTimeFormat(numericLocale, { month: "long", year: "numeric", timeZone: "UTC" });
  const date = new Intl.DateTimeFormat(numericLocale, { dateStyle: "medium", timeZone: "UTC" });
  const metrics = [
    { key: "income", icon: ArrowDownLeft },
    { key: "expense", icon: ArrowUpRight },
    { key: "balance", icon: WalletCards },
  ] as const;

  return (
    <section className="role-overview" aria-labelledby="role-overview-title">
      <header className="overview-hero">
        <div>
          <h1 id="role-overview-title">{t.accountantOverview}</h1>
          <p>{t.hello}, {name}.</p>
        </div>
        <Link className="button-link button-primary" href={`${financePath}?entry=new`}><Plus size={19} aria-hidden="true" />{t.addEntry}</Link>
      </header>
      <section aria-labelledby="overview-month">
        <h2 id="overview-month" className="overview-heading">{t.monthlyOverview} <span>{month.format(new Date(`${today}T00:00:00Z`))} · UZS</span></h2>
        <div className="overview-metrics">
          {metrics.map(({ key, icon: Icon }) => (
            <div className="overview-metric" key={key} data-metric={key}>
              <h3 className="overview-metric-label"><Icon size={19} aria-hidden="true" />{key === "balance" ? t.monthlyNet : t[key]}</h3>
              <p className="overview-metric-amount">{money(financeSummary(totals, key, paymentMethods))}</p>
              <dl className="overview-payment-breakdown">
                {paymentMethods.map((method) => <div key={method} data-method={method}>
                  <dt>{t[method]}</dt><dd>{money(financeSummary(totals, key, [method]))}</dd>
                </div>)}
              </dl>
            </div>
          ))}
        </div>
        {Object.values(totals).some(({ income, expense }) => income.missingRates || expense.missingRates) &&
          <p className="field-help overview-note">{t.financeMissingRates}</p>}
      </section>
      <div className="overview-content-grid">
        <section className="overview-panel" aria-labelledby="overview-entries">
          <header><h2 id="overview-entries">{t.recentFinance}</h2><Link href={financePath}>{t.finance}<ArrowRight size={16} aria-hidden="true" /></Link></header>
          {entries.length ? <ul className="overview-rows">
            {entries.slice(0, 5).map((entry) => (
              <li key={entry._id}><Link href={entry.futurePaymentId ? paymentUrl(undefined, entry.futurePaymentId) : entry.debtId ? debtUrl(undefined, entry.debtId) : `${financePath}?entry=${encodeURIComponent(entry._id)}`}>
                <div><strong>{entry.name}</strong><span>{date.format(new Date(entry.date))} · {t[entry.kind]} · {t[entry.method]}</span></div>
                <div className="overview-row-value"><strong>{entry.kind === "expense" ? "−" : "+"}{money(BigInt(entry.amount), entry.currency)}</strong></div>
              </Link></li>
            ))}
          </ul> : <p className="overview-empty">{t.emptyFinance}</p>}
        </section>
        <section className="overview-panel overview-shortcuts" aria-labelledby="overview-shortcuts">
          <header><h2 id="overview-shortcuts">{t.quickActions}</h2></header>
          <Link href={`${financePath}?entry=import`}><Upload size={18} aria-hidden="true" />{t.excelImport}</Link>
          <Link href={warehousePath}><Warehouse size={18} aria-hidden="true" />{t.warehouse}</Link>
          <a href={`${warehousePath}/excel`}><Download size={18} aria-hidden="true" />{t.warehouseWorkbook}</a>
        </section>
      </div>
    </section>
  );
}

export async function SupplierOverview({ locale, actor }: {
  locale: Locale; actor: { _id: string; role: "supplier"; fullName?: string };
}) {
  const t = messages[locale];
  const { pending, verified, recent } = await supplierOverview(actor);
  const numericLocale = locale === "uz" ? "uz-Latn-UZ" : "ru-RU";
  const number = new Intl.NumberFormat(numericLocale);
  const date = new Intl.DateTimeFormat(numericLocale, { dateStyle: "medium", timeZone: "UTC" });

  return (
    <section className="role-overview" aria-labelledby="role-overview-title">
      <header className="overview-hero">
        <div><h1 id="role-overview-title">{t.supplierOverview}</h1><p>{t.hello}, {actor.fullName ?? t.supplier}.</p></div>
        <Link className="button-link button-primary" href={supplyUrl(1, "new")}><Plus size={19} aria-hidden="true" />{t.supplyAdd}</Link>
      </header>
      <section aria-labelledby="overview-supply-status">
        <h2 className="overview-heading" id="overview-supply-status">{t.supplyOverviewStatus}</h2>
        <dl className="overview-metrics">
          <div className="overview-metric"><dt><Truck size={19} aria-hidden="true" />{t.allSupplies}</dt><dd>{number.format(pending + verified)}</dd></div>
          <div className="overview-metric" data-metric="pending"><dt><Clock3 size={19} aria-hidden="true" />{t.waitingForReceipt}</dt><dd>{number.format(pending)}</dd></div>
          <div className="overview-metric" data-metric="verified"><dt><ClipboardCheck size={19} aria-hidden="true" />{t.verified}</dt><dd>{number.format(verified)}</dd></div>
        </dl>
      </section>
      <section className="overview-panel" aria-labelledby="overview-supplies">
        <header><h2 id="overview-supplies">{t.recentSupplies}</h2><Link href={supplyPath}>{t.supply}<ArrowRight size={16} aria-hidden="true" /></Link></header>
        {recent.length ? <ul className="overview-rows">
          {recent.map((entry) => {
            const status = entry.verifiedAt ? "verified" : "unverified";
            return <li key={entry._id}><Link href={supplyUrl(1, entry._id)}>
              <div><strong>#{entry.number} · {entry.product}</strong><span>{date.format(new Date(entry.date))} · {entry.recipientName}</span></div>
              <div className="overview-row-value"><strong>{supplyMoney(supplyTotal(entry.quantity, unitScale(entry.unit), entry.price), numericLocale, entry.currency)}</strong>
                <span className="worker-status" data-status={status}>{t[status]}</span></div>
            </Link></li>;
          })}
        </ul> : <p className="overview-empty">{t.emptySupply}</p>}
      </section>
    </section>
  );
}
