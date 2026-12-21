"use client";

import { ImagePlus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useRef, useState, useTransition } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card, SectionLabel } from "@/components/Card";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Field } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { PageHeader } from "@/components/PageHeader";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { fullDate, instantParts, shortDate } from "@/lib/dates";
import { formatPips } from "@/lib/forex";
import { DIRECTION_LABELS, KIND_LABELS, SOURCE_LABELS, type RuleResult } from "@/lib/trading";
import { uploadImage } from "@/lib/upload";
import { addComment, deleteTrade, removeScreenshot, screenshotUploadUrl, setScreenshotNote, updateTrade } from "@/server/actions/trading";
import type { TradeView, TradingLists } from "@/server/services/trading";
import { Fact, Pnl, RValue } from "../shared";
import { ChipGroup, TradeSheet } from "../TradeForm";

type Props = { trade: TradeView; lists: TradingLists };

/** One trade: its numbers, screenshots, Egor's notes, and Claude's review kept apart from them. */
export function TradeDetail({ trade, lists }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  // An old backtest isn't in the journal's last 30 days, so back goes to the backtests.
  const journal = trade.kind === "backtest" ? "/track/trading?kind=backtest" : "/track/trading";

  async function remove() {
    setRemoving(false);
    const result = await deleteTrade(trade.id);
    if (!result.ok) return toast(result.error, { tone: "error" });
    toast("Trade removed");
    router.push(journal);
  }

  return (
    <div className="space-y-5 desk:max-w-3xl">
      <PageHeader
        title={`${trade.instrument} ${DIRECTION_LABELS[trade.direction].toLowerCase()}`}
        back={{ href: journal, label: "Trading" }}
        subtitle={`${fullDate(trade.day)} · ${SOURCE_LABELS[trade.source]} · ${KIND_LABELS[trade.kind]}${trade.account ? ` · ${trade.account.name}` : ""}`}
      />

      <Card as="section" aria-label="Numbers" className="space-y-4 p-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 desk:grid-cols-4">
          <Fact label="Net P&L"><Pnl minor={trade.netMinor} currency={trade.currency} open={trade.exitAt === null} className="font-semibold" /></Fact>
          <Fact label="R"><RValue r={trade.r} /></Fact>
          <Fact label="Size"><span className="mono">{trade.size}</span>{trade.source === "forex" && " lots"}</Fact>
          <Fact label="Fees"><span className="mono">{trade.fees} {trade.currency}</span></Fact>
          <Fact label="Entry"><span className="mono">{trade.entryPrice}</span> <span className="text-small text-ink-2">{trade.entryTime}</span></Fact>
          <Fact label="Exit">{trade.exitPrice ? <><span className="mono">{trade.exitPrice}</span> <span className="text-small text-ink-2">{trade.exitTime}</span></> : <span className="text-ink-2">Open</span>}</Fact>
          <Fact label="Stop"><span className="mono">{trade.stopPrice ?? "–"}</span></Fact>
          <Fact label="Target"><span className="mono">{trade.targetPrice ?? "–"}</span></Fact>
          <Fact label="Setup">{trade.setup?.name ?? "–"}</Fact>
          {trade.pips && (
            <>
              <Fact label="Result"><span className="mono">{trade.pips.result === null ? "–" : formatPips(trade.pips.result)}</span></Fact>
              <Fact label="Risk"><span className="mono">{trade.pips.risk === null ? "–" : `${trade.pips.risk.toFixed(1)} pips`}</span></Fact>
            </>
          )}
        </dl>
        {trade.pnlAuto && <p className="text-small text-ink-2">P&amp;L worked out from the prices. Edit the trade to type your broker&apos;s figure.</p>}
        {trade.lesson && <p className="break-words"><span className="font-semibold">Lesson: </span>{trade.lesson}</p>}
        <Button variant="quiet" onClick={() => setEditing(true)}>Edit trade</Button>
      </Card>

      <Screenshots trade={trade} />
      <Marks trade={trade} lists={lists} />
      <Comments trade={trade} />

      <section aria-label="Added by Claude" className="space-y-1.5">
        <SectionLabel trailing={trade.claude && <Badge tone="accent">Added by Claude</Badge>}>Claude&apos;s review</SectionLabel>
        <Card className="space-y-3 p-4">
          {trade.claude ? (
            <>
              {trade.claude.flags.length > 0 && (
                <ul aria-label="Flags" className="list-disc space-y-1 pl-5">
                  {trade.claude.flags.map((flag) => (
                    <li key={flag}>{flag}</li>
                  ))}
                </ul>
              )}
              {trade.claude.notes && <p className="whitespace-pre-line break-words">{trade.claude.notes}</p>}
              {trade.claude.addition && <p className="whitespace-pre-line break-words text-ink-2">{trade.claude.addition}</p>}
              <p className="text-small text-ink-2">{shortDate(instantParts(trade.claude.reviewedAt).date)}</p>
              {trade.reviewQueued && <p className="text-ink-2">Queued for Claude again, with what you&apos;ve added since.</p>}
            </>
          ) : (
            <p className="text-ink-2">{trade.reviewQueued ? "Queued for Claude. Ask it to do the AI tasks and the review appears here." : "No review yet."}</p>
          )}
        </Card>
      </section>

      <Button variant="danger" onClick={() => setRemoving(true)}>Remove trade</Button>

      <TradeSheet open={editing} onClose={() => setEditing(false)} lists={lists} trade={trade} />
      <ConfirmSheet open={removing} title="Remove this trade?" message="It leaves the journal and the stats." confirmLabel="Remove" onConfirm={remove} onCancel={() => setRemoving(false)} />
    </div>
  );
}

