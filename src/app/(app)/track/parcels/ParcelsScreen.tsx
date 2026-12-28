"use client";

import { Package, PackageCheck, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { dayMonth, instantParts } from "@/lib/dates";
import { needsHim, statusWords, whenText } from "@/lib/parcels";
import type { TrackingState } from "@/server/services/parcel-tracking";
import type { ParcelView } from "@/server/services/parcels";
import { ParcelSheet } from "./ParcelSheet";
import { StageLine, useFirstNews, whenFace } from "./parts";

const DELIVERED_SHOWN = 4;
/** From here on the page says how many are left. */
const FEW = 20;

type Props = { today: string; coming: ParcelView[]; delivered: ParcelView[]; service: TrackingState };

/** When the next one comes, big, then the rest and what has come. */
export function ParcelsScreen({ today, coming, delivered, service }: Props) {
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(false);
  useFirstNews(coming, service.on);
  const [next, ...others] = coming;
  const note = serviceNote(service, coming.some((one) => one.number !== null));
  const add = () => setAdding(true);
  const plus = <Plus aria-hidden strokeWidth={2} className="size-4.5" />;
  const none = coming.length + delivered.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Parcels"
        back={{ href: "/track", label: "Track" }}
        backOnPhoneOnly
        eyebrow="Track"
        actions={!none && <IconButton label="Add a parcel" variant="primary" onClick={add} icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} />}
        desktopActions={!none && <Button onClick={add}>{plus}Add a parcel</Button>}
      />
      {none ? (
        <EmptyState ring icon={Package} title="Nothing on its way" message="Add a parcel with its tracking number, and it keeps itself up to date.">
          <Button onClick={add}>{plus}Add a parcel</Button>
        </EmptyState>
      ) : (
        <div className={`flex flex-col gap-6 ${delivered.length > 0 ? "desk:grid desk:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] desk:items-start" : "desk:max-w-180"}`}>
          <div className="flex min-w-0 flex-col gap-6">
            {next ? <NextParcel parcel={next} today={today} /> : <p className="glass rounded-panel p-5 text-ink-2">Nothing on its way.</p>}
            {note && <p className="text-sm text-ink-2">{note}</p>}
            {others.length > 0 && (
              <Section label="On the way">
                <ListGroup label="On the way">{others.map((one) => <ComingRow key={one.id} parcel={one} today={today} />)}</ListGroup>
              </Section>
            )}
          </div>
          {delivered.length > 0 && (
            <Section label="Delivered" aside={<span className="mono">{delivered.length}</span>}>
              <ListGroup label="Delivered">
                {(all ? delivered : delivered.slice(0, DELIVERED_SHOWN)).map((one) => (
                  <ListRow key={one.id} href={`/track/parcels/${one.id}`} leading={<PackageCheck aria-hidden strokeWidth={1.8} className="size-5 text-ink-2" />} title={one.name} subtitle={one.courierName || undefined} after={<span className="mono shrink-0 text-sm text-ink-2">{dayMonth(instantParts(one.deliveredAt!).date)}</span>} />
                ))}
              </ListGroup>
              {!all && delivered.length > DELIVERED_SHOWN && <Button variant="ghost" size="small" onClick={() => setAll(true)} className="on-field self-start">Show all</Button>}
            </Section>
          )}
        </div>
      )}
      <ParcelSheet open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function NextParcel({ parcel, today }: { parcel: ParcelView; today: string }) {
  const when = whenText(parcel, today);
  const words = statusWords(parcel);
  const urgent = needsHim(parcel.status);
  return (
    <Link href={`/track/parcels/${parcel.id}`} className="glass glass-strong pressable flex flex-col gap-5 rounded-hero p-5 desk:p-8">
      <span className="flex flex-col gap-1">
        <span className="eyebrow">{urgent ? "Needs you" : "Next"}</span>
        {/* The day, unless he has to do something first. */}
        <span className={urgent || !when ? "text-[2rem] leading-tight font-semibold tracking-[-0.02em] text-balance desk:text-[2.75rem]" : `${whenFace(when)} text-[2.5rem] leading-tight font-medium tracking-[-0.03em] desk:text-[3.25rem]`}>{urgent || !when ? words : when}</span>
      </span>
      <StageLine parcel={parcel} />
      <span className="min-w-0">
        <span className="line-clamp-2 font-medium wrap-anywhere">{parcel.name}</span>
        <span className="text-small block text-ink-2">{[parcel.courierName, urgent ? parcel.reason : when && words].filter(Boolean).join(" · ")}</span>
      </span>
    </Link>
  );
}

function ComingRow({ parcel, today }: { parcel: ParcelView; today: string }) {
  const urgent = needsHim(parcel.status);
  const when = whenText(parcel, today);
  return (
    <ListRow
      tall
      href={`/track/parcels/${parcel.id}`}
      title={<span className="line-clamp-2">{parcel.name}</span>}
      subtitle={
        <>
          {[parcel.courierName, !urgent && statusWords(parcel)].filter(Boolean).join(" · ")}
          {(urgent || parcel.issue) && <span className="mt-1 block"><Badge tone="warn">{urgent ? statusWords(parcel) : parcel.issue === "courier" ? "Whose is it?" : "By hand"}</Badge></span>}
        </>
      }
      after={when && !urgent && <span className={`${whenFace(when)} shrink-0 text-right text-sm font-medium`}>{when}</span>}
    />
  );
}

/** Why parcels aren't updating by themselves, or won't for much longer. */
function serviceNote({ on, refused, left }: TrackingState, numbered: boolean): string | null {
  if (!on) return numbered ? "Not updating by themselves yet: the server has no key for 17TRACK." : null;
  if (refused) return "Not updating: 17TRACK didn’t take the key.";
  if (left === 0) return "17TRACK’s parcels are used up. New ones are by hand.";
  return left !== null && left <= FEW ? `17TRACK will follow ${left} more ${left === 1 ? "parcel" : "parcels"}.` : null;
}
