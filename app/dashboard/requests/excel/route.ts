import { notFound, redirect } from "next/navigation";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { unitScale } from "@/lib/quantity";
import { findRequests } from "@/lib/request-data";
import { getSession } from "@/lib/session";
import { tableWorkbook, workbookRows } from "@/lib/table-export";
import { tableOrder } from "@/lib/table-query";
import { requestOrders, requestStatusLabels } from "@/lib/warehouse-requests";

export async function GET(request: Request) {
  const actor = await getSession();
  if (!actor) redirect("/");
  if (actor.role === "treasurer") notFound();
  const t = messages[await getLocale()];
  const order = tableOrder(requestOrders, new URL(request.url).searchParams.get("order"));
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tashkent" });
  return tableWorkbook(request, "dargoh-requests", t.requests, [
    { header: t.productName, width: 32 }, { header: t.quantity, width: 16 }, { header: t.unit, width: 18 },
    { header: t.status, width: 24 }, { header: t.date, width: 16 },
  ], workbookRows(findRequests(actor.role, order), (entry) => [
    entry.product, entry.quantity / unitScale(entry.unit), t[entry.unit], t[entry.supplyId ? "requestSubmitted" : requestStatusLabels[entry.status ?? "pending"]], date.format(entry.createdAt),
  ]));
}
