import { canViewFinance } from "@/lib/finance";
import { findPayments } from "@/lib/future-payment-data";
import { parsePaymentQuery } from "@/lib/future-payments";
import { getSession } from "@/lib/session";
import { employmentToday } from "@/lib/workers";

export async function GET(request: Request) {
  const actor = await getSession();
  if (!actor || !canViewFinance(actor.role)) return new Response(null, { status: 404 });
  const query = parsePaymentQuery(Object.fromEntries(new URL(request.url).searchParams));
  const rows = query.q ? await findPayments(query, employmentToday())
    .project({ purpose: 1, payee: 1 }).limit(6).toArray() : [];
  return Response.json(rows, { headers: { "Cache-Control": "private, no-store" } });
}
