"use client";

import Form from "next/form";
import Link from "next/link";
import { useState } from "react";
import { Dropdown } from "@/app/ui/dropdown";
import { entryKinds, financeSorts, financeUrl, financePath, paymentMethods, type FinanceQuery } from "@/lib/finance";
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

export function FinanceDateFilter({ locale, query }: { locale: Locale; query: FinanceQuery }) {
  const t = messages[locale];
  return <Form action={financePath} aria-label={t.financeDateFilter} className="finance-summary-date-filter" scroll={false}>
    <input type="hidden" name="period" value="all" />
    {query.q && <input type="hidden" name="q" value={query.q} />}
    {query.kind && <input type="hidden" name="kind" value={query.kind} />}
    {query.method && <input type="hidden" name="method" value={query.method} />}
    <input type="hidden" name="sort" value={query.sort} />
    <FinanceDateFields locale={locale} query={query} />
    <div className="finance-summary-date-actions">
      <button type="submit" className="button-primary">{t.apply}</button>
      {(query.start || query.end || query.period !== "all") && <Link className="button-link button-secondary"
        href={financeUrl({ ...query, page: 1, period: "all", start: undefined, end: undefined })} scroll={false}>{t.financeClearDates}</Link>}
    </div>
    {query.start && query.end && query.start > query.end && <p className="form-error" role="alert">{t.invalidDateRange}</p>}
  </Form>;
}

export function FinanceFilters({ locale, query, transferOnly = false, path = financePath }: { locale: Locale; query: FinanceQuery; transferOnly?: boolean; path?: string }) {
  const t = messages[locale];
  const [kind, setKind] = useState<string>(query.kind ?? "all");
  const [method, setMethod] = useState<string>(query.method ?? "all");
  const [sort, setSort] = useState<string>(query.sort);

  return (
    <Form action={path} className="worker-filters finance-filters">
      <input type="hidden" name="period" value={query.period} />
      {query.q && <input type="hidden" name="q" value={query.q} />}
      <Dropdown name="kind" label={t.entryKind} value={kind} onChange={setKind}
        options={[{ value: "all", label: t.allKinds }, ...entryKinds.map((value) => ({ value, label: t[value] }))]} />
      {transferOnly ? <input type="hidden" name="method" value="transfer" /> : <Dropdown name="method" label={t.paymentMethod} value={method} onChange={setMethod}
        options={[{ value: "all", label: t.allMethods }, ...paymentMethods.map((value) => ({ value, label: t[value] }))]} />}
      <Dropdown name="sort" label={t.sort} value={sort} onChange={setSort}
        options={financeSorts.map((value) => ({ value, label: t[value] }))} />
      {transferOnly ? <FinanceDateFields locale={locale} query={query} /> : <>
        {query.start && <input type="hidden" name="start" value={query.start} />}
        {query.end && <input type="hidden" name="end" value={query.end} />}
      </>}
      <div className="worker-filter-actions finance-filter-actions">
        <button type="submit" className="button-primary">{t.apply}</button>
        {(query.kind || query.method || query.sort !== "newest" || (transferOnly && (query.start || query.end))) &&
          <Link className="button-link button-secondary" href={financeUrl({ q: query.q, page: 1, sort: "newest", period: query.period, start: transferOnly ? undefined : query.start, end: transferOnly ? undefined : query.end }, undefined, path)}>{t.clearFilters}</Link>}
      </div>
    </Form>
  );
}
