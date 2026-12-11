import { redirect } from "next/navigation";
import { initialDirectorUsername } from "@/lib/director.mjs";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { getSession } from "@/lib/session";
import { AccountSettings } from "./account-settings";

export async function generateMetadata() {
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  return { title: session?.role === "director" ? messages[locale].settings : messages[locale].profile };
}

export default async function SettingsPage() {
  const [session, locale] = await Promise.all([getSession(), getLocale()]);
  if (!session) redirect("/");
  if (session.role === "treasurer") redirect("/dashboard/finance");

  return (
    <section aria-labelledby="settings-heading">
      <header className="dashboard-heading">
        <h1 id="settings-heading">{session.role === "director" ? messages[locale].settings : messages[locale].profile}</h1>
      </header>
      {session.role === "director"
        ? <AccountSettings fullName={session.fullName ?? ""} username={session.username ?? initialDirectorUsername}
          revision={session.revision ?? null} locale={locale} />
        : <div className="account-panel profile-name">{session.fullName ?? messages[locale][session.role]}</div>}
    </section>
  );
}
