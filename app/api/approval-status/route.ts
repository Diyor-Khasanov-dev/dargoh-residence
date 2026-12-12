import { approvalStatus } from "@/lib/approval-data";
import { parseApprovalTarget } from "@/lib/approvals";
import { getSession } from "@/lib/session";

export async function GET(request: Request) {
  const actor = await getSession();
  if (!actor || actor.role === "director") return new Response(null, { status: 404 });

  const target = parseApprovalTarget(Object.fromEntries(new URL(request.url).searchParams));
  if (!target) return new Response(null, { status: 400 });

  const status = await approvalStatus(actor._id, target);
  return Response.json({ status: status ?? null }, { headers: { "Cache-Control": "private, no-store" } });
}
