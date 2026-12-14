import { canViewLedger } from "@/lib/finance";
import { countUrgentPayments } from "@/lib/future-payment-data";
import { pendingRequest, warehouseRequests } from "@/lib/request-data";
import { getSession } from "@/lib/session";
import { countPendingReceipts } from "@/lib/supply-data";
import { employmentToday } from "@/lib/workers";

export async function GET(request: Request) {
  const actor = await getSession();
  const kind = new URL(request.url).searchParams.get("kind");
  if (!actor) return new Response(null, { status: 404 });
  if (kind === "requests" && actor.role === "director") {
    return Response.json({ count: await warehouseRequests().countDocuments(pendingRequest) }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (kind === "receipts" && actor.role === "warehouseman") {
    return Response.json({ count: await countPendingReceipts(actor._id) }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (kind === "payments" && canViewLedger(actor.role)) {
    return Response.json({ count: await countUrgentPayments(employmentToday(), actor.role === "treasurer") }, { headers: { "Cache-Control": "private, no-store" } });
  }
  return new Response(null, { status: 404 });
}
