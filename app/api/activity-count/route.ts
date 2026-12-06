import { activity } from "@/lib/activity";
import { canViewFinance } from "@/lib/finance";
import { countPaymentReminders } from "@/lib/future-payment-data";
import { pendingRequest, warehouseRequests } from "@/lib/request-data";
import { getSession } from "@/lib/session";
import { employmentToday } from "@/lib/workers";

export async function GET() {
  const user = await getSession();
  if (!user || !canViewFinance(user.role)) return new Response(null, { status: 404 });
  const [events, reminders, requests] = await Promise.all([
    user.role === "director" ? activity().countDocuments({ readAt: { $exists: false } }, { limit: 100 }) : 0,
    countPaymentReminders(employmentToday()),
    user.role === "director" ? warehouseRequests().countDocuments(pendingRequest, { limit: 100 }) : 0,
  ]);
  return Response.json({ count: events + reminders + requests }, { headers: { "Cache-Control": "private, no-store" } });
}
