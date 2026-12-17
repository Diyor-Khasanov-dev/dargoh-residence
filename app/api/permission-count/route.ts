import { getSession } from "@/lib/session";
import { countGrantedPermissions } from "@/lib/permission-inbox";

export async function GET() {
  const actor = await getSession();
  if (!actor || actor.role === "director") return new Response(null, { status: 404 });
  const count = await countGrantedPermissions(actor._id);
  return Response.json({ count }, { headers: { "Cache-Control": "private, no-store" } });
}
