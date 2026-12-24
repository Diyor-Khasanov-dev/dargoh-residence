"use client";

import { useState } from "react";
import { parseAmount, kassaMethods } from "@/lib/finance";
import { messages, type Locale } from "@/lib/messages";

export function SplitPaymentToggle({ locale, checked, onChange }: {
  locale: Locale; checked: boolean; onChange: (checked: boolean) => void;
}) {
  return <div className="setting-row">
    <label className="worker-checkbox"><input type="checkbox" name="splitPayment" checked={checked}
      onChange={event => onChange(event.target.checked)} />{messages[locale].splitPayment}</label>
  </div>;
}

export function SplitPaymentAmounts({ locale, onTotal }: { locale: Locale; onTotal?: (total: bigint | null) => void }) {
  const [amounts, setAmounts] = useState({ cash: "", transfer: "" });
  const t = messages[locale];
  return <>{kassaMethods.map(method => <div key={method} className="setting-row">
    <label htmlFor={`split-${method}`}>{t[method]} (UZS)</label>
    <input id={`split-${method}`} name={`${method}Amount`} inputMode="decimal" required maxLength={15}
      value={amounts[method]} onChange={event => {
        const next = { ...amounts, [method]: event.target.value };
        setAmounts(next);
        const cash = parseAmount(next.cash), transfer = parseAmount(next.transfer);
        onTotal?.(cash !== null && transfer !== null ? cash + transfer : null);
      }}
      pattern="[0-9]{1,12}([.,][0-9]{1,2})?" />
  </div>)}</>;
}
