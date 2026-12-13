"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import { useEffect, useRef } from "react";
import { financePath, financeSearchLimit, type FinanceQuery } from "@/lib/finance";
import { messages, type Locale } from "@/lib/messages";

export function FinanceSearch({ query, locale }: { query: FinanceQuery; locale: Locale }) {
  const t = messages[locale];
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (input.current && document.activeElement !== input.current) input.current.value = query.q ?? "";
  }, [query.q]);

  return <Form action={financePath} role="search" aria-label={t.financeSearch} className="finance-search" replace scroll={false}
    onSubmit={() => clearTimeout(timer.current)}>
    {query.balancePeriod && <input type="hidden" name="balancePeriod" value={query.balancePeriod} />}
      {query.balanceDate && <input type="hidden" name="balanceDate" value={query.balanceDate} />}
      <input type="hidden" name="sort" value={query.sort} />
    <input type="hidden" name="period" value={query.period} />
    {query.kind && <input type="hidden" name="kind" value={query.kind} />}
    {query.method && <input type="hidden" name="method" value={query.method} />}
    {query.start && <input type="hidden" name="start" value={query.start} />}
    {query.end && <input type="hidden" name="end" value={query.end} />}
    <div className="worker-search">
      <Search size={17} aria-hidden="true" />
      <input ref={input} type="search" name="q" aria-label={t.financeSearch} placeholder={t.financeSearchHint}
        defaultValue={query.q} maxLength={financeSearchLimit} onChange={event => {
          const form = event.currentTarget.form;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => form?.requestSubmit(), 300);
        }} />
    </div>
    <button type="submit" className="button-secondary">{t.financeSearch}</button>
    {query.q && <button type="button" className="button-secondary" onClick={() => {
      if (!input.current) return;
      input.current.value = "";
      input.current.form?.requestSubmit();
      input.current.focus();
    }}>{t.financeClearSearch}</button>}
  </Form>;
}