function Screenshots({ trade }: { trade: TradeView }) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const shown = trade.screenshots.find((shot) => shot.id === openId);

  async function add(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    for (const file of files) {
      const link = await screenshotUploadUrl(trade.id);
      const result = link.ok ? await uploadImage(link.data.url, file) : link;
      if (!result.ok) {
        toast(result.error, { tone: "error" });
        break;
      }
    }
    setUploading(false);
    if (input.current) input.current.value = "";
    router.refresh();
  }

  async function remove(id: number) {
    setOpenId(null);
    const result = await removeScreenshot(id);
    if (!result.ok) toast(result.error, { tone: "error" });
  }

  return (
    <section aria-label="Screenshots" className="space-y-1.5">
      <SectionLabel>Screenshots</SectionLabel>
      <Card className="space-y-3 p-4">
        {trade.screenshots.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 desk:grid-cols-3">
            {trade.screenshots.map((shot, index) => (
              <li key={shot.id}>
                <button type="button" onClick={() => setOpenId(shot.id)} className="block w-full overflow-hidden rounded-control border border-line">
                  {/* Signed links change every few minutes, so next/image can't cache them. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={shot.thumb} alt={`Screenshot ${index + 1}`} width={shot.width} height={shot.height} loading="lazy" className="aspect-video w-full object-cover" />
                </button>
                {shot.note && <p className="text-small mt-1 break-words text-ink-2">{shot.note}</p>}
              </li>
            ))}
          </ul>
        )}
        <input ref={input} type="file" accept="image/*" multiple aria-label="Choose screenshots" onChange={(e) => add(e.target.files)} className="hidden" />
        <Button variant="quiet" disabled={uploading} onClick={() => input.current?.click()}>
          <ImagePlus aria-hidden strokeWidth={1.75} className="size-4" />
          {uploading ? "Uploading…" : "Add screenshots"}
        </Button>
      </Card>
      <Sheet open={shown !== undefined} onClose={() => setOpenId(null)} title="Screenshot" cancelLabel="Close" detent="large">
        {shown && (
          <div className="space-y-3">
            <a href={shown.full} target="_blank" rel="noreferrer" aria-label="Open full size" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={shown.full} alt="Screenshot, larger" width={shown.width} height={shown.height} className="h-auto w-full rounded-control" />
            </a>
            <ShotNote key={shown.id} id={shown.id} note={shown.note} />
            <IconButton label="Delete screenshot" onClick={() => remove(shown.id)} icon={<Trash2 aria-hidden strokeWidth={1.75} className="size-5" />} />
          </div>
        )}
      </Sheet>
    </section>
  );
}

/** The comment on one screenshot. */
function ShotNote({ id, note }: { id: number; note: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [text, setText] = useState(note ?? "");
  const [pending, start] = useTransition();

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    start(async () => {
      const result = await setScreenshotNote(id, text);
      if (!result.ok) return void toast(result.error, { tone: "error" });
      toast("Comment saved");
      router.refresh();
    });
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <Field as="textarea" id="shot-note" label="Comment on this screenshot" rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit" variant="quiet" disabled={pending || text.trim() === (note ?? "")}>Save comment</Button>
    </form>
  );
}

type RuleChoice = RuleResult | "none";

/** Tags, emotions and rules save as they're tapped. */
function Marks({ trade, lists }: { trade: TradeView; lists: TradingLists }) {
  const toast = useToast();
  const [marks, setMarks] = useOptimistic(
    { tags: trade.tags.map((t) => t.name), emotions: trade.emotions.map((e) => e.name), rules: trade.rules.map(({ name, result }) => ({ rule: name, result })) },
    (state, patch: Partial<{ tags: string[]; emotions: string[]; rules: { rule: string; result: RuleResult }[] }>) => ({ ...state, ...patch }),
  );
  const withUsed = (options: string[], used: string[]) => [...options, ...used.filter((name) => !options.includes(name))];
  const flip = (all: string[], name: string) => (all.includes(name) ? all.filter((n) => n !== name) : [...all, name]);

  function save(patch: Parameters<typeof setMarks>[0]) {
    startTransition(async () => {
      setMarks(patch);
      const result = await updateTrade({ id: trade.id, ...patch });
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  function markRule(rule: string, choice: RuleChoice) {
    const rest = marks.rules.filter((mark) => mark.rule !== rule);
    save({ rules: choice === "none" ? rest : [...rest, { rule, result: choice }] });
  }

  const tagNames = (polarity: "mistake" | "positive") => lists.tags.filter((tag) => tag.polarity === polarity).map((tag) => tag.name);
  const usedTags = (polarity: "mistake" | "positive") => trade.tags.filter((tag) => tag.polarity === polarity).map((tag) => tag.name);
  const ruleNames = withUsed(lists.rules.map((rule) => rule.name), trade.rules.map((rule) => rule.name));
  return (
    <section aria-label="Tags and rules" className="space-y-1.5">
      <SectionLabel>Tags and rules</SectionLabel>
      <Card className="space-y-3 p-4">
        <ChipGroup legend="Mistakes" options={withUsed(tagNames("mistake"), usedTags("mistake"))} selected={marks.tags} onToggle={(name) => save({ tags: flip(marks.tags, name) })} />
        <ChipGroup legend="Done well" options={withUsed(tagNames("positive"), usedTags("positive"))} selected={marks.tags} onToggle={(name) => save({ tags: flip(marks.tags, name) })} />
        <ChipGroup legend="Emotions" options={withUsed(lists.emotions.map((e) => e.name), trade.emotions.map((e) => e.name))} selected={marks.emotions} onToggle={(name) => save({ emotions: flip(marks.emotions, name) })} />
        {ruleNames.length === 0 ? (
          <p className="text-small text-ink-2">Add your rules under Accounts, tags and rules to mark them here.</p>
        ) : (
          ruleNames.map((rule) => (
            <SegmentedControl<RuleChoice>
              key={rule}
              name={`rule-${rule}`}
              legend={rule}
              options={[{ value: "none", label: "Not checked" }, { value: "followed", label: "Followed" }, { value: "broken", label: "Broken" }]}
              value={marks.rules.find((mark) => mark.rule === rule)?.result ?? "none"}
              onChange={(choice) => markRule(rule, choice)}
            />
          ))
        )}
      </Card>
    </section>
  );
}

function Comments({ trade }: { trade: TradeView }) {
  const toast = useToast();
  const [body, setBody] = useState("");
  const [pending, start] = useTransition();

  function add(event: React.FormEvent) {
    event.preventDefault();
    if (pending || !body.trim()) return;
    start(async () => {
      const result = await addComment(trade.id, body);
      if (!result.ok) return void toast(result.error, { tone: "error" });
      setBody("");
    });
  }

  return (
    <section aria-label="Comments" className="space-y-1.5">
      <SectionLabel>Comments</SectionLabel>
      <Card className="space-y-3 p-4">
        {trade.comments.map((comment) => (
          <div key={comment.id}>
            <p className="whitespace-pre-line break-words">{comment.body}</p>
            <p className="text-small text-ink-2">{shortDate(instantParts(comment.createdAt).date)} {instantParts(comment.createdAt).time}</p>
          </div>
        ))}
        <form onSubmit={add} className="space-y-3">
          <Field as="textarea" id="trade-new-comment" label="Add a comment" rows={3} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
          <Button type="submit" variant="quiet" disabled={pending || !body.trim()}>Save comment</Button>
        </form>
      </Card>
    </section>
  );
}
