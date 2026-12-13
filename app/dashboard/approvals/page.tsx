import Link from "next/link";
import { factoryUrl } from "@/lib/warehouse";
import { paymentUrl } from "@/lib/future-payments";
import { debtUrl } from "@/lib/debts";
import { requestsUrl } from "@/lib/warehouse-requests";
import { approvals } from "@/lib/approval-data";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { requireDirector } from "@/lib/worker-data";
import { decideApproval } from "./actions";

export default async function ApprovalsPage() {
  await requireDirector();
  const [locale, pending, recent] = await Promise.all([
    getLocale(),
    approvals().find({ status: "pending" }).sort({ requestedAt: 1 }).limit(100).toArray(),
    approvals().find({ status: { $ne: "pending" } }).sort({ decidedAt: -1 }).limit(30).toArray(),
  ]);
  const t = messages[locale];
  const date = new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "uz-Latn-UZ", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tashkent" });
  const status = { approved: t.approvalApproved, pending: t.approvalPending, rejected: t.approvalRejected, used: t.approvalUsed };

  const areas = { finance: t.finance, supply: t.supply, request: t.requests, debt: t.debts,
    futurePayment: t.futurePayments, product: t.warehouse, movement: t.warehouse, factory: t.factories, payrollWorker: t.payroll };

  return (
    <section aria-labelledby="approvals-heading">
      <header className="dashboard-heading">
        <h1 id="approvals-heading">{t.approvals}</h1>
        <p className="intro">{t.approvalsIntro}</p>
      </header>
      <div className="approval-list">
        {pending.length === 0 && <p className="workers-empty">{t.noApprovals}</p>}
        {[...pending, ...recent].map((request) => {
          const detail = request.scope === "futurePayment" ? paymentUrl(undefined, request.id)
            : request.scope === "debt" ? debtUrl(undefined, request.id)
              : request.scope === "request" ? requestsUrl(1, request.id)
                : request.scope === "factory" ? factoryUrl(request.id) : undefined;
          return (
            <article key={request._id} className="finance-card approval-card">
              <div>
                <h2>{detail && request.status === "pending"
                  ? <Link className="text-link" href={detail}>{request.title}</Link> : request.title}</h2>
                <p className="field-help">{areas[request.scope]} · {request.operation === "edit" ? t.edit : t.approvalDelete} · {request.actorName}</p>
                <p className="field-help">{date.format(request.requestedAt)}</p>
                {request.reason && <div className="approval-reason">
                  <strong>{t.approvalReason}</strong>
                  <p>{request.reason}</p>
                </div>}
                {request.details && <details className="approval-record" open={request.status === "pending"}>
                  <summary>{t.approvalRecord}</summary>
                  <dl>
                    <div><dt>{t.approvalRevision}</dt><dd>{request.revision}</dd></div>
                    {request.details.map(({ label, value }) =>
                      <div key={label}><dt>{t[label]}</dt><dd>{value}</dd></div>)}
                  </dl>
                </details>}
              </div>
              {request.status === "pending" ? (
                <form action={decideApproval} className="finance-toolbar">
                  <input type="hidden" name="id" value={request._id} />
                  <button type="submit" name="decision" value="rejected" className="button-secondary">{t.rejectApproval}</button>
                  <button type="submit" name="decision" value="approved" className="button-primary">{t.approveRequest}</button>
                </form>
              ) : <p className="field-help">{status[request.status]}</p>}
            </article>
          );
        })}
      </div>
    </section>
  );
}
