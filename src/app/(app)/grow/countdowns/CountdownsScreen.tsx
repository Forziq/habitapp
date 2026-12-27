"use client";

import { ArrowUpDown, Hourglass, Plus, Smartphone } from "lucide-react";
import { startTransition, useOptimistic, useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { SortableGroup } from "@/components/SortableGroup";
import { useToast } from "@/components/Toast";
import { useNow } from "@/components/useClock";
import { countdownState } from "@/lib/countdowns";
import { fullDate, longDate } from "@/lib/dates";
import { reorderCountdowns } from "@/server/actions/countdowns";
import type { CountdownView } from "@/server/services/countdowns";
import { CountdownFigure } from "./CountdownFigure";
import { CountdownSheet } from "./CountdownSheet";

const when = ({ next, time, yearly }: CountdownView, today: string) => [next.slice(0, 4) === today.slice(0, 4) ? longDate(next) : fullDate(next), time, yearly && "every year"].filter(Boolean).join(" · ");

/** Every countdown in Egor's order, and those that are over. */
export function CountdownsScreen({ today, now: serverNow, countdowns }: { today: string; now: number; countdowns: CountdownView[] }) {
  const toast = useToast();
  const now = useNow(serverNow);
  const [sheet, setSheet] = useState<{ countdown?: CountdownView } | null>(null);
  const [reordering, setReordering] = useState(false);
  const [listed, setOrder] = useOptimistic(countdowns, (state, ids: number[]) => [...ids.map((id) => state.find((one) => one.id === id)!), ...state.filter((one) => !ids.includes(one.id))]);
  const stateOf = (one: CountdownView) => countdownState(one, { now, today });
  const coming = listed.filter((one) => stateOf(one) !== "past");
  const past = countdowns.filter((one) => stateOf(one) === "past").sort((a, b) => b.date.localeCompare(a.date));

  function reorder(ids: number[]) {
    startTransition(async () => {
      setOrder(ids);
      const result = await reorderCountdowns(ids);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  const plus = <Plus aria-hidden strokeWidth={2} className="size-4.5" />;
  const add = () => setSheet({});
  const row = (one: CountdownView) => ({
    title: <span className="wrap-anywhere">{one.name}</span>,
    subtitle: (
      <>
        {when(one, today)}
        {one.onCockpit && stateOf(one) !== "past" && <span className="mt-1 block"><Badge>On Today</Badge></span>}
      </>
    ),
    after: <CountdownFigure countdown={one} today={today} now={now} className={`max-w-[45%] text-right ${stateOf(one) === "past" ? "text-sm text-ink-2" : "text-lg"}`} />,
    onClick: reordering ? undefined : () => setSheet({ countdown: one }),
  });
  return (
    <div className="flex flex-col gap-6 desk:max-w-180">
      <PageHeader
        title="Countdowns"
        back={{ href: "/grow", label: "Grow" }}
        backOnPhoneOnly
        actions={countdowns.length > 0 && <IconButton label="Add a countdown" variant="primary" onClick={add} icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} />}
        desktopActions={countdowns.length > 0 && <Button onClick={add}>{plus}Add a countdown</Button>}
      />
      {countdowns.length === 0 && (
        <EmptyState ring icon={Hourglass} title="Nothing to count down to" message="Add a day, and pick whether it’s on Today.">
          <Button onClick={add}>{plus}Add a countdown</Button>
        </EmptyState>
      )}
      {coming.length > 0 && (
        <Section
          label="Coming up"
          aside={coming.length > 1 && <Button variant="ghost" size="small" aria-pressed={reordering} onClick={() => setReordering(!reordering)} className="on-field -my-3 -mr-3"><ArrowUpDown aria-hidden strokeWidth={1.8} className="size-4.5" />{reordering ? "Done" : "Reorder"}</Button>}
        >
          <SortableGroup label="Coming up" items={coming} reordering={reordering} nameOf={(one) => one.name} onReorder={reorder} renderRow={(one, controls) => <ListRow as="div" tall {...row(one)} trailing={controls} />} />
        </Section>
      )}
      {past.length > 0 && (
        <Section label="Past">
          <ListGroup label="Past">{past.map((one) => <ListRow key={one.id} {...row(one)} />)}</ListGroup>
        </Section>
      )}
      {countdowns.length > 0 && <Button variant="quiet" href="/settings/integrations#countdown-widget" className="self-start"><Smartphone aria-hidden strokeWidth={1.8} className="size-4.5" />On your iPhone’s Home Screen</Button>}
      <CountdownSheet open={sheet !== null} onClose={() => setSheet(null)} today={today} countdown={sheet?.countdown} />
    </div>
  );
}
