"use client";

import { CircleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { Field } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Details, ToneBar, classDetails } from "@/components/ScheduleRow";
import { useToast } from "@/components/Toast";
import { weeksLabel } from "@/lib/classes";
import { capitalise, fullDate } from "@/lib/dates";
import { connectLink, previewLink } from "@/server/actions/class-link";
import { importTimetable, previewTimetable } from "@/server/actions/classes";
import type { LinkStatus } from "@/server/services/class-link";
import type { TimetablePreview } from "@/server/services/classes";
import { LinkCard, LinkForm } from "./TimetableLink";

const EXAMPLE = `module_code,title,kind,room,weekday,start,end,valid_from,valid_until,weeks
CMPU2007,Databases,lecture,A-101,Mon,09:00,11:00,2027-01-25,2027-04-30,all
CMPU2007,Databases,lab,B-204,Wed,14:00,16:00,2027-01-25,2027-04-30,"1-6, 8-13"`;

const MAX_FILE_BYTES = 200_000;

type Row = TimetablePreview["rows"][number];

function term({ validFrom, validUntil }: NonNullable<Row["value"]>): string {
  return validUntil ? `${fullDate(validFrom)} – ${fullDate(validUntil)}` : `From ${fullDate(validFrom)}`;
}

function PreviewRow({ row, index }: { row: Row; index: number }) {
  const { value, error, duplicate, name } = row;
  if (!value) {
    return (
      <ListRow
        index={index}
        leading={<CircleAlert aria-hidden strokeWidth={1.75} className="size-5 text-danger" />}
        title={<span className="font-medium">{name}</span>}
        subtitle={<span className="text-danger">{`Row ${index + 1}: ${error}`}</span>}
      />
    );
  }
  return (
    <ListRow
      index={index}
      leading={<ToneBar tone={value.colour} className="h-12" />}
      title={<span className={duplicate ? "text-ink-2" : "font-medium"}>{value.title}</span>}
      subtitle={
        <>
          <span className="block"><Details parts={classDetails(value)} /></span>
          <span className="block">
            {capitalise(value.weekday)} <span className="text-data">{`${value.start}–${value.end}`}</span>
          </span>
          <span className="block">{`${weeksLabel(value)} · ${term(value)}`}</span>
        </>
      }
      trailing={duplicate && <Badge>Already there</Badge>}
    />
  );
}

type Preview = TimetablePreview & { from: "text" | "link"; skipped?: number };

/** Give a link, paste or choose a timetable, see what it would add, then add it. */
export function ImportView({ link, now }: { link: LinkStatus | null; now: number }) {
  const toast = useToast();
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = preview?.rows ?? [];
  const wrong = rows.filter((row) => row.error !== null).length;
  const fresh = rows.filter((row) => row.value && !row.duplicate).length;
  const count = `${fresh} ${fresh === 1 ? "class" : "classes"}`;
  const fromLink = preview?.from === "link";
  // A link is worth following even if it has nothing new yet.
  const ready = rows.length > 0 && wrong === 0 && (fresh > 0 || fromLink);

  async function check(value: string) {
    setBusy(true);
    setPreview({ from: "text", ...(await previewTimetable(value)) });
    setBusy(false);
  }

  async function checkLink() {
    setBusy(true);
    setPreview({ from: "link", ...(await previewLink(url)) });
    setBusy(false);
  }

  async function choose(chosen: File | undefined) {
    if (!chosen) return;
    if (chosen.size > MAX_FILE_BYTES) return toast("That file is too big for a timetable.", { tone: "error" });
    const content = await chosen.text();
    setText(content);
    await check(content);
  }

  async function follow() {
    setBusy(true);
    const result = await connectLink(url);
    setBusy(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Your timetable follows the link");
    router.push("/classes");
  }

  async function add() {
    setBusy(true);
    const result = await importTimetable(text);
    setBusy(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast(`${result.data.added} ${result.data.added === 1 ? "class" : "classes"} added`);
    router.push("/classes");
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Import a timetable" back={{ href: "/classes", label: "Classes" }} />
      <div className="space-y-5 desk:grid desk:grid-cols-2 desk:items-start desk:gap-5 desk:space-y-0">
        <div className="space-y-5">
          {link ? (
            <LinkCard link={link} now={now} />
          ) : (
            <LinkForm
              url={url}
              error={fromLink ? (preview.error ?? undefined) : undefined}
              busy={busy}
              quiet={ready || url.trim() === ""}
              onChange={(value) => {
                setUrl(value);
                if (fromLink) setPreview(null);
              }}
              onCheck={() => void checkLink()}
            />
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void check(text);
            }}
            // On phones the link's preview takes its place.
            className={`space-y-3.5 ${fromLink && rows.length > 0 ? "max-desk:hidden" : ""}`}
          >
            <Field
              as="textarea"
              id="timetable-text"
              label={link ? "Other classes, as CSV or JSON" : "Or your timetable, as CSV or JSON"}
              rows={9}
              spellCheck={false}
              value={text}
              error={fromLink ? undefined : (preview?.error ?? undefined)}
              onChange={(e) => {
                setText(e.target.value);
                setPreview(null);
              }}
            />
            <div className="flex gap-2">
              <Button variant="quiet" onClick={() => file.current?.click()} className="max-desk:flex-1">Choose a file</Button>
              <Button type="submit" variant={ready || text.trim() === "" ? "quiet" : "primary"} disabled={busy || text.trim() === ""} className="max-desk:flex-1">Check it</Button>
            </div>
            <input
              ref={file}
              type="file"
              accept=".csv,.tsv,.txt,.json,text/csv,application/json"
              aria-label="Timetable file"
              tabIndex={-1}
              className="hidden"
              onChange={(e) => {
                void choose(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </form>
          <Card as="section" aria-label="What it should look like" className={`space-y-2 p-4 ${rows.length > 0 ? "max-desk:hidden" : ""}`}>
            <h2 className="text-head">What it should look like</h2>
            <p className="text-small text-ink-2">
              One line per weekly class, under a line that names the columns. Only title, weekday, start and end are needed. Or paste your timetable as it is into Claude, connected to this app, and ask it to add your classes.
            </p>
            <pre tabIndex={0} aria-label="Example" className="text-data overflow-x-auto rounded-control bg-raised p-3 text-ink-2">{EXAMPLE}</pre>
            <Button variant="ghost" onClick={() => { setText(EXAMPLE); setPreview(null); }} className="-ml-2">Start from this example</Button>
          </Card>
        </div>

        {rows.length > 0 && (
          <section aria-label="Preview" className="fade-in space-y-3.5">
            <div className="space-y-1.5">
              <SectionLabel trailing={wrong > 0 && <Badge tone="danger">{`${wrong} to fix`}</Badge>}>Preview</SectionLabel>
              <ListGroup label="Preview">{rows.map((row, index) => <PreviewRow key={index} row={row} index={index} />)}</ListGroup>
            </div>
            <p aria-live="polite" className="text-small px-1 text-ink-2">
              {wrong > 0 ? "Nothing is added until every row is right." : fresh === 0 ? "Every class is in your timetable already." : "Nothing is added yet."}
              {fromLink && " Once added, they're checked against the link every half hour."}
              {fromLink && Boolean(preview.skipped) && ` ${preview.skipped} ${preview.skipped === 1 ? "event" : "events"} without a start and end time left out.`}
            </p>
            {ready && <Button size="large" disabled={busy} onClick={fromLink ? follow : add} className="w-full desk:w-auto">{fresh > 0 ? `Add ${count}` : "Follow this link"}</Button>}
          </section>
        )}
      </div>
    </div>
  );
}
