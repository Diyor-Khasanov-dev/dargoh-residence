import { StockAlerts } from "../stock-alerts";

export default function OutOfStockPage({ searchParams }: PageProps<"/dashboard/warehouse/out-of-stock">) {
  return <StockAlerts status="outOfStock" searchParams={searchParams} />;
}
