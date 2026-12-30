import { notFound } from "next/navigation";
import { getPerfumeView } from "@/server/queries";
import { hasNotes, versionsToAdd } from "@/server/services/perfumes";
import { besideOf, bottleOf } from "@/lib/perfume-shapes";
import { inPlainWords } from "@/lib/perfume-words";
import { chipsOf, isKin, isWorn } from "@/lib/perfumes";
import { Character, Closest, GoesBy, KnownNotes } from "./cards";
import { Details } from "./Details";
import { OnYou } from "./OnYou";
import { PerfumeScreen } from "./PerfumeScreen";
import { Versions } from "./Versions";
import { WhenToWear } from "./WhenToWear";

export default async function PerfumePage({ params }: { params: Promise<{ id: string }> }) {
  const view = await getPerfumeView(Number((await params).id));
  if (!view) notFound();
  const { perfume, all, wear } = view;
  const words = inPlainWords(perfume.notes);
  const chips = chipsOf(all);
  const known = hasNotes(perfume);
  // Intense first, then Essence Vault's usual one, then the original.
  const place = (one: (typeof all)[number]) => (one.intense ? 0 : one.vault ? 1 : 2);
  const versions = all.filter((one) => isKin(one, perfume)).sort((a, b) => place(a) - place(b)).map((one) => ({ ...one, beside: besideOf(one, all) }));
  const toAdd = versionsToAdd(perfume, all);
  const others = <Versions key="versions" perfume={perfume} versions={versions} toAdd={toAdd} beside={perfume.vault ? null : bottleOf(perfume)} />;
  const hasVersions = versions.length + toAdd.length > 0;
  const closest = known ? <Closest key="closest" perfume={perfume} all={all} /> : null;
  const scores = known ? <KnownNotes key="known" perfume={perfume} all={all} /> : null;

  // A card with nothing to say isn't there. On To try the versions come first: that is what he decides between. Claude’s advice stands beside his own taps.
  const cards = [
    perfume.shelf === "try" && hasVersions && others,
    (words || (isWorn(perfume.shelf) && perfume.wearAdvice)) && <WhenToWear key="wear" perfume={perfume} suits={words?.suits ?? ""} {...wear} />,
    <OnYou key="on-you" perfume={perfume} chips={chips} />,
    known && <Character key="character" perfume={perfume} all={all} />,
    perfume.shelf !== "try" && hasVersions && others,
    Closest.has(perfume, all) && closest,
    KnownNotes.has(perfume, all) && scores,
    <Details key="details" perfume={perfume} />,
  ].filter((card) => !!card);
  return (
    <PerfumeScreen perfume={perfume} beside={besideOf(perfume, all)} words={words} originals={all.filter(({ vault }) => !vault).map(({ id, title, house }) => ({ id, label: house ? `${title}, ${house}` : title }))} goesBy={<GoesBy perfume={perfume} all={all} />}>
      <div className="scent-cards" data-count={cards.length}>{cards}</div>
    </PerfumeScreen>
  );
}
