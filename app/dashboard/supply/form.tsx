"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Dropdown } from "@/app/ui/dropdown";
import { MoneyFields } from "@/app/ui/money-fields";
import { messages, type Locale } from "@/lib/messages";
import { parseQuantity, quantityField, units, type Unit } from "@/lib/quantity";
import { invoiceMaxBytes, invoiceTypes, supplyAmount, type supplyQuery, type SupplyExpense } from "@/lib/supply";
import { transportFields, transportFieldMaxLength } from "@/lib/warehouse";
import type { WarehouseRequest } from "@/lib/warehouse-requests";
import { ConversionField } from "../warehouse/stock-fields";
import { deleteSupply, saveSupply, saveSupplySeller, verifySupply } from "./actions";

type Entry = Omit<SupplyExpense, "createdAt" | "updatedAt" | "deletedAt" | "verifiedAt" | "supplierId" | "invoice"> & { hasInvoice?: boolean };

type SupplyQuery = ReturnType<typeof supplyQuery>;

function Fields({ id, revision, page, query }: { id: string; revision?: number; page: number; query: SupplyQuery }) {
  return <>
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="page" value={page} />
    {Object.entries(query).map(([name, value]) => value && <input key={name} type="hidden" name={name} value={value} />)}
    {revision !== undefined && <input type="hidden" name="revision" value={revision} />}
  </>;
}

export function SupplyForm({ id, entry, request, page, query, closeUrl, lockedRecipient, locale, today, recipients }: {
  id: string; entry?: Entry; request?: Pick<WarehouseRequest, "_id" | "product" | "quantity" | "unit">; page: number; query: SupplyQuery; closeUrl: string; lockedRecipient?: boolean; locale: Locale; today: string;
  recipients: { value: string; label: string }[];
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(saveSupply, {});
  const [entryId] = useState(id);
  const linked = Boolean(request || entry?.requestId);
  const material = entry ?? request;
  const [date, setDate] = useState(entry?.date ?? today);
  const [product, setProduct] = useState(material?.product ?? "");
  const [unit, setUnit] = useState<Unit>(material?.unit ?? "pieces");
  const [quantity, setQuantity] = useState(material ? quantityField(material.quantity, material.unit) : "");
  const [alternate, setAlternate] = useState<Unit | "none">(entry?.conversionUnit ?? "none");
  const [recipient, setRecipient] = useState(lockedRecipient || recipients.some(({ value }) => value === entry?.recipientId) ? entry?.recipientId ?? "" : "");
  const parsedQuantity = parseQuantity(quantity, unit);
  const [fileError, setFileError] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || fileError) return;
    const form = new FormData(event.currentTarget);
    startTransition(() => action(form));
  }

  return (
    <form action={action} onSubmit={submit} className="account-panel worker-form" aria-busy={pending}>
      {request && <input type="hidden" name="requestId" value={request._id} />}
      <Fields id={entryId} revision={entry?.revision} page={page} query={query} />
      <div className="setting-row"><label htmlFor="supply-date">{t.date}</label>
        <input id="supply-date" name="date" type="date" required value={date} onChange={(event) => setDate(event.target.value)} />
      </div>
      <div className="setting-row"><label htmlFor="supply-product">{t.purchaseProduct}</label>
        <input id="supply-product" name="product" readOnly={linked} required maxLength={120} value={product} onChange={(event) => setProduct(event.target.value)} />
      </div>
      <div className="setting-row"><label htmlFor="supply-unit">{t.unit}</label>
        {linked ? <><span id="supply-unit">{t[unit]}</span><input type="hidden" name="unit" value={unit} /></> : <Dropdown id="supply-unit" name="unit" value={unit} onChange={(value) => { setUnit(value as Unit); if (value === alternate) setAlternate("none"); }}
          options={units.map((value) => ({ value, label: t[value] }))} />}
      </div>
      <div className="setting-row"><label htmlFor="supply-quantity">{t.quantity}</label>
        <input id="supply-quantity" name="quantity" readOnly={linked} inputMode="decimal" required maxLength={11} value={quantity}
          onChange={(event) => setQuantity(event.target.value)} />
      </div>
      <div className="setting-row"><label htmlFor="supply-alternate-unit">{t.alternateUnit}</label>
        <Dropdown id="supply-alternate-unit" value={alternate} onChange={value => setAlternate(value as Unit | "none")}
          options={[{ value: "none", label: "—" }, ...units.filter(value => value !== unit).map(value => ({ value, label: t[value] }))]} />
      </div>
      {alternate !== "none" && <div className="setting-row">
        <span className="worker-label">{t.convertToStock}</span>
        <ConversionField key={`${unit}-${alternate}`} locale={locale} unit={unit} stockUnit={alternate} quantity={parsedQuantity}
          initial={entry?.unit === unit && entry.conversionUnit === alternate ? entry.factor : undefined}
          onQuantityChange={linked ? undefined : setQuantity} />
      </div>}
      {transportFields.map(key => <div key={key} className="setting-row"><label htmlFor={`supply-${key}`}>{t[key]}</label>
        <input id={`supply-${key}`} name={key} required={key === "registrationNumber"} maxLength={transportFieldMaxLength[key]} defaultValue={entry?.transport?.[key]} />
      </div>)}
      <MoneyFields id="supply-total" label={t.supplyTotal} locale={locale}
        initial={entry ? { amount: supplyAmount(entry).toString(), usdRate: entry.usdRate } : undefined} />
      <div className="setting-row"><label htmlFor="supply-note">{t.requestNote}</label>
        <textarea id="supply-note" name="note" maxLength={500} defaultValue={entry?.note} />
      </div>
      <div className="setting-row"><label htmlFor="supply-from">{t.supplyFrom}</label>
        <input id="supply-from" name="from" readOnly value={entry?.from ?? query.seller ?? ""} />
      </div>
      <div className="setting-row"><label htmlFor="supply-recipient">{t.supplyRecipient}</label>
        {lockedRecipient ? <>
          <span id="supply-recipient">{entry?.recipientName}</span>
          <input type="hidden" name="recipient" value={recipient} />
        </> : recipients.length ? <Dropdown id="supply-recipient" name="recipient" value={recipient} onChange={setRecipient}
          placeholder={t.supplyRecipient} options={recipients} required /> : <p className="field-help">{t.noWarehouseRecipients}</p>}
      </div>
      <div className="setting-row">
        <label htmlFor="supply-invoice">{entry?.hasInvoice ? t.replaceInvoice : t.supplyInvoice}</label>
        <div className="field">
          <input id="supply-invoice" className="invoice-input" name="invoice" type="file" accept={invoiceTypes.join(",")}
            aria-describedby="supply-invoice-hint"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              const invalid = Boolean(file && (file.size > invoiceMaxBytes || !file.size ||
                (file.type && !invoiceTypes.some((type) => type === file.type))));
              setFileError(invalid);
              if (invalid) event.currentTarget.value = "";
            }} />
          <p className="field-help" id="supply-invoice-hint">{t.invoiceFormat}</p>
          {fileError && <p className="form-error" role="alert">{t.invalidInvoice}</p>}
        </div>
      </div>
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
        <button type="submit" className="button-primary" disabled={pending || fileError || !recipient}>{pending ? t.saving : t.save}</button>
      </div>
    </form>
  );
}

