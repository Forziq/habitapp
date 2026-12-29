"use client";

import { ExternalLink, Pencil, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Badge } from "@/components/Badge";
import { IconButton } from "@/components/IconButton";
import { Menu } from "@/components/Menu";
import { BackLink, PhoneBar } from "@/components/PageHeader";
import { PosterLook } from "@/components/PosterLook";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useOpenKey } from "@/components/useSheetDialog";
import { isOut, outText } from "@/lib/collections";
import { fullDate } from "@/lib/dates";
import { MEDIA_KIND_NAMES, MEDIA_STATUSES, MEDIA_WORDS, mediaSource, timeText } from "@/lib/media";
import type { getMediaItem } from "@/server/queries";
import type { MediaView } from "@/server/services/media-items";
import { useBackground } from "../../Background";
import { MediaSheet } from "../../MediaSheet";
import { Cover, startedText } from "../../parts";
import { StandsInNote, wayBack } from "../../StandsIn";
import { useTitle } from "../../useTitle";
import { FinishSheet, Verdict } from "../../Verdict";
import { useDetailsComing, WhichOne } from "../../WhichOne";

const LONG_NAME = 24;
const GENRES_SHOWN = 3;

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** "2 h 6 min", or for a show "2 seasons · 19 episodes · 15 h 50 min". */
function lengthOf({ seasons, episodes, minutes }: MediaView): string {
  return [seasons && counted(seasons, "season"), episodes && counted(episodes, "episode"), minutes && timeText(minutes)].filter(Boolean).join(" · ");
}

/** One film, show or game in its poster's colours: what it is, where he is with it and, once it's done, what he made of it. */
export function TitleScreen({ today, item, look, background: drawn, collections, from }: NonNullable<Awaited<ReturnType<typeof getMediaItem>>>) {
  const back = wayBack({ from }, `/brain/media?kind=${item.kind}`);
  const { status, move, remove, finishing, setFinishing } = useTitle(item, back.href);
  const heading = useRef<HTMLHeadingElement>(null);
  const [editing, setEditing] = useState(false);
  const editKey = useOpenKey(editing);
  const finishKey = useOpenKey(finishing);
  const background = useBackground(item, drawn);
  useDetailsComing(item.detailsState === "waiting");
  const words = MEDIA_WORDS[item.kind];
  const source = mediaSource(item.externalId);
  const length = lengthOf(item);
  const when = !isOut(item, today) ? outText(item, today) : status === "done" ? item.finishedOn && `${words.status.done} ${fullDate(item.finishedOn)}` : status === "in_progress" ? item.startedOn && startedText(item.startedOn, today) : null;
  const actions = (
    <>
      <IconButton label="Edit" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
      <Menu label="More actions" items={[...background.items, { label: "Delete", icon: Trash2, tone: "danger", onSelect: remove }]} />
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <PosterLook look={look} />
      <header>
        <PhoneBar title={item.title} back={back} actions={actions} heading={heading} />
        <div className="flex min-h-11 items-center justify-between"><span className="max-desk:hidden"><BackLink {...back} /></span><span className="flex gap-3 max-desk:hidden">{actions}</span></div>
        <section aria-label={item.title} className="mt-2 grid gap-6 desk:mt-4 desk:grid-cols-[minmax(220px,300px)_minmax(0,1fr)] desk:items-center desk:gap-14">
          <Cover large kind={item.kind} cover={item.cover} className="w-[min(54vw,230px)] justify-self-center rounded-panel! shadow-menu desk:w-full" />
          <div className="flex min-w-0 flex-col gap-4 desk:max-w-140 desk:gap-5">
            <div>
              <p className="eyebrow text-ink-2!">{[MEDIA_KIND_NAMES[item.kind], item.creator].filter(Boolean).join(" · ")}</p>
              <h1 ref={heading} className={`mt-2 font-semibold tracking-[-0.035em] text-balance wrap-anywhere ${item.title.length > LONG_NAME ? "text-[2rem] leading-[1.08] desk:text-[2.75rem]" : "text-[2.5rem] leading-[1.02] desk:text-[3.75rem]"}`}>{item.title}</h1>
              {(item.year !== null || length) && <p className="mt-2 text-ink-2">{[item.year, length].filter(Boolean).join(" · ")}</p>}
              {when && <p className="mt-1 text-sm text-ink-2">{when}</p>}
            </div>
            {item.genres.length > 0 && <p className="flex flex-wrap gap-1.5">{item.genres.slice(0, GENRES_SHOWN).map((genre) => <Badge key={genre}>{genre}</Badge>)}</p>}
            <SegmentedControl name="title-now" legend="Status" hideLegend options={MEDIA_STATUSES.map((value) => ({ value, label: words.status[value] }))} value={status} onChange={move} />
            {status === "done" && <Verdict item={item} onWrite={() => setFinishing(true)} />}
            <StandsInNote collections={collections} from={from} />
            {source && (
              <a href={source.href} target="_blank" rel="noreferrer" className="text-small -my-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-field text-ink-2 hover:text-ink">
                Details from {source.name}
                <ExternalLink aria-hidden strokeWidth={1.8} className="size-3.5" />
              </a>
            )}
          </div>
        </section>
      </header>
      {item.detailsState === "unsure" && <WhichOne items={[item]} />}
      <MediaSheet key={`edit-${editKey}`} open={editing} item={item} onClose={() => setEditing(false)} />
      {background.sheet}
      <FinishSheet key={`finish-${finishKey}`} open={finishing} item={item} onClose={() => setFinishing(false)} />
    </div>
  );
}
