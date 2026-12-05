// =============================================================================
// FMS configuration — the SINGLE source of truth for every step.
//
// The React app downloads this from GET /api/fms/config and builds all stage
// cards, steps and timelines from it. To rename a step, change an owner or its
// planned hours, edit ONLY this file and restart the server.
//
// ⚠️  Adding/removing/re-ordering steps changes step numbers. Records already in
//     the middle of the flow keep their old step number, so do that only when no
//     orders are in progress — or ask for help.
// =============================================================================

// Order stages. Each step: [step name, owner, planned hours, type?]
//   type 'decision' → Won / Lost buttons instead of Done
//   type 'invoice'  → asks for the invoice number when marked Done
export const ORDER_STAGES = [
  {
    name: 'Enquiry',
    steps: [
      ['Log enquiry', 'Sales', 2],
      ['Requirement & feasibility', 'Sales', 24],
    ],
  },
  {
    name: 'Quotation',
    steps: [
      ['Prepare quotation', 'Sales', 24],
      ['Send quotation', 'Sales', 4],
      ['Follow-up & decision', 'Sales', 72, 'decision'],
    ],
  },
  {
    name: 'PO Received',
    steps: [
      ['Receive PO', 'Sales', 24],
      ['Create sales order', 'Accounts', 4],
      ['Credit / payment check', 'Accounts', 8],
    ],
  },
  {
    name: 'Stock / Procurement',
    steps: [
      ['Stock check', 'Stores', 4],
      ['Purchase if short', 'Purchase', 72],
      ['Material ready', 'Stores', 24],
    ],
  },
  {
    name: 'Packing & QC',
    steps: [
      ['Packing & labelling', 'Stores', 8],
      ['QC check & COA', 'QC', 8],
    ],
  },
  {
    name: 'Dispatch',
    steps: [
      ['Client confirmation', 'CRM', 4],
      ['Invoice', 'Accounts', 4, 'invoice'],
      ['Transport arranged', 'Dispatch', 8],
      ['Loading & gate pass', 'Dispatch', 4],
      ['Docket + invoice to client', 'CRM', 4],
    ],
  },
  {
    name: 'Delivered',
    steps: [['Delivery confirmation', 'CRM', 48]],
  },
];

// What customers see in the portal — one label per order stage, same order.
export const CUSTOMER_STAGE_LABELS = [
  'Enquiry received',
  'Quotation',
  'Order confirmed',
  'Material arranged',
  'Packing & quality check',
  'Dispatched',
  'Delivered',
];

// Complaint steps. critHours = planned hours when the MD marks it Critical.
export const COMPLAINT_STEPS = [
  { name: 'Complaint logged', owner: 'System', hours: 0 },
  { name: 'Acknowledge customer', owner: 'CRM', hours: 4 },
  { name: 'MD review: critical?', owner: 'MD', hours: 8, type: 'decision' },
  { name: 'Investigation & action', owner: 'QC', hours: 48, critHours: 24 },
  { name: 'Resolution shared', owner: 'CRM', hours: 24 },
  { name: 'Customer confirmation & close', owner: 'CRM', hours: 48 },
];

export const LISTS = {
  lostReasons: [
    'Price too high',
    'Delivery time too long',
    'Product not available',
    'Went to competitor',
    'No response from customer',
    'Spec / grade mismatch',
    'Credit terms not agreed',
    'Other',
  ],
  issues: [
    'Quality / purity issue',
    'Quantity short',
    'Packing damaged / leakage',
    'Wrong product delivered',
    'Late delivery',
    'Documents (COA / invoice)',
    'Other',
  ],
  sources: ['Phone', 'WhatsApp', 'Email', 'Online', 'Visit'],
  salesPeople: ['Hemang Sir', 'Ramesh Sir', 'Chintan Sir', 'Anand Sir'],
  units: ['kg', 'L', 'MT', 'Nos'],
};

// ------------------------------------------------------- derived (do not edit)

/** Every order step in one flat list: step number = position in this list. */
export const ORDER_STEPS = ORDER_STAGES.flatMap((stage, stageIndex) =>
  stage.steps.map(([name, owner, hours, type]) => ({
    stageIndex,
    stage: stage.name,
    name,
    owner,
    hours,
    type: type || '',
  }))
).map((s, no) => ({ no, ...s }));

export const COMPLAINT_STEP_LIST = COMPLAINT_STEPS.map((s, no) => ({
  no,
  stageIndex: no,
  stage: 'Complaint',
  name: s.name,
  owner: s.owner,
  hours: s.hours,
  critHours: s.critHours ?? null,
  type: s.type || '',
}));

/** Index of the order "decision" step (Follow-up & decision). */
export const ORDER_DECISION_STEP = ORDER_STEPS.findIndex((s) => s.type === 'decision');

/** What GET /api/fms/config returns. */
export function publicConfig() {
  return {
    orderStages: ORDER_STAGES.map((s) => ({
      name: s.name,
      owners: [...new Set(s.steps.map((x) => x[1]))],
    })),
    orderSteps: ORDER_STEPS,
    complaintSteps: COMPLAINT_STEP_LIST,
    customerStageLabels: CUSTOMER_STAGE_LABELS,
    ...LISTS,
  };
}
