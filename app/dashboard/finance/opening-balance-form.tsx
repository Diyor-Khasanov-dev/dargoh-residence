"use client";

import Link from "next/link";
import { useActionState } from "react";
import { amountField, paymentMethods, type OpeningBalances } from "@/lib/finance";
import { messages, type Locale } from "@/lib/messages";
import { saveOpeningBalance } from "./opening-balance-action";

export function OpeningBalanceForm({ locale, amounts, closeUrl }: { locale: Locale; amounts: OpeningBalances; closeUrl: string }) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(saveOpeningBalance, {});
  return <form className="account-panel worker-form" action={action}>
    <p className="field-help">{t.financeOpeningHelp}</p>
    {paymentMethods.map(method => <div key={method} className="setting-row">
      <label htmlFor={`opening-${method}`}>{t[method]} (UZS)</label>
      <input id={`opening-${method}`} name={method} inputMode="decimal" defaultValue={amountField(amounts[method].toString())} maxLength={15} required />
    </div>)}
    {state.error && <p className="form-error" role="alert">{t[state.error]}</p>}
    <div className="account-actions">
      <Link href={closeUrl} className="button-link button-secondary">{t.cancel}</Link>
      <button type="submit" className="button-primary" disabled={pending}>{t.save}</button>
    </div>
  </form>;
}
