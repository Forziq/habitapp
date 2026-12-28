"use client";

import { Plus, Tags } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { EmptyState } from "@/components/EmptyState";
import { Field, FieldError } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { SegmentedControl } from "@/components/SegmentedControl";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { journalPath, LOGGED_SOURCES, SIDE_LABELS, SOURCE_LABELS, TRADING_SIDES, type TagPolarity, type TradingSide } from "@/lib/trading";
import { addListItem, archiveListItem, setListItemSide } from "@/server/actions/trading";
import type { ListKind, SidedKind, TradingLists } from "@/server/services/trading";

const FORM_ID = "list-item-form";
type Item = { id: number; name: string; note?: string; archived: boolean; href?: string; /** Setups, tags and rules: the side it is for, null for both. */ side?: TradingSide | null };
/** "both" stands for null, which a radio can't hold. */
type Use = TradingSide | "both";
const USE_LABELS: Record<Use, string> = { both: "Both", ...SIDE_LABELS };
const USES: Use[] = ["both", ...TRADING_SIDES];
type Adding = { kind: ListKind; polarity?: TagPolarity; title: string };

const isSided = (kind: ListKind): kind is SidedKind => kind === "setup" || kind === "tag" || kind === "rule";

/** What one side's trades pick from. Archiving hides an item from the pickers; trades that have it keep it. */
export function ListsView({ side, lists, show }: { side: TradingSide; lists: TradingLists; /** The list to start on. */ show?: string }) {
  const toast = useToast();
  const [adding, setAdding] = useState<Adding | null>(null);
  const [moving, setMoving] = useState<{ kind: SidedKind; item: Item } | null>(null);
  const [pending, startTransition] = useTransition();

  function move(use: Use) {
    if (!moving || pending) return;
    const { kind, item } = moving;
    startTransition(async () => {
      const result = await setListItemSide(kind, item.id, use === "both" ? null : use);
      if (!result.ok) return toast(result.error, { tone: "error" });
      setMoving(null);
      toast(use === "both" ? `“${item.name}” is for both` : `“${item.name}” is for ${SIDE_LABELS[use]} only`);
    });
  }

  function archive(kind: ListKind, item: Item) {
    startTransition(async () => {
      const result = await archiveListItem(kind, item.id, !item.archived);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  const tags = (polarity: TagPolarity) => lists.tags.filter((tag) => tag.polarity === polarity);
  const sections: { name: string; note?: string; items: Item[]; add: Adding }[] = [
    // The wallet is the only account on Solana, and it's in Settings.
    ...(side === "solana" ? [] : [{ name: "Accounts", note: "The account sets a trade's currency. Open one to add a prop firm's rules.", items: lists.accounts.map((a) => ({ ...a, note: `${a.practice ? "Practice · " : ""}${SOURCE_LABELS[a.source]} · ${a.currency}`, href: `/track/trading/account/${a.id}` })), add: { kind: "account" as const, title: "Add an account" } }, { name: "Instruments", note: "What you pick from when you log or plan a trade.", items: lists.instruments.map((one) => ({ ...one, note: SOURCE_LABELS[one.source] })), add: { kind: "instrument" as const, title: "Add an instrument" } }]),
    { name: "Rules", note: "Mark each one followed or broken on a trade.", items: lists.rules.map((r) => ({ ...r, note: r.auto ? "Marks itself from the setup’s conditions" : (r.description ?? undefined) })), add: { kind: "rule", title: "Add a rule" } },
    { name: "Setups", note: "Open one to write down what has to be there before you take it.", items: lists.setups.map((s) => ({ ...s, note: s.conditions > 0 ? `${s.conditions} ${s.conditions === 1 ? "condition" : "conditions"}` : "No conditions yet", href: `/track/trading/setup/${s.id}?side=${side}` })), add: { kind: "setup", title: "Add a setup" } },
    { name: "Mistakes", items: tags("mistake"), add: { kind: "tag", polarity: "mistake", title: "Add a mistake tag" } },
    { name: "Done well", items: tags("positive"), add: { kind: "tag", polarity: "positive", title: "Add a done well tag" } },
    { name: "Emotions", items: lists.emotions, add: { kind: "emotion", title: "Add an emotion" } },
  ];
  const [shown, setShown] = useState(show ?? sections[0].name);
  const { name, note, items, add } = sections.find((section) => section.name === shown)!;
  const rows = (archived: boolean) =>
    items
      .filter((item) => item.archived === archived)
      .map((item) => (
        <ListRow
          key={item.id}
          title={<span className={archived ? "text-ink-2" : ""}>{item.name}</span>}
          subtitle={[item.side && `${SIDE_LABELS[item.side]} only`, item.note].filter(Boolean).join(" · ") || undefined}
          {...(item.href ? { href: item.href } : item.side === undefined ? {} : { onClick: () => setMoving({ kind: add.kind as SidedKind, item }) })}
          trailing={
            <Button variant="quiet" size="small" disabled={pending} aria-label={`${archived ? "Restore" : "Archive"} ${item.name}`} onClick={() => archive(add.kind, item)}>
              {archived ? "Restore" : "Archive"}
            </Button>
          }
        />
      ));
  const [active, archived] = [rows(false), rows(true)];
  const plus = <Plus aria-hidden strokeWidth={1.8} className="size-5" />;

  return (
    <div className="flex flex-col gap-6 desk:max-w-180">
      <PageHeader
        title={side === "solana" ? "Tags and rules" : "Accounts, instruments and rules"}
        back={{ href: journalPath(side), label: SIDE_LABELS[side] }}
        actions={<IconButton label={add.title} onClick={() => setAdding(add)} icon={plus} />}
        desktopActions={<Button size="small" onClick={() => setAdding(add)}>{plus}{add.title}</Button>}
      />
      <div role="group" aria-label="Lists" className="flex flex-wrap gap-2">
        {sections.map((section) => <Chip key={section.name} selected={section.name === shown} onClick={() => setShown(section.name)}>{section.name}</Chip>)}
      </div>
      {active.length > 0 ? <ListGroup label={name}>{active}</ListGroup> : <EmptyState icon={Tags} title="Nothing here yet"><Button variant="quiet" onClick={() => setAdding(add)}>{plus}{add.title}</Button></EmptyState>}
      {note && <p className="text-small -mt-3 text-ink-2">{note}</p>}
      {archived.length > 0 && <Section label="Archived"><ListGroup label={`Archived ${name.toLowerCase()}`}>{archived}</ListGroup></Section>}
      <Sheet open={adding !== null} onClose={() => setAdding(null)} title={adding?.title ?? "Add"} primaryAction={{ label: "Add", form: FORM_ID }}>
        {adding && <AddForm adding={adding} here={side} onDone={() => setAdding(null)} />}
      </Sheet>
      <Sheet open={moving !== null} onClose={() => setMoving(null)} title={moving?.item.name ?? ""} intro="Trades that have it keep it.">
        {moving && <UsedOn value={moving.item.side ?? "both"} onChange={move} />}
      </Sheet>
    </div>
  );
}

function UsedOn({ value, onChange }: { value: Use; onChange: (use: Use) => void }) {
  return <SegmentedControl name="used-on" legend="Used for" options={USES.map((use) => ({ value: use, label: USE_LABELS[use] }))} value={value} onChange={onChange} />;
}

function AddForm({ adding, here, onDone }: { adding: Adding; here: TradingSide; onDone: () => void }) {
  const [use, setUse] = useState<Use>(here);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    startTransition(async () => {
      const result = await addListItem({
        kind: adding.kind,
        name: text("name"),
        ...(adding.polarity && { polarity: adding.polarity }),
        ...((adding.kind === "account" || adding.kind === "instrument") && { source: text("source") as (typeof LOGGED_SOURCES)[number] }),
        ...(adding.kind === "account" && { currency: text("currency") }),
        ...(isSided(adding.kind) && { side: use === "both" ? null : use }),
        ...(adding.kind === "rule" && text("description") && { description: text("description") }),
      });
      if (!result.ok) return setError(result.error);
      onDone();
    });
  }

  const market = (
    <Field as="select" id="item-source" name="source" label="Market">
      {LOGGED_SOURCES.map((source) => (
        <option key={source} value={source}>{SOURCE_LABELS[source]}</option>
      ))}
    </Field>
  );
  return (
    <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      <Field id="item-name" name="name" label="Name" strong required maxLength={adding.kind === "instrument" ? 40 : 60} autoCapitalize={adding.kind === "instrument" ? "characters" : undefined} autoComplete="off" />
      {adding.kind === "instrument" && market}
      {adding.kind === "account" && (
        <div className="grid grid-cols-2 gap-3">
          {market}
          <Field id="item-currency" name="currency" label="Currency" required maxLength={3} defaultValue="USD" autoCapitalize="characters" autoComplete="off" />
        </div>
      )}
      {adding.kind === "rule" && <Field id="item-description" name="description" label="What it means (optional)" maxLength={300} autoComplete="off" />}
      {isSided(adding.kind) && <UsedOn value={use} onChange={setUse} />}
    </form>
  );
}
