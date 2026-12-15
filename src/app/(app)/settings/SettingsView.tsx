import { ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { timeAgo } from "@/lib/dates";
import type { SettingsView as SettingsData } from "@/server/queries";
import { CalendarSection } from "./CalendarSection";
import { ConnectedCalendars } from "./ConnectedCalendars";
import { GeneralSection } from "./GeneralSection";
import { NotificationsSection } from "./NotificationsSection";
import { DataSection, ErrorReportsSection, PasswordRow, SignOutButton } from "./SignInSection";
import { Section } from "./ui";

/** Phones: every setting on one page. On desktop this is the General pane and the nav opens the rest. */
export function SettingsView({ now, settings, passkeys, notifications, calendarUrl, calendars, tokenNames, lastChangeAt }: SettingsData) {
  const tokens = tokenNames.length === 0 ? "No tokens yet" : `${tokenNames.length} ${tokenNames.length === 1 ? "token" : "tokens"} · ${tokenNames.join(", ")}`;
  return (
    <div className="space-y-5">
      <div className="desk:hidden">
        <PageHeader title="Settings" />
      </div>
      <GeneralSection settings={settings} />
      <div className="space-y-5 desk:hidden">
        <NotificationsSection settings={settings} {...notifications} />
        <CalendarSection calendarUrl={calendarUrl} />
        <ConnectedCalendars now={now} calendars={calendars} />
        <Section title="Connections">
          <ListRow href="/settings/integrations" title="Integrations" subtitle={tokens} />
          <ListRow href="/settings/activity" title="Activity" subtitle={lastChangeAt ? `Last change ${timeAgo(lastChangeAt, now)}` : "No changes yet"} />
        </Section>
        <Section title="Sign-in">
          <ListRow
            href="/settings/sign-in"
            title="Passkeys"
            subtitle={passkeys.length > 0 ? passkeys.map((key) => key.name).join(", ") : "None yet"}
            after={<span className="mono text-small text-ink-3">{passkeys.length}</span>}
          />
          <PasswordRow />
        </Section>
        <DataSection />
        <ErrorReportsSection />
        <SignOutButton />
      </div>
    </div>
  );
}
