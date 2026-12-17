"use client";

import { supplierPermissionReadEvent } from "@/lib/approvals";
import { messages, type Locale } from "@/lib/messages";
import { useState } from "react";
import { markPermissionRead } from "./actions";

export function MarkPermissionRead({ id, read, locale }: { id: string; read: boolean; locale: Locale }) {
  const [done, setDone] = useState(read);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const t = messages[locale];
  return <div>
    {done ? <span className="field-help">{t.permissionRead}</span> : <button type="button" className="button-secondary" disabled={pending}
      onClick={async () => {
        setPending(true);
        setFailed(false);
        try {
          await markPermissionRead(id);
          setDone(true);
          window.dispatchEvent(new Event(supplierPermissionReadEvent));
        } catch { setFailed(true); }
        finally { setPending(false); }
      }}>{pending ? t.saving : t.permissionMarkRead}</button>}
    {failed && <p role="alert" className="form-error">{t.saveError}</p>}
  </div>;
}
