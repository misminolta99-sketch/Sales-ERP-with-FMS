// =============================================================================
// Seed script — adds demo data. Safe to run again: each part is only added
// if that table is still empty.
//
//   npm run seed            add whatever is missing (users / transactions / FMS orders)
//   npm run seed -- --force WIPES all tables first, then reseeds (demo only!)
//
// Passwords are random and printed ONCE, only when the users are created.
// Set SEED_DEMO_PASSWORD in .env if you want the demo users to share a fixed
// password while developing locally (the Admin password is always random).
// =============================================================================
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { createPrisma } from '../src/lib/prisma.js';
import { COMPLAINT_STEP_LIST, LISTS, ORDER_STEPS, ORDER_DECISION_STEP } from '../src/fms/config.js';
import { resultFor } from '../src/fms/status.js';

const prisma = createPrisma();
const force = process.argv.includes('--force');

const HOUR = 3600 * 1000;
const normalizeParty = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const randomPassword = () => crypto.randomBytes(9).toString('base64url'); // 12 chars

// Small seeded random generator so the demo data is the same every run.
let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (min, max) => min + Math.floor(rand() * (max - min + 1));

// ------------------------------------------------------------- Demo lists ---
const PARTIES = [
  'Sunrise Paints Pvt Ltd',
  'Deccan Coatings LLP',
  'Kalyan Printing Inks',
  'Navrang Paints & Varnish',
  'Prism Ink Works',
  'Coastal Coatings Pvt Ltd',
  'Shree Polymers & Paints',
  'Vasant Flexo Inks',
];
const SALES_PEOPLE = LISTS.salesPeople;
const SUPPLIERS = ['Gujarat Solvents', 'Western Petrochem', 'Raj Chemicals', 'Om Pigments'];
const WAREHOUSES = ['Bhiwandi', 'Taloja', 'Ghatkopar'];
const TRANSPORTERS = ['VRL Logistics', 'Safe Express', 'Own vehicle', 'Gati'];
// [item, packing, base purchase price per unit (₹), typical qty range, kg per pack]
const ITEMS = [
  ['Toluene', '180 kg drum', 78, [5, 40], 180],
  ['Mix-Xylene', '180 kg drum', 82, [5, 40], 180],
  ['Ethyl Acetate', '180 kg drum', 92, [4, 30], 180],
  ['Butyl Acetate', '180 kg drum', 118, [2, 20], 180],
  ['MEK', '165 kg drum', 105, [2, 20], 165],
  ['IPA', '160 kg drum', 96, [2, 25], 160],
  ['TiO2 (Rutile)', '25 kg bag', 285, [20, 200], 25],
  ['PEG 400', '230 kg drum', 140, [1, 10], 230],
  ['n-Butanol', '165 kg drum', 112, [2, 15], 165],
];
const STATUSES = ['PENDING', 'DISPATCHED', 'DELIVERED', 'DELIVERED', 'DELIVERED', 'CANCELLED'];

async function wipe() {
  await prisma.stepLog.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.order.deleteMany();
  await prisma.complaint.deleteMany();
  await prisma.counter.deleteMany();
  await prisma.user.deleteMany();
}

// ===================================================================== users
async function seedUsers() {
  if ((await prisma.user.count()) > 0) {
    console.log('• Users already exist — kept as they are (passwords unchanged).');
    return null;
  }
  const demoPw = process.env.SEED_DEMO_PASSWORD || randomPassword();
  const users = [
    { username: 'admin', name: 'Administrator', role: 'ADMIN', password: randomPassword() },
    { username: 'sales', name: 'Prem', role: 'SALES', password: demoPw },
    { username: 'viewer', name: 'Accounts Viewer', role: 'VIEWER', password: demoPw },
    {
      username: 'sunrise',
      name: 'Sunrise Paints (Customer)',
      role: 'CUSTOMER',
      password: demoPw,
      parties: ['Sunrise Paints Pvt Ltd'],
    },
  ];
  for (const u of users) {
    await prisma.user.create({
      data: {
        username: u.username,
        name: u.name,
        role: u.role,
        parties: u.parties ?? [],
        passwordHash: await bcrypt.hash(u.password, 12),
      },
    });
  }
  console.log('• Created 4 users.');
  return users;
}

