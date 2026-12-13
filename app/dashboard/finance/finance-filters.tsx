"use client";

import Form from "next/form";
import Link from "next/link";
import { useState } from "react";
import { Dropdown } from "@/app/ui/dropdown";
import { entryKinds, financePeriods, financeSorts, financeUrl, financePath, paymentMethods, type FinanceQuery } from "@/lib/finance";
import { messages, type Locale } from "@/lib/messages";

function FinanceDateFields({ locale, query }: { locale: Locale; query: FinanceQuery }) {
  const t = messages[locale];
  const [start, setStart] = useState(query.start ?? "");

  return <div className="finance-date-filters">
    <label className="field">{t.dateFrom}
      <input type="date" name="start" value={start} onChange={(event) => setStart(event.target.value)} />
    </label>
    <label className="field">{t.dateTo}
      <input type="date" name="end" defaultValue={query.end ?? ""} min={start || undefined} />
    </label>
    <p className="field-help">{t.sameDayHint}</p>
  </div>;
}

export function FinanceDateFilter({ locale, query, today }: { locale: Locale; query: FinanceQuery; today: string }) {
  const t = messages[locale];
  return <Form action={financePath} aria-label={t.financeOperationDate} className="finance-summary-date-filter" scroll={false}>
    {Array.from(new URLSearchParams(financeUrl(query).split("?")[1]), ([name, value]) =>
      name !== "balanceDate" && name !== "balancePeriod" && <input key={name} type="hidden" name={name} value={value} />)}
    <label className="field">{t.financeOperationDate}
      <input type="date" name="balanceDate" defaultValue={query.balanceDate ?? ""} max={today} />
    </label>
    <div className="finance-summary-date-actions">
      <button type="submit" className="button-primary">{t.apply}</button>
      {query.balanceDate && <Link className="button-link button-secondary"
        href={financeUrl({ ...query, balanceDate: undefined })} scroll={false}>{t.financeClearDates}</Link>}
    </div>
  </Form>;
}

export function FinanceFilters({ locale, query, transferOnly = false, path = financePath }: { locale: Locale; query: FinanceQuery; transferOnly?: boolean; path?: string }) {
  const t = messages[locale];
  const [kind, setKind] = useState<string>(query.kind ?? "all");
  const [method, setMethod] = useState<string>(query.method ?? "all");
  const [sort, setSort] = useState<string>(query.sort);
  const [period, setPeriod] = useState<string>(query.period);

  return (
    <Form action={path} className="worker-filters finance-filters">
      {transferOnly ? <input type="hidden" name="period" value={query.period} /> :
        <Dropdown name="period" label={t.financePeriod} value={period} onChange={setPeriod}
          options={financePeriods.map(value => ({ value, label: t[value] }))} />}
      {query.balancePeriod && <input type="hidden" name="balancePeriod" value={query.balancePeriod} />}
      {query.balanceDate && <input type="hidden" name="balanceDate" value={query.balanceDate} />}
      {query.q && <input type="hidden" name="q" value={query.q} />}
      <Dropdown name="kind" label={t.entryKind} value={kind} onChange={setKind}
        options={[{ value: "all", label: t.allKinds }, ...entryKinds.map((value) => ({ value, label: t[value] }))]} />
      {transferOnly ? <input type="hidden" name="method" value="transfer" /> : <Dropdown name="method" label={t.paymentMethod} value={method} onChange={setMethod}
        options={[{ value: "all", label: t.allMethods }, ...paymentMethods.map((value) => ({ value, label: t[value] }))]} />}
      <Dropdown name="sort" label={t.sort} value={sort} onChange={setSort}
        options={financeSorts.map((value) => ({ value, label: t[value] }))} />
      <FinanceDateFields key={period} locale={locale} query={period === query.period ? query : { ...query, start: undefined, end: undefined }} />
      <div className="worker-filter-actions finance-filter-actions">
        <button type="submit" className="button-primary">{t.apply}</button>
        {(query.kind || query.method || query.sort !== "newest" || query.period !== "all" || query.start || query.end) &&
          <Link className="button-link button-secondary" href={financeUrl({ q: query.q, balanceDate: query.balanceDate, balancePeriod: query.balancePeriod, page: 1, sort: "newest", period: "all" }, undefined, path)}>{t.clearFilters}</Link>}
      </div>
    </Form>
  );
}
