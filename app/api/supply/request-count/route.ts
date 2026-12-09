import { approvedOpenRequest, warehouseRequests } from "@/lib/request-data";
import { getSession } from "@/lib/session";

export async function GET() {
  const actor = await getSession();
  if (actor?.role !== "supplier") return new Response(null, { status: 404 });
  const count = await warehouseRequests().countDocuments(approvedOpenRequest, { limit: 100 });
  return Response.json({ count }, { headers: { "Cache-Control": "private, no-store" } });
}
