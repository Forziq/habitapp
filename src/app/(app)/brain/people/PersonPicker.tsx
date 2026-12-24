"use client";

import { Search, UserRoundPlus } from "lucide-react";
import { useState } from "react";
import { fieldClass } from "@/components/Field";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Sheet } from "@/components/Sheet";
import { NAME_MAX } from "@/lib/people";
import { PersonTile } from "./parts";
import { useFindPeople } from "./useFindPeople";

/** Who something is about: someone who is there, found by any word about them, or a new name. */
export function PersonPicker({ open, note, onClose, onPick }: { open: boolean; /** What it is about them. */ note: string; onClose: () => void; onPick: (person: { id: number | null; name: string }) => void }) {
  const [query, setQuery] = useState("");
  const found = useFindPeople(query, open) ?? [];
  const typed = query.trim();
  return (
    <Sheet open={open} onClose={onClose} title="Who is it about?" intro={<span className="line-clamp-2 wrap-anywhere">{note}</span>} detent="large">
      <div className="flex flex-col gap-4">
        <div className="relative">
          <Search aria-hidden strokeWidth={1.8} className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-3" />
          <input data-autofocus type="search" aria-label="Find someone" autoComplete="off" maxLength={NAME_MAX} placeholder="Name, or anything about them" value={query} onChange={(event) => setQuery(event.target.value)} className={`${fieldClass} appearance-none pl-11 [&::-webkit-search-cancel-button]:hidden`} />
        </div>
        {(found.length > 0 || typed) && (
          <ListGroup label="People">
            {found.map(({ id, name, group, description }) => (
              <ListRow key={id} leading={<PersonTile name={name} />} title={name} subtitle={[group, description].filter(Boolean).join(" · ") || undefined} onClick={() => onPick({ id, name })} />
            ))}
            {typed && (
              <ListRow leading={<span className="grid size-10 place-items-center rounded-field bg-row text-ink-2"><UserRoundPlus aria-hidden strokeWidth={1.8} className="size-5" /></span>} title={`Add “${typed}”`} subtitle="As someone new" onClick={() => onPick({ id: null, name: typed })} />
            )}
          </ListGroup>
        )}
      </div>
    </Sheet>
  );
}
