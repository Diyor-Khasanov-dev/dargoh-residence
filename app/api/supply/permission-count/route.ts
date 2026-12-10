import { getSession } from "@/lib/session";
import { countUnreadSupplyPermissions } from "@/lib/supplier-permission-data";

export async function GET() {
  const actor = await getSession();
  if (actor?.role !== "supplier") return new Response(null, { status: 404 });
  const count = await countUnreadSupplyPermissions(actor._id);
  return Response.json({ count }, { headers: { "Cache-Control": "private, no-store" } });
}
