// The settings schema of Egor's Chrome extension, copied word for word from its src/lib/config/schema.ts so that
// both sides check settings the same way. Copy it again when it changes there.
import { z } from 'zod';

export const RULE_IDS = [
  'max_position_size',
  'max_trades_per_session',
  'cooldown_after_losses',
  'daily_loss_limit',
  'max_open_positions',
  'trading_hours',
  'reentry_same_token',
  'late_entry',
] as const;
export const RuleIdSchema = z.enum(RULE_IDS);
export type RuleId = z.infer<typeof RuleIdSchema>;

const positive = z.number().finite().positive();
const count = z.number().int().min(1);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM');
const pct = z.number().finite().min(0).max(100);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected #RRGGBB');

const ruleBase = { name: z.string().trim().min(1).max(60), enabled: z.boolean() };

export const RULE_SCHEMAS = {
  max_position_size: z.object({
    id: z.literal('max_position_size'),
    ...ruleBase,
    params: z.object({ maxSol: positive }),
  }),
  max_trades_per_session: z.object({
    id: z.literal('max_trades_per_session'),
    ...ruleBase,
    params: z.object({ maxTrades: count }),
  }),
  cooldown_after_losses: z.object({
    id: z.literal('cooldown_after_losses'),
    ...ruleBase,
    params: z.object({ losses: count, minutes: count }),
  }),
  daily_loss_limit: z.object({
    id: z.literal('daily_loss_limit'),
    ...ruleBase,
    params: z.object({ maxLossSol: positive }),
  }),
  max_open_positions: z.object({
    id: z.literal('max_open_positions'),
    ...ruleBase,
    params: z.object({ maxOpen: count }),
  }),
  trading_hours: z.object({
    id: z.literal('trading_hours'),
    ...ruleBase,
    params: z.object({ start: clock, end: clock }),
  }),
  reentry_same_token: z.object({
    id: z.literal('reentry_same_token'),
    ...ruleBase,
    params: z.object({ minutes: count }),
  }),
  late_entry: z.object({
    id: z.literal('late_entry'),
    ...ruleBase,
    params: z.object({ maxAbovePct: positive }),
  }),
} as const;

export const RuleSchema = z.discriminatedUnion('id', [
  RULE_SCHEMAS.max_position_size,
  RULE_SCHEMAS.max_trades_per_session,
  RULE_SCHEMAS.cooldown_after_losses,
  RULE_SCHEMAS.daily_loss_limit,
  RULE_SCHEMAS.max_open_positions,
  RULE_SCHEMAS.trading_hours,
  RULE_SCHEMAS.reentry_same_token,
  RULE_SCHEMAS.late_entry,
]);
export type Rule = z.infer<typeof RuleSchema>;
export type RuleOf<I extends RuleId> = Extract<Rule, { id: I }>;

// The rule set is fixed: exactly one of each id, none added or removed.
export const RulesSchema = z
  .array(RuleSchema)
  .length(RULE_IDS.length)
  .refine((rules) => RULE_IDS.every((id) => rules.some((r) => r.id === id)), {
    message: 'Rules must contain each fixed rule id exactly once',
  });

// Public Solana address (base58, 32–44 chars) or empty. A 64-byte secret key
// encodes to ~88 chars, so it can never pass this check.
export const WalletAddressSchema = z
  .string()
  .trim()
  .regex(/^([1-9A-HJ-NP-Za-km-z]{32,44})?$/, 'Expected a public Solana address');

/** Alert categories the owner can switch off one by one (spec §12.2). */
export const ALERT_CATEGORIES = ['entry', 'exit', 'recap', 'j7Paused', 'readerBroken'] as const;
export type AlertCategory = (typeof ALERT_CATEGORIES)[number];
/** Every toast kind: the alert categories plus the copy toast. */
export const TOAST_KINDS = [...ALERT_CATEGORIES, 'copy'] as const;
export type ToastKind = (typeof TOAST_KINDS)[number];

const j7Minutes = z.number().int().min(2).max(240);
const toastSeconds = z.number().int().min(2).max(120);

/** Placeholders an alert message may use (spec §12.6); any other `{…}` is refused. */
export const ALERT_PLACEHOLDERS = ['token', 'value', 'limit', 'held'] as const;
const alertPct = z.number().finite().gt(0).max(100);
export const AlertConditionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('drop_from_high'), pct: alertPct }),
  z.object({ type: z.literal('profit_pct'), pct: z.number().finite().gt(0).max(100_000) }),
  z.object({ type: z.literal('profit_no_sells'), pct: z.number().finite().gt(0).max(100_000) }),
  z.object({ type: z.literal('loss_pct'), pct: alertPct }),
  z.object({ type: z.literal('held_minutes'), minutes: z.number().int().min(1).max(10_080) }),
  z.object({ type: z.literal('drop_from_peak'), pct: alertPct }),
]);
export type AlertCondition = z.infer<typeof AlertConditionSchema>;
export type AlertConditionType = AlertCondition['type'];
/** Entry alerts watch the open token page; every other condition is an exit reminder for a held position. */
export const ENTRY_CONDITIONS: readonly AlertConditionType[] = ['drop_from_high'];

