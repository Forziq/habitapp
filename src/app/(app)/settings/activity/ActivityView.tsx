"use client";

import { addDays, dublinParts } from "@/lib/day";
import { EmptyState } from "@/components/EmptyState";
import { TopBar } from "@/components/TopBar";
import type { ActivityItem } from "@/server/services/activity";
import { Row, Section } from "../ui";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/Dublin",
});

function dayHeading(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === addDays(today, -1)) return "Yesterday";
  return dateFormat.format(new Date(`${date}T12:00:00Z`));
}

function timeLabel(iso: string): string {
  const { hour, minute } = dublinParts(new Date(iso));
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function ActivityView({ today, activity }: { today: string; activity: ActivityItem[] }) {
  const groups: { date: string; items: ActivityItem[] }[] = [];
  for (const item of activity) {
    // After midnight but before the day ends, the calendar date is ahead of the app's today.
    const calendarDate = dublinParts(new Date(item.at)).date;
    const date = calendarDate > today ? today : calendarDate;
    const last = groups[groups.length - 1];
    if (last && last.date === date) last.items.push(item);
    else groups.push({ date, items: [item] });
  }

  return (
    <div className="space-y-6">
      <TopBar title="Activity" back={{ href: "/settings", label: "Settings" }} />
      {groups.length === 0 ? (
        <EmptyState message="No changes yet">
          <p className="text-footnote text-label-2">Changes made through the API or Claude show up here.</p>
        </EmptyState>
      ) : (
        groups.map(({ date, items }) => (
          <Section key={date} title={dayHeading(date, today)}>
            {items.map((item) => (
              <Row key={item.id} className="flex-col items-stretch gap-0.5 py-3">
                <span className="text-body break-words">{item.summary}</span>
                <span className="text-footnote text-label-2">
                  {item.tokenName} · {item.source === "mcp" ? "MCP" : "API"} · {timeLabel(item.at)}
                </span>
              </Row>
            ))}
          </Section>
        ))
      )}
    </div>
  );
}
