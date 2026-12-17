import { FileCheck2 } from "lucide-react";
import Link from "next/link";
import { supplierPermissionsPath } from "@/lib/approvals";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { supplyExpenses, visibleSupply } from "@/lib/supply-data";
import { financeUrl, bankPath } from "@/lib/finance";
import { debtUrl } from "@/lib/debts";
import { bankFuturePaymentsPath, paymentUrl } from "@/lib/future-payments";
import { requestsUrl } from "@/lib/warehouse-requests";
import { productUrl, warehousePath } from "@/lib/warehouse";
import { supplyUrl } from "@/lib/supply";
import { requirePermissionRecipient, listGrantedPermissions, permissionStillAvailable } from "@/lib/permission-inbox";
import { payrollPath } from "@/lib/payroll";
import { tablePage, tableUrl } from "@/lib/table-query";
import { MarkPermissionRead } from "./mark-read";

const pageSize = 25;

export async function generateMetadata() {
  return { title: messages[await getLocale()].supplierPermissions };
}

export default async function SupplierPermissionsPage({ searchParams }: PageProps<"/dashboard/ruxsatnomalar">) {
  const actor = await requirePermissionRecipient();
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const page = tablePage(params.page);
  const t = messages[locale];
  const date = new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "uz-Latn-UZ", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tashkent",
  });
  const { entries } = await listGrantedPermissions(actor._id, (page - 1) * pageSize, pageSize + 1);
  const visible = entries.slice(0, pageSize);
  const [availability, supplies] = await Promise.all([Promise.all(visible.map(entry => permissionStillAvailable(entry, actor))), supplyExpenses().find(
    { ...visibleSupply(actor), supplierId: actor._id, _id: { $in: visible.filter(entry => entry.scope === "supply").map(entry => entry.id) } },
    { projection: { revision: 1 } },
  ).toArray()]);
  const revisions = new Map(supplies.map(record => [record._id, record.revision]));

  return <section aria-labelledby="supplier-permissions-heading">
    <header className="dashboard-heading">
      <div>
        <h1 id="supplier-permissions-heading">{t.supplierPermissions}</h1>
        <p className="intro">{t.supplierPermissionsIntro}</p>
      </div>
    </header>
    {visible.length ? <ul className="approval-list supplier-permissions-list">
      {visible.map((entry, index) => {
        const revision = revisions.get(entry.id);
        const available = availability[index];
        const status = entry.status === "used" ? t.approvalUsed : available ? t.approvalApproved : t.permissionStale;
        const target = entry.scope === "finance" ? financeUrl(undefined, entry.id, actor.role === "treasurer" ? bankPath : undefined)
          : entry.scope === "debt" ? debtUrl(undefined, `${entry.operation}-${entry.id}`)
          : entry.scope === "futurePayment" ? (actor.role === "treasurer"
            ? tableUrl(bankFuturePaymentsPath, { payment: `${entry.operation}-${entry.id}` })
            : paymentUrl(undefined, `${entry.operation}-${entry.id}`))
          : entry.scope === "request" ? requestsUrl(1, entry.id)
          : entry.scope === "payrollWorker" ? tableUrl(payrollPath, { worker: entry.id, roster: entry.operation })
          : entry.scope === "factory" ? tableUrl(warehousePath, { factory: entry.id, operation: `factory-${entry.operation}` })
          : entry.scope === "product" ? productUrl(entry.id, entry.operation === "delete" ? "remove" : "product")
          : entry.scope === "movement" && entry.productId ? productUrl(entry.productId, entry.operation === "delete" ? `delete-${entry.id}` : entry.id)
          : revision !== undefined ? supplyUrl(1, available ? `manage-${entry.id}` : entry.id) : null;
        return <li key={entry._id} className="finance-card approval-card">
          <div>
            <h2>{entry.title}</h2>
            <p className="field-help">{entry.operation === "edit" ? t.edit : t.approvalDelete}
              {entry.decidedAt && <> · <time dateTime={entry.decidedAt.toISOString()} aria-label={t.permissionGrantedAt}>{date.format(entry.decidedAt)}</time></>}
            </p>
            {entry.reason && <div className="approval-reason"><strong>{t.approvalReason}</strong><p>{entry.reason}</p></div>}
          </div>
          <div className="supplier-permission-actions">
            <MarkPermissionRead id={entry._id} read={Boolean(entry.supplierReadAt)} locale={locale} />
            <span className="worker-status" data-status={available ? "active" : "scheduled"}>{status}</span>
            {target && (entry.scope === "supply" || available) && <Link className={`button-link ${available ? "button-primary" : "button-secondary"}`}
              href={target} prefetch={false}>{entry.scope === "supply" ? t.openPermissionSupply : t.openPermissionRecord}</Link>}
          </div>
        </li>;
      })}
    </ul> : <div className="workers-empty"><span className="workers-empty-icon"><FileCheck2 aria-hidden="true" /></span><p>{t.supplierPermissionsEmpty}</p></div>}
    {(page > 1 || entries.length > pageSize) && <nav className="records-pagination" aria-label={t.page}>
      {page > 1 && <Link href={tableUrl(supplierPermissionsPath, { page: page - 1 })} className="button-link button-secondary">{t.previous}</Link>}
      <span>{t.page} {page}</span>
      {entries.length > pageSize && <Link href={tableUrl(supplierPermissionsPath, { page: page + 1 })} className="button-link button-secondary">{t.next}</Link>}
    </nav>}
  </section>;
}
