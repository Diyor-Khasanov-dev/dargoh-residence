import { getSession } from "@/lib/session";
import { countStockAlerts } from "@/lib/warehouse-data";

export async function GET(request: Request) {
  const actor = await getSession();
  if (actor?.role !== "warehouseman") return new Response(null, { status: 404 });
  const status = new URL(request.url).searchParams.get("status");
  if (status !== "lowStock" && status !== "outOfStock") return new Response(null, { status: 400 });
  return Response.json({ count: await countStockAlerts(status) }, { headers: { "Cache-Control": "private, no-store" } });
}