// ============================================================== transactions
async function seedTransactions(createdById) {
  if ((await prisma.transaction.count()) > 0) {
    console.log('• Transactions already exist — skipped.');
    return;
  }
  const today = new Date();
  const txs = [];
  for (let i = 0; i < 50; i++) {
    const [item, , basePrice, [qMin, qMax], kgPerPack] = pick(ITEMS);
    const packs = between(qMin, qMax); // number of drums / bags
    const daysAgo = between(0, 180);
    const d = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - daysAgo)
    );
    const purchasePrice = basePrice + between(-5, 5);
    const sellingPrice = Math.round(purchasePrice * (1 + between(4, 14) / 100));
    const party = pick(PARTIES);
    const status = daysAgo < 7 ? pick(['PENDING', 'DISPATCHED']) : pick(STATUSES);
    txs.push({
      date: d,
      invoiceNo: `MG${String(800 + i).padStart(4, '0')}`,
      sellingParty: party,
      partyKey: normalizeParty(party),
      transport: pick(TRANSPORTERS),
      item,
      packing: `${packs} X ${kgPerPack} KGS`,
      qty: packs * kgPerPack, // quantity in kg; prices are per kg
      purchasedParty: pick(SUPPLIERS),
      warehouse: pick(WAREHOUSES),
      purchasePrice,
      sellingPrice,
      salesPerson: pick(SALES_PEOPLE),
      status,
      remarks: status === 'CANCELLED' ? 'Cancelled by customer' : null,
      createdById,
    });
  }
  await prisma.transaction.createMany({ data: txs });
  console.log('• Created 50 transactions.');
}

// ================================================================ FMS orders
// Demo orders are SIMULATED in memory (much faster than running the engine
// hundreds of times against a cloud database) using exactly the same rules:
// each step has a start, a finish, who did it and On time / Late.

/**
 * @param plan.target   step the order is currently on (or ORDER_STEPS.length = completed)
 * @param plan.lost     {reason, remark} → lost at the decision step
 * @param plan.elapsed  how far into the CURRENT step we are, as a fraction of its planned time
 *                      (> 1 means it is late right now)
 */
function simulateOrder(plan, people, now) {
  const lastDone = plan.lost ? ORDER_DECISION_STEP : Math.min(plan.target, ORDER_STEPS.length) - 1;
  // How long each finished step took: mostly on time, some late.
  const took = ORDER_STEPS.map((s, i) =>
    i === 0 ? 0 : s.hours * (0.25 + rand() * (rand() < 0.2 ? 1.6 : 0.8))
  );
  const current = !plan.lost && plan.target < ORDER_STEPS.length ? ORDER_STEPS[plan.target] : null;
  const currentElapsed = current ? current.hours * plan.elapsed * HOUR : between(2, 400) * HOUR;

  let total = currentElapsed;
  for (let i = 1; i <= lastDone; i++) total += took[i] * HOUR;
  let t = now - total;
  const createdAt = new Date(t);

  const logs = [];
  for (let i = 0; i <= lastDone; i++) {
    const st = ORDER_STEPS[i];
    const startedAt = new Date(t);
    t += took[i] * HOUR;
    const doneAt = new Date(t);
    const by = st.owner === 'Sales' || st.owner === 'CRM' ? people.sales : people.admin;
    logs.push({
      kind: 'ORDER',
      stepNo: i,
      stage: st.stage,
      stepName: st.name,
      owner: st.owner,
      plannedHours: st.hours,
      startedAt,
      doneAt,
      doneById: by.id,
      doneByName: by.name,
      result: resultFor(startedAt, st.hours, doneAt),
    });
  }
  if (current) {
    logs.push({
      kind: 'ORDER',
      stepNo: plan.target,
      stage: current.stage,
      stepName: current.name,
      owner: current.owner,
      plannedHours: current.hours,
      startedAt: new Date(t),
    });
  }
  return {
    createdAt,
    logs,
    status: plan.lost ? 'LOST' : current ? 'ACTIVE' : 'COMPLETED',
    currentStep: plan.lost ? ORDER_DECISION_STEP : Math.min(plan.target, ORDER_STEPS.length - 1),
    stepStartedAt: plan.lost ? logs.at(-1).startedAt : new Date(t),
    lostAt: plan.lost ? logs.at(-1).doneAt : null,
  };
}

