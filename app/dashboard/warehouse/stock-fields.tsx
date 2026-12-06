"use client";

import { useId, useState } from "react";
import { messages, type Locale } from "@/lib/messages";
import { formatQuantity, parseQuantity, quantityField, reverseStockQuantity, stockQuantity, type Unit } from "@/lib/quantity";
import type { StockDestination } from "@/lib/warehouse";

export function DestinationFields({ locale, initial }: { locale: Locale; initial?: StockDestination }) {
  const t = messages[locale];
  const [values, setValues] = useState(initial ?? { block: "", floor: "", recipient: "" });
  const fields = [
    { field: "block", label: t.destinationBlock, limit: 40, minimum: 1 },
    { field: "floor", label: t.destinationFloor, limit: 40, minimum: 1 },
    { field: "recipient", label: t.destinationRecipient, limit: 120, minimum: 2 },
  ] as const;
  return fields.map(({ field, label, limit, minimum }) => (
    <div className="setting-row" key={field}>
      <label htmlFor={`destination-${field}`}>{label}</label>
      <input id={`destination-${field}`} name={field} required minLength={minimum} maxLength={limit}
        value={values[field]} onChange={(event) => setValues({ ...values, [field]: event.target.value })} />
    </div>
  ));
}

export function ConversionField({ locale, unit, stockUnit, quantity, initial = "", onQuantityChange }: {
  locale: Locale; unit: Unit; stockUnit: Unit; quantity: number | null; initial?: string; onQuantityChange?: (value: string) => void;
}) {
  const t = messages[locale];
  const id = useId();
  const [factor, setFactor] = useState(initial);
  const [reverse, setReverse] = useState<string | null>(null);
  function fromStock(value: string, rate: string) {
    const quantity = parseQuantity(value, stockUnit);
    const source = quantity === null ? null : reverseStockQuantity(quantity, unit, stockUnit, rate);
    onQuantityChange?.(source === null ? "" : quantityField(source, unit));
  }
  const conversion = quantity === null || !factor ? null : stockQuantity(quantity, unit, stockUnit, factor, stockUnit);
  const corresponding = conversion && !("error" in conversion) ? quantityField(conversion.quantity, stockUnit) : "";
  const reverseInvalid = reverse !== null && reverse !== "" && (quantity === null || corresponding === "");

  return (
    <div className="field conversion-field">
      <input type="hidden" name="conversionUnit" value={stockUnit} />
      <label htmlFor={id}>{t.conversionFactor}</label>
      <input id={id} name="factor" value={factor} inputMode="decimal" required maxLength={14}
        aria-describedby={`${id}-help ${id}-preview`} onChange={(event) => {
          setFactor(event.target.value);
          if (reverse !== null) fromStock(reverse, event.target.value);
        }} />
      <p id={`${id}-help`} className="field-help">1 {t[unit]} = {factor || "…"} {t[stockUnit]}</p>
      {onQuantityChange && <>
        <label htmlFor={`${id}-reverse`}>{t.quantity} ({t[stockUnit]})</label>
        <input id={`${id}-reverse`} inputMode="decimal" value={reverse !== null && (quantity === null || parseQuantity(reverse, stockUnit) === parseQuantity(corresponding, stockUnit)) ? reverse : corresponding}
          aria-invalid={reverseInvalid} aria-describedby={`${id}-preview`}
          onChange={event => {
            setReverse(event.target.value);
            fromStock(event.target.value, factor);
          }}
          onBlur={() => { if (!reverseInvalid) setReverse(null); }} />
      </>}
      <p id={`${id}-preview`} className="field-help" aria-live="polite">
        {reverseInvalid ? t.invalidConversion : conversion && ("error" in conversion ? t.invalidConversion
          : `${t.stockEquivalent} ${formatQuantity(conversion.quantity, stockUnit, locale === "ru" ? "ru-RU" : "uz-Latn-UZ")} ${t[stockUnit]}`)}
      </p>
    </div>
  );
}
