import { FileCheck2 } from "lucide-react";
import Link from "next/link";
import { supplierPermissionsPath } from "@/lib/approvals";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { requireSupplier, supplyExpenses, visibleSupply } from "@/lib/supply-data";
import { supplyUrl } from "@/lib/supply";
import { listGrantedSupplyPermissions } from "@/lib/supplier-permission-data";
import { tablePage, tableUrl } from "@/lib/table-query";
import { MarkPermissionsRead } from "./mark-read";

const pageSize = 25;

export async function generateMetadata() {
  return { title: messages[await getLocale()].supplierPermissions };
}

export default async function SupplierPermissionsPage({ searchParams }: PageProps<"/dashboard/ruxsatnomalar">) {
  const actor = await requireSupplier();
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const page = tablePage(params.page);
  const t = messages[locale];
  const date = new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "uz-Latn-UZ", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tashkent",
  });
  const { entries, through } = await listGrantedSupplyPermissions(actor._id, (page - 1) * pageSize, pageSize + 1);
  const visible = entries.slice(0, pageSize);
  const supplies = visible.length ? await supplyExpenses().find(
    { ...visibleSupply(actor), _id: { $in: visible.map(entry => entry.id) } },
    { projection: { revision: 1 } },
  ).toArray() : [];
  const revisions = new Map(supplies.map(record => [record._id, record.revision]));

  return <section aria-labelledby="supplier-permissions-heading">
    <MarkPermissionsRead through={through} />
    <header className="dashboard-heading">
      <div>
        <h1 id="supplier-permissions-heading">{t.supplierPermissions}</h1>
        <p className="intro">{t.supplierPermissionsIntro}</p>
      </div>
    </header>
    {visible.length ? <ul className="approval-list supplier-permissions-list">
      {visible.map(entry => {
        const revision = revisions.get(entry.id);
        const available = entry.status === "approved" && revision === entry.revision;
        const status = entry.status === "used" ? t.approvalUsed : available ? t.approvalApproved : t.permissionStale;
        return <li key={entry._id} className="finance-card approval-card">
          <div>
            <h2>{entry.title}</h2>
            <p className="field-help">{entry.operation === "edit" ? t.supplyEdit : t.supplyDelete}
              {entry.decidedAt && <> · <time dateTime={entry.decidedAt.toISOString()} aria-label={t.permissionGrantedAt}>{date.format(entry.decidedAt)}</time></>}
            </p>
            {entry.reason && <div className="approval-reason"><strong>{t.approvalReason}</strong><p>{entry.reason}</p></div>}
          </div>
          <div className="supplier-permission-actions">
            <span className="worker-status" data-status={available ? "active" : "scheduled"}>{status}</span>
            {revision !== undefined && <Link className={`button-link ${available ? "button-primary" : "button-secondary"}`}
              href={supplyUrl(1, available ? `manage-${entry.id}` : entry.id)}>{t.openPermissionSupply}</Link>}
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
