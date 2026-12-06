"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Dropdown } from "@/app/ui/dropdown";
import { messages, type Locale } from "@/lib/messages";
import { quantityField, units, type Unit } from "@/lib/quantity";
import type { WarehouseRequest } from "@/lib/warehouse-requests";
import { decideRequest, deleteRequest, saveRequest } from "./actions";

function Fields({ id, page, revision }: { id: string; page: number; revision?: number }) {
  return <>
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="page" value={page} />
    {revision !== undefined && <input type="hidden" name="revision" value={revision} />}
  </>;
}

export function RequestForm({ id, page, locale, closeUrl, request }: {
  id: string; page: number; locale: Locale; closeUrl: string;
  request?: Pick<WarehouseRequest, "product" | "unit" | "quantity" | "note" | "revision">;
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(saveRequest, {});
  const [unit, setUnit] = useState<Unit>(request?.unit ?? "pieces");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }
  return (
    <form action={action} onSubmit={submit} className="account-panel worker-form" aria-busy={pending}>
      <Fields id={id} page={page} revision={request?.revision} />
      <div className="setting-row">
        <label htmlFor="request-product">{t.productName}</label>
        <input id="request-product" name="product" defaultValue={request?.product} maxLength={120} required />
      </div>
      <div className="setting-row">
        <label htmlFor="request-unit">{t.unit}</label>
        <Dropdown id="request-unit" name="unit" value={unit} onChange={(value) => setUnit(value as Unit)}
          options={units.map((value) => ({ value, label: t[value] }))} />
      </div>
      <div className="setting-row">
        <label htmlFor="request-quantity">{t.quantity}</label>
        <input id="request-quantity" name="quantity" type="number" defaultValue={request && quantityField(request.quantity, request.unit)}
          min={unit === "pieces" ? 1 : .001} step={unit === "pieces" ? 1 : .001} max={1000000} required />
      </div>
      <div className="setting-row">
        <label htmlFor="request-note">{t.requestNote}</label>
        <textarea id="request-note" name="note" defaultValue={request?.note} rows={3} maxLength={500} />
      </div>
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <Link className="button-link button-secondary" href={closeUrl} replace scroll={false}>{t.cancel}</Link>
        <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.save}</button>
      </div>
    </form>
  );
}

export function RequestDelete({ id, page, locale, revision }: {
  id: string; page: number; locale: Locale; revision: number;
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(deleteRequest, {});
  return (
    <form action={action} className="account-panel worker-access" aria-busy={pending}>
      <Fields id={id} page={page} revision={revision} />
      <p className="worker-confirm">{t.confirmRequestDelete}</p>
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
      <div className="account-actions">
        <button type="submit" className="button-secondary button-danger" disabled={pending}>{t.deleteRequest}</button>
      </div>
    </form>
  );
}

export function RequestDecision({ id, revision, page, pending, locale }: {
  id: string; revision: number; page: number; pending: boolean; locale: Locale;
}) {
  const t = messages[locale];
  const [state, action, submitting] = useActionState(decideRequest, {});
  return <form action={action} className="account-actions" aria-busy={submitting}>
    <Fields id={id} revision={revision} page={page} />
    {state.error && <p className="form-error" role="alert">{t[state.error]}</p>}
    <button className="button-secondary button-danger" name="status" value="cancelled" disabled={submitting}>{t.cancelRequest}</button>
    {pending && <button className="button-primary" name="status" value="approved" disabled={submitting}>{t.approveRequest}</button>}
  </form>;
}
