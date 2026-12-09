import { getSession } from "@/lib/session";
import { canViewSupplyMoney, invoiceTypes } from "@/lib/supply";
import { supplyExpenses, visibleSupply } from "@/lib/supply-data";
import { fetchInvoice } from "@/lib/supply-invoices";
import { isWarehouseId } from "@/lib/warehouse";

const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export async function GET(_request: Request, { params }: RouteContext<"/api/supply/[id]/invoice">) {
  const { id } = await params;
  const actor = await getSession();
  if (!actor || !canViewSupplyMoney(actor.role) || !isWarehouseId(id)) {
    return new Response(null, { status: 404, headers: privateHeaders });
  }

  const record = await supplyExpenses().findOne({ _id: id, ...visibleSupply(actor) }, { projection: { invoice: 1 } });
  const invoice = record?.invoice;
  if (!invoice || !invoiceTypes.includes(invoice.type)) {
    return new Response(null, { status: 404, headers: privateHeaders });
  }

  try {
    const image = await fetchInvoice(invoice.key);
    if (!image) return new Response(null, { status: 404, headers: privateHeaders });
    return new Response(image, {
      headers: { ...privateHeaders, "Content-Type": invoice.type, "Cross-Origin-Resource-Policy": "same-origin" },
    });
  } catch {
    return new Response(null, { status: 502, headers: privateHeaders });
  }
}
