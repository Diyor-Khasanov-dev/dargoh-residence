# Dargoh Residence

Private operations portal for finance, warehouse, procurement, and director approvals. The interface supports Russian and Uzbek. The app uses Next.js App Router and TypeScript, MongoDB for records and transactions, Cloudflare R2 for private invoice images, and ExcelJS for spreadsheets.

The [design system](design.md) documents layouts, interaction patterns, accessibility, and brand tokens.

## Quick start

Use Node.js 24, npm, and a MongoDB replica set or Atlas. Finance and warehouse activity, supply verification, and approved changes use MongoDB transactions.

```sh
npm ci
node -p "require('node:crypto').randomBytes(32).toString('base64url')"
```

For a disposable local MongoDB replica set with Docker:

```sh
docker run -d --name dargoh-mongo -p 127.0.0.1:27017:27017 mongo:8.0 --replSet rs0 --bind_ip_all
docker exec dargoh-mongo mongosh --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"localhost:27017"}]})'
docker exec dargoh-mongo mongosh --quiet --eval 'db.hello().isWritablePrimary'
```

Wait for the final command to print `true`. Create `.env.local` in the repository root using the settings below.

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | For local Docker, `mongodb://127.0.0.1:27017/?directConnection=true`. Use your Atlas connection string if applicable. |
| `MONGODB_DB` | Database name, such as `dargoh_residence_dev`. |
| `JWT_SECRET` | The generated base64url value from the command above. |
| `DIRECTOR_PASSWORD` | A unique initial password of 12–256 characters. Provide it only to the seed process. |
| `R2_ACCOUNT_ID` | Cloudflare account ID. Required for invoice upload and retrieval. |
| `R2_BUCKET_NAME` | Private R2 bucket name. |
| `R2_ACCESS_KEY_ID` | Bucket-scoped R2 Object Read & Write access key ID. |
| `R2_SECRET_ACCESS_KEY` | Secret paired with that access key. |

```sh
npm run seed:director
npm run dev
```

Sign in as `director` at http://localhost:3000. Remove `DIRECTOR_PASSWORD` from `.env.local` after seeding. Rerunning the seed with a different password invalidates the director’s sessions and preserves their username. Create worker accounts from **Workers** in the director portal. The directory also supports password resets, employment dates, access blocking, and account deletion. Use an isolated fixture database for development and leave real settings in ignored environment files or the deployment secret store.

## Roles and workflows

| Role | Landing page and access |
| --- | --- |
| Director | Finance, debts, operational views, warehouse minimum-stock settings, staff account management, approval decisions, activity notifications, and personal settings. |
| Accountant | Monthly finance summary and recent entries. Records finance operations and debt payments, imports and exports the ledger, views supply and stock, and exports the warehouse workbook. |
| Warehouseman | Stock overview and movements. Records receipts and issues, confirms assigned supplies, and manages material requests. |
| Supplier | Receipt confirmation counts and recent purchases. Creates purchases with optional invoice images and sees only their own supplies. |

