"use client";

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
    <div role="group" aria-label="Filter by token" className="flex gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] max-desk:-mx-4 max-desk:px-4">
      <Chip selected={filter === undefined} onClick={() => choose(undefined)}>All</Chip>
      {tokens.map((token) => (
        <Chip key={token.id} selected={filter === token.id} onClick={() => choose(token.id)}>{token.name}</Chip>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <PhoneHeader title="Activity" />
      <div className="flex items-end justify-between gap-4">
        <div className="shrink-0 max-desk:hidden">
          <h2 className="text-title">Activity</h2>
          <p className="text-small mt-1 text-ink-2">Changes made through tokens. Times in Irish time.</p>
        </div>
        {filters}
      </div>

      {items.length === 0 ? (
        <EmptyState title="No changes yet" message="Changes made by Claude or through the API show up here." />
      ) : (
        <>
          <div className="space-y-4 desk:hidden">
            {[...days].map(([date, entries]) => (
              <Section key={date} title={dayLabel(date, now)}>
                {entries.map((item) => (
                  <Row key={item.id} className="items-start! py-3!">
                    <span className="text-data w-11 shrink-0 pt-px text-ink-3">{instantParts(item.at).time}</span>
                    <span className="text-control min-w-0 flex-1 break-words">
                      {item.summary}
                      <span className="text-small mt-0.5 block text-ink-2">{item.tokenName}</span>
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
            <Button variant="quiet" disabled={loading} onClick={() => load(filter, items[items.length - 1].id)}>
              Load older
            </Button>
          )}
        </>
      )}
    </div>
  );
}
