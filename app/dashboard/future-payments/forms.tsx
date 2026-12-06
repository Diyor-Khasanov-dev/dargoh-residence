"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Dropdown } from "@/app/ui/dropdown";
import { MoneyFields, PaymentMethodFields } from "@/app/ui/money-fields";
import { paymentMethods, type PaymentMethod } from "@/lib/finance";
import { futurePaymentsPath, paymentStatuses, type PaymentQuery } from "@/lib/future-payments";
import { messages, type Locale } from "@/lib/messages";
import { manageFuturePayment, saveFuturePayment } from "./actions";

const methodChoices = (locale: Locale) => paymentMethods.map((value) => ({ value, label: messages[locale][value] }));

export function PaymentFilters({ query, locale }: { query: PaymentQuery; locale: Locale }) {
  const t = messages[locale];
  const [method, setMethod] = useState<string>(query.method ?? "all");
  const [status, setStatus] = useState<string>(query.status ?? "all");
  return (
    <form action={futurePaymentsPath} className="payment-filters">
      <label className="field">{t.paymentSearch}<input name="q" defaultValue={query.q} maxLength={80} /></label>
      <label className="field">{t.paymentCategory}<input name="category" defaultValue={query.category} maxLength={80} /></label>
      <div className="field"><label htmlFor="payment-status-filter">{t.status}</label>
        <Dropdown id="payment-status-filter" name="status" value={status} onChange={setStatus}
          options={[{ value: "all", label: t.paymentAllStatuses }, ...paymentStatuses.map((value) => ({ value, label: t[value] }))]} />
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
        {(query.q || query.category || query.status || query.method || query.from || query.to || query.min || query.max) &&
          <Link href={futurePaymentsPath} className="button-link button-secondary">{t.clearFilters}</Link>}
      </div>
    </form>
  );
}

export function PaymentForm({ id, payment, query, today, locale, closeUrl }: {
  id: string; payment?: { purpose: string; payee: string; category: string; dueDate: string; amount: string; usdRate?: number | null; paymentComment?: string; revision: number; method?: PaymentMethod };
  query: PaymentQuery; today: string; locale: Locale; closeUrl: string;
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
        <input id="payment-category" name="category" required maxLength={80} defaultValue={payment?.category} />
      </div>
      <div className="setting-row"><label htmlFor="payment-due">{t.paymentDeadline}</label>
        <input id="payment-due" name="dueDate" type="date" required defaultValue={payment?.dueDate ?? today} />
      </div>
      <MoneyFields id="payment" locale={locale} label={t.amount} initial={payment} />
      <PaymentMethodFields id="planned-method" locale={locale} method={method} onChange={setMethod} initialComment={payment?.paymentComment} />
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" className="button-primary" disabled={pending || !method}>{pending ? t.saving : t.save}</button>
      </div>
    </form>
  );
}

export function PaymentManagement({ id, revision, operation, query, today, locale, closeUrl, plannedMethod, plannedAmount, plannedComment }: {
  id: string; plannedAmount?: { amount: string; usdRate?: number | null }; plannedComment?: string; plannedMethod?: PaymentMethod; revision: number; operation: "register" | "delete"; query: PaymentQuery; today: string; locale: Locale; closeUrl: string;
}) {
  const t = messages[locale];
  const [method, setMethod] = useState<string>(plannedMethod ?? "");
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
        <MoneyFields id="actual-payment" locale={locale} label={t.amount} initial={plannedAmount} />
        <PaymentMethodFields id="actual-payment-method" locale={locale} method={method} onChange={setMethod} initialComment={plannedComment} />
        <p className="field-help worker-form-error">{t.paymentRegisterHelp}</p>
      </> : <p className="worker-confirm">{t.paymentDeletePrompt}</p>}
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" className={operation === "register" ? "button-primary" : "button-secondary button-danger"} disabled={pending || (operation === "register" && !method)}>
          {operation === "register" ? t.paymentRegister : t.paymentDelete}
        </button>
      </div>
    </form>
  );
}
