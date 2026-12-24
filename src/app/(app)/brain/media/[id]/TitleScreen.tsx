"use client";

import { ExternalLink, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { Card } from "@/components/Card";
import { IconButton } from "@/components/IconButton";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useOpenKey } from "@/components/useSheetDialog";
import { fullDate } from "@/lib/dates";
import { MEDIA_KIND_NAMES, MEDIA_WORDS, mediaSource } from "@/lib/media";
import type { MediaView } from "@/server/services/media-items";
import { MediaSheet } from "../../MediaSheet";
import { Cover, startedText } from "../../parts";
import { useTitle } from "../../useTitle";
import { FinishSheet, Verdict } from "../../Verdict";

/** One film, show or game: where he is with it and, once it's done, what he made of it. */
export function TitleScreen({ today, item }: { today: string; item: MediaView }) {
  const { status, move, remove, finishing, setFinishing } = useTitle(item);
  const [editing, setEditing] = useState(false);
  const editKey = useOpenKey(editing);
  const finishKey = useOpenKey(finishing);
  const words = MEDIA_WORDS[item.kind];
  const source = mediaSource(item.externalId);
  const started = item.startedOn && startedText(item.startedOn, today);
  const date = status === "done" ? item.finishedOn && fullDate(item.finishedOn) : status === "in_progress" ? started : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={item.title}
        back={{ href: `/brain/media?kind=${item.kind}`, label: "Media" }}
        subtitle={[MEDIA_KIND_NAMES[item.kind], item.creator, item.year].filter(Boolean).join(" · ")}
        actions={
          <>
            <IconButton label="Edit" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            <Menu label="More actions" items={[{ label: "Delete", icon: Trash2, tone: "danger", onSelect: remove }]} />
          </>
        }
      />
      <Card as="section" hero aria-label="Where you are" className="flex flex-col gap-5 p-5 desk:max-w-184 desk:flex-row desk:gap-8 desk:p-7">
        <div className="flex gap-5">
          <Cover large kind={item.kind} cover={item.cover} className="w-32 desk:w-56" />
          <div className="flex min-w-0 flex-1 flex-col justify-end desk:hidden"><Standing label={words.status[status]} date={date} /></div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <div className="max-desk:hidden"><Standing label={words.status[status]} date={date} /></div>
          <SegmentedControl name="title-now" legend="Status" hideLegend options={(["backlog", "in_progress", "done"] as const).map((value) => ({ value, label: words.status[value] }))} value={status} onChange={move} />
          {status === "done" && <Verdict item={item} onWrite={() => setFinishing(true)} />}
          {source && (
            <a href={source.href} target="_blank" rel="noreferrer" className="text-small -mb-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-field text-ink-2 hover:text-ink desk:mt-auto">
              Details from {source.name}
              <ExternalLink aria-hidden strokeWidth={1.8} className="size-3.5" />
            </a>
          )}
        </div>
      </Card>
      <MediaSheet key={`edit-${editKey}`} open={editing} item={item} onClose={() => setEditing(false)} />
      <FinishSheet key={`finish-${finishKey}`} open={finishing} item={item} onClose={() => setFinishing(false)} />
    </div>
  );
}

function Standing({ label, date }: { label: string; date: string | null }) {
  return (
    <>
      <p className="text-title">{label}</p>
      {date && <p className="mt-0.5 text-sm text-ink-2">{date}</p>}
    </>
  );
}
