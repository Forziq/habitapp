"use client";

import { CircleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/Button";
import { Section } from "@/components/Section";
import { Field } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Details, Times, classDetails } from "@/components/ScheduleRow";
import { SegmentedControl } from "@/components/SegmentedControl";
import { useToast } from "@/components/Toast";
import { ToneSquare } from "@/components/TonePicker";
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
  const { value, error, name } = row;
  if (!value) {
    return (
      <ListRow
        leading={<CircleAlert aria-hidden strokeWidth={1.8} className="size-5 text-danger" />}
        title={name}
        subtitle={<span className="text-danger">{`Row ${index + 1}: ${error}`}</span>}
      />
    );
  }
  return (
    <ListRow
      leading={<Times start={value.start} end={value.end} />}
      title={<><ToneSquare tone={value.colour} className="mr-2 size-2.5" />{value.title}</>}
      subtitle={
        <>
          <span className="block"><Details parts={[capitalise(value.weekday), ...classDetails(value)]} /></span>
          <span className="block">{`${weeksLabel(value)} · ${term(value)}`}</span>
        </>
      }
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
  const [way, setWay] = useState<"link" | "text">(link ? "text" : "link");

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

  const groups = [
    { label: "To fix", rows: rows.filter((row) => row.error !== null) },
    { label: "Will be added", rows: rows.filter((row) => row.value && !row.duplicate) },
    { label: "Already there", rows: rows.filter((row) => row.value && row.duplicate) },
  ].filter((group) => group.rows.length > 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={link ? "Timetable link" : "Import a timetable"} back={{ href: "/classes", label: "Classes" }} />
      <div className="flex flex-col gap-6 desk:grid desk:grid-cols-2 desk:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          {link ? (
            <LinkCard link={link} now={now} />
          ) : (
            <SegmentedControl
              name="import-way"
              legend="Import from"
              hideLegend
              options={[{ value: "link", label: "Calendar link" }, { value: "text", label: "Paste or file" }]}
              value={way}
              onChange={(value) => {
                setWay(value);
                setPreview(null);
              }}
            />
          )}
          {way === "link" && !link && (
            <LinkForm
              url={url}
              error={fromLink ? (preview.error ?? undefined) : undefined}
              busy={busy}
              quiet={ready}
              onChange={(value) => {
                setUrl(value);
                if (fromLink) setPreview(null);
              }}
              onCheck={() => void checkLink()}
            />
          )}
          {way === "text" && (
            <Section label={link ? "Other classes" : "Paste or file"} title={link ? "Other classes" : "Your timetable"}>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void check(text);
                }}
                className="glass flex flex-col gap-4 rounded-panel p-5 desk:p-6"
              >
                <Field
                  as="textarea"
                  id="timetable-text"
                  label="Your timetable, as CSV or JSON"
                  rows={7}
                  spellCheck={false}
                  value={text}
                  error={fromLink ? undefined : (preview?.error ?? undefined)}
                  onChange={(e) => {
                    setText(e.target.value);
                    setPreview(null);
                  }}
                />
                <div className="flex gap-3">
                  <Button variant="quiet" onClick={() => file.current?.click()} className="flex-1 px-3!">Choose a file</Button>
                  <Button type="submit" variant={ready ? "quiet" : "primary"} disabled={busy || text.trim() === ""} className="flex-1 px-3!">Check it</Button>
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
                <div className="flex flex-col gap-2 border-t border-line pt-4">
                  <h3 className="text-field-label">What it should look like</h3>
                  <p className="text-small text-ink-2">One line per weekly class. Only title, weekday, start and end are needed. Or paste it as it is into Claude and ask it to add your classes.</p>
                  <pre tabIndex={0} aria-label="Example" className="text-data row scroll-quiet overflow-x-auto rounded-field p-3 text-ink-2">{EXAMPLE}</pre>
                  <Button variant="ghost" size="small" onClick={() => { setText(EXAMPLE); setPreview(null); }} className="-ml-3.5 self-start">Start from this example</Button>
                </div>
              </form>
            </Section>
          )}
        </div>

        {rows.length > 0 && (
          <section aria-label="Preview" className="flex min-w-0 flex-col gap-6">
            {groups.map((group, index) => (
              <Section key={group.label} label={group.label} node={index === 0 ? "filled" : "open"} aside={group.label === "To fix" ? `${wrong} to fix` : <span className="mono">{group.rows.length}</span>}>
                <ListGroup label={group.label}>{group.rows.map((row) => <PreviewRow key={rows.indexOf(row)} row={row} index={rows.indexOf(row)} />)}</ListGroup>
              </Section>
            ))}
            <p aria-live="polite" className="text-sm text-ink-2">
              {wrong > 0 ? "Nothing is added until every row is right." : fresh === 0 ? "Every class is in your timetable already." : "Nothing is added yet."}
              {fromLink && Boolean(preview.skipped) && ` ${preview.skipped} ${preview.skipped === 1 ? "event" : "events"} without a start and end time left out.`}
            </p>
            {ready && <Button working={busy} onClick={fromLink ? follow : add}>{busy ? "Adding…" : fresh > 0 ? `Add ${count}` : "Follow this link"}</Button>}
          </section>
        )}
      </div>
    </div>
  );
}
