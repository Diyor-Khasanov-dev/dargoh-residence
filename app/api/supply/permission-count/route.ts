import { getSession } from "@/lib/session";
import { countUnreadPermissions } from "@/lib/permission-inbox";

export async function GET() {
  const actor = await getSession();
  if (!actor || actor.role === "director" || actor.role === "treasurer") return new Response(null, { status: 404 });
  const count = await countUnreadPermissions(actor._id);
  return Response.json({ count }, { headers: { "Cache-Control": "private, no-store" } });
}
