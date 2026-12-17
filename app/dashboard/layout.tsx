import { redirect } from "next/navigation";
import { getLocale } from "@/lib/locale";
import { countGrantedPermissions } from "@/lib/permission-inbox";
import { getSession } from "@/lib/session";
import { LanguageSwitch } from "../language-switch";
import { DashboardShell } from "./nav";

export default async function DashboardLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  if (!session) redirect("/");

  const initialPermissions = session.role === "director" ? 0 : await countGrantedPermissions(session._id);

  return (
    <DashboardShell initialPermissions={initialPermissions} locale={locale} role={session.role} fullName={session.role === "director" ? undefined : session.fullName} languageSwitch={<LanguageSwitch locale={locale} short />}>
      {children}
    </DashboardShell>
  );
}
