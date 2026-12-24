"use client";

import { Plus, Search, UserRound, UsersRound } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { EmptyState } from "@/components/EmptyState";
import { fieldClass } from "@/components/Field";
import { IconButton } from "@/components/IconButton";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { useOpenKey } from "@/components/useSheetDialog";
import { shortDate } from "@/lib/dates";
import { personHref } from "@/lib/people";
import { markWords, plain } from "@/lib/words";
import type { getPeopleView } from "@/server/queries";
import type { ComingBirthday, PersonResult, PersonRow } from "@/server/services/people";
import { GroupsSheet } from "./GroupsSheet";
import { ComingUp, PersonTile } from "./parts";
import { PersonSheet } from "./PersonSheet";
import { useFindPeople } from "./useFindPeople";

/** From this many on, the list is cut up by first letter. */
const LETTERS_FROM = 31;
/** A birthday this close is said in the person's row. */
const NEWS_DAYS = 6;

/** Brain's people: ask who it was, or go through the list. On desktop whoever is open stands beside it. */
export function PeopleScreen({ people, groups, coming, children }: Awaited<ReturnType<typeof getPeopleView>> & { children: ReactNode }) {
  const openId = Number(useParams<{ id?: string }>()?.id) || null;
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [sorting, setSorting] = useState(false);
  const addKey = useOpenKey(adding);
  const groupsKey = useOpenKey(sorting);
  const results = useFindPeople(query);

  const used = groups.filter(({ count }) => count > 0);
  const chosen = used.some(({ name }) => name === group) ? group : null;
  const inGroup = <T extends PersonRow>(list: T[]) => (chosen ? list.filter((person) => person.group === chosen) : list);
  const asked = query.trim() !== "";
  const shown = inGroup(people);
  const found = results && inGroup(results);
  const news = new Map(coming.filter(({ daysLeft }) => daysLeft <= NEWS_DAYS).map((one) => [one.id, one]));
  const row = (person: PersonRow | PersonResult) => <Row key={person.id} person={person} birthday={news.get(person.id)} selected={person.id === openId} inGroup={chosen !== null} />;

  // A click on a result on the phone opens the person: the question is done with once the list is back.
  useEffect(() => {
    if (openId !== null && !window.matchMedia("(min-width: 64rem)").matches) return () => setQuery("");
  }, [openId]);

  return (
    <div className="desk:grid desk:grid-cols-[22.5rem_minmax(0,1fr)] desk:items-start desk:gap-8">
      <div className={`flex flex-col gap-6 desk:sticky desk:top-8 desk:max-h-[calc(100dvh-4rem)] desk:gap-5 ${openId !== null ? "max-desk:hidden" : ""} ${people.length === 0 ? "desk:col-span-2" : ""}`}>
        <PageHeader
          title="People"
          back={{ href: "/brain", label: "Brain" }}
          backOnPhoneOnly
          eyebrow="Brain"
          actions={
            <>
              {people.length > 0 && <IconButton variant="primary" label="Add someone" onClick={() => setAdding(true)} icon={<Plus aria-hidden strokeWidth={2} className="size-5" />} />}
              <Menu label="More actions" items={[{ label: "Groups", icon: UsersRound, onSelect: () => setSorting(true) }]} />
            </>
          }
        />
        {people.length === 0 ? (
          <EmptyState ring icon={UserRound} title="No people yet" message="Who they are and what to remember. Then ask “who trades gold?”">
            <Button onClick={() => setAdding(true)}><Plus aria-hidden strokeWidth={2} className="size-4.5" />Add someone</Button>
          </EmptyState>
        ) : (
          <>
            <div role="search" className="relative">
              <Search aria-hidden strokeWidth={1.8} className="pointer-events-none absolute left-5 top-1/2 z-1 size-5 -translate-y-1/2 text-ink-2" />
              <input
                type="search"
                aria-label="Find someone"
                autoComplete="off"
                enterKeyHint="search"
                maxLength={200}
                placeholder="Who trades gold?"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className={`${fieldClass} min-h-16! appearance-none rounded-row! pl-13! text-lg! [&::-webkit-search-cancel-button]:hidden`}
              />
            </div>
            {used.length > 1 && (
              <div role="group" aria-label="Group" className="-mt-2 flex flex-wrap gap-2 desk:-mt-1">
                <Chip selected={chosen === null} onClick={() => setGroup(null)}>All</Chip>
                {used.map(({ id, name }) => <Chip key={id} selected={chosen === name} onClick={() => setGroup(chosen === name ? null : name)}>{name}</Chip>)}
              </div>
            )}
            {!asked && chosen === null && coming.length > 0 && <ComingUp coming={coming} className="desk:hidden" />}
            <div className="scroll-quiet flex min-h-0 flex-col gap-6 desk:-m-1 desk:overflow-y-auto desk:p-1" aria-live={asked ? "polite" : undefined}>
              {asked ? (
                found && (found.length > 0 ? <Section label="Found"><ListGroup label="Found">{found.map(row)}</ListGroup></Section> : (
                  <EmptyState icon={UserRound} title="Nobody matches"><Button variant="quiet" onClick={() => { setQuery(""); setGroup(null); }}>Show everyone</Button></EmptyState>
                ))
              ) : (
                byLetter(shown).map(([letter, some]) => (
                  <Section key={letter} label={letter || (chosen ?? "Everyone")} aside={!letter && <span className="mono">{some.length}</span>}>
                    <ListGroup label={letter || (chosen ?? "Everyone")}>{some.map(row)}</ListGroup>
                  </Section>
                ))
              )}
            </div>
          </>
        )}
      </div>
      <div className="min-w-0">{children}</div>
      <PersonSheet key={`add-${addKey}`} open={adding} groups={groups} group={chosen} onClose={() => setAdding(false)} />
      <GroupsSheet key={`groups-${groupsKey}`} open={sorting} groups={groups} onClose={() => setSorting(false)} />
    </div>
  );
}

