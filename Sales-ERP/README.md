# Sales Dispatch Management ERP

A lightweight ERP for tracking sales dispatch, built with plain HTML/CSS/JS,
Google Sheets as the database, and Google Apps Script as the API. No backend
server, no framework — deploys straight to Netlify as static files.

## What's included

| Area | Status |
|---|---|
| Login with 3 roles (Admin / Sales / Viewer) | ✅ Full |
| Dashboard — 8 KPI cards + 6 Chart.js charts + recent transactions | ✅ Full |
| Transactions — sortable/searchable table, sticky header + first column, pagination, column visibility | ✅ Full |
| Advanced filters — multi-select searchable dropdowns, date range, numeric ranges, save/apply/reset, remembers last filter | ✅ Full |
| Add / Edit / Delete — modal form, required-field + duplicate-invoice validation, live margin calc, undo delete | ✅ Full |
| Bulk operations — select rows, bulk delete / status / warehouse update / export | ✅ Full |
| Export — Excel (SheetJS), CSV, Print, filtered-rows-only, dated filename | ✅ Full |
| Warehouse / Reports / Settings pages | ✅ Functional (aggregated views, report generator, profile & preferences) |
| Dark mode, responsive layout, toasts, skeleton loading | ✅ Full |
| Keyboard shortcuts (Ctrl+F search, Ctrl+E export) | ✅ Full |
| Role-based permissions (insert/edit/delete/export/manage users) | ✅ Enforced in UI |
| Google Apps Script backend (`Code.gs`) | ✅ Included, ready to deploy |
| **Order FMS** — 7 stages, owner + planned time per step, Done = server timestamp, On time / Late, step timeline | ✅ Full |
| **Lost Enquiry Register** — reason + remark on every lost enquiry, reason / sales-person summary, CSV export | ✅ Full |
| **Complaints (CRM) FMS** — invoice QR code → public complaint form → 6-step CRM flow with MD critical decision | ✅ Full |
| **Real login** — Users tab with hashed passwords, 6-hour sessions, role checked on the server for every action | ✅ Full |

**Intentionally simplified** (noted here so nothing surprises you):
- **Demo mode login accepts anything** (so you can click around). Once `API_URL` is set, the real login in `Code.gs` takes over — see "Users & login" below.
- **20,000+ row performance** is handled via pagination + client-side filtering rather than true virtual scrolling. This comfortably handles a few thousand rows; for 20k+ rows daily, consider adding a `getDashboard`/paged `getData` call so the Sheet doesn't have to be read in full on every load.
- **Offline cache / activity log** are not implemented — everything reads live from the Sheet (or the local demo store). Easy to add with `localStorage` snapshots if you need it.
- "Infinite scroll" and "pagination" were both requested; the build uses pagination (more predictable for an ERP table) and skips infinite scroll.

## Running it right now (no setup)

Open `index.html` (or deploy the folder to Netlify) and log in with any
username — the app ships in **demo mode**, backed by sample rows drawn from
your uploaded sheet, stored in the browser's `localStorage`. Every feature
(add/edit/delete, filters, export, reports) works immediately so you can
click through the whole app before touching Google Sheets.

## Going live: connect your real Google Sheet

1. **Prepare the Sheet.** Open your Google Sheet and make sure there's a tab
   named `Data` with this header row (add an `ID` column if you don't have
   one — it's how rows are matched for edit/delete):
   `ID | Date | Invoice No | Selling Party | Transport | Item Name | Packing | Quantity | Purchased Party | Warehouse | Purchase Price | Selling Price | Sales Person | Status | Remarks`

2. **Deploy the API.** In the Sheet: `Extensions → Apps Script`, delete the
   placeholder code, paste in `google-apps-script/Code.gs`, then
   `Deploy → New deployment → type: Web app`, set **Execute as: Me** and
   **Who has access: Anyone**, then Deploy. Copy the `/exec` URL it gives you.

3. **Point the app at it.** Open `js/api.js` and paste the URL into:
   ```js
   export const API_URL = 'https://script.google.com/macros/s/XXXX/exec';
   ```
   That's it — `DEMO_MODE` turns off automatically and every page (dashboard,
   transactions, warehouse, reports) now reads/writes the real Sheet.

## Users & login (do this before going live)

1. In the Apps Script editor, find `setupUsers()` in `Code.gs`.
2. Change the example to your real people, for example
   `addUser('prem', 'PREM SIR', 'Sales', 'a-strong-password');`
   Roles: **Admin** (everything + MD complaint decision), **Sales**
   (add / edit / mark Done, no delete), **Viewer** (read only).
3. Select `setupUsers` in the toolbar and click **Run** once. A `Users`
   tab appears with hashed passwords (never type passwords in the sheet).
4. Remove the passwords from the code and save. To reset a password
   later, run `addUser` again with the same username.
5. Each user gets 5 tries, then is locked out for 15 minutes. Sessions
   last 6 hours. To disable someone, set their `Active` cell to FALSE.

The role shown in the browser only hides buttons. The real check is
in `doPost` (`ROLE_PERMS` / `ACTION_PERM`), so a Viewer can't save
anything even by calling the API directly. "Done by" is always the
logged-in user's name, taken on the server.

