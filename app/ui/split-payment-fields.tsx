import { kassaMethods } from "@/lib/finance";
import { messages, type Locale } from "@/lib/messages";

export function SplitPaymentToggle({ locale, checked, onChange }: {
  locale: Locale; checked: boolean; onChange: (checked: boolean) => void;
}) {
  return <div className="setting-row">
    <label className="worker-checkbox"><input type="checkbox" name="splitPayment" checked={checked}
      onChange={event => onChange(event.target.checked)} />{messages[locale].splitPayment}</label>
  </div>;
}

export function SplitPaymentAmounts({ locale }: { locale: Locale }) {
  const t = messages[locale];
  return <>{kassaMethods.map(method => <div key={method} className="setting-row">
    <label htmlFor={`split-${method}`}>{t[method]} (UZS)</label>
    <input id={`split-${method}`} name={`${method}Amount`} inputMode="decimal" required maxLength={15}
      pattern="[0-9]{1,12}([.,][0-9]{1,2})?" />
  </div>)}</>;
}
