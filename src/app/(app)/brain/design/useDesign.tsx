"use client";

import { History, LayoutGrid, Paintbrush, Undo2 } from "lucide-react";
import { startTransition, useState } from "react";
import { AskClaude } from "@/components/AskClaude";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import type { MenuItem } from "@/components/Menu";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { WISH_MAX, type DesignTarget } from "@/lib/page-design";
import { askForDesign, cancelDesign, putDesign, tryDesignAgain } from "@/server/actions/media-pages";
import type { PageDesign } from "@/server/services/media-pages";
import { EarlierDesigns, WishSheet } from "./sheets";

const OFFLINE = { ok: false as const, error: "Couldn’t reach the server. Try again." };

/** A page's design from the app's side: the one to show, what the menu offers, and what's said when it broke. */
export function useDesign(target: DesignTarget, name: string, design: PageDesign) {
  const toast = useToast();
  const { inUse, designs, queued, closed } = design;
  const [broke, setBroke] = useState<{ versionId: number; reason: string } | null>(null);
  const [asking, setAsking] = useState<"wish" | "earlier" | null>(null);
  const askKey = useOpenKey(asking !== null);
  const reason = inUse && (broke?.versionId === inUse.versionId ? broke.reason : inUse.broken);
  const at = designs.findIndex(({ id }) => id === inUse?.versionId);
  const last = inUse ? designs.at(at + 1) : undefined;

  function put(versionId: number | null, said: string) {
    const before = inUse?.versionId ?? null;
    startTransition(async () => {
      const result = await putDesign(target, versionId).catch(() => OFFLINE);
      if (!result.ok) return toast(result.error, { tone: "error" });
      toast(said, { action: { label: "Undo", onClick: () => void putDesign(target, before).then((undone) => !undone.ok && toast(undone.error, { tone: "error" })) } });
    });
  }

  function tryAgain() {
    startTransition(async () => {
      const result = await tryDesignAgain(inUse!.pageId).catch(() => OFFLINE);
      if (!result.ok) return toast(result.error, { tone: "error" });
      setBroke(null);
    });
  }

  const items: MenuItem[] = [
    { label: "Design this page", icon: Paintbrush, onSelect: () => setAsking("wish") },
    ...(last ? [{ label: "Go back to the last one", icon: Undo2, onSelect: () => put(last.id, `Back to “${last.line}”`) }] : []),
    ...(designs.length > (inUse ? 1 : 0) ? [{ label: "Earlier designs", icon: History, onSelect: () => setAsking("earlier") }] : []),
    ...(inUse ? [{ label: "Use the standard page", icon: LayoutGrid, onSelect: () => put(null, "The standard page is back") }] : []),
  ];

  return {
    /** Null: the app's own page. */
    shown: inUse && reason === null ? inUse : null,
    onBroken: (why: string) => inUse && setBroke({ versionId: inUse.versionId, reason: why }),
    items,
    notice: reason !== null && inUse && (
      <Card as="section" aria-label="Its design" className="flex flex-col gap-3 p-5 desk:max-w-120">
        <p className="font-medium">This design didn’t load</p>
        <AskClaude label="Ask Claude to fix it" queued={queued} closed={closed} onAsk={() => askForDesign(target, `It didn’t load, so mend it. ${reason}`.slice(0, WISH_MAX))} onCancel={() => cancelDesign(target)} />
        <Button variant="ghost" size="small" onClick={tryAgain} className="self-start">Try again</Button>
      </Card>
    ),
    sheets: (
      <>
        <WishSheet key={`wish-${askKey}`} open={asking === "wish"} target={target} name={name} queued={queued} closed={closed} onClose={() => setAsking(null)} />
        <EarlierDesigns open={asking === "earlier"} name={name} designs={designs} inUse={inUse?.versionId ?? null} onClose={() => setAsking(null)} onChoose={(one) => { setAsking(null); put(one.id, `Back to “${one.line}”`); }} />
      </>
    ),
  };
}
