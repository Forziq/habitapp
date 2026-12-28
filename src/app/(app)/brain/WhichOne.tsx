"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { Sheet } from "@/components/Sheet";
import { useToast } from "@/components/Toast";
import { chooseTitle, findChoices } from "@/server/actions/media";
import type { TitleChoice } from "@/server/services/media-details";
import type { MediaView } from "@/server/services/media-items";
import { Cover } from "./parts";

const LOOK_AGAIN_MS = 6000;
/** About as long as forty titles take. */
const LOOKS = 45;

/** While details are on their way the page looks again now and then, and shows them as they come. */
export function useDetailsComing(coming: boolean): void {
  const router = useRouter();
  useEffect(() => {
    if (!coming) return;
    let looks = 0;
    const timer = setInterval(() => {
      if (++looks >= LOOKS) clearInterval(timer);
      if (!document.hidden) router.refresh();
    }, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [coming, router]);
}

/** Titles that could be several films: he says which. */
export function WhichOne({ items }: { items: Pick<MediaView, "id" | "kind" | "title" | "year">[] }) {
  const [asking, setAsking] = useState<(typeof items)[number] | null>(null);
  if (items.length === 0 && !asking) return null;
  return (
    <Section label="Which one is it?">
      <ListGroup label="Which one is it?">
        {items.map((item) => <ListRow key={item.id} title={item.title} subtitle="Pick its poster" onClick={() => setAsking(item)} disclosure />)}
      </ListGroup>
      {asking && <Choices key={asking.id} item={asking} onClose={() => setAsking(null)} />}
    </Section>
  );
}

function Choices({ item, onClose }: { item: Pick<MediaView, "id" | "kind" | "title" | "year">; onClose: () => void }) {
  const toast = useToast();
  /** undefined: still looking. null: nobody can be asked. */
  const [choices, setChoices] = useState<TitleChoice[] | null>();
  const [picked, setPicked] = useState<string | null>();

  useEffect(() => {
    let stale = false;
    void findChoices(item.id).then((result) => !stale && setChoices(result.ok ? result.data : null), () => !stale && setChoices(null));
    return () => {
      stale = true;
    };
  }, [item.id]);

  async function choose(externalId: string | null) {
    if (picked !== undefined) return;
    setPicked(externalId);
    const result = await chooseTitle(item.id, externalId).catch(() => ({ ok: false as const, error: "Couldn’t reach the server. Try again." }));
    setPicked(undefined);
    if (!result.ok) return toast(result.error, { tone: "error" });
    onClose();
  }

  return (
    <Sheet open onClose={onClose} title="Which one is it?" intro={[item.title, item.year].filter(Boolean).join(", ")} secondaryAction={{ label: "None of these", onClick: () => void choose(null) }}>
      {choices === undefined && <p className="py-8 text-center text-sm text-ink-2">Looking…</p>}
      {(choices === null || choices?.length === 0) && <p className="py-8 text-center text-sm text-ink-2">Can’t look it up now. Try again later.</p>}
      {choices && choices.length > 0 && (
        <ul aria-label="It could be" className="grid grid-cols-3 gap-x-3 gap-y-5">
          {choices.map(({ externalId, title, creator, year, poster }) => (
            <li key={externalId}>
              <button type="button" disabled={picked !== undefined} onClick={() => void choose(externalId)} className="flex w-full min-w-0 flex-col gap-2 rounded-field text-left disabled:opacity-55">
                <Cover still kind={item.kind} cover={poster ? { thumb: poster, full: poster } : null} className="w-full" />
                <span className="line-clamp-2 text-sm font-medium wrap-anywhere">{picked === externalId ? "Saving…" : title}</span>
                <span className="text-small -mt-1.5 text-ink-2">{[year, creator].filter(Boolean).join(" · ")}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
