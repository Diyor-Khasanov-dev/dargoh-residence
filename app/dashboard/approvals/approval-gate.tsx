"use client";

import { useActionState, useId, useState } from "react";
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
  if (status === "approved") return children;
  const operation = target.operation === "edit" ? t.edit : t.approvalDelete;
  const waiting = status === "pending" || state.submitted;

  return (
    <form action={action} className="approval-gate" aria-label={operation}>
      <strong>{operation}</strong>
      <p>{status === "rejected" ? t.approvalRejected : status === "used" ? t.approvalUsed : waiting ? t.approvalPending : t.approvalRequired}</p>
      {state.error && <p className="form-error" role="alert">{t[state.error]}</p>}
      {waiting && status !== "rejected" && status !== "used"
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
