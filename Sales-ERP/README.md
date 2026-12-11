# Minolta Chem — Sales ERP + FMS

React (Vite) website in `/client`, Node.js + Express API in `/server`, PostgreSQL database through Prisma.
Online it runs as **one free Render web service** (it serves both the website and the API) plus a **free Neon database**.

> **Status: complete (Phase 7 of 7).** Login and roles, Order FMS, Lost register, Complaints with invoice QR,
> customer portal, Transactions, Dashboard, Warehouse, Reports, Scorecard, Users, Google Sheet import,
> backup and restore, and hosting on Render.

**Contents**

- [Part A — Run it on your computer](#part-a--run-it-on-your-computer)
- [Part B — Put it online (Render, free)](#part-b--put-it-online-render-free)
- [Part C — Your own web address (erp.minoltachem.com)](#part-c--your-own-web-address)
- [Part D — Keep it awake during office hours](#part-d--keep-it-awake-during-office-hours)
- [Part E — Switch from demo data to real data](#part-e--switch-from-demo-data-to-real-data)
- [Part F — Backups](#part-f--backups)
- [Part G — Updating the app later](#part-g--updating-the-app-later)
- [Commands](#commands-run-from-the-main-folder) · [Safety rules](#safety-rules) · [Troubleshooting](#troubleshooting) · [How it fits together](#how-it-fits-together)

> **Windows note:** if PowerShell says _"running scripts is disabled"_, type `npm.cmd` instead of `npm`
> (for example `npm.cmd run dev`). Everything else stays the same.

---

## Part A — Run it on your computer

### A1. Install once

| Tool                               | Why                  | Get it                               |
| ---------------------------------- | -------------------- | ------------------------------------ |
| **Node.js 20 or newer**            | runs the app         | https://nodejs.org → "LTS" installer |
| **GitHub Desktop**                 | sends updates online | https://desktop.github.com           |
| PostgreSQL 16 (only for the tests) | test database        | https://www.postgresql.org/download/ |

Check in a terminal: `node -v` should print v20 or higher.

### A2. Install the project

Open a terminal **in the main `minolta-erp` folder** and run:

```bash
npm install
```

### A3. Settings file

In the `server` folder, copy `.env.example` to `.env` and open `.env` in Notepad:

- `DATABASE_URL` — your Neon connection string (Part B1 explains where to find it)
- `JWT_SECRET` — a long random string. Make one with:
  `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

⚠️ `.env` holds the keys to your database. It is never uploaded to GitHub (the `.gitignore` file blocks it). Never paste it into chat or email.

### A4. Create the tables (first time only)

```bash
cd server
npx prisma migrate deploy
npm run seed        # demo data + demo logins (passwords are printed ONCE — copy them)
cd ..
```

### A5. Run it

From the main folder:

```bash
npm run dev
```

Open **http://localhost:5173**. Stop with `Ctrl + C`.

> 💡 Your computer and the live website use the **same Neon database**. Anything you change at
> localhost changes the real data too. That is handy (you can run `import`, `backup` or
> `reset-password` from your PC), but don't "play around" locally once you are live.

---

## Part B — Put it online (Render, free)

You need: the project on GitHub (private repository) and your Neon database.

### B1. Get the Neon connection string

1. Log in at https://console.neon.tech and open your project.
2. Click **Connect**.
3. Turn **Connection pooling OFF**. The string must **not** contain `-pooler`, because the setup step that creates tables needs a direct connection.
4. Copy the string. It starts with `postgresql://` and ends with `?sslmode=require`. Keep it ready for step B3, and don't paste it anywhere else.

### B2. Make sure GitHub is up to date

In GitHub Desktop: if there are changes on the left, write a summary (e.g. "Phase 7"), click **Commit to main**, then **Push origin**.
Check on github.com that the repository is **Private** and that there is **no `server/.env`** file in it.

### B3. Create the service on Render

1. Sign up at https://render.com with **"Sign in with GitHub"**. It's free and needs no card.
2. Click **New +** → **Blueprint**.
3. Click **Connect GitHub**, allow access to your `minolta-erp` repository, then select it.
4. Render reads the `render.yaml` file and shows one service: **minolta-erp (Free, Singapore)**.
5. It asks for **DATABASE_URL**. Paste the Neon string from B1.
   `JWT_SECRET` is created automatically, so you don't need to fill it in.
6. Click **Apply** / **Deploy Blueprint**.

The first build takes **5–10 minutes**. Under the service, click **Logs** to watch it. It is finished when you see
`✅ API running on … (production)` and the status turns **Live**.

Your app is now at **https://minolta-erp.onrender.com** (Render shows the exact address at the top; it may have extra letters).

### B4. First login online

Log in with the same usernames and passwords you use locally, because it's the same database.
If you've lost the admin password, run this on your PC: `npm run reset-password -- admin`.

### What "free" means on Render

- After **15 minutes with no visitors**, the app sleeps. The next visit then takes **about 1 minute** to wake it. Part D fixes this for office hours.
- 750 free hours a month, which is enough for this one service running all month.
- Your data lives in Neon, not on Render, so a sleep or a re-deploy never loses data.

---

## Part C — Your own web address

Example: **erp.minoltachem.com**. It's free on Render, and Render gives you HTTPS (the padlock) automatically.

1. Render → your service → **Settings** → **Custom Domains** → **Add Custom Domain** → type `erp.minoltachem.com` → Save.
   Render shows a record to create, like **CNAME `erp` → `minolta-erp.onrender.com`**.
2. Log in where `minoltachem.com` is managed (GoDaddy, Hostinger, BigRock, Cloudflare, …) → **DNS** → **Add record**:
   - Type: **CNAME**
   - Name / Host: **erp**
   - Value / Points to: the address Render showed (e.g. `minolta-erp.onrender.com`)
   - TTL: default
   - Your main website `minoltachem.com` is not affected; only the `erp.` sub-address is new.
3. Back on Render, click **Verify**. It can take from 5 minutes to a few hours. Once it's verified, the certificate is issued and
   **https://erp.minoltachem.com** works.

> 🔲 **Print invoice QR codes from the live address.** A QR code contains the address of the site it was made on.
> One made at localhost only works on your PC. Make them at https://erp.minoltachem.com (or the onrender address).

---

## Part D — Keep it awake during office hours

A free service at **cron-job.org** visits the app every 10 minutes so it never falls asleep while staff are working.

1. Sign up at https://cron-job.org (free).
2. **Create cronjob**:
   - Title: `Minolta ERP keep-alive`
   - URL: `https://erp.minoltachem.com/api/health` (or your onrender address + `/api/health`)
   - Schedule: **Custom** → every **10 minutes**, hours **9 to 19**, days **Monday to Saturday**
   - Time zone (in the job's or your account's settings): **Asia/Kolkata**
3. Save. Under **History** each run should show **200 OK**.

`/api/health` is a tiny check that doesn't touch the database, so Neon can still rest and stays within its free limits.
Outside office hours the app sleeps; the first visit then takes about a minute, which is normal.

---

## Part E — Switch from demo data to real data

Do this **once**, when you're ready to start using the app for real. All commands run on your PC (same database as the live site).

1. _(Optional)_ Keep a copy of the demo: `npm run backup`
2. Wipe the demo data and start empty:
   ```bash
   npm run fresh-start
   ```
   Type `DELETE` when asked. It creates one **admin** login and prints the password once, so copy it.
3. Bring in your old Google Sheet. In Google Sheets, use **File → Download → Microsoft Excel (.xlsx)**, then:
   ```bash
   npm run import -- "C:\Users\You\Downloads\Sales ERP.xlsx" --dry-run    # only checks, changes nothing
   npm run import -- "C:\Users\You\Downloads\Sales ERP.xlsx"              # real import
   ```
   It reads the **Data**, **FMS_Orders**, **FMS_Complaints** and **FMS_Log** tabs. Running it twice never creates duplicates.
4. Log in online as admin → **Settings → Users** → create a login for each staff member
   (Sales = can enter data, Viewer = read-only) and one **Customer** login per party that should see the portal.
5. Take your first real backup: `npm run backup`

⚠️ After this, **never** run `npm run fresh-start` or `seed -- --force` again. They delete real data.

---

## Part F — Backups

Neon keeps a short history of its own, but keep your **own** copies too.

```bash
npm run backup
```

This saves the whole database to `backups\minolta-backup-<date>_<time>.json` in the project folder. It holds every transaction, order, complaint,
history row and user, with passwords scrambled. Copy it to Google Drive or a pen drive.
To save straight into another folder: `npm run backup -- "D:\Minolta Backups"`.

**Suggested habit:** every Monday morning, and always before importing or updating the app.

**To restore** (for example after a big mistake):

```bash
npm run restore -- "C:\path\minolta-backup-2026-12-05_10-30.json"
```

It shows what the file contains and asks you to type `RESTORE`. Everything in the database is replaced by the backup.
If anything goes wrong midway, nothing is changed. Run `npm run backup` first so you can undo the restore too.

🔒 Backup files contain all your business data. The `backups` folder is never uploaded to GitHub. Keep the copies private.

---

## Part G — Updating the app later

When you get new or changed files:

1. Take a backup: `npm run backup`
2. Copy the new files over your `minolta-erp` folder (replace when Windows asks).
3. In the main folder run `npm install`, then `npm run dev` and check at http://localhost:5173.
4. GitHub Desktop → write a summary → **Commit to main** → **Push origin**.
5. Render sees the push and **re-deploys by itself** in about 5 minutes. Any database changes are applied automatically during the build.
   Watch progress under Render → **Events / Logs**.

If a deploy fails, the previous version keeps running, so nobody is affected. Open the failed deploy's log and share the red error lines.

---

## Commands (run from the main folder)

| Command                                 | What it does                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run dev`                           | start the app on your PC → http://localhost:5173                                               |
| `npm run backup`                        | 💾 save the whole database to a file                                                           |
| `npm run restore -- "file.json"`        | ♻️ replace the database with a backup (asks you to type RESTORE)                               |
| `npm run import -- "C:\path\file.xlsx"` | 📥 import your Google Sheet (add `--dry-run` to only check). Safe to repeat                    |
| `npm run reset-password -- admin`       | 🔑 new password for a user (no data lost)                                                      |
| `npm run fresh-start`                   | ⚠️ deletes ALL data, starts empty with one admin (asks you to type DELETE)                     |
| `npm run seed -- --force -w server`     | ⚠️ wipe everything and load demo data (demo only)                                              |
| `npm test`                              | run the automatic tests (uses the **test** database from `server/.env.test`, which gets wiped) |
| `npm run lint` / `npm run format`       | check / tidy code style                                                                        |
| `cd server && npx prisma studio`        | browse the database in your browser                                                            |

## Safety rules

1. **Never** upload or share `server/.env`, and keep the GitHub repository **Private**.
2. `server/.env.test` must point to a **separate test database**, never Neon/real data, because `npm test` wipes it.
3. Never run `fresh-start` or `seed -- --force` once real data is in.
4. Don't run `npm audit fix --force`. It can break the app. The remaining audit warnings are in parts of
   other libraries this app never uses (Prisma's settings loader and exceljs's zip helpers), so they can't be
   reached from the website.
5. Take a backup before every import, restore or update.
6. Changing `JWT_SECRET` on Render logs everybody out (harmless; they log in again).

## Troubleshooting

| Problem                                         | Fix                                                                                     |
| ----------------------------------------------- | --------------------------------------------------------------------------------------- |
| Site takes ~1 minute to open                    | it was asleep (free plan). Part D keeps it awake in office hours                        |
| "Too many attempts" / account locked            | wait 15 minutes, or `npm run reset-password -- username` (also unlocks)                 |
| Render deploy failed at `prisma migrate deploy` | DATABASE_URL on Render must be the Neon string **without** `-pooler` (B1)               |
| `Cannot find package …` on your PC              | delete `node_modules`, `client\node_modules`, `server\node_modules`, then `npm install` |
| Only the API starts, no localhost:5173          | run `npm run dev` from the **main** folder, not from `server`                           |
| QR code opens localhost on a phone              | make QR codes from the live site (Part C note)                                          |
| Change Render settings                          | Render → service → **Environment** (DATABASE_URL, JWT_SECRET). Saving re-deploys        |

## How it fits together

```
On Render (one service):
  Browser ──► https://erp.minoltachem.com ──► Express ──┬─► /api/...  ──► Neon PostgreSQL
                                                        └─► everything else → the React website (client/dist)
On your PC (npm run dev):
  Browser ──► localhost:5173 (Vite) ──/api──► localhost:4000 (Express) ──► same Neon database
```

- **Login** is an httpOnly cookie (JavaScript can't read it), valid 8 hours. 5 wrong passwords lock that username for 15 minutes.
- **Roles** (Admin, Sales, Viewer, Customer) are checked on the server in `server/src/middleware/auth.js`;
  the website only hides what a user can't use.
- **Security in production:** HTTPS-only cookies, strict content security policy, rate limits on login and the public
  complaint form, search engines told not to index (`robots.txt` + `X-Robots-Tag`).
- **Times** are stored in UTC and shown in IST.
- **FMS steps and lists** (owners, planned hours, complaint types, sales people) are in `server/src/fms/config.js`.

## Folder map

```
minolta-erp/
├─ package.json          one "npm run …" for everything
├─ render.yaml           Render hosting recipe (build, start, settings)
├─ backups/              your backup files (created by npm run backup; never uploaded)
├─ server/
│  ├─ prisma/schema.prisma   database tables
│  ├─ prisma/migrations/     database change history (never edit by hand)
│  ├─ prisma/seed.js         demo data
│  ├─ scripts/               backup, restore, import, fresh-start, reset-password
│  ├─ src/app.js             Express setup (API + serves the website online)
│  ├─ src/routes/            API endpoints
│  ├─ src/fms/               FMS steps, timing rules and engine
│  ├─ src/lib/               helpers (auth, Excel export, importer, backup)
│  └─ tests/                 automatic tests (vitest + supertest)
└─ client/
   ├─ src/App.jsx            all pages + who can open them
   ├─ src/pages/             one file per page
   ├─ src/components/        layout and shared UI pieces
   ├─ src/fms/               FMS screens (timeline, drawers, QR)
   └─ src/lib/               API client, formatting, permissions, theme
```
