import { z } from "zod";
export const role = z.enum(["customer", "viewer", "operator", "supervisor"]);
export const identity = z.object({
  role,
  actor: z.string(),
  conversation: z.uuid().nullable(),
  environment: z.string(),
  tenant: z.string(),
});
export type Identity = z.infer<typeof identity>;
export const command = z.strictObject({
  clientMessageId: z.uuid(),
  text: z.string().trim().min(1).max(4000),
  revision: z.int().nonnegative().optional(),
  version: z.int().nonnegative().optional(),
});
export const chatMessage = z.object({
  id: z.uuid(),
  clientId: z.uuid().nullable(),
  sequence: z.int(),
  text: z.string(),
  sender: z.enum(["CUSTOMER", "AGENT", "HUMAN"]),
  at: z.string(),
});
export type ChatMessage = z.infer<typeof chatMessage>;
export const thread = z.object({
  messages: z.array(chatMessage),
  state: z.string(),
  owner: z.string(),
  language: z.string(),
  version: z.int(),
  revision: z.int(),
  busy: z.boolean(),
  processing: z.boolean(),
  hasMore: z.boolean(),
  choices: z.array(z.object({ label: z.string(), text: z.string() })),
  dates: z.array(z.string()),
  slots: z.record(z.string(), z.array(z.string())),
  prepaid: z.boolean(),
  verification: z.string(),
  cursor: z.string().nullable(),
});
export type Thread = z.infer<typeof thread>;

const eventFields = {
  eventId: z.uuid(),
  cursor: z.uuid(),
  aggregateId: z.string(),
  version: z.int(),
  occurredAt: z.iso.datetime(),
  payload: z.strictObject({}),
};
export const portalEvent = z.object({
  ...eventFields,
  type: z.enum([
    "message.committed",
    "case.changed",
    "ownership.changed",
    "action.changed",
    "timeline.appended",
    "reminder.changed",
    "metrics.invalidated",
  ] as const),
});
export const filters = z.strictObject({
  search: z.string().max(100).optional(),
  status: z.string().max(40).optional(),
  reason: z.string().max(48).optional(),
  language: z.string().max(20).optional(),
  brand: z.string().max(100).optional(),
  owner: z.string().max(60).optional(),
  verification: z.string().max(30).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  view: z.enum(["review", "mine", "unassigned"]).optional(),
  page: z.int().min(1).max(10000).default(1),
  metric: z
    .enum([
      "contacted",
      "resolved",
      "rescued",
      "returned",
      "timed",
      "reattempt",
    ])
    .optional(),
});
export type Filters = z.infer<typeof filters>;
export const caseRow = z.object({
  id: z.uuid(),
  conversation: z.uuid().nullable(),
  awb: z.string(),
  brand: z.string().nullable(),
  reason: z.string(),
  language: z.string(),
  status: z.string(),
  owner: z.string(),
  actor: z.string().nullable(),
  fence: z.number(),
  verification: z.string(),
  activity: z.string(),
  opened: z.string(),
  next: z.string(),
  review: z.boolean(),
  blocked: z.boolean(),
  shipmentState: z.string().nullable(),
  reminder: z.string().nullable(),
  unattended: z.boolean(),
});
export type CaseRow = z.infer<typeof caseRow>;
const count = z.int().nonnegative();
const rate = z.number().min(0).max(100).nullable();
export const scorecard = z.object({
  asOf: z.iso.datetime(),
  days: z.int().positive(),
  environment: z.string(),
  eligible: count,
  excluded: count,
  contacted: count,
  coverage: rate,
  resolved: count,
  confirmedReturns: count,
  addresses: count,
  optOuts: count,
  escalated: count,
  scheduled: count,
  timed: count,
  median: z.number().nullable(),
  p90: z.number().nullable(),
  matured: count,
  observing: count,
  unknown: count,
  rescued: count,
  returned: count,
  rescueRate: rate,
  returnRate: rate,
  reattempt: count,
  completed: count,
  successRate: rate,
  deliveryAvailable: z.boolean(),
});
export type Scorecard = z.infer<typeof scorecard>;
export type Listing = {
  metrics: Scorecard;
  identity: Identity;
  items: CaseRow[];
  total: number;
  page: number;
  cursor: string | null;
  options: Record<string, string[]>;
};
