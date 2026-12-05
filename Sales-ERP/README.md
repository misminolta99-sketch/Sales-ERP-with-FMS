# Minolta Chem — Sales ERP + FMS

React (Vite) front end in `/client`, Node.js + Express API in `/server`, PostgreSQL via Prisma.

> **Status: Phase 6 of 7** — everything except going online: login, roles, Order FMS, Lost register, Complaints, customer portal, Transactions, Dashboard, Warehouse, Reports, Scorecard, Users and Google Sheet import.
> Full deployment guide (Neon, Render, Netlify, backups) is written in Phase 7.

---

## 1. Install once on your computer

| Tool                    | Why                          | Get it                                                                                |
| ----------------------- | ---------------------------- | ------------------------------------------------------------------------------------- |
| **Node.js 20 or newer** | runs the app                 | https://nodejs.org → "LTS" installer                                                  |
| **PostgreSQL 16**       | the database (local testing) | https://www.postgresql.org/download/ — or skip and use a free Neon database (step 3b) |
| **Git** (optional)      | version control              | https://git-scm.com                                                                   |

Check in a terminal (Windows: "Command Prompt" or "PowerShell"):

```bash
node -v     # should print v20.x or higher
```

## 2. Install the project

Open a terminal **in the `minolta-erp` folder** and run:

```bash
npm install
```

This installs both apps (it may take 1–2 minutes).

## 3. Create the database

**3a. Local PostgreSQL** — open "SQL Shell (psql)" (installed with PostgreSQL), log in as `postgres`, then:

```sql
CREATE USER minolta WITH PASSWORD 'minolta' CREATEDB;
CREATE DATABASE minolta_erp OWNER minolta;
CREATE DATABASE minolta_erp_test OWNER minolta;
```

**3b. Or Neon (free, cloud)** — sign up at https://neon.tech, create a project, and copy the
connection string (starts with `postgresql://…`). Create a second branch/database for tests.

## 4. Settings files

```bash
cd server
copy .env.example .env              # Mac/Linux: cp .env.example .env
copy .env.test.example .env.test    # Mac/Linux: cp .env.test.example .env.test
```

Open `server/.env` in Notepad and:

- set `DATABASE_URL` (keep the default if you used 3a)
- set `JWT_SECRET` to a long random string. Generate one with:
  `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

## 5. Create the tables and demo data

Still inside `/server`:

```bash
npx prisma migrate deploy   # creates the tables
npm run seed                # creates users + 50 demo transactions
```

⚠️ The seed prints the **login passwords once**. Copy them somewhere safe.

## 6. Run it

Go back to the main folder and start both apps with one command:

```bash
cd ..
npm run dev
```

Open **http://localhost:5173** and log in with the users the seed printed:

| Username  | Role                              | Lands on                  |
| --------- | --------------------------------- | ------------------------- |
| `admin`   | Admin                             | Dashboard (sees Settings) |
| `sales`   | Sales                             | Dashboard                 |
| `viewer`  | Viewer                            | Dashboard (read-only)     |
| `sunrise` | Customer (Sunrise Paints Pvt Ltd) | Customer portal           |

Stop with `Ctrl + C`.

## Useful commands (from the main folder)

| Command                                 | What it does                                                                                            |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `npm run dev`                           | start API (port 4000) + website (port 5173)                                                             |
| `npm test`                              | run the API tests (uses the **test** database — it gets wiped)                                          |
| `npm run build`                         | build the website for hosting                                                                           |
| `npm run lint` / `npm run format`       | check / tidy code style                                                                                 |
| `npm run seed -- --force -w server`     | ⚠️ wipe everything and reseed (demo only)                                                               |
| `npm run import -- "C:\path\file.xlsx"` | 📥 import your old Google Sheet (add `--dry-run` to only check). Safe to repeat — nothing is duplicated |
| `npm run fresh-start`                   | ⚠️ deletes ALL data and starts empty with one admin login (asks you to type DELETE)                     |
| `npm run reset-password -- admin`       | 🔑 forgot a password? sets a new one for that user (no data lost)                                       |
| `cd server && npx prisma studio`        | browse the database in your browser                                                                     |
| `cd server && npm run db:migrate`       | after editing `schema.prisma`: create + apply a migration                                               |

## How it fits together

```
Browser ──► /api/...  ──(Vite proxy locally / Netlify proxy online)──►  Express API ──► PostgreSQL
            login cookie is httpOnly, so JavaScript can never read it
```

- **Roles** are checked on the server in `server/src/middleware/auth.js`
  (`staffOnly`, `writersOnly`, `adminOnly`, `customerOnly`); the React app only
  hides what a user can't use (`client/src/lib/permissions.js`).
- **Login lock:** 5 wrong passwords → that username is locked for 15 minutes (stored in the DB).
- **Times** are stored in UTC and shown in IST (`client/src/lib/format.js`).

## Folder map

```
minolta-erp/
├─ package.json          one "npm run dev" for both apps
├─ netlify.toml          website hosting + /api proxy to Render
├─ render.yaml           API hosting
├─ server/
│  ├─ prisma/schema.prisma   database tables
│  ├─ prisma/migrations/     SQL history (never edit by hand)
│  ├─ prisma/seed.js         demo data
│  ├─ src/app.js             Express setup
│  ├─ src/routes/            API endpoints (auth.js so far)
│  ├─ src/middleware/        login check, roles, validation, rate limits
│  └─ tests/                 API tests (vitest + supertest)
└─ client/
   ├─ src/App.jsx            all routes + guards
   ├─ src/components/        layout and UI pieces
   ├─ src/pages/             one file per page
   └─ src/lib/               API client, formatting, permissions, theme
```
