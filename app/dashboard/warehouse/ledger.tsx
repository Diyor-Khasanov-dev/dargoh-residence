import Link from "next/link";
import { ExcelLink, TableChoices } from "@/app/ui/table-controls";
import { messages, type Locale } from "@/lib/messages";
import { formatQuantity } from "@/lib/quantity";
import { tablePage, tableUrl } from "@/lib/table-query";
import { movementKinds, movementQuery, productUrl, warehousePath } from "@/lib/warehouse";
import { TransportDetails } from "./transport";
import { warehouseLedger } from "@/lib/warehouse-data";

export async function WarehouseLedger({ locale, params, factory, factoryNames }: {
  locale: Locale;
  params: { order?: unknown; kind?: unknown; page?: unknown };
  factory?: string;
  factoryNames: Map<string, string>;
}) {
  const t = messages[locale];
  const page = tablePage(params.page);
  const size = 25;
  const { kind, order: requestedOrder } = movementQuery(params);
  const order = requestedOrder === "oldest" ? "oldest" : undefined;
  const context = { factory, kind, order } as const;
  const entries = await warehouseLedger(context, { skip: (page - 1) * size, limit: size + 1 }).toArray();
  const numberLocale = locale === "uz" ? "uz-Latn-UZ" : "ru-RU";
  const date = new Intl.DateTimeFormat(numberLocale, { dateStyle: "medium", timeZone: "Asia/Tashkent" });

  return <section aria-labelledby="warehouse-ledger-heading">
    <header className="dashboard-heading workers-heading">
      <h2 id="warehouse-ledger-heading" className="finance-section-title">{t.stockMovement}</h2>
      <ExcelLink href={tableUrl(`${warehousePath}/excel`, { ...context, ledger: "1" })} label={t.excelExport} />
    </header>
    <TableChoices label={t.sort} options={([undefined, "oldest"] as const).map(value => ({
      label: t[value ?? "newest"], href: tableUrl(warehousePath, { ...context, order: value }), active: value === order,
    }))} />
    <TableChoices label={t.movementKind} options={[undefined, ...movementKinds].map(value => ({
      label: value ? t[value] : t.allMovements, href: tableUrl(warehousePath, { ...context, kind: value }), active: kind === value,
    }))} />
    {entries.length ? <div className="records-table-wrap" role="region" aria-label={t.stockMovement} tabIndex={0}>
      <table className="records-table" role="table">
        <thead role="rowgroup"><tr role="row">
          {["№", t.productName, t.date, t.receipt, t.issue, t.balance, t.factoryName, t.movementTransport].map(label =>
            <th key={label} role="columnheader" scope="col">{label}</th>)}
        </tr></thead>
        <tbody role="rowgroup">{entries.slice(0, size).map((row, index) => {
          const { _id, movement, unit = "pieces" } = row;
          const quantity = (value: number) => `${formatQuantity(value, unit, numberLocale)} ${t[unit]}`;
          return <tr key={`${_id}-${movement.id}`} role="row">
            <td role="cell" className="ledger-number"><span className="record-mobile-label" aria-hidden="true">№</span>{(page - 1) * size + index + 1}</td>
            <th role="rowheader" scope="row"><Link className="worker-name-link" href={productUrl(_id)}>{row.name}</Link>
              {movement.opening && <small className="field-help">{t.openingStock}</small>}</th>
            <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.date}</span>{date.format(movement.createdAt)}</td>
            {movementKinds.map(value => <td key={value} role="cell" className="ledger-amount" data-empty={movement.kind !== value}>
              {movement.kind === value && <><span className="record-mobile-label" aria-hidden="true">{t[value]}</span>{quantity(movement.quantity)}</>}
            </td>)}
            <td role="cell" className="ledger-amount"><span className="record-mobile-label" aria-hidden="true">{t.balance}</span>{quantity(row.balance)}</td>
            <td role="cell"><span className="record-mobile-label" aria-hidden="true">{t.factoryName}</span>{row.factoryId ? factoryNames.get(row.factoryId) : t.unassignedStock}</td>
            <td role="cell" className="transport-cell"><span className="record-mobile-label" aria-hidden="true">{t.movementTransport}</span>
              <TransportDetails locale={locale} transport={movement.transport} />
            </td>
          </tr>;
        })}</tbody>
      </table>
    </div> : <div className="workers-empty"><p>{t.noMovements}</p></div>}
    {(page > 1 || entries.length > size) && <nav className="records-pagination" aria-label={t.page}>
      {page > 1 && <Link className="button-link button-secondary" href={tableUrl(warehousePath, { ...context, page: page - 1 })}>{t.previous}</Link>}
      <span>{t.page} {page}</span>
      {entries.length > size && <Link className="button-link button-secondary" href={tableUrl(warehousePath, { ...context, page: page + 1 })}>{t.next}</Link>}
    </nav>}
  </section>;
}
