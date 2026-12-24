"use client";

import { Gift, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useState } from "react";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import { IconButton } from "@/components/IconButton";
import { Menu } from "@/components/Menu";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { useToast } from "@/components/Toast";
import { useOpenKey } from "@/components/useSheetDialog";
import { dayMonthLong } from "@/lib/dates";
import { birthdayDate, nextBirthday } from "@/lib/people";
import { deletePerson, restorePerson } from "@/server/actions/people";
import type { PeopleGroup, PersonView } from "@/server/services/people";
import { DaysLeft, PersonTile } from "../parts";
import { PersonSheet } from "../PersonSheet";
import { Lines } from "./Lines";

/** One person: who they are, what to remember, and what to give them when their birthday comes. */
export function PersonScreen({ today, person, groups }: { today: string; person: PersonView; groups: PeopleGroup[] }) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [giving, setGiving] = useState(false);
  const editKey = useOpenKey(editing);
  const { id, name, group, description, birthday, notes, facts, gifts, photos } = person;
  const gifting = giving || gifts.length > 0 || birthday !== null;

  function remove() {
    startTransition(async () => {
      const result = await deletePerson(id);
      if (!result.ok) return toast(result.error, { tone: "error" });
      router.push("/brain/people");
      toast(`${name} deleted`, { action: { label: "Undo", onClick: () => void restorePerson(id).then((undone) => !undone.ok && toast(undone.error, { tone: "error" })) } });
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={name}
        back={{ href: "/brain/people", label: "People" }}
        backOnPhoneOnly
        eyebrow="Person"
        actions={
          <>
            <IconButton label="Edit" onClick={() => setEditing(true)} icon={<Pencil aria-hidden strokeWidth={1.8} className="size-4.5" />} />
            <Menu
              label="More about them"
              items={[...(gifting ? [] : [{ label: "Add a gift idea", icon: Gift, onSelect: () => setGiving(true) }]), { label: "Delete", icon: Trash2, tone: "danger" as const, onSelect: remove }]}
            />
          </>
        }
      />
      {(group || description) && (
        <Card as="section" hero aria-label="Who they are" className="flex items-center gap-4 p-5 desk:gap-6 desk:p-7">
          <PersonTile name={name} large />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
            {description && <p className="text-title text-pretty wrap-anywhere">{description}</p>}
            {group && <Badge>{group}</Badge>}
          </div>
        </Card>
      )}
      <div className={`flex flex-col gap-6 ${gifting ? "wide:grid wide:grid-cols-2 wide:items-start" : ""}`}>
        <div className="flex min-w-0 flex-col gap-6">
          <Section label="Facts"><Lines kind="fact" personId={id} lines={facts} /></Section>
          {notes && <Section label="Notes"><Card className="p-5"><p className="whitespace-pre-line wrap-anywhere">{notes}</p></Card></Section>}
          {photos.length > 0 && (
            <Section label="Photos">
              <ul className="grid grid-cols-3 gap-2">
                {photos.map((photo) => (
                  <li key={photo.id}>
                    <a href={photo.full} target="_blank" rel="noreferrer" className="block rounded-field">
                      {/* eslint-disable-next-line @next/next/no-img-element -- a signed link to the app's own storage */}
                      <img src={photo.thumb} alt={`Photo about ${name}, open full size`} loading="lazy" className="aspect-square w-full rounded-field border border-line object-cover" />
                    </a>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
        {gifting && (
          <div className="flex min-w-0 flex-col gap-6">
            {birthday && <Birthday birthday={birthday} today={today} />}
            <Section label="Gift ideas"><Lines kind="gift" personId={id} lines={gifts} focus={giving} /></Section>
          </div>
        )}
      </div>
      <PersonSheet key={editKey} open={editing} groups={groups} person={person} onClose={() => setEditing(false)} />
    </div>
  );
}

function Birthday({ birthday, today }: { birthday: string; today: string }) {
  const { daysLeft, turns } = nextBirthday(birthday, today);
  return (
    <Section label="Birthday">
      <Card className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 p-5">
        <DaysLeft days={daysLeft} />
        <p>
          <span className="block whitespace-nowrap font-medium">{dayMonthLong(birthdayDate(birthday))}</span>
          {turns !== null && turns > 0 && <span className="block text-sm text-ink-2">turns <span className="mono">{turns}</span></span>}
        </p>
      </Card>
    </Section>
  );
}
