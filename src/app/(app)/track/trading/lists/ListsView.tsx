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
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { LOGGED_SOURCES, SOURCE_LABELS, type TagPolarity } from "@/lib/trading";
import { addListItem, archiveListItem } from "@/server/actions/trading";
import type { ListKind, TradingLists } from "@/server/services/trading";

const FORM_ID = "list-item-form";
type Item = { id: number; name: string; note?: string; archived: boolean; href?: string };
type Adding = { kind: ListKind; polarity?: TagPolarity; title: string };

/** What trades pick from. Archiving hides an item from the pickers; trades that have it keep it. */
export function ListsView({ lists }: { lists: TradingLists }) {
  const toast = useToast();
  const [adding, setAdding] = useState<Adding | null>(null);
  const [pending, startTransition] = useTransition();

  function archive(kind: ListKind, item: Item) {
    startTransition(async () => {
      const result = await archiveListItem(kind, item.id, !item.archived);
      if (!result.ok) toast(result.error, { tone: "error" });
    });
  }

  const tags = (polarity: TagPolarity) => lists.tags.filter((tag) => tag.polarity === polarity);
  const sections: { name: string; note?: string; items: Item[]; add: Adding }[] = [
    { name: "Accounts", note: "The account sets a trade's currency. Open one to add a prop firm's rules.", items: lists.accounts.map((a) => ({ ...a, note: `${SOURCE_LABELS[a.source]} · ${a.currency}`, href: `/track/trading/account/${a.id}` })), add: { kind: "account", title: "Add an account" } },
    { name: "Rules", note: "Mark each one followed or broken on a trade.", items: lists.rules.map((r) => ({ ...r, note: r.description ?? undefined })), add: { kind: "rule", title: "Add a rule" } },
    { name: "Setups", items: lists.setups, add: { kind: "setup", title: "Add a setup" } },
    { name: "Mistakes", items: tags("mistake"), add: { kind: "tag", polarity: "mistake", title: "Add a mistake tag" } },
    { name: "Done well", items: tags("positive"), add: { kind: "tag", polarity: "positive", title: "Add a done well tag" } },
    { name: "Emotions", items: lists.emotions, add: { kind: "emotion", title: "Add an emotion" } },
  ];
  const [shown, setShown] = useState("Accounts");
  const { name, note, items, add } = sections.find((section) => section.name === shown)!;
  const rows = (archived: boolean) =>
    items
      .filter((item) => item.archived === archived)
      .map((item) => (
        <ListRow
          key={item.id}
          title={<span className={archived ? "text-ink-2" : ""}>{item.name}</span>}
          subtitle={item.note}
          href={item.href}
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
        title="Accounts, tags and rules"
        back={{ href: "/track/trading", label: "Trading" }}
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
        {adding && <AddForm adding={adding} onDone={() => setAdding(null)} />}
      </Sheet>
    </div>
  );
}

function AddForm({ adding, onDone }: { adding: Adding; onDone: () => void }) {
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
        ...(adding.kind === "account" && { source: text("source") as (typeof LOGGED_SOURCES)[number], currency: text("currency") }),
        ...(adding.kind === "rule" && text("description") && { description: text("description") }),
      });
      if (!result.ok) return setError(result.error);
      onDone();
    });
  }

  return (
    <form id={FORM_ID} onSubmit={save} className="flex flex-col gap-4">
      {error && <FieldError>{error}</FieldError>}
      <Field id="item-name" name="name" label="Name" strong required maxLength={60} autoComplete="off" />
      {adding.kind === "account" && (
        <div className="grid grid-cols-2 gap-3">
          <Field as="select" id="item-source" name="source" label="Market">
            {LOGGED_SOURCES.map((source) => (
              <option key={source} value={source}>{SOURCE_LABELS[source]}</option>
            ))}
          </Field>
          <Field id="item-currency" name="currency" label="Currency" required maxLength={3} defaultValue="USD" autoCapitalize="characters" autoComplete="off" />
        </div>
      )}
      {adding.kind === "rule" && <Field id="item-description" name="description" label="What it means (optional)" maxLength={300} autoComplete="off" />}
    </form>
  );
}
