import { AccountantOverview, SupplierOverview } from "./role-overviews";
import { WarehouseOverview } from "./warehouse/overview";
import { financePath, gaznaPath } from "@/lib/finance";
import { redirect } from "next/navigation";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { getSession } from "@/lib/session";

export async function generateMetadata() {
  return { title: messages[await getLocale()].dashboard };
}

export default async function Dashboard() {
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  if (!session) redirect("/");
  if (session.role === "treasurer") redirect(gaznaPath);
  if (session.role === "director") redirect(financePath);
  if (session.role === "warehouseman") return <WarehouseOverview locale={locale} />;
  if (session.role === "supplier") return <SupplierOverview locale={locale} actor={{ _id: session._id, role: session.role, fullName: session.fullName }} />;
  return <AccountantOverview locale={locale} name={session.fullName ?? messages[locale].accountant} />;
}
