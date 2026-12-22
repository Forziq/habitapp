"use client";

import { Activity as ActivityIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { DataTable } from "@/components/DataTable";
import { EmptyState } from "@/components/EmptyState";
import { dayLabel, instantParts } from "@/lib/dates";
import { loadActivity } from "@/server/actions/activity";
import type { ActivityItem, ActivityPage } from "@/server/services/activity";
import { PhoneHeader, Row, Section } from "../ui";

const COLUMNS = [
  { label: "When", className: "w-[19%]" },
  { label: "Change", className: "w-[43%]" },
  { label: "Token", className: "w-[17%]" },
  { label: "Via", className: "w-[21%]" },
];

type Props = { now: number; page: ActivityPage; tokens: { id: number; name: string }[] };

export function ActivityView({ now, page, tokens }: Props) {
  const [{ items, more }, setLoaded] = useState(page);
  const [filter, setFilter] = useState<number | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const request = useRef(0);

  async function load(tokenId: number | undefined, before?: number) {
    const id = ++request.current;
    setLoading(true);
    const next = await loadActivity({ tokenId, before });
    if (id !== request.current) return; // another filter was picked meanwhile
    setLoaded((current) => (before === undefined ? next : { items: [...current.items, ...next.items], more: next.more }));
    setLoading(false);
  }

  function choose(tokenId: number | undefined) {
    setFilter(tokenId);
    void load(tokenId);
  }

  const days = new Map<string, ActivityItem[]>();
  for (const item of items) {
    const { date } = instantParts(item.at);
    days.set(date, [...(days.get(date) ?? []), item]);
  }

  const filters = tokens.length > 1 && (
    <div role="group" aria-label="Filter by token" className="flex flex-wrap gap-2">
      <Chip selected={filter === undefined} onClick={() => choose(undefined)}>All</Chip>
      {tokens.map((token) => (
        <Chip key={token.id} selected={filter === token.id} onClick={() => choose(token.id)}>{token.name}</Chip>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="Activity" />
      {filters}

      {items.length === 0 ? (
        <EmptyState icon={ActivityIcon} title="No changes yet" message="What Claude or a Shortcut changes shows up here." />
      ) : (
        <>
          <div className="flex flex-col gap-6 desk:hidden">
            {[...days].map(([date, entries]) => (
              <Section key={date} title={dayLabel(date, now)} aside={<span className="mono">{entries.length}</span>}>
                {entries.map((item) => (
                  <Row key={item.id} className="items-start! py-3!">
                    <span className="mono w-11 shrink-0 pt-px text-[0.8125rem] text-ink-2">{instantParts(item.at).time}</span>
                    <span className="min-w-0 flex-1 text-control font-medium wrap-anywhere">
                      {item.summary}
                      <span className="text-small mt-0.5 block font-normal text-ink-2">{item.tokenName}</span>
                    </span>
                  </Row>
                ))}
              </Section>
            ))}
          </div>
          <DataTable
            label="Activity"
            columns={COLUMNS}
            className="max-desk:hidden"
            rows={items.map((item) => {
              const { date, time } = instantParts(item.at);
              return {
                key: item.id,
                cells: [
                  <span key="when" className="text-data font-normal text-ink-2">{dayLabel(date, now)} {time}</span>,
                  <span key="change" className="break-words text-ink">{item.summary}</span>,
                  item.tokenName,
                  <span key="via" className="text-data">{item.via}</span>,
                ],
              };
            })}
          />
          {more && (
            <Button variant="quiet" working={loading} onClick={() => load(filter, items[items.length - 1].id)}>
              {loading ? "Loading…" : "Load older"}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