## FMS module (Order FMS, Lost Enquiries, Complaints)

**Pages:** `fms.html`, `lost.html`, `complaints.html` (in the sidebar) and
`complaint-form.html` (public, no login, opened from the invoice QR).

**Sheet tabs** (created automatically the first time they're used):

| Tab | One row per | Key columns |
|---|---|---|
| `FMS_Orders` | enquiry / order | Party, Item, Sales Person, Invoice No, Status (Active / Lost / Completed), Current Step, Owner, Lost Reason |
| `FMS_Complaints` | complaint | Invoice No, Party, Contact, Issue, Priority (Awaiting MD / Critical / Normal), Status, Current Step |
| `FMS_Log` | step | Step, Owner, Planned Hrs, Started, Done, Done By, Result (On time / Late) |

`FMS_Log` is the full history, so you can point Looker Studio at it for
owner-wise on-time % or late-step reports.

**Changing steps, owners or planned hours:** edit `FMS_ORDER_STAGES` and
`FMS_COMPLAINT_STEPS` at the bottom of `Code.gs`, then re-deploy
(Deploy → Manage deployments → Edit → New version). The pages read the
steps from the server, so there's nothing to change in the HTML. (The
copy in `js/fms-engine.js` is only used in demo mode.) Add new steps at
the end of a stage rather than in the middle while orders are running,
because running orders store their step number.

**Sales person list / lost reasons / complaint issues:** `FMS_LISTS` in `Code.gs`.

**Invoice QR code:** Complaints page → *Invoice QR code* → type the
invoice no. → the QR opens `complaint-form.html?inv=<invoice>` on your
Netlify site. Print it on the invoice. The form only sends a complaint
and gets back the complaint number; it can't read any of your data.

**Flow rules built in:**
- New enquiry: "Log enquiry" is stamped Done straight away.
- *Follow-up & decision* has **Won / Lost** instead of Done. Lost asks for a reason and goes to the Lost Enquiry Register.
- The *Invoice* step asks for the invoice no. (that's how complaints link to orders).
- Complaints: *MD review* has **Critical / Not critical** (Admin only). Critical cuts the investigation time from 48h to 24h.

## Deploying to Netlify

- **Drag-and-drop:** zip the `Sales-ERP` folder contents (not the folder
  itself) and drag them onto [app.netlify.com/drop](https://app.netlify.com/drop).
- **Git-based:** push this folder to a GitHub repo, then in Netlify choose
  "Import from Git" with build command left blank and publish directory `/`.
- No environment variables or build step are required — it's static files.

## Security notes before real-world use

- ✅ Passwords are checked on the server (salted SHA-256 in the `Users` tab),
  every call needs a valid session token, and roles are enforced in `doPost`.
- ✅ `doGet` no longer returns the data; everything goes through `doPost`.
- The web app must be deployed as "Anyone" so the browser can reach it.
  Only `login` and `fmsAddComplaint` work without a token.
- The public complaint form can be filled by anyone who has the link.
  It's length-limited and validated, but someone could still send junk
  complaints. If that happens, add a CAPTCHA or check the invoice no.
  against the `Data` tab in `fmsAddComplaint_`.
- Transaction fields (Add/Edit entry) are still only validated in the
  browser. Add server-side checks in `insertData_` / `updateData_` if
  several people will be entering data.

## Folder structure

```
Sales-ERP/
├── index.html            Login
├── dashboard.html
├── transactions.html
├── warehouse.html
├── reports.html
├── settings.html
├── fms.html               Order FMS
├── lost.html              Lost Enquiry Register
├── complaints.html        Complaints (CRM) + invoice QR
├── complaint-form.html    Public complaint form (no login)
├── css/style.css         Full design system (tokens, layout, dark mode)
├── js/
│   ├── app.js             Shared shell (sidebar/topbar)
│   ├── auth.js             Login/session/permissions
│   ├── api.js              Data layer (live Apps Script or demo store)
│   ├── seed-data.js        Demo dataset
│   ├── table.js             Transactions grid + CRUD + export
│   ├── filters.js           Advanced filter panel
│   ├── charts.js            Chart.js wrapper
│   ├── dashboard.js / warehouse.js / reports.js / settings.js
│   ├── fms-engine.js        FMS steps, timers, On time / Late logic
│   ├── fms-api.js           FMS data layer (live Apps Script or demo store)
│   ├── fms-ui.js            Shared FMS UI (drawer, timeline, modal)
│   ├── fms.js / lost.js / complaints.js / complaint-form.js
│   └── utils.js             Shared helpers
├── google-apps-script/Code.gs
└── README.md (this file)
```

## Extending it

- **More KPIs / charts:** add to `js/dashboard.js`, follow the existing
  `groupSum`/`topN` pattern.
- **New filter field:** add to `MULTI_FIELDS` or `RANGE_FIELDS` in
  `js/filters.js` — the UI and `applyFilters()` pick it up automatically.
- **New column:** add to `COLUMNS` in `js/table.js`.
