"use client";

import { Copy } from "lucide-react";
import { useState, type FormEvent } from "react";
import { AskClaude } from "@/components/AskClaude";
import { Badge } from "@/components/Badge";
import { Field, FieldError } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { dayMonth, instantParts } from "@/lib/dates";
import { WISH_MAX, type DesignTarget } from "@/lib/page-design";
import { askForDesign, cancelDesign } from "@/server/actions/media-pages";
import type { EarlierDesign } from "@/server/services/media-pages";

const WISH_FORM = "wish-form";

type WishProps = { open: boolean; target: DesignTarget; name: string; queued: boolean; closed: string | null; onClose: () => void };

/** One line about how it should feel, into the queue. Or the sentence for a chat, where it's done at once. */
export function WishSheet({ open, target, name, queued, closed, onClose }: WishProps) {
  const toast = useToast();
  const [wish, setWish] = useState("");
  const [error, setError] = useState<string>();
  const sentence = `Design my ${name} page in Life OS${wish.trim() ? `: ${wish.trim()}` : ""}`;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await askForDesign(target, wish).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    if (!result.ok) return setError(result.error);
    onClose();
    toast("Queued for Claude");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(sentence);
      toast("Copied");
    } catch {
      toast("Couldn’t copy it. Select the text instead.", { tone: "error" });
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Design this page" intro={name} primaryAction={queued ? undefined : { label: "Ask Claude", form: WISH_FORM }}>
      <div className="flex flex-col gap-5">
        {queued ? (
          <AskClaude label="Design this page" queued onAsk={() => askForDesign(target, wish)} onCancel={() => cancelDesign(target)} />
        ) : (
          <form id={WISH_FORM} onSubmit={submit} className="flex flex-col gap-3">
            <Field id="design-wish" as="textarea" rows={2} required label="What should it feel like?" maxLength={WISH_MAX} placeholder="Neon Tokyo at night, wet streets" value={wish} onChange={(event) => setWish(event.target.value)} />
            {closed && <p className="text-small text-ink-2 wrap-anywhere">Claude closed the last one: {closed}</p>}
            {error && <FieldError>{error}</FieldError>}
          </form>
        )}
        <section aria-label="Or in a chat" className="flex flex-col gap-1.5">
          <h3 className="text-field-label">Or say this in a chat with Claude</h3>
          <div className="row flex items-center gap-2 rounded-field py-1.5 pr-1.5 pl-3.5">
            <p className="min-w-0 flex-1 text-sm wrap-anywhere">{sentence}</p>
            <IconButton label="Copy the sentence" variant="plain" onClick={copy} icon={<Copy aria-hidden strokeWidth={1.8} className="size-4.5" />} />
          </div>
        </section>
      </div>
    </Sheet>
  );
}

type EarlierProps = { open: boolean; name: string; designs: EarlierDesign[]; inUse: number | null; onChoose: (design: EarlierDesign) => void; onClose: () => void };

/** Every design that is kept, newest first. One tap puts it live. */
export function EarlierDesigns({ open, name, designs, inUse, onChoose, onClose }: EarlierProps) {
  return (
    <Sheet open={open} onClose={onClose} title="Earlier designs" intro={name}>
      <ListGroup label="Earlier designs">
        {designs.map((one) => {
          const { date, time } = instantParts(new Date(one.at).toISOString());
          const when = <span className="mono">{dayMonth(date)}, {time}</span>;
          return one.id === inUse ? <ListRow key={one.id} title={one.line} subtitle={when} trailing={<Badge>In use</Badge>} /> : <ListRow key={one.id} title={one.line} subtitle={when} onClick={() => onChoose(one)} />;
        })}
      </ListGroup>
    </Sheet>
  );
}