export function SupplyDelete({ id, revision, page, query, locale }: { id: string; revision: number; page: number; query: SupplyQuery; locale: Locale }) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(deleteSupply, {});
  return (
    <form action={action} className="account-panel worker-access" aria-busy={pending}>
      <Fields id={id} revision={revision} page={page} query={query} />
      <p className="worker-confirm">{t.confirmSupplyDelete}</p>
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <button type="submit" className="button-secondary button-danger" disabled={pending}>{t.supplyDelete}</button>
      </div>
    </form>
  );
}

export function SupplyVerify({ id, revision, page, query, locale, unit, quantity, stockUnit, conversionFactor }: {
  id: string; revision: number; page: number; query: SupplyQuery; locale: Locale; unit: Unit; quantity: number; stockUnit?: Unit; conversionFactor?: string;
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(verifySupply, {});
  return (
    <form action={action} className="supply-verify" aria-busy={pending}>
      <Fields id={id} revision={revision} page={page} query={query} />
      {stockUnit && unit !== stockUnit && <ConversionField locale={locale} unit={unit} stockUnit={stockUnit} quantity={quantity} initial={conversionFactor} />}
      <button type="submit" className="button-secondary" disabled={pending}>{pending ? t.saving : t.verifySupply}</button>
      {state.error && <p className="field-help" role="alert">{t[state.error]}</p>}
    </form>
  );
}

export function SupplySellerForm({ locale, request }: { locale: Locale; request?: string }) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(saveSupplySeller, {});
  return <form action={action} className="account-panel worker-form" aria-busy={pending}>
    {request && <input type="hidden" name="request" value={request} />}
    <div className="setting-row">
      <label htmlFor="supply-seller-name">{t.paymentSeller}</label>
      <input id="supply-seller-name" name="name" required maxLength={120} />
    </div>
    {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
    <button className="button-primary" type="submit" disabled={pending}>{pending ? t.saving : t.save}</button>
  </form>;
}
