"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import Link from "next/link";
import { MoneyFields, PaymentMethodFields } from "@/app/ui/money-fields";
import { SplitPaymentAmounts, SplitPaymentToggle } from "@/app/ui/split-payment-fields";
import { debtAmounts, type DebtQuery } from "@/lib/debts";
import { financeMoney } from "@/lib/finance";
import { messages, type Locale } from "@/lib/messages";
import { paymentCommentLimit } from "@/lib/finance";
import { deleteDebt, payCreditor, saveDebt } from "./actions";

type Shared = { id: string; query: DebtQuery; locale: Locale; closeUrl: string };

function Fields({ id, query, revision }: { id?: string; query: DebtQuery; revision?: number }) {
  return <>
    {id && <input type="hidden" name="id" value={id} />}
    <input type="hidden" name="page" value={query.page} />
    <input type="hidden" name="status" value={query.status ?? ""} />
    <input type="hidden" name="order" value={query.order ?? ""} />
    <input type="hidden" name="creditorFilter" value={query.creditor ?? ""} />
    <input type="hidden" name="q" value={query.q} />
    {revision !== undefined && <input type="hidden" name="revision" value={revision} />}
  </>;
}

export function DebtForm({ id, query, locale, closeUrl, today, debt }: Shared & {
  today: string; debt?: { creditor: string; purpose: string; date: string; amount: string; usdRate?: number | null; revision: number };
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(saveDebt, {});
  const [recordId] = useState(id);
  const [creditor, setCreditor] = useState(debt?.creditor ?? query.creditor ?? "");
  const [purpose, setPurpose] = useState(debt?.purpose ?? "");
  const [date, setDate] = useState(debt?.date ?? today);

  return (
    <form action={action} className="account-panel worker-form" aria-busy={pending}>
      <Fields id={recordId} query={query} revision={debt?.revision} />
      <div className="setting-row"><label htmlFor="debt-creditor">{t.creditor}</label>
        <input id="debt-creditor" name="creditor" value={creditor} onChange={(event) => setCreditor(event.target.value)} maxLength={120} required />
      </div>
      <div className="setting-row"><label htmlFor="debt-purpose">{t.debtPurpose}</label>
        <input id="debt-purpose" name="purpose" value={purpose} onChange={(event) => setPurpose(event.target.value)} maxLength={120} required />
      </div>
      <div className="setting-row"><label htmlFor="debt-date">{t.date}</label>
        <input id="debt-date" name="date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
      </div>
      <MoneyFields id="debt" locale={locale} label={t.debtAmount} initial={debt} />
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.save}</button>
      </div>
    </form>
  );
}

export function CreditorPaymentForm({ creditor, query, locale, closeUrl, paymentId, today, original, paid, transferOnly = false }: Omit<Shared, "id"> & { creditor: string;
  paymentId: string; today: string; original?: string; paid?: string; transferOnly?: boolean;
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(payCreditor, {});
  const [transactionId] = useState(paymentId);
  const [date, setDate] = useState(today);
  const [parsed, setParsed] = useState<bigint | null>(null);
  const [method, setMethod] = useState<string>(transferOnly ? "transfer" : "");
  const [split, setSplit] = useState(false);
  const preview = split || parsed === null || original === undefined || paid === undefined ? null : debtAmounts(BigInt(original), BigInt(paid) + parsed);
  const money = financeMoney(locale === "ru" ? "ru-RU" : "uz-Latn-UZ");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  return (
    <form action={action} onSubmit={submit} className="account-panel worker-form" aria-busy={pending}>
      <Fields query={query} />
      <input type="hidden" name="creditor" value={creditor} />
      <div className="setting-row"><span>{t.creditor}</span><strong>{creditor}</strong></div>
      <input type="hidden" name="paymentId" value={transactionId} />
      <div className="setting-row"><label htmlFor="payment-date">{t.date}</label>
        <input id="payment-date" name="date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
      </div>
      {!transferOnly && <SplitPaymentToggle locale={locale} checked={split} onChange={setSplit} />}
      {split ? <SplitPaymentAmounts locale={locale} /> : <>
        <MoneyFields id="debt-payment" locale={locale} label={t.debtPaymentAmount} onEquivalent={setParsed} />
        {transferOnly ? <input type="hidden" name="method" value="transfer" /> :
          <PaymentMethodFields id="payment-method" locale={locale} method={method} onChange={setMethod} />}
      </>}
      {transferOnly && <div className="setting-row">
        <label htmlFor="debt-payment-comment">{t.requestNote}</label>
        <textarea id="debt-payment-comment" name="paymentComment" rows={3} maxLength={paymentCommentLimit} />
      </div>}
      {!transferOnly && <div className="debt-payment-notice">
        <p className="field-help">{t.debtPaymentHelp}</p>
        {preview && <p role="status">{t.debtOutstanding} <strong className="outstanding-balance">{money(preview.outstanding)}</strong>
          {preview.overpayment > BigInt(0) && <strong> · {t.debtExcess} {money(preview.overpayment)}</strong>}
        </p>}
      </div>}
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" className="button-primary" disabled={pending || (!split && !method)}>{pending ? t.saving : t.payCreditor}</button>
      </div>
    </form>
  );
}

export function DebtDelete({ id, query, locale, closeUrl, revision }: Shared & { revision: number }) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(deleteDebt, {});
  return (
    <form action={action} className="account-panel worker-access" aria-busy={pending}>
      <Fields id={id} query={query} revision={revision} />
      <p className="worker-confirm">{t.confirmDebtDelete}</p>
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" className="button-secondary button-danger" disabled={pending}>{t.deleteDebt}</button>
      </div>
    </form>
  );
}
