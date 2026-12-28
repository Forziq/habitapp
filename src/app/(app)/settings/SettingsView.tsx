import { Activity, Bell, Calendar, ChartCandlestick, Database, KeyRound, Palette, Plug, Sparkles, Wallet, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/Badge";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { timeAgo } from "@/lib/dates";
import type { SettingsView as SettingsData } from "@/server/queries";
import { GeneralSection } from "./GeneralSection";
import { RowIcon } from "./ui";

/** What the trading pages show first. */
const LEADS = { rules: "Rules first", r: "R first", money: "Money first" };
const THEMES = { system: "Device", light: "Light", dark: "Dark" };

/** One page of groups, each row saying its current value. On desktop it is the General pane and the nav beside it opens the rest. */
export function SettingsView({ now, demo, settings, passkeys, notifications, calendars, queued, solana, tokenNames, lastChangeAt }: SettingsData) {
  const kinds = [settings.morningOn, settings.streakAlertOn, settings.reviewOn].filter(Boolean).length;
  const row = (href: string, Icon: LucideIcon, title: string, value: string | number) => (
    <ListRow prefetch href={href} leading={<RowIcon Icon={Icon} />} title={title} after={<span className="shrink-0 text-sm text-ink-2">{value}</span>} />
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="desk:hidden">
        <PageHeader title="Settings" back={{ href: "/track", label: "Track" }} beside={demo && <Badge tone="dashed">Demo</Badge>} />
      </div>
      <Section label="Your day">
        <GeneralSection settings={settings} />
      </Section>
      <Section label="App" className="desk:hidden">
        <ListGroup label="App">
          {row("/settings/appearance", Palette, "Appearance", THEMES[settings.theme])}
          {row("/settings/notifications", Bell, "Notifications", notifications.devices.length === 0 || kinds === 0 ? "Off" : "On")}
          {row("/settings/calendar", Calendar, "Calendars", calendars.length || "None")}
          {row("/settings/ai", Sparkles, "AI", queued > 0 ? `${queued} queued` : "")}
          {row("/settings/trading", ChartCandlestick, "Trading", LEADS[settings.tradingLead])}
          {row("/settings/solana", Wallet, "Solana wallet", solana ? "On" : "None")}
        </ListGroup>
      </Section>
      <Section label="Access" className="desk:hidden">
        <ListGroup label="Access">
          {row("/settings/integrations", Plug, "Integrations", tokenNames.length === 0 ? "No tokens" : `${tokenNames.length} ${tokenNames.length === 1 ? "token" : "tokens"}`)}
          {row("/settings/activity", Activity, "Activity", lastChangeAt ? timeAgo(lastChangeAt, now) : "None yet")}
          {row("/settings/sign-in", KeyRound, "Sign-in", demo ? "Demo" : passkeys.length === 0 ? "Password" : `${passkeys.length} ${passkeys.length === 1 ? "passkey" : "passkeys"}`)}
          {row("/settings/data", Database, "Data", "")}
        </ListGroup>
      </Section>
      <Section label="Credits">
        <div className="flex flex-col items-start gap-2 px-1">
          <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer" className="-my-2 flex min-h-11 items-center rounded-lg">
            {/* eslint-disable-next-line @next/next/no-img-element -- TMDB's own logo, which may not be changed */}
            <img src="/credits/tmdb.svg" alt="TMDB" width={108} height={14} />
          </a>
          <p className="text-small text-ink-2">This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.</p>
        </div>
      </Section>
    </div>
  );
}
