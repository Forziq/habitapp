"use client";

import { ArrowLeftRight, BookOpen, Bus, Car, ChartLine, CircleQuestionMark, Dumbbell, FileText, Gift, Globe, HeartPulse, House, Package, PawPrint, Plane, ReceiptText, Repeat, ShoppingBag, ShoppingBasket, Smartphone, Tag, Ticket, Users, Utensils, Wrench, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/Button";
import { Chip, chipClass } from "@/components/Chip";
import { Section } from "@/components/Section";
import { ToneSquare } from "@/components/TonePicker";
import { useToast } from "@/components/Toast";
import { pressField } from "@/components/shell/press";
import { dayMonth } from "@/lib/dates";
import { formatMoney, type CategoryIconName, type CategoryItem } from "@/lib/money";
import { categoriseEntry } from "@/server/actions/money";
import type { EntryItem } from "@/server/services/money";
import type { CategoryShare } from "@/server/services/money-charts";

const ICONS: Record<CategoryIconName, LucideIcon> = {
  basket: ShoppingBasket,
  meal: Utensils,
  bag: ShoppingBag,
  bus: Bus,
  repeat: Repeat,
  heart: HeartPulse,
  ticket: Ticket,
  house: House,
  people: Users,
  globe: Globe,
  document: FileText,
  chart: ChartLine,
  box: Package,
  arrows: ArrowLeftRight,
  car: Car,
  plane: Plane,
  book: BookOpen,
  gift: Gift,
  phone: Smartphone,
  pet: PawPrint,
  fitness: Dumbbell,
  tools: Wrench,
  tag: Tag,
  receipt: ReceiptText,
};
export const NO_CATEGORY = "No category yet";

export function CategoryIcon({ icon, className = "size-5" }: { /** null: no category yet. */ icon: CategoryIconName | null; className?: string }) {
  const Icon = icon ? ICONS[icon] : CircleQuestionMark;
  return <Icon aria-hidden strokeWidth={1.8} className={className} />;
}

/** What an expense was for. Pressing the chosen one again takes it off. */
export function CategoryPicker({ choices, value, onChange }: { choices: CategoryItem[]; value: string | null; onChange: (category: string | null) => void }) {
  return (
    <div role="group" aria-label="Category">
      <p aria-hidden className="text-field-label mb-1.5">Category (optional)</p>
      <div className="flex flex-wrap gap-2">
        {choices.map(({ key, name, icon }) => (
          <Chip key={key} selected={key === value} onClick={() => onChange(key === value ? null : key)}>
            <CategoryIcon icon={icon} className="size-4.5" />
            {name}
          </Chip>
        ))}
      </div>
    </div>
  );
}

const LIKELY = ["eating_out", "shopping", "friends"];
const ASKED_AT_ONCE = 2;

/** The month's expenses nobody has filed yet, each a tap away from being done. */
export function AskCategories({ entries, choices, onOpen }: { entries: EntryItem[]; choices: CategoryItem[]; onOpen: (entry: EntryItem) => void }) {
  const toast = useToast();
  const [all, setAll] = useState(false);
  const [saving, setSaving] = useState<number | null>(null);
  const open = entries.filter((entry) => entry.kind === "expense" && entry.category === null);
  if (open.length === 0) return null;
  const likely = choices.filter((one) => LIKELY.includes(one.key));
  const fromClaude = open.every((entry) => entry.readBy === "Claude");
  const title = fromClaude ? "Claude wasn’t sure about these" : "What were these for?";

  async function pick(entry: EntryItem, category: CategoryItem) {
    if (saving !== null) return;
    setSaving(entry.id);
    const result = await categoriseEntry(entry.id, category.key);
    setSaving(null);
    if (!result.ok) return toast(result.error, { tone: "error" });
    pressField();
    toast(`${entry.note || "Entry"}: ${category.name.toLowerCase()}`);
  }

  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-panel bg-warn-soft p-5 desk:p-6">
      <div>
        <h2 className="text-title">{title}</h2>
        {open.length > ASKED_AT_ONCE && <p className="text-small text-ink-2"><span className="mono">{open.length}</span> without a category. Or ask Claude to categorise your money.</p>}
      </div>
      <ul className="flex flex-col divide-y divide-line">
        {(all ? open : open.slice(0, ASKED_AT_ONCE)).map((entry) => {
          const name = entry.note || "No note";
          return (
            <li key={entry.id} className="flex flex-col gap-2.5 py-3 last:pb-0">
              <p className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 font-medium wrap-anywhere">{name} <span className="text-small whitespace-nowrap font-normal text-ink-2"><span className="mono">{dayMonth(entry.date)}</span></span></span>
                <span className="mono whitespace-nowrap font-medium">{formatMoney(entry.amountMinor, entry.currency)}</span>
              </p>
              <div role="group" aria-label={`Category for ${name}`} className="flex flex-wrap gap-2">
                {likely.map((category) => <button key={category.key} type="button" disabled={saving === entry.id} onClick={() => void pick(entry, category)} className={chipClass(false)}>{category.name}</button>)}
                <Button variant="ghost" size="small" aria-label={`More categories for ${name}`} onClick={() => onOpen(entry)}>More</Button>
              </div>
            </li>
          );
        })}
      </ul>
      {open.length > ASKED_AT_ONCE && <Button variant="ghost" size="small" onClick={() => setAll(!all)} className="self-start">{all ? "Show fewer" : `Show all ${open.length}`}</Button>}
    </section>
  );
}

