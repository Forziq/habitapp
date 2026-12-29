"use client";

import { Trash2 } from "lucide-react";
import { startTransition, useOptimistic } from "react";
import { IconButton } from "@/components/IconButton";
import { useToast } from "@/components/Toast";
import { deleteTaste, restoreTaste } from "@/server/actions/media-pages";
import type { TasteLine } from "@/server/services/media-pages";
import { Row, RowLabel, Section } from "../ui";

/** What Claude keeps to on every page it designs for him. He says a new one in a chat, and takes one away here. */
export function Taste({ lines }: { lines: TasteLine[] }) {
  const toast = useToast();
  const [shown, hide] = useOptimistic(lines, (all, gone: number) => all.filter(({ id }) => id !== gone));

  const remove = (one: TasteLine) =>
    startTransition(async () => {
      hide(one.id);
      const result = await deleteTaste(one.id).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
      if (!result.ok) return toast(result.error, { tone: "error" });
      toast("Claude won’t go by that any more", { action: { label: "Undo", onClick: () => void restoreTaste(one.id) } });
    });

  return (
    <Section title="Pages Claude designs" note="Said in a chat, and kept for every page after it.">
      {shown.map((one) => (
        <Row key={one.id}>
          <RowLabel title={one.line} />
          <IconButton label={`Delete “${one.line}”`} variant="plain" onClick={() => remove(one)} icon={<Trash2 aria-hidden strokeWidth={1.8} className="size-4.5" />} />
        </Row>
      ))}
    </Section>
  );
}
