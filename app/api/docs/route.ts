import { apiReference } from "@/lib/client-api/handlers";
import { debtOrders, debtStatuses } from "@/lib/debts";
import { currencies, entryKinds, financePeriods, financeSorts, paymentMethods } from "@/lib/finance";
import { futurePaymentOrders, paymentStatuses } from "@/lib/future-payments";
import { units } from "@/lib/quantity";
import { supplyOrders, supplyStatuses } from "@/lib/supply";
import { movementKinds, movementOrders, warehouseOrders } from "@/lib/warehouse";
import { requestOrders } from "@/lib/warehouse-requests";
import { workerOrders, workerRoles, workerStatuses } from "@/lib/workers";

const sections = [
  ["auth", "Authentication"], ["profile", "Profile"], ["finance", "Finance"], ["debts", "Debts"],
  ["future-payments", "Future payments"], ["warehouse", "Warehouse"], ["requests", "Warehouse requests"],
  ["supply", "Supply and invoices"], ["workers", "Workers"], ["approvals", "Approvals"], ["notifications", "Notifications"],
] as const;

const filters = [
  ["Finance", "kind", entryKinds], ["Finance", "method", paymentMethods], ["Finance", "sort", financeSorts],
  ["Finance summary", "period", financePeriods], ["Finance entry", "currency", currencies],
  ["Debts", "status", debtStatuses], ["Debts", "order", debtOrders],
  ["Future payments", "status", paymentStatuses], ["Future payments", "order", futurePaymentOrders],
  ["Warehouse", "view", ["products", "lowStock", "outOfStock", "minimumPending"]],
  ["Warehouse", "order", warehouseOrders], ["Movements", "kind", movementKinds], ["Movements", "order", movementOrders],
  ["Movements, requests, supplies", "unit", units], ["Requests", "order", requestOrders],
  ["Supply", "status", supplyStatuses], ["Supply", "order", supplyOrders],
  ["Workers", "role", workerRoles], ["Workers", "status", workerStatuses], ["Workers", "order", workerOrders],
] as const;

