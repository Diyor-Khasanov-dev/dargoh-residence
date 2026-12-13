import Link from "next/link";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { formatQuantity } from "@/lib/quantity";
import { tablePage, tableUrl } from "@/lib/table-query";
import { productUrl, stockAlertPaths, type StockAlert } from "@/lib/warehouse";
import { countStockAlerts, requireWarehouseman, stockAlertProducts } from "@/lib/warehouse-data";

export async function StockAlerts({ status, searchParams }: {
  status: StockAlert; searchParams: Promise<{ page?: unknown }>;
}) {
  await requireWarehouseman();
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const t = messages[locale];
  const page = tablePage(params.page);
  const size = 25;
  const [count, products] = await Promise.all([
    countStockAlerts(status),
    stockAlertProducts(status).skip((page - 1) * size).limit(size).toArray(),
  ]);
  const title = status === "lowStock" ? t.lowStockProducts : t.outOfStockProducts;
  const path = stockAlertPaths[status];
  return <section aria-labelledby="stock-alert-title">
    <header className="dashboard-heading"><h1 id="stock-alert-title">{title} · {count}</h1></header>
    {products.length ? <div className="records-table-wrap">
      <table className="records-table">
        <thead><tr><th>{t.productName}</th><th>{t.onHand}</th><th>{t.lowThreshold}</th></tr></thead>
        <tbody>{products.map(product => {
          const unit = product.unit ?? "pieces";
          const quantity = (value: number) => `${formatQuantity(value, unit, locale === "uz" ? "uz-Latn-UZ" : "ru-RU")} ${t[unit]}`;
          return <tr key={product._id}>
            <th scope="row"><Link className="text-link" href={productUrl(product._id)}>{product.name}</Link></th>
            <td><span className="record-mobile-label">{t.onHand}</span>{quantity(product.quantity)}</td>
            <td><span className="record-mobile-label">{t.lowThreshold}</span>{product.threshold === undefined ? "—" : quantity(product.threshold)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div> : <p className="workers-empty">{t[status === "lowStock" ? "lowExplanation" : "outExplanation"]}</p>}
    {(page > 1 || page * size < count) && <nav className="records-pagination" aria-label={t.page}>
      {page > 1 && <Link href={tableUrl(path, { page: page - 1 })}>{t.previous}</Link>}
      {page * size < count && <Link href={tableUrl(path, { page: page + 1 })}>{t.next}</Link>}
    </nav>}
  </section>;
}
