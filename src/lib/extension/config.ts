// The Chrome extension's settings as the journal keeps them: the extension's own schema without what never
// leaves the browser (wallet address, RPC key). Each section syncs by itself, and the newer save wins.
import { z } from "zod";
import { AlertsSchema, ExtensionConfigSchema, RULE_IDS, RulesSchema, type AlertItem, type Rule, type RuleId } from "./schema";

const shared = ExtensionConfigSchema.shape;

export const extensionConfigSchema = ExtensionConfigSchema.omit({ wallet: true, rpc: true }).extend({ version: z.number().int().min(1) });
export type ExtensionConfig = z.infer<typeof extensionConfigSchema>;
export type SessionConfig = ExtensionConfig["session"];

export const CONFIG_SECTIONS = ["session", "rules", "badge", "strategies", "alerts", "j7"] as const;
export type ConfigSection = (typeof CONFIG_SECTIONS)[number];

const sectionSchemas = {
  session: shared.session,
  rules: RulesSchema,
  badge: shared.badge,
  strategies: z.object({ strategies: shared.strategies, strategiesEnabled: shared.strategiesEnabled }),
  alerts: AlertsSchema,
  j7: shared.j7,
} satisfies Record<ConfigSection, z.ZodType>;

const instant = z.iso.datetime({ offset: true });
export type SectionTimes = Record<ConfigSection, string>;

const saved = <S extends ConfigSection>(section: S) => z.object({ value: sectionSchemas[section], updatedAt: instant });

/** PUT /api/ext/config: some sections, each with the time it was saved. */
export const configPut = z.object({
  sections: z
    .strictObject({ session: saved("session"), rules: saved("rules"), badge: saved("badge"), strategies: saved("strategies"), alerts: saved("alerts"), j7: saved("j7") })
    .partial()
    .refine((sections) => Object.keys(sections).length > 0, "Send at least one section."),
});
export type ConfigPut = z.infer<typeof configPut>;

/** The settings without their version, which is a column, and when each section was last saved. */
export type StoredConfig = Omit<ExtensionConfig, "version"> & { updatedAt: SectionTimes };

/** The config with one section replaced. Strategies are two fields of it. */
export function withSection(config: StoredConfig, section: ConfigSection, value: unknown): StoredConfig {
  return section === "strategies" ? { ...config, ...(value as object) } : { ...config, [section]: value };
}

const RULE_DEFAULTS: { [I in RuleId]: Extract<Rule, { id: I }> } = {
  max_position_size: { id: "max_position_size", name: "Max position size", enabled: true, params: { maxSol: 0.5 } },
  max_trades_per_session: { id: "max_trades_per_session", name: "Max trades per session", enabled: true, params: { maxTrades: 10 } },
  cooldown_after_losses: { id: "cooldown_after_losses", name: "Cooldown after losses", enabled: true, params: { losses: 2, minutes: 10 } },
  daily_loss_limit: { id: "daily_loss_limit", name: "Daily loss limit", enabled: true, params: { maxLossSol: 2.5 } },
  max_open_positions: { id: "max_open_positions", name: "Max open positions", enabled: true, params: { maxOpen: 3 } },
  trading_hours: { id: "trading_hours", name: "Trading hours", enabled: true, params: { start: "08:00", end: "23:00" } },
  reentry_same_token: { id: "reentry_same_token", name: "Re-entry same token", enabled: false, params: { minutes: 10 } },
  late_entry: { id: "late_entry", name: "Late entry", enabled: false, params: { maxAbovePct: 15 } },
};

const SINCE_ENTRY = "{token}: {value} since entry";
const ALERT_DEFAULTS: AlertItem[] = [
  { id: "entry-drop-high", kind: "entry", enabled: true, condition: { type: "drop_from_high", pct: 20 }, message: "{token}: {value} from the high since you opened this page" },
  { id: "exit-profit", kind: "exit", enabled: true, condition: { type: "profit_pct", pct: 50 }, message: SINCE_ENTRY },
  { id: "exit-profit-no-sells", kind: "exit", enabled: true, condition: { type: "profit_no_sells", pct: 100 }, message: `${SINCE_ENTRY}, no sells yet` },
  { id: "exit-loss", kind: "exit", enabled: true, condition: { type: "loss_pct", pct: 30 }, message: SINCE_ENTRY },
  { id: "exit-held", kind: "exit", enabled: true, condition: { type: "held_minutes", minutes: 30 }, message: "{token}: held {held}" },
  { id: "exit-drop-peak", kind: "exit", enabled: true, condition: { type: "drop_from_peak", pct: 25 }, message: "{token}: {value} from its peak since entry" },
];

const NEVER_SAVED = new Date(0).toISOString();

/**
 * The extension's own defaults. They count as never saved, so whatever Egor has set in the extension
 * is newer. The session is the journal's, so its time is now.
 */
export function defaultConfig(session: SessionConfig, now: Date): StoredConfig {
  return {
    session,
    rules: RULE_IDS.map((id) => RULE_DEFAULTS[id]),
    badge: {
      devHoldingMaxPct: 10,
      top10MaxPct: 30,
      bundleMaxPct: 20,
      freshHoldingMaxPct: 20,
      sniperMaxPct: 20,
      duplicateTickerMax: 0,
      stability: { maxDrop: { enabled: true, pct: 15, windowMinutes: 3 }, minBelowHigh: { enabled: false, pct: 20 } },
    },
    strategies: ["narrative", "tracked wallet bought", "early volume"],
    strategiesEnabled: true,
    j7: {
      enabled: false,
      windowMinutes: 30,
      colors: { first: "#3D6DFF", other: "#929296", lowestRisk: "#20D978" },
      showCaStrip: true,
      autoCopyAll: false,
      pausedAfterMinutes: 30,
      silentMinutes: 5,
    },
    alerts: {
      categories: { entry: true, exit: true, recap: true, j7Paused: true, readerBroken: true },
      toastSeconds: { entry: 15, exit: 15, recap: 20, j7Paused: 15, readerBroken: 30, copy: 4 },
      recapTemplate: "{token}: {pageTime} on page, decided in {decision}, bought {belowHigh} from the high, {size} SOL, held {held}, peak {peak}, low {low}, result {result}",
      items: ALERT_DEFAULTS,
    },
    updatedAt: { ...(Object.fromEntries(CONFIG_SECTIONS.map((section) => [section, NEVER_SAVED])) as SectionTimes), session: now.toISOString() },
  };
}
