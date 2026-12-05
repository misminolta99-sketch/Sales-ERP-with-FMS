// Turns database rows into the JSON the staff screens use.
// (The customer portal in Phase 4 has its own, much smaller version.)

export function serializeLog(l) {
  return {
    id: l.id,
    stepNo: l.stepNo,
    stage: l.stage,
    stepName: l.stepName,
    owner: l.owner,
    plannedHours: l.plannedHours,
    startedAt: l.startedAt,
    doneAt: l.doneAt,
    doneByName: l.doneByName,
    result: l.result,
  };
}

export function serializeOrder(o, logs = []) {
  return {
    id: o.id,
    code: o.code,
    createdAt: o.createdAt,
    party: o.party,
    item: o.item,
    packing: o.packing,
    qty: o.qty == null ? null : Number(o.qty), // Prisma Decimal → plain number
    unit: o.unit,
    source: o.source,
    salesPerson: o.salesPerson,
    invoiceNo: o.invoiceNo,
    status: o.status,
    currentStep: o.currentStep,
    stepStartedAt: o.stepStartedAt,
    lostReason: o.lostReason,
    lostRemark: o.lostRemark,
    lostAt: o.lostAt,
    log: logs.map(serializeLog),
  };
}

/** Loads the step logs for many records in ONE query and groups them by record. */
export async function logsByRecord(db, kind, ids) {
  if (!ids.length) return new Map();
  const rows = await db.stepLog.findMany({
    where: { kind, recordId: { in: ids } },
    orderBy: [{ stepNo: 'asc' }, { id: 'asc' }],
  });
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.recordId)) map.set(r.recordId, []);
    map.get(r.recordId).push(r);
  }
  return map;
}

export function serializeComplaint(c, logs = []) {
  return {
    id: c.id,
    code: c.code,
    createdAt: c.createdAt,
    invoiceNo: c.invoiceNo,
    party: c.party,
    contact: c.contact,
    item: c.item,
    issue: c.issue,
    description: c.description,
    priority: c.priority,
    status: c.status,
    currentStep: c.currentStep,
    stepStartedAt: c.stepStartedAt,
    updatedAt: c.updatedAt,
    log: logs.map(serializeLog),
  };
}