async function seedOrders() {
  if ((await prisma.order.count()) > 0) {
    console.log('• FMS orders already exist — skipped.');
    return;
  }
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' }, orderBy: { id: 'asc' } });
  const sales =
    (await prisma.user.findFirst({ where: { role: 'SALES' }, orderBy: { id: 'asc' } })) ?? admin;
  const people = { admin, sales };
  const invoiceStep = ORDER_STEPS.findIndex((s) => s.type === 'invoice');
  const now = Date.now();

  // 25 active orders spread over every stage. `elapsed` > 1 = late right now.
  const active = [
    [1, 0.3],
    [1, 1.6],
    [2, 0.5],
    [3, 0.9],
    [4, 0.4],
    [4, 1.3],
    [4, 0.85],
    [5, 0.2],
    [6, 2.5],
    [7, 0.6],
    [8, 0.95],
    [9, 0.3],
    [9, 1.2],
    [10, 0.5],
    [11, 0.4],
    [12, 1.8],
    [13, 0.7],
    [14, 0.3],
    [15, 0.8],
    [16, 1.4],
    [17, 0.5],
    [18, 0.2],
    [18, 1.1],
    [2, 0.1],
    [11, 0.9],
  ].map(([target, elapsed]) => ({ target, elapsed }));
  const lost = [
    ['Price too high', 'Competitor quoted ₹3/kg less'],
    ['Price too high', ''],
    ['Went to competitor', 'Old supplier matched our rate'],
    ['Delivery time too long', 'Needed material in 2 days'],
    ['No response from customer', 'Followed up 3 times'],
    ['Spec / grade mismatch', 'Wanted 99.9% purity'],
    ['Credit terms not agreed', 'Asked for 90 days'],
  ].map(([reason, remark]) => ({ lost: { reason, remark } }));
  const completed = Array.from({ length: 6 }, () => ({ target: ORDER_STEPS.length }));
  const plans = [...completed, ...lost, ...active];

  let code = 1000;
  let invoice = 940;
  const allLogs = [];
  for (const [n, plan] of plans.entries()) {
    const sim = simulateOrder(plan, people, now);
    const [item, , , , kgPerPack] = pick(ITEMS);
    const packs = between(2, 16);
    // The first two delivered orders belong to the demo customer "sunrise",
    // so the customer portal has delivered orders (and a complaint) to show.
    const party = n < 2 ? PARTIES[0] : pick(PARTIES);
    const hasInvoice =
      sim.status === 'COMPLETED' || (sim.status === 'ACTIVE' && sim.currentStep > invoiceStep);
    code += 1;
    const order = await prisma.order.create({
      data: {
        code: `ENQ-${code}`,
        createdAt: sim.createdAt,
        party,
        partyKey: normalizeParty(party),
        item,
        packing: `${packs} X ${kgPerPack} KGS`,
        qty: packs * kgPerPack,
        unit: 'kg',
        source: pick(LISTS.sources),
        salesPerson: pick(SALES_PEOPLE),
        invoiceNo: hasInvoice ? `MG0${(invoice += 1)}` : null,
        status: sim.status,
        currentStep: sim.currentStep,
        stepStartedAt: sim.stepStartedAt,
        lostReason: plan.lost?.reason ?? null,
        lostRemark: plan.lost?.remark || null,
        lostAt: sim.lostAt,
      },
    });
    for (const l of sim.logs) allLogs.push({ ...l, recordId: order.id });
  }
  await prisma.stepLog.createMany({ data: allLogs });
  await prisma.counter.upsert({
    where: { name: 'order' },
    update: { value: code },
    create: { name: 'order', value: code },
  });
  await prisma.counter.upsert({
    where: { name: 'complaint' },
    update: {},
    create: { name: 'complaint', value: 300 },
  });
  console.log(
    `• Created ${plans.length} FMS orders: ${active.length} active, ${lost.length} lost, ${completed.length} completed.`
  );
}

