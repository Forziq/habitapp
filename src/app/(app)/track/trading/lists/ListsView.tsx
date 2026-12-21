"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/Button";
import { Field, FieldError } from "@/components/Field";
import { ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { LOGGED_SOURCES, SOURCE_LABELS, type TagPolarity } from "@/lib/trading";
import { addListItem, archiveListItem } from "@/server/actions/trading";
import type { ListKind, TradingLists } from "@/server/services/trading";
import { ActionRow, Section } from "../../../settings/ui";

const FORM_ID = "list-item-form";
type Item = { id: number; name: string; note?: string; archived: boolean };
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
  const sections: { title: string; note?: string; items: Item[]; add: Adding }[] = [
    {
      title: "Accounts",
      note: "The account sets a trade's currency.",
      items: lists.accounts.map((a) => ({ ...a, note: `${SOURCE_LABELS[a.source]} · ${a.currency}` })),
      add: { kind: "account", title: "Add an account" },
    },
    { title: "Rules", note: "Mark each one followed or broken on a trade.", items: lists.rules.map((r) => ({ ...r, note: r.description ?? undefined })), add: { kind: "rule", title: "Add a rule" } },
    { title: "Setups", items: lists.setups, add: { kind: "setup", title: "Add a setup" } },
    { title: "Mistake tags", items: tags("mistake"), add: { kind: "tag", polarity: "mistake", title: "Add a mistake tag" } },
    { title: "Done well tags", items: tags("positive"), add: { kind: "tag", polarity: "positive", title: "Add a done well tag" } },
    { title: "Emotions", items: lists.emotions, add: { kind: "emotion", title: "Add an emotion" } },
  ];

  return (
    <div className="space-y-6 desk:max-w-2xl">
      <PageHeader title="Accounts, tags and rules" back={{ href: "/track/trading", label: "Trading" }} />
      {sections.map(({ title, note, items, add }) => (
        <Section key={title} title={title} note={note}>
          {[...items].sort((a, b) => Number(a.archived) - Number(b.archived)).map((item) => (
            <ListRow
              key={item.id}
              title={<span className={item.archived ? "text-ink-2" : ""}>{item.name}</span>}
              subtitle={[item.note, item.archived && "Archived"].filter(Boolean).join(" · ") || undefined}
              trailing={
                <Button variant="ghost" disabled={pending} aria-label={`${item.archived ? "Restore" : "Archive"} ${item.name}`} onClick={() => archive(add.kind, item)}>
                  {item.archived ? "Restore" : "Archive"}
                </Button>
              }
            />
          ))}
          <ActionRow label={add.title} onClick={() => setAdding(add)} />
        </Section>
      ))}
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
    <form id={FORM_ID} onSubmit={save} className="space-y-4">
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