/** A long list by first letter, a short one whole (under no letter). */
function byLetter(people: PersonRow[]): [letter: string, people: PersonRow[]][] {
  if (people.length < LETTERS_FROM) return [["", people]];
  const letters = new Map<string, PersonRow[]>();
  for (const person of people) {
    const first = plain(person.name)[0].toUpperCase();
    const letter = /\p{L}/u.test(first) ? first : "#";
    letters.set(letter, [...(letters.get(letter) ?? []), person]);
  }
  return [...letters];
}

function Row({ person, birthday, selected, inGroup }: { person: PersonRow | PersonResult; birthday?: ComingBirthday; selected: boolean; /** The group is said above the list. */ inGroup: boolean }) {
  const { id, name, group, description } = person;
  const matches = "matches" in person ? person.matches : [];
  const words = matches.flatMap((match) => match.words);
  const line = matches.find(({ field }) => field === "fact" || field === "note");
  const about = [!inGroup && group, description].filter(Boolean).join(" · ");
  return (
    <ListRow
      href={personHref(id)}
      chevron={false}
      selected={selected}
      leading={<PersonTile name={name} />}
      title={<Marked text={name} words={words} />}
      subtitle={
        (about || line) && (
          <>
            {about && <span className="line-clamp-2 wrap-anywhere"><Marked text={about} words={words} /></span>}
            {line && <span className="mt-0.5 line-clamp-2 text-ink wrap-anywhere"><Marked text={line.text} words={words} /></span>}
          </>
        )
      }
      after={birthday && <Badge tone="accent">Birthday {birthday.daysLeft === 0 ? "today" : shortDate(birthday.date).split(" ")[0]}</Badge>}
    />
  );
}

/** The words that were found, heavier than the rest. */
function Marked({ text, words }: { text: string; words: string[] }) {
  if (words.length === 0) return text;
  return markWords(text, words).map((part, index) => (part.found ? <strong key={index} className="font-semibold text-ink">{part.text}</strong> : part.text));
}
