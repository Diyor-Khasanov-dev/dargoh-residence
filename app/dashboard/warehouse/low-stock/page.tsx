import { StockAlerts } from "../stock-alerts";

export default function LowStockPage({ searchParams }: PageProps<"/dashboard/warehouse/low-stock">) {
  return <StockAlerts status="lowStock" searchParams={searchParams} />;
}
