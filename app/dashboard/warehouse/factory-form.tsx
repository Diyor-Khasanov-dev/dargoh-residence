"use client";

import Link from "next/link";
import { useActionState } from "react";
import { messages, type Locale } from "@/lib/messages";
import { saveFactory } from "./factory-actions";

export function FactoryForm({ operation, id, revision, name, locale, closeUrl }: {
  operation: "create" | "edit" | "delete"; id: string; revision?: number; name?: string; locale: Locale; closeUrl: string;
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(saveFactory.bind(null, operation), {});
  return <form action={action} className="account-panel worker-form" aria-busy={pending}>
    <input type="hidden" name="id" value={id} />
    {revision !== undefined && <input type="hidden" name="revision" value={revision} />}
    {operation === "delete" ? <p className="worker-confirm">{t.factoryEmpty}</p>
      : <div className="setting-row">
        <label htmlFor="factory-name">{t.factoryName}</label>
        <input id="factory-name" name="name" defaultValue={name} maxLength={120} required />
      </div>}
    {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}</p>}
    <div className="account-actions">
      <Link href={closeUrl} replace scroll={false} className="button-link button-secondary">{t.cancel}</Link>
      <button className={operation === "delete" ? "button-secondary button-danger" : "button-primary"} disabled={pending}>
        {pending ? t.saving : operation === "delete" ? t.deleteFactory : t.save}
      </button>
    </div>
  </form>;
}