// ================================================================ complaints
// 5 demo complaints at different steps, linked to invoices of delivered orders.
async function seedComplaints() {
  if ((await prisma.complaint.count()) > 0) {
    console.log('• Complaints already exist — skipped.');
    return;
  }
  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' }, orderBy: { id: 'asc' } });
  const sales =
    (await prisma.user.findFirst({ where: { role: 'SALES' }, orderBy: { id: 'asc' } })) ?? admin;
  const delivered = await prisma.order.findMany({
    where: { invoiceNo: { not: null } },
    orderBy: { id: 'asc' },
    take: 5,
  });
  const now = Date.now();
  const STEPS = COMPLAINT_STEP_LIST;
  const MD_STEP = STEPS.findIndex((s) => s.type === 'decision');

  // [current step (STEPS.length = closed), priority, elapsed fraction of current step, issue, description]
  const plans = [
    [
      1,
      'AWAITING_MD',
      0.5,
      'Packing damaged / leakage',
      'One drum leaking from the cap on arrival.',
    ],
    [
      MD_STEP,
      'AWAITING_MD',
      1.5,
      'Quality / purity issue',
      'Batch looks hazy, customer asking for fresh COA.',
    ],
    [3, 'CRITICAL', 0.9, 'Quantity short', 'Received 14 bags instead of 16.'],
    [4, 'NORMAL', 0.4, 'Documents (COA / invoice)', 'COA not attached with the invoice copy.'],
    [
      STEPS.length,
      'NORMAL',
      0,
      'Late delivery',
      'Material reached 2 days after the promised date.',
    ],
  ];

  let code = 300;
  const allLogs = [];
  for (const [i, [target, priority, elapsed, issue, description]] of plans.entries()) {
    const ref = delivered[i % Math.max(delivered.length, 1)];
    const party = ref?.party ?? PARTIES[i];
    const hrs = (st) => (priority === 'CRITICAL' && st.critHours ? st.critHours : st.hours);
    const lastDone = Math.min(target, STEPS.length) - 1;
    const took = STEPS.map((st, n) => (n === 0 ? 0 : hrs(st) * (0.3 + rand() * 0.8)));
    const current = target < STEPS.length ? STEPS[target] : null;
    let total = current ? hrs(current) * elapsed * HOUR : between(24, 120) * HOUR;
    for (let n = 1; n <= lastDone; n++) total += took[n] * HOUR;
    let t = now - total;
    const createdAt = new Date(t);

    const logs = [];
    for (let n = 0; n <= lastDone; n++) {
      const st = STEPS[n];
      const startedAt = new Date(t);
      t += took[n] * HOUR;
      const doneAt = new Date(t);
      const by = n === 0 ? null : n === MD_STEP ? admin : sales;
      logs.push({
        kind: 'COMPLAINT',
        stepNo: n,
        stage: st.stage,
        stepName: st.name,
        owner: st.owner,
        plannedHours: hrs(st),
        startedAt,
        doneAt,
        doneById: by?.id ?? null,
        doneByName: by?.name ?? 'System',
        result: resultFor(startedAt, hrs(st), doneAt),
      });
    }
    if (current) {
      logs.push({
        kind: 'COMPLAINT',
        stepNo: target,
        stage: current.stage,
        stepName: current.name,
        owner: current.owner,
        plannedHours: hrs(current),
        startedAt: new Date(t),
      });
    }
    code += 1;
    const c = await prisma.complaint.create({
      data: {
        code: `CMP-${code}`,
        createdAt,
        invoiceNo: ref?.invoiceNo ?? `MG0${900 + i}`,
        party,
        partyKey: normalizeParty(party),
        contact: `98${between(10000000, 99999999)}`,
        item: ref?.item ?? pick(ITEMS)[0],
        issue,
        description,
        priority,
        status: current ? 'OPEN' : 'CLOSED',
        currentStep: current ? target : STEPS.length - 1,
        stepStartedAt: new Date(t),
      },
    });
    for (const l of logs) allLogs.push({ ...l, recordId: c.id });
  }
  await prisma.stepLog.createMany({ data: allLogs });
  await prisma.counter.upsert({
    where: { name: 'complaint' },
    update: { value: code },
    create: { name: 'complaint', value: code },
  });
  console.log(`• Created ${plans.length} complaints.`);
}

// ====================================================================== main
async function main() {
  if (force) {
    console.log('🧹 --force: wiping all tables…');
    await wipe();
  }
  const users = await seedUsers();
  const sales = await prisma.user.findFirst({ where: { role: 'SALES' } });
  await seedTransactions(sales?.id ?? null);
  await seedOrders();
  await seedComplaints();

  console.log('\n✅ Seed complete.\n');
  if (users) {
    console.log('   ┌──────────────────────────────────────────────────────────┐');
    console.log('   │  LOGINS — shown only once. Save them now!                │');
    console.log('   ├──────────────────────────────────────────────────────────┤');
    for (const u of users) {
      console.log(`   │  ${u.role.padEnd(9)} ${u.username.padEnd(10)} ${u.password.padEnd(35)} │`);
    }
    console.log('   └──────────────────────────────────────────────────────────┘');
    console.log('   Change the admin password after first login (Settings → Users, Phase 6).\n');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
