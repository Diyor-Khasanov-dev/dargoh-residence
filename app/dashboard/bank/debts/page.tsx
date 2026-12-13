import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RouteDialog } from "@/app/ui/route-dialog";
import { CreditorPaymentForm } from "@/app/dashboard/debts/forms";
import { activeDebt, creditorCollation, debts } from "@/lib/debt-data";
import { bankDebtsPath, parseDebtQuery } from "@/lib/debts";
import { requireLedger } from "@/lib/finance-data";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { tablePage, tableUrl } from "@/lib/table-query";
import { employmentToday } from "@/lib/workers";

export default async function BankDebtsPage({ searchParams }: PageProps<"/dashboard/bank/debts">) {
  const actor = await requireLedger();
  if (actor.role !== "treasurer") notFound();
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const t = messages[locale];
  const page = tablePage(params.page);
  const size = 30;
  const selected = typeof params.creditor === "string" && params.creditor.length <= 120 ? params.creditor : undefined;
  const [names, creditor] = await Promise.all([
    debts().aggregate<{ _id: string }>([
      { $match: activeDebt }, { $group: { _id: "$creditor" } }, { $sort: { _id: 1 } },
      { $skip: (page - 1) * size }, { $limit: size + 1 },
    ], { collation: creditorCollation }).toArray(),
    selected ? debts().findOne({ ...activeDebt, creditor: selected }, { projection: { creditor: 1 }, collation: creditorCollation }) : null,
  ]);
  const closeUrl = tableUrl(bankDebtsPath, { page });
  return <section aria-labelledby="bank-creditors-title">
    <header className="dashboard-heading"><h1 id="bank-creditors-title" tabIndex={-1}>{t.debts}</h1></header>
    {names.length ? <div className="records-table-wrap">
      <table className="records-table">
        <thead><tr><th>{t.creditor}</th><th>{t.payCreditor}</th></tr></thead>
        <tbody>{names.slice(0, size).map(({ _id: name }) => <tr key={name}>
          <th scope="row">{name}</th>
          <td><Link className="button-link button-secondary" href={tableUrl(bankDebtsPath, { page, creditor: name })}>{t.payCreditor}</Link></td>
        </tr>)}</tbody>
      </table>
    </div> : <p className="workers-empty">{t.emptyDebts}</p>}
    {(page > 1 || names.length > size) && <nav className="records-pagination" aria-label={t.page}>
      {page > 1 && <Link href={tableUrl(bankDebtsPath, { page: page - 1 })}>{t.previous}</Link>}
      {names.length > size && <Link href={tableUrl(bankDebtsPath, { page: page + 1 })}>{t.next}</Link>}
    </nav>}
    {creditor && <RouteDialog title={t.payCreditor} closeLabel={t.close} closeUrl={closeUrl} queryParam="creditor" triggerId="bank-creditors-title" fallbackTriggerId="bank-creditors-title">
      <CreditorPaymentForm key={creditor.creditor} creditor={creditor.creditor} query={parseDebtQuery({})} locale={locale}
        closeUrl={closeUrl} paymentId={randomUUID()} today={employmentToday()} transferOnly />
    </RouteDialog>}
  </section>;
}
