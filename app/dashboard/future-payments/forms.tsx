"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useState, type FormEvent } from "react";
import { Dropdown } from "@/app/ui/dropdown";
import { SplitPaymentAmounts, SplitPaymentToggle } from "@/app/ui/split-payment-fields";
import { MoneyFields, PaymentMethodFields } from "@/app/ui/money-fields";
import { financeMoney, paymentMethods, type PaymentMethod } from "@/lib/finance";
import { futurePaymentsPath, paymentStatuses, paymentUrl, type PaymentQuery } from "@/lib/future-payments";
import { messages, type Locale } from "@/lib/messages";
import { manageFuturePayment, saveFuturePayment, savePaymentCategory } from "./actions";

const methodChoices = (locale: Locale) => paymentMethods.map((value) => ({ value, label: messages[locale][value] }));

type PaymentSuggestion = { _id: string; purpose: string; payee: string };

export function PaymentFilters({ query, locale, purposes, overdue }: {
  query: PaymentQuery; locale: Locale; purposes: string[]; overdue: number;
}) {
  const t = messages[locale];
  const [method, setMethod] = useState<string>(query.method ?? "all");
  const [status, setStatus] = useState<string>(query.status ?? "all");
  const [purpose, setPurpose] = useState(query.purpose);
  const [search, setSearch] = useState(query.q);
  const [matches, setMatches] = useState<{ term: string; items: PaymentSuggestion[] }>();
  const term = search.trim();
  useEffect(() => {
    if (!term) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/future-payment-search?${new URLSearchParams({ q: term, category: query.category })}`, { signal: controller.signal });
        if (!response.ok || controller.signal.aborted) return;
        const items: PaymentSuggestion[] = await response.json();
        if (!controller.signal.aborted) setMatches({ term, items });
      } catch {
        // Submitting the filter remains available when suggestions fail.
      }
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term, query.category]);
  const listedPurposes = query.purpose && !purposes.includes(query.purpose) ? [query.purpose, ...purposes] : purposes;
  return (
    <form action={futurePaymentsPath} className="payment-filters">
      {query.category && <input type="hidden" name="category" value={query.category} />}
      <div className="field">
        <label htmlFor="payment-search">{t.paymentSearch}</label>
        <input id="payment-search" name="q" type="search" value={search} onChange={event => setSearch(event.target.value)} maxLength={80} />
        {term && matches?.term === term && <div className="payment-search-results" aria-live="polite">
          {matches.items.length ? <ul aria-label={t.paymentSearchResults}>
            {matches.items.map(item => <li key={item._id}>
              <Link href={paymentUrl({ ...query, page: 1, q: term, purpose: "" }, item._id)}>
                <strong>{item.purpose}</strong><span>{item.payee}</span>
              </Link>
            </li>)}
          </ul> : <p className="field-help">{t.paymentNoMatches}</p>}
        </div>}
      </div>
      <div className="field"><label htmlFor="payment-purpose-filter">{t.paymentPurpose}</label>
        <Dropdown id="payment-purpose-filter" value={purpose ? `purpose:${purpose}` : "all"}
          onChange={value => setPurpose(value === "all" ? "" : value.slice(8))}
          options={[{ value: "all", label: t.paymentAllPurposes }, ...listedPurposes.map(label => ({ value: `purpose:${label}`, label }))]} />
        {purpose && <input type="hidden" name="purpose" value={purpose} />}
      </div>
      <div className="field"><label htmlFor="payment-status-filter">{t.status}</label>
        <Dropdown id="payment-status-filter" name="status" value={status} onChange={setStatus}
          options={[{ value: "all", label: t.paymentAllStatuses }, ...paymentStatuses.map((value) => ({ value, label: value === "paymentOverdue" ? `${t[value]} · ${overdue}` : t[value] }))]} />
      </div>
      <div className="field"><label htmlFor="planned-method-filter">{t.paymentMethod}</label>
        <Dropdown id="planned-method-filter" name="method" value={method} onChange={setMethod}
          options={[{ value: "all", label: t.allMethods }, ...methodChoices(locale)]} />
      </div>
      <label className="field">{t.dateFrom}<input type="date" name="from" defaultValue={query.from} /></label>
      <label className="field">{t.dateTo}<input type="date" name="to" defaultValue={query.to} /></label>
      <label className="field">{t.paymentAmountFrom} (UZS)<input name="min" inputMode="decimal" defaultValue={query.min} maxLength={15} pattern="[0-9]{1,12}([.,][0-9]{1,2})?" /></label>
      <label className="field">{t.paymentAmountTo} (UZS)<input name="max" inputMode="decimal" defaultValue={query.max} maxLength={15} pattern="[0-9]{1,12}([.,][0-9]{1,2})?" /></label>
      {query.order && <input type="hidden" name="order" value={query.order} />}
      <div className="payment-filter-actions">
        <button type="submit" className="button-primary">{t.apply}</button>
        {(query.q || query.purpose || query.category || query.status || query.method || query.from || query.to || query.min || query.max) &&
          <Link href={paymentUrl({ ...query, page: 1, q: "", purpose: "", category: "", method: undefined, status: undefined, from: "", to: "", min: "", max: "" })} className="button-link button-secondary">{t.clearFilters}</Link>}
      </div>
    </form>
  );
}

export function PaymentForm({ id, payment, query, today, locale, closeUrl, transferOnly = false }: {
  id: string; payment?: { purpose: string; payee: string; category: string; startDate?: string; dueDate: string; amount: string; usdRate?: number | null; paymentComment?: string; revision: number; method?: PaymentMethod };
  query: PaymentQuery; today: string; locale: Locale; closeUrl: string; transferOnly?: boolean;
}) {
  const t = messages[locale];
  const [method, setMethod] = useState<string>(payment?.method ?? "");
  const [recordId] = useState(id);
  const [state, action, pending] = useActionState(saveFuturePayment.bind(null, query), {});

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  return (
    <form action={action} onSubmit={submit} className="account-panel worker-form" aria-busy={pending}>
      <input type="hidden" name="id" value={recordId} />
      {payment && <input type="hidden" name="revision" value={payment.revision} />}
      <div className="setting-row"><label htmlFor="payment-purpose">{t.paymentPurpose}</label>
        <input id="payment-purpose" name="purpose" required maxLength={120} defaultValue={payment?.purpose} />
      </div>
      <div className="setting-row"><label htmlFor="payment-payee">{t.paymentPayee}</label>
        <input id="payment-payee" name="payee" required maxLength={120} defaultValue={payment?.payee} />
      </div>
      <div className="setting-row"><label htmlFor="payment-category">{t.paymentCategory}</label>
        <input id="payment-category" name="category" readOnly value={payment?.category ?? query.category} />
      </div>
      <div className="setting-row"><label htmlFor="payment-start">{t.paymentStartDate}</label>
        <input id="payment-start" name="startDate" type="date" required defaultValue={payment?.startDate ?? payment?.dueDate ?? today} />
      </div>
      <div className="setting-row"><label htmlFor="payment-due">{t.paymentEndDate}</label>
        <input id="payment-due" name="dueDate" type="date" required defaultValue={payment?.dueDate ?? today} />
      </div>
      <MoneyFields id="payment" locale={locale} label={t.amount} initial={payment} />
      {transferOnly ? <input type="hidden" name="method" value="transfer" /> :
        <PaymentMethodFields showAll id="planned-method" locale={locale} method={method} onChange={setMethod} initialComment={payment?.paymentComment} />}
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" className="button-primary" disabled={pending || !method}>{pending ? t.saving : t.save}</button>
      </div>
    </form>
  );
}

export function PaymentManagement({ id, revision, operation, query, today, locale, closeUrl, plannedMethod, plannedAmount, plannedComment, installmentLimit, hasInstallments = false, transferOnly = false }: {
  id: string; plannedAmount?: { amount: string; usdRate?: number | null }; plannedComment?: string; plannedMethod?: PaymentMethod; installmentLimit?: string; hasInstallments?: boolean; transferOnly?: boolean; revision: number; operation: "register" | "delete"; query: PaymentQuery; today: string; locale: Locale; closeUrl: string;
}) {
  const t = messages[locale];
  const [method, setMethod] = useState<string>(transferOnly ? "transfer" : plannedMethod ?? "");
  const [split, setSplit] = useState(false);
  const [equivalent, setEquivalent] = useState<bigint | null>(null);
  const afterPayment = installmentLimit !== undefined && equivalent !== null ? BigInt(installmentLimit) - equivalent : null;
  const money = financeMoney(locale === "uz" ? "uz-Latn-UZ" : "ru-RU");
  const [state, action, pending] = useActionState(manageFuturePayment.bind(null, query, operation), {});
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }
  return (
    <form action={action} onSubmit={submit} className="account-panel worker-form" aria-busy={pending}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="revision" value={revision} />
      {operation === "register" ? <>
        <div className="setting-row"><label htmlFor="payment-registered-date">{t.paymentActualDate}</label>
          <input id="payment-registered-date" name="registeredDate" type="date" required defaultValue={today} max={today} />
        </div>
        {!transferOnly && <SplitPaymentToggle locale={locale} checked={split} onChange={value => { setSplit(value); setEquivalent(null); }} />}
        {split ? <SplitPaymentAmounts locale={locale} onTotal={setEquivalent} /> : <>
          <MoneyFields id="actual-payment" locale={locale} label={installmentLimit ? t.paymentInstallmentAmount : t.amount} initial={plannedAmount} onEquivalent={installmentLimit ? setEquivalent : undefined} />
          {transferOnly ? <input type="hidden" name="method" value="transfer" /> :
            <PaymentMethodFields showAll id="actual-payment-method" locale={locale} method={method} onChange={setMethod} initialComment={plannedComment} />}
        </>}
        {afterPayment !== null && <p className="field-help worker-form-error" role="status">
          {afterPayment < 0 ? t.paymentAboveRemaining : `${t.paymentRemaining} · ${money(afterPayment)}`}
        </p>}
        <p className="field-help worker-form-error">{installmentLimit || transferOnly ? t.paymentInstallmentHelp : t.paymentRegisterHelp}</p>
      </> : <p className="worker-confirm">{hasInstallments ? t.paymentDeleteInstallmentsPrompt : t.paymentDeletePrompt}</p>}
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" className={operation === "register" ? "button-primary" : "button-secondary button-danger"} disabled={pending || (afterPayment !== null && afterPayment < 0) || (operation === "register" && !split && !method)}>
          {operation === "register" ? t.paymentRegister : t.paymentDelete}
        </button>
      </div>
    </form>
  );
}

export function PaymentCategoryForm({ locale }: { locale: Locale }) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(savePaymentCategory, {});
  return <form action={action} className="account-panel worker-form">
    <div className="setting-row"><label htmlFor="payment-category-name">{t.paymentCategory}</label>
      <input name="name" id="payment-category-name" required maxLength={80} />
    </div>
    {state.error && <p className="form-error" role="alert">{t[state.error]}</p>}
    <div className="account-actions"><button type="submit" className="button-primary" disabled={pending}>{t.save}</button></div>
  </form>;
}