export const AlertItemSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    kind: z.enum(['entry', 'exit']),
    enabled: z.boolean(),
    condition: AlertConditionSchema,
    message: z
      .string()
      .trim()
      .min(1)
      .max(140)
      .refine((m) => [...m.matchAll(/\{([^}]*)\}/g)].every((p) => (ALERT_PLACEHOLDERS as readonly string[]).includes(p[1] ?? '')), {
        message: `Unknown placeholder: use only ${ALERT_PLACEHOLDERS.map((p) => `{${p}}`).join(', ')}`,
      }),
  })
  .refine((a) => (a.kind === 'entry') === ENTRY_CONDITIONS.includes(a.condition.type), { message: 'The condition does not match the alert kind' });
export type AlertItem = z.infer<typeof AlertItemSchema>;

/** Placeholders the recap template may use (spec §12.7). */
export const RECAP_PLACEHOLDERS = ['token', 'pageTime', 'decision', 'belowHigh', 'size', 'held', 'peak', 'low', 'result'] as const;
export const RecapTemplateSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((m) => [...m.matchAll(/\{([^}]*)\}/g)].every((p) => (RECAP_PLACEHOLDERS as readonly string[]).includes(p[1] ?? '')), {
    message: `Unknown placeholder: use only ${RECAP_PLACEHOLDERS.map((p) => `{${p}}`).join(', ')}`,
  });

export const AlertsSchema = z.object({
  categories: z.object({ entry: z.boolean(), exit: z.boolean(), recap: z.boolean(), j7Paused: z.boolean(), readerBroken: z.boolean() }),
  toastSeconds: z.object({
    entry: toastSeconds,
    exit: toastSeconds,
    recap: toastSeconds,
    j7Paused: toastSeconds,
    readerBroken: toastSeconds,
    copy: toastSeconds,
  }),
  /** The trade recap toast's text (spec §12.7). */
  recapTemplate: RecapTemplateSchema,
  /** Entry alerts and exit reminders, one editable list (spec §12.6). */
  items: z
    .array(AlertItemSchema)
    .max(40)
    .refine((items) => new Set(items.map((i) => i.id)).size === items.length, { message: 'Alert ids must be unique' }),
});
export type AlertsConfig = z.infer<typeof AlertsSchema>;

export const StabilitySchema = z.object({
  /** Passes while the biggest drop inside the window is under `pct`. */
  maxDrop: z.object({ enabled: z.boolean(), pct: z.number().finite().gt(0).max(100), windowMinutes: z.number().int().min(1).max(60) }),
  /** Passes when the price is at least `pct` below the high since page open. */
  minBelowHigh: z.object({ enabled: z.boolean(), pct: z.number().finite().gt(0).max(100) }),
});
export type StabilityConfig = z.infer<typeof StabilitySchema>;

export const ExtensionConfigSchema = z.object({
  version: z.number().int().min(0),
  wallet: z.object({ address: WalletAddressSchema }),
  rpc: z.object({
    heliusApiKey: z.string().trim().max(100),
    /** Helius credits per Europe/Dublin day; price reads stop at it, the wallet poll does not (spec §12.4). */
    dailyCreditCap: z.number().int().min(1000).max(100_000),
  }),
  session: z.object({
    timezone: z.literal('Europe/Dublin'),
    dayStartHour: z.number().int().min(0).max(23),
    sessionGapMinutes: count,
    breakevenPct: z.number().finite().min(0).max(100),
  }),
  rules: RulesSchema,
  badge: z.object({
    devHoldingMaxPct: pct,
    top10MaxPct: pct,
    bundleMaxPct: pct,
    freshHoldingMaxPct: pct,
    sniperMaxPct: pct,
    duplicateTickerMax: z.number().int().min(0),
    /** Token-page price checks (spec §12.5); local until the journal stores them (E44). */
    stability: StabilitySchema,
  }),
  strategies: z.array(z.string().trim().min(1).max(40)).max(5),
  /** Off: no chips on Terminal and no strategy on captures or passes; the names are kept. */
  strategiesEnabled: z.boolean(),
  j7: z.object({
    enabled: z.boolean(),
    windowMinutes: count,
    colors: z.object({ first: hexColor, other: hexColor, lowestRisk: hexColor }),
    showCaStrip: z.boolean(),
    autoCopyAll: z.boolean(),
    /** Connected this long, then `silentMinutes` without a new post, gives the "may be paused" toast (spec §12.9). */
    pausedAfterMinutes: j7Minutes,
    silentMinutes: j7Minutes,
  }),
  alerts: AlertsSchema,
});
export type ExtensionConfig = z.infer<typeof ExtensionConfigSchema>;
