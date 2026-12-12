import Link from "next/link";
import { Bell } from "lucide-react";
import { pendingRequest, warehouseRequests } from "@/lib/request-data";
import { requestsUrl } from "@/lib/warehouse-requests";
import { activity } from "@/lib/activity";
import { creditorUrl, debtUrl } from "@/lib/debts";
import { financeMoney, financePath } from "@/lib/finance";
import { getLocale } from "@/lib/locale";
import { messages } from "@/lib/messages";
import { productUrl, warehousePath } from "@/lib/warehouse";
import { requireFinance } from "@/lib/finance-data";
import { paymentReminders } from "@/lib/future-payment-data";
import { paymentDeadlineIn, paymentUrl } from "@/lib/future-payments";
import { employmentToday } from "@/lib/workers";
import { markActivityRead } from "./actions";

export async function generateMetadata() {
  return { title: messages[await getLocale()].notifications };
}

export default async function Notifications({ searchParams }: PageProps<"/dashboard/notifications">) {
  const actor = await requireFinance();
  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const t = messages[locale];
  const page = typeof params.page === "string" && /^\d{1,5}$/.test(params.page) ? Math.max(1, Number(params.page)) : 1;
  const size = 30;
  const through = new Date();
  const today = employmentToday();
  const [events, reminders, requests] = await Promise.all([
    actor.role === "director" ? activity().find({ createdAt: { $lte: through } }).sort({ _id: -1 })
      .skip((page - 1) * size).limit(size + 1).toArray() : [],
    paymentReminders(today),
    actor.role === "director" ? warehouseRequests().find(pendingRequest, { projection: { product: 1 } }).sort({ createdAt: -1 }).limit(30).toArray() : [],
  ]);
  const numericLocale = locale === "uz" ? "uz-Latn-UZ" : "ru-RU";
  const deadline = new Intl.DateTimeFormat(numericLocale, { dateStyle: "medium", timeZone: "UTC" });
  const money = financeMoney(numericLocale);
  const date = new Intl.DateTimeFormat(locale === "uz" ? "uz-Latn-UZ" : "ru-RU", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tashkent",
  });

  return (
    <section aria-labelledby="notifications-heading">
      <header className="dashboard-heading workers-heading">
        <h1 id="notifications-heading">{t.notifications}</h1>
        {events.length > 0 && <form action={markActivityRead}>
          <input type="hidden" name="through" value={through.toISOString()} />
          <button className="button-secondary" type="submit">{t.markAllRead}</button>
        </form>}
      </header>
      {requests.length > 0 && <section className="payment-reminders" aria-labelledby="request-review-heading">
        <h2 id="request-review-heading" className="finance-section-title">{t.reviewRequests}</h2>
        <ul className="activity-list">{requests.map(item => <li key={item._id}>
          <Link className="text-link" href={requestsUrl(1, item._id)}>{item.product}</Link>
          <span className="worker-status" data-status="scheduled">{t.requestPending}</span>
        </li>)}</ul>
        {requests.length === 30 && <Link href={requestsUrl()} className="text-link">{t.requests}</Link>}
      </section>}
      {reminders.length > 0 && <section aria-labelledby="payment-reminders-heading" className="payment-reminders">
        <h2 id="payment-reminders-heading" className="finance-section-title">{t.paymentReminders}</h2>
        <ul className="activity-list">{reminders.map((item) => {
          const template = item.dueDate === paymentDeadlineIn(today, 3) ? t.paymentReminderThree : t.paymentReminderSoon;
          const values = { amount: money(BigInt(item.amount.toString())), purpose: item.purpose, date: deadline.format(new Date(item.dueDate)) };
          return <li key={item._id}>
            <p>{template.replace(/\{(amount|purpose|date)\}/g, (_, key: keyof typeof values) => values[key])}</p>
            <Link className="text-link" href={paymentUrl(undefined, item._id)}>{t.futurePayments}</Link>
          </li>;
        })}</ul>
        {reminders.length === 30 && <Link className="text-link" href={paymentUrl({ page: 1, status: "paymentPlanned",
          q: "", purpose: "", seller: "", category: "", method: undefined, order: undefined, min: "", max: "", from: today, to: paymentDeadlineIn(today, 3) })}>{t.futurePayments}</Link>}
      </section>}
      {events.length ? <ul className="activity-list">
        {events.slice(0, size).map((event) => <li key={event._id.toHexString()}>
          <div>
            <p className="activity-event-title">{t[event.change]}{event.count !== undefined ? ` · ${event.count}` : ""}
              {!event.readAt && <span className="worker-status" data-status="scheduled">{t.activityUnread}</span>}
            </p>
            {event.title && <strong>{event.title}</strong>}
            <p className="field-help">{t[event.area]} · {event.actorName ?? t[event.actorRole]}</p>
          </div>
          <div className="activity-event-meta">
            <time dateTime={event.createdAt.toISOString()} className="field-help">{date.format(event.createdAt)}</time>
            <Link className="text-link" href={event.area === "finance" ? financePath : event.area === "debts" ? event.creditor ? creditorUrl(event.creditor) : debtUrl(undefined, event.debtId) : event.productId ? productUrl(event.productId, event.change === "activityMinimumRequired" ? "minimum" : undefined) : warehousePath}>
              {event.change === "activityMinimumRequired" ? t.setMinimum : t[event.area]}
            </Link>
          </div>
        </li>)}
      </ul> : reminders.length === 0 && <div className="workers-empty"><Bell aria-hidden="true" /><p>{t.noActivity}</p></div>}
      {(actor.role === "director" && (page > 1 || events.length > size)) && <nav className="records-pagination" aria-label={t.page}>
        {page > 1 && <Link href={`?page=${page - 1}`} className="button-link button-secondary">{t.previous}</Link>}
        <span>{t.page} {page}</span>
        {events.length > size && <Link href={`?page=${page + 1}`} className="button-link button-secondary">{t.next}</Link>}
      </nav>}
    </section>
  );
}