- Finance accepts UZS and USD. USD entries carry their own rates. Reports convert to UZS and use Tashkent calendar periods. A legacy USD entry without a usable rate makes affected totals unavailable. Payment methods are cash, transfer, and other. Other can include an optional comment. Debt payments, scheduled payments and supplier totals also accept USD with a manually entered rate. Finance Excel exports finish with income, expense, and net balance in UZS for the exported rows. Workbooks accept localized or legacy headers and support up to 1,000 rows and 512 KiB on import.
- Product movements and requests support kilograms, liters, cubic meters, meters, and pieces. Issues record the destination block, floor, and recipient’s full name. Warehousemen create and open seller inventory pages. A product name groups receipts and issues within one seller inventory and keeps its own stock unit and minimum. Renaming sellers and deleting empty seller inventories require director approval. Existing inventory and verified supplier receipts without an assigned seller remain under unassigned stock. Manual receipts and issues can include the registration number, vehicle type, and vehicle number. When entering a receipt or issue in another unit, enter how many stock units equal one unit entered. For example, enter `0.001` when recording liters for a product tracked in cubic meters. Conversions use exact arithmetic and are accepted only when the result fits the stock unit’s precision. Movement history retains the entered quantity, unit, and factor. A first receipt creates the product and alerts the director to set its minimum. The warehouse has a pending-minimum view for the director. Existing numeric minimums remain in effect until the director changes them. The director can change only the minimum in Warehouse. Stock cannot become negative at any point in movement history.
- Warehousemen can add products already in storage as opening stock. Enter the product name, quantity, and stock unit under unassigned stock or the appropriate seller. Opening stock appears in movement history and does not create a purchase or debt. Corrections use the existing movement approval process. The inventory page and workbook show the on-hand total per stock unit. Staff with financial access also see the latest linked UZS and USD purchase prices where available.
- A supplier enters a registration number and assigns an active warehouseman. A JPEG, PNG, or WebP invoice of up to 4 MB is optional. Excel imports require a registration number on each row and an attachment only when the row names an invoice. New supplier submissions wait for the assigned warehouseman to confirm receipt. Confirmation posts one seller-scoped receipt and one creditor debt in the same transaction. The supplier enters the purchase total and currency, vehicle details, and an optional second quantity with a manual conversion factor. The accountant pays that debt from Supply or Debts. Payment posts the Finance expense. Supplies can be edited or archived with director approval if stock history permits. Posted payments are preserved. After a payment, the seller remains fixed. Older supply records retain their original workflow until explicitly edited.
- Edits and deletions require director approval for the specific worker, operation, record, and revision. The worker provides a reason and describes the intended edit. The director sees that reason and a snapshot of the requested record and revision. A successful mutation consumes its approval. The director manages worker accounts directly. Deleting a worker revokes access and preserves operational records. Reassign pending supplies through the supplier edit and approval flow if their warehouse recipient leaves. The director’s feed shows committed finance and stock events.

The **Requests** page is visible to every staff role. Warehousemen create material requests with a product, quantity, unit, and an optional note. The director receives pending requests in Notifications and can approve or cancel them. Suppliers see approved requests only and can submit a linked supply for the requested product, quantity, and unit. One linked supply can be active per request. Approved requests awaiting a supply appear on the supplier’s Supply page and are counted in its sidebar badge. Linked submissions create stock and debt when the assigned warehouseman confirms receipt. Editing or deleting an unfulfilled request requires director approval, and an edit returns it to review. Existing requests without a decision start pending.

## Debts

Accountants register debts in UZS or USD and enter their payments. The director can view debt records and approve edits or deletions from Approvals. The debt overview groups debts by creditor name, ignoring case, and preserves each original debt and payment in the creditor history. The creditor list and selected creditor history both export in the active sort order. Excel includes paid amounts by method and a final UZS totals row.

Posting a payment writes one linked Finance expense for the full amount and updates the debt in the same transaction. The remainder and excess payment are shown separately. The Finance editor excludes linked payments so the ledger stays consistent with the debt. Deleting a debt archives it and preserves posted expenses. Paid archives can still be opened from their Finance entries.

## Future payments

Directors and accountants share a schedule that accepts UZS and USD, with UZS equivalents for reporting. Accountants choose cash, transfer, or other when planning payments. Accountants can register their own payments. Editing or deleting an owned payment before it is posted to Finance requires director approval for the specific operation and revision. Directors can view and filter the schedule and decide permission requests from Approvals. Excel exports stream all rows matching the active filters.

The notification bell and inbox show in-app reminders starting three calendar days before the deadline in Asia/Tashkent. They remain visible through the deadline until marked paid. Registration records the actual date and payment method and posts one linked Finance expense in the same MongoDB transaction. Posted schedules and their ledger entries are read-only. Older registered entries are preserved without creating expenses for them again. The accountant dashboard and Finance summaries show income, expenses, and balance for each payment method.

## Table exports

Finance keeps each dated operation on its own numbered row with separate income and expense columns. The opposite amount cell is blank. Running balances use the filtered ledger in date order and are shown in UZS. Sorting and pagination preserve the balance attached to each operation. When an exchange rate is unavailable, affected balances show a dash.

In Warehouse, accountants see dated stock movements with the balance after each movement. Warehousemen see receipts, issues and on-hand stock grouped by product within each factory, with detailed movements available from the product page. Factory and movement exports match their tables.