function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function GET() {
  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#faf9f6">
  <meta name="robots" content="noindex, nofollow">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'">
  <title>API reference</title>
  <link rel="stylesheet" href="/api-docs.css">
</head>
<body>
  <a class="skip" href="#reference">Skip to reference</a>
  <header class="hero"><div class="wrap">

    <h1>API reference</h1>
    <p>Connect a mobile app or web client to the operations platform.</p>
    <a class="button" href="/api/health">Check service health</a>
  </div></header>
  <main class="wrap" id="reference" tabindex="-1">
    <nav aria-label="On this page">
      <a href="#start">Quick start</a><a href="#health">Service health</a>
      ${sections.map(([slug, title]) => `<a href="#${slug}">${title}</a>`).join("")}
      <a href="#values">Filter values</a><a href="#portal">Portal routes</a>
    </nav>
    <section id="start" aria-labelledby="start-title">
      <h2 id="start-title">Quick start</h2>
      <p>Use the HTTPS origin that serves this page. <code>GET /api/v1</code> returns the API version and reference links. Replace the example hostname with your Vercel URL and use an active staff account. Send the token in the Authorization header on each protected call.</p>
      <pre><code>curl https://your-project.vercel.app/api/v1/auth/login \\
  -H 'Content-Type: application/json' \\
  -d '{"username":"your-login","password":"your-password"}'

curl https://your-project.vercel.app/api/v1/profile \\
  -H "Authorization: Bearer ${"$"}TOKEN"</code></pre>
      <p>Login returns <code>{"accessToken":"…","tokenType":"Bearer","expiresIn":28800}</code>. JSON reads and writes use a <code>data</code> envelope. A successful write can include a <code>portalPath</code> for navigation in the web portal. Browser clients can send Bearer requests cross-origin. Store tokens in secure device storage for native apps and keep them out of URLs and application logs.</p>
      <pre><code>{
  "data": {
    "id": "director",
    "fullName": "Director Name",
    "username": "director",
    "role": "director",
    "revision": null
  }
}</code></pre>
      <p>List responses have <code>{page,pageSize,hasMore,items}</code> inside <code>data</code>. Start with <code>page=1</code> and keep fetching while <code>hasMore</code> is true. A list uses 30 items per page. Record reads, where supported, use <code>?id=…</code>.</p>
      <p>Money inputs use major-unit decimal strings such as <code>"150000.00"</code>. Money JSON outputs use minor-unit strings such as <code>"15000000"</code>. A stored exchange rate has four decimal places of precision and is scaled by 10,000. Inventory quantities are stored in thousandths except whole pieces. Write unit quantities as decimals in the selected unit. Dates use <code>YYYY-MM-DD</code> and business periods follow Asia/Tashkent.</p>
      <p>For writes with an <code>id</code>, <code>paymentId</code> or <code>movementId</code> in the create example, generate a UUID once and reuse it on retry. For revision-controlled changes, read the record first and send its current <code>revision</code>. Preserve the same revision when requesting approval, then submit the edit or deletion once the director approves it.</p>
      <p>Excel and invoice responses contain binary data. Set <code>locale=uz</code> for Uzbek Excel headings, or use Russian by default. Upload files using multipart form data and do not set the multipart boundary manually.</p>
      <dl class="status">
        <div><dt>400 / 415</dt><dd>Invalid body, ID or content type.</dd></div>
        <div><dt>401 / 403</dt><dd>Missing or invalid credentials, or a role without permission.</dd></div>
        <div><dt>404 / 405</dt><dd>Missing or inaccessible resource, or unsupported method.</dd></div>
        <div><dt>409</dt><dd>Revision, approval, duplicate or stock conflict.</dd></div>
        <div><dt>413 / 422</dt><dd>Payload too large or a field or business rule failed validation.</dd></div>
        <div><dt>500 / 502 / 503</dt><dd>Service or upstream failure. Reuse the original create ID if you retry a supported create or payment.</dd></div>
      </dl>
      <pre><code>{"error":{"code":"approvalRequired"}}</code></pre>
    </section>
    <section id="health" aria-labelledby="health-title">
      <h2 id="health-title">Service health</h2>
      <p class="endpoint"><span>GET</span> <code>/api/health</code></p>
      <p>Public JSON. Returns HTTP 200 when MongoDB responds to the ping. HTTP 503 indicates the database check failed and the body reports <code>degraded</code>. This checks application and database connectivity. Invoice storage errors are reported by the invoice endpoints.</p>
      <pre><code>{
  "service": "",
  "status": "working",
  "timestamp": "2026-12-05T09:00:00.000Z",
  "checks": {"application":"working","database":"reachable"}
}</code></pre>
    </section>
    ${sections.map(([slug, title]) => `<section id="${slug}" aria-labelledby="${slug}-title">
      <h2 id="${slug}-title">${title}</h2>
      ${apiReference.filter(item => item.path.split("/")[0] === slug).map(({ method, path, roles, description, example }) => `<article>
        <h3 class="endpoint"><span>${method}</span> <code>/api/v1/${path}</code></h3>
        <p class="filters">${roles === "public" ? "Public" : roles.join(" · ")}</p>
        <p>${escape(description)}</p>
        ${example ? `<pre><code>${escape(method === "GET" ? `/api/v1/${path}${example}` : example)}</code></pre>` : ""}
      </article>`).join("")}
    </section>`).join("")}
    <section id="values" aria-labelledby="values-title">
      <h2 id="values-title">Filter and field values</h2>
      <p>Export filters follow their corresponding list. The <code>minimumPending</code> view is director-only. Warehouse stock views for low or empty stock are warehouseman-only.</p>
      <dl class="values">${filters.map(([feature, field, values]) => `<div><dt>${feature} · <code>${field}</code></dt><dd>${values.map(value => `<code>${value}</code>`).join(", ")}</dd></div>`).join("")}</dl>
    </section>
    <section id="portal" aria-labelledby="portal-title">
      <h2 id="portal-title">Portal routes</h2>
      <p><code>GET /api/docs</code> serves this reference. The existing portal routes below use the browser session cookie. Use the versioned API for independently deployed clients.</p>
      <ul>
        <li><code>GET /api/activity-count</code> and <code>GET /api/approval-count</code> power portal badges.</li>
        <li><code>GET /api/supply/{id}/invoice</code> serves the portal invoice viewer.</li>
        <li><code>GET /dashboard/{section}/excel</code> serves portal Excel downloads for finance, debts, future payments, warehouse, requests, supply, and workers.</li>
        <li><code>GET /dashboard/warehouse/{id}/excel</code> exports the portal product movement table.</li>
      </ul>
    </section>
  </main>
</body>
</html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
