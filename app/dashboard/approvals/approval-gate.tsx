"use client";

import { useActionState, useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { approvalReasonLimit, type ApprovalStatus, type ApprovalTarget } from "@/lib/approvals";
import { messages, type Locale } from "@/lib/messages";
import { requestApproval } from "./actions";

export function ApprovalGate({ status, target, locale, children }: {
  status?: ApprovalStatus; target: ApprovalTarget; locale: Locale; children: React.ReactNode;
}) {
  const t = messages[locale];
  const router = useRouter();
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [state, action, pending] = useActionState((_: Awaited<ReturnType<typeof requestApproval>>, form: FormData) =>
    requestApproval(target, form.get("reason")), {});
  const waiting = status === "pending" || (!status && state.submitted === true);
  const query = new URLSearchParams({
    scope: target.scope, id: target.id, operation: target.operation, revision: String(target.revision),
    ...(target.productId ? { productId: target.productId } : {}),
  }).toString();

  useEffect(() => {
    if (!waiting) return;
    const controller = new AbortController();
    let checking = false;

    async function check() {
      if (document.hidden || checking || controller.signal.aborted) return;
      checking = true;
      try {
        const response = await fetch(`/api/approval-status?${query}`, { signal: controller.signal });
        if (!response.ok) return;
        const { status: current } = await response.json();
        if (current && current !== "pending" && !controller.signal.aborted) router.refresh();
      } catch {
        // A failed check can be retried by the next poll or the manual refresh.
      } finally {
        checking = false;
      }
    }

    void check();
    const timer = window.setInterval(check, 4_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [query, router, waiting]);

  if (status === "approved") return children;
  const operation = target.operation === "edit" ? t.edit : t.approvalDelete;

  return (
    <form action={action} className="approval-gate" aria-label={operation}>
      <strong>{operation}</strong>
      <p aria-live="polite">{status === "rejected" ? t.approvalRejected : status === "used" ? t.approvalUsed : waiting ? t.approvalPending : t.approvalRequired}</p>
      {state.error && <p className="form-error" role="alert">{t[state.error]}</p>}
      {waiting
        ? <button type="button" className="button-secondary" onClick={() => router.refresh()}>{t.refreshApproval}</button>
        : !status && <>
          <label htmlFor={reasonId}>{t.approvalReason}</label>
          <textarea id={reasonId} name="reason" required rows={3} maxLength={approvalReasonLimit} value={reason}
            onChange={event => setReason(event.target.value)} placeholder={target.operation === "edit" ? t.approvalEditReasonHint : t.approvalDeleteReasonHint} />
          <button type="submit" className="button-primary" disabled={pending || !reason.trim()}>{t.requestApproval}</button>
        </>}
    </form>
  );
}