Dashboard tables with sorting export the selected sort order and filters. Workbook money cells display the currency alongside the amount. Exports use cell borders and apply them automatically to populated rows and columns under a header. Supply can be searched by seller or product and filtered by confirmation status. Exports include all matching rows in the displayed order across pages. Clearing filters exports the full set that the signed-in role can view. Finance, Debts, and Future Payments exports are available to directors and accountants. Workers export is director-only. Warehouse and product movements exports are available to warehousemen, accountants, and directors. Suppliers export their own supplies, and warehousemen export their assigned supplies. Requests exports are available to all staff.

The Supply details screen and export share quantities, prices, totals, transport details, notes, parties, invoice status, and payment information. Suppliers retain access to their own purchases. Warehousemen can see assigned supplies and invoice attachment status, and can confirm receipt. Invoice images and financial values require financial access.

The Supply totals dialog and workbook footer total all matching rows across pages. Each quantity column includes repeat measurements in that unit, such as separately recorded liters and their equivalent cubic meters. UZS purchase value, recorded debt payments, and payable balance before unallocated creditor payments are shown separately. Cash income, expenses, and balance use Finance operations linked to the included supply debts. Creditor-level payments have no individual supply allocation and are reported in Debts. A UZS total displays a dash when any contributing USD record lacks a conversion rate.

## Backend API for web and mobile

Open `/api/docs` on the deployed host for the full endpoint reference, role rules, sample requests, filters, upload formats and error responses. `GET /api/health` is public and uncached. It returns HTTP 200 when the backend can ping MongoDB and HTTP 503 if that check fails.

Use the same `https://<project>.vercel.app` origin as the API base URL. Deploy the repository normally to serve both the web portal and the API. For a backend-only Vercel project, set `API_ONLY=1` **before building** and redeploy. The public portal and dashboard URLs then return 404, while `/api/v1/*`, `/api/health`, and `/api/docs` remain available. A custom domain is optional.

1. Send `POST /api/v1/auth/login` with JSON containing `username` and `password`.
2. Use the returned `accessToken` as `Authorization: Bearer <token>`. Tokens expire after eight hours. Blocked accounts, password changes and logout invalidate access as applicable.
3. Read `GET /api/v1/profile` to determine the current role. Build the client around the read, write and export operations in the reference. For browser apps, use Bearer requests with cookies omitted. For native apps, store the token in the operating system's secure storage.

Database and Cloudflare R2 credentials live only in the backend deployment. External clients send authorized requests to the API, which reads MongoDB, validates uploads, streams private invoices and enforces the same roles, approval workflow and transactional rules as the portal. Configure the Vercel project with the environment variables from Quick start. Use Atlas or a MongoDB replica set for write workflows. Seed the director from a trusted terminal with the production database settings.

Use a separate fixture database and R2 bucket for previews or staging. To verify a new deployment, check health, sign in with a test account, call the profile endpoint, and test a permitted and forbidden operation. Test invoice upload and download with the deployment's actual private R2 bucket.

## Developer map and checks

- `app/dashboard/` contains role dashboards and shared application operations. `app/api/` contains the versioned API, public health and docs, and portal compatibility endpoints.
- `lib/client-api/` defines endpoint contracts, request limits, dispatch, reads, and writes. The HTTP reference is generated from the endpoint registry.
- `lib/` contains authorization, MongoDB access, stock and finance logic, spreadsheet parsing, and Russian and Uzbek messages.
- `app/ui/` contains shared dropdowns and route-backed dialogs. `app/globals.css` contains responsive portal styles.

```sh
npm run lint
npm run build
npm audit --omit=dev
npm start
```

Use HTTPS for production behavior, including Secure session cookies. When checking a change, exercise the affected role on desktop and mobile in both languages. Verify direct access to guarded routes, empty and populated results, and the approval flow for edits or deletions.

## Production

Run the Node.js server behind HTTPS with the original public host preserved by the reverse proxy. Use the same signing key across app replicas and distinct credentials and databases across environments. Set a unique production director password at provisioning. Apply per-client sign-in throttling at the ingress and keep the database on a restricted network.

Use a private R2 bucket with public access disabled. Grant the application Object Read & Write for that bucket only. For a storage migration, copy historical files using the exact `invoice.key` values in `supply_expenses`. Allow multipart bodies of up to 5 MB through the ingress for invoices. Protect MongoDB and R2 backups and test restoration before rollout.
