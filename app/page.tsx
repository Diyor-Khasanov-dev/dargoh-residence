import { redirect } from "next/navigation";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { getSession } from "@/lib/session";
import { LanguageSwitch } from "./language-switch";
import { LoginForm } from "./login-form";

export default async function Home() {
  if (await getSession()) redirect("/dashboard");
  const locale = await getLocale();
  const t = messages[locale];

  return (
    <main className="login">
      <div className="brand-panel">

      </div>
      <section className="signin-panel" aria-labelledby="signin-heading">
        <div className="signin-content">
          <header>
            <div className="signin-toolbar">
              <p className="portal-label">{t.portal}</p>
              <LanguageSwitch locale={locale} />
            </div>
            <h1 id="signin-heading">{t.signIn}</h1>
            <p className="intro">{t.welcome}</p>
          </header>
          <LoginForm locale={locale} />
        </div>
      </section>
    </main>
  );
}
