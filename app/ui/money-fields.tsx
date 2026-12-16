"use client";

import { useState } from "react";
import { Dropdown } from "./dropdown";
import { amountField, currencies, financeMoney, parseAmount, parseRate, paymentMethods, rateField, toUzsMinorUnits, type Currency } from "@/lib/finance";
import { messages, type Locale } from "@/lib/messages";

export function MoneyFields({ id, locale, label, initial, onEquivalent, name = "amount", onAmount, fixedCurrency }: {
  id: string; locale: Locale; label: string;
  initial?: { amount: string; currency?: Currency; usdRate?: number | null };
  name?: string;
  fixedCurrency?: Currency;
  onAmount?: (amount: bigint | null, currency: Currency) => void;
  onEquivalent?: (amount: bigint | null) => void;
}) {
  const t = messages[locale];
  const [currency, setCurrency] = useState<Currency>(fixedCurrency ?? initial?.currency ?? (initial?.usdRate ? "USD" : "UZS"));
  const [amount, setAmount] = useState(initial ? amountField(initial.amount) : "");
  const [rate, setRate] = useState(initial?.usdRate ? rateField(initial.usdRate) : "");
  const equivalent = (value: string, exchange: string, selected: string) => {
    const minor = parseAmount(value);
    const scaled = parseRate(exchange);
    return minor === null || (selected === "USD" && !scaled) ? null
      : selected === "USD" && scaled ? toUzsMinorUnits(minor, scaled) : minor;
  };
  const converted = equivalent(amount, rate, currency);
  const money = financeMoney(locale === "ru" ? "ru-RU" : "uz-Latn-UZ");
  return <>
    {fixedCurrency ? <input type="hidden" name="currency" value={fixedCurrency} /> : <div className="setting-row"><label htmlFor={`${id}-currency`}>{t.currency}</label>
      <Dropdown id={`${id}-currency`} name="currency" value={currency} options={currencies.map(value => ({ value, label: value }))}
        onChange={value => {
          const next = value === "USD" ? "USD" : "UZS";
          setCurrency(next);
          onAmount?.(parseAmount(amount), next);
          onEquivalent?.(equivalent(amount, rate, next));
        }} />
    </div>}
    <div className="setting-row"><label htmlFor={`${id}-amount`}>{label} ({currency})</label>
      <input id={`${id}-amount`} name={name} inputMode="decimal" required maxLength={15} value={amount}
        onChange={event => {
          setAmount(event.target.value);
          onAmount?.(parseAmount(event.target.value), currency);
          onEquivalent?.(equivalent(event.target.value, rate, currency));
        }} />
    </div>
    {currency === "USD" && <div className="setting-row"><label htmlFor={`${id}-rate`}>{t.usdRate}</label>
      <div className="field">
        <input id={`${id}-rate`} name="usdRate" inputMode="decimal" required maxLength={14} value={rate}
          onChange={event => {
            setRate(event.target.value);
            onEquivalent?.(equivalent(amount, event.target.value, currency));
          }} />
        <p className="field-help">{t.usdRateHint}</p>
        <output>{money(converted)}</output>
      </div>
    </div>}
  </>;
}

export function PaymentMethodFields({ id, locale, method, onChange, initialComment, showAll = false }: {
  id: string; locale: Locale; method: string; onChange: (method: string) => void; initialComment?: string; showAll?: boolean;
}) {
  const t = messages[locale];
  const [comment, setComment] = useState(initialComment ?? "");
  return <>
    {showAll ? <div className="setting-row">
      <fieldset id={id} className="payment-method-options">
        <legend>{t.paymentMethod}</legend>
        {paymentMethods.map(value => <label key={value} className="payment-method-option">
          <input type="radio" name="method" value={value} required checked={method === value} onChange={() => onChange(value)} />
          {t[value]}
        </label>)}
      </fieldset>
    </div> : <div className="setting-row"><label htmlFor={id}>{t.paymentMethod}</label>
      <Dropdown id={id} name="method" required placeholder={t.paymentMethod} value={method} onChange={onChange}
        options={paymentMethods.map(value => ({ value, label: t[value] }))} />
    </div>}
    {method === "other" && <div className="setting-row"><label htmlFor={`${id}-comment`}>{t.paymentComment}</label>
      <input id={`${id}-comment`} name="paymentComment" value={comment} onChange={event => setComment(event.target.value)} maxLength={240} />
    </div>}
  </>;
}
