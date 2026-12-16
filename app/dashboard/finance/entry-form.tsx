"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Dropdown } from "@/app/ui/dropdown";
import { MoneyFields, PaymentMethodFields } from "@/app/ui/money-fields";
import type { FinanceEntry } from "@/lib/finance-data";
import { entryKinds, paymentCommentLimit, type FinanceQuery } from "@/lib/finance";
import { messages, type Locale } from "@/lib/messages";
import { deleteEntry, saveEntry } from "./actions";

function EntryContext({ id, revision, query }: { id: string; revision?: number; query: FinanceQuery }) {
  return (
    <>
      <input type="hidden" name="id" value={id} />
      {revision !== undefined && <input type="hidden" name="revision" value={revision} />}
      <QueryFields query={query} />
    </>
  );
}

function QueryFields({ query }: { query: FinanceQuery }) {
  return (
    <>
      <input type="hidden" name="page" value={query.page} />
      {query.q && <input type="hidden" name="q" value={query.q} />}
      {query.balancePeriod && <input type="hidden" name="balancePeriod" value={query.balancePeriod} />}
      {query.balanceDate && <input type="hidden" name="balanceDate" value={query.balanceDate} />}
      <input type="hidden" name="sort" value={query.sort} />
      <input type="hidden" name="filterKind" value={query.kind ?? ""} />
      <input type="hidden" name="filterMethod" value={query.method ?? ""} />
      <input type="hidden" name="period" value={query.period} />
      <input type="hidden" name="start" value={query.start ?? ""} />
      <input type="hidden" name="end" value={query.end ?? ""} />
    </>
  );
}

export function EntryForm({ locale, id, entry, query, closeUrl, today, transferOnly = false, initialKind }: {
  locale: Locale; id: string; entry?: FinanceEntry; query: FinanceQuery; closeUrl: string; today: string; transferOnly?: boolean; initialKind?: "income" | "expense";
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(saveEntry, {});
  const [entryId] = useState(id);
  const [kind, setKind] = useState<string>(entry?.kind ?? initialKind ?? query.kind ?? "income");
  const [method, setMethod] = useState<string>(entry?.method ?? query.method ?? "cash");
  const [counterparty, setCounterparty] = useState(entry?.counterparty ?? "");
  const [name, setName] = useState(entry?.name ?? "");
  const linked = Boolean(transferOnly && (entry?.futurePaymentId || entry?.creditorPayment || entry?.payrollKey));
  const [date, setDate] = useState(entry?.date ?? today);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    // An action form automatically resets Radix's native selects after validation errors.
    startTransition(() => action(form));
  }

  return (
    <form onSubmit={submit} className="account-panel worker-form" aria-busy={pending}>
      <EntryContext id={entryId} revision={entry?.revision} query={query} />
      <div className="setting-row">
        <label htmlFor="entry-kind">{t.entryKind}</label>
        {linked ? <><span>{t.expense}</span><input type="hidden" name="kind" value={kind} /></> : <Dropdown id="entry-kind" name="kind" value={kind} onChange={setKind}
          options={entryKinds.map((value) => ({ value, label: t[value] }))} />}
      </div>
      <div className="setting-row">
        <label htmlFor="entry-name">{t.entryName}</label>
        <input id="entry-name" name="name" readOnly={linked} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
      </div>
      <div className="setting-row">
        <label htmlFor="entry-counterparty">{kind === "income" ? t.fromWhom : t.toWhom}</label>
        <input id="entry-counterparty" name="counterparty" readOnly={linked} required maxLength={120} value={counterparty}
          onChange={(event) => setCounterparty(event.target.value)} />
      </div>
      <MoneyFields id="entry" locale={locale} label={t.amount} initial={entry} fixedCurrency={entry?.payrollKey ? "UZS" : undefined} />
      <div className="setting-row">
        <label htmlFor="entry-date">{t.date}</label>
        <input id="entry-date" name="date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
      </div>
      {transferOnly ? <>
        <input type="hidden" name="method" value="transfer" />
        <div className="setting-row"><label htmlFor="entry-transfer-comment">{t.requestNote}</label>
          <input id="entry-transfer-comment" name="paymentComment" defaultValue={entry?.paymentComment} maxLength={paymentCommentLimit} />
        </div>
      </> : <PaymentMethodFields id="entry-method" locale={locale} method={method} onChange={setMethod} initialComment={entry?.paymentComment} />}
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link className="button-link button-secondary" href={closeUrl} replace scroll={false}>{t.cancel}</Link>
        <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.save}</button>
      </div>
    </form>
  );
}

export function EntryDelete({ entry, query, locale }: { entry: FinanceEntry; query: FinanceQuery; locale: Locale }) {
  const t = messages[locale];
  const [confirm, setConfirm] = useState(false);
  const [state, action, pending] = useActionState(deleteEntry, {});

  return (
    <form action={action} className="account-panel worker-access" aria-busy={pending}>
      <EntryContext id={entry._id} revision={entry.revision} query={query} />
      {confirm ? (
        <>
          <p className="worker-confirm" id="entry-delete-warning">{t.confirmEntryDelete}</p>
          <div className="account-actions">
            <button type="button" className="button-secondary" disabled={pending}
              onClick={() => setConfirm(false)}>{t.cancel}</button>
            <button type="submit" className="button-secondary button-danger" aria-describedby="entry-delete-warning"
              disabled={pending}>{t.deleteEntry}</button>
          </div>
        </>
      ) : (
        <div className="account-actions">
          <button type="button" className="button-secondary button-danger" onClick={() => setConfirm(true)}>{t.deleteEntry}</button>
        </div>
      )}
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
    </form>
  );
}