const SHARES_SHOWN = 5;

/** Where it went: one bar in parts, then each part with its change on last month. */
export function WhereItWent({ shares, currency, before }: { shares: CategoryShare[]; currency: string; /** Last month's name. */ before: string }) {
  const [all, setAll] = useState(false);
  if (shares.length === 0) return null;
  const whole = shares.reduce((sum, share) => sum + share.minor, 0);
  const percent = (minor: number) => Math.round((minor / whole) * 100);
  const nameOf = (share: CategoryShare) => share.category?.name ?? NO_CATEGORY;
  const toneOf = (share: CategoryShare) => share.category?.tone ?? "slate";
  const coloured = shares.filter((share) => toneOf(share) !== "slate");
  const rest = whole - coloured.reduce((sum, share) => sum + share.minor, 0);
  const known = shares.find((share) => share.category !== null);
  const compared = shares[0].before !== null;
  return (
    <Section label="Where it went" aside={compared && `against ${before}`}>
      <div className="glass flex flex-col gap-3 rounded-panel p-5 desk:p-6">
        {known && <p className="text-title">{nameOf(known)} took <span className="mono">{percent(known.minor)}%</span></p>}
        <div role="img" aria-label={shares.map((share) => `${nameOf(share)} ${percent(share.minor)}%`).join(", ")} className="flex h-3.5 gap-0.5 overflow-hidden rounded-[4px]">
          {coloured.map((share) => <span key={share.category?.key} data-tone={toneOf(share)} className="min-w-[3px] bg-tone" style={{ width: `${(share.minor / whole) * 100}%` }} />)}
          {rest > 0 && <span data-tone="slate" className="min-w-[3px] flex-1 bg-tone" />}
        </div>
        <ul className="divide-y divide-line">
          {(all ? shares : shares.slice(0, SHARES_SHOWN)).map((share) => {
            const change = share.before === null ? null : Math.round((share.minor - share.before) / 100) * 100;
            return (
              <li key={share.category?.key ?? NO_CATEGORY} className="flex min-h-14 items-center gap-3 py-2">
                <span className="relative grid size-10 shrink-0 place-items-center rounded-field bg-row text-ink-2">
                  <CategoryIcon icon={share.category?.icon ?? null} />
                  {toneOf(share) !== "slate" && <ToneSquare tone={toneOf(share)} className="absolute -bottom-0.5 -right-0.5 size-2.5 ring-2 ring-surface" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{nameOf(share)}</span>
                  <span className="mono text-small block text-ink-2">{percent(share.minor)}%</span>
                </span>
                <span className="text-right">
                  <span className="mono block whitespace-nowrap font-medium">{formatMoney(share.minor, currency)}</span>
                  {change !== null && <span className="text-small block whitespace-nowrap text-ink-2">{change === 0 ? "the same" : <><span className="mono">{formatMoney(Math.abs(change), currency).replace(/\.00$/, "")}</span> {change > 0 ? "more" : "less"}</>}</span>}
                </span>
              </li>
            );
          })}
        </ul>
        {shares.length > SHARES_SHOWN && <Button variant="ghost" size="small" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${shares.length}`}</Button>}
      </div>
    </Section>
  );
}
