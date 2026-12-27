import { notFound } from "next/navigation";
import { getPerfumeView } from "@/server/queries";
import { hasNotes, versionsToAdd } from "@/server/services/perfumes";
import { besideOf, bottleOf } from "@/lib/perfume-shapes";
import { inPlainWords } from "@/lib/perfume-words";
import { isKin } from "@/lib/perfumes";
import { Character, Closest, KnownNotes } from "./cards";
import { Details } from "./Details";
import { OnYou } from "./OnYou";
import { PerfumeScreen } from "./PerfumeScreen";
import { Versions } from "./Versions";

export default async function PerfumePage({ params }: { params: Promise<{ id: string }> }) {
  const view = await getPerfumeView(Number((await params).id));
  if (!view) notFound();
  const { perfume, all } = view;
  const known = hasNotes(perfume);
  // Intense first, then Essence Vault's usual one, then the original.
  const place = (one: (typeof all)[number]) => (one.intense ? 0 : one.vault ? 1 : 2);
  const versions = all.filter((one) => isKin(one, perfume)).sort((a, b) => place(a) - place(b)).map((one) => ({ ...one, beside: besideOf(one, all) }));
  const toAdd = versionsToAdd(perfume, all);
  const others = <Versions key="versions" perfume={perfume} versions={versions} toAdd={toAdd} beside={perfume.vault ? null : bottleOf(perfume)} />;
  const hasVersions = versions.length + toAdd.length > 0;
  const closest = known ? <Closest key="closest" perfume={perfume} all={all} /> : null;
  const scores = known ? <KnownNotes key="known" perfume={perfume} all={all} /> : null;

  // A card with nothing to say isn't there. On To try the versions come first: that is what he decides between.
  const cards = [
    perfume.shelf === "try" && hasVersions && others,
    known && <Character key="character" perfume={perfume} all={all} />,
    perfume.shelf !== "try" && hasVersions && others,
    perfume.shelf !== "try" && <OnYou key="on-you" perfume={perfume} />,
    Closest.has(perfume, all) && closest,
    KnownNotes.has(perfume, all) && scores,
    <Details key="details" perfume={perfume} />,
  ].filter((card) => !!card);
  return (
    <PerfumeScreen perfume={perfume} beside={besideOf(perfume, all)} words={inPlainWords(perfume.notes)}>
      <div className="scent-cards" data-count={cards.length}>{cards}</div>
    </PerfumeScreen>
  );
}
