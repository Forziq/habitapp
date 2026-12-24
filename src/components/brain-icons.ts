import { Bookmark, CalendarCheck, ChartCandlestick, CircleCheck, Lightbulb, Repeat, Sparkle, SquarePen, Target, UserRound, type LucideIcon } from "lucide-react";
import type { BrainKind, RecordType } from "@/lib/brain";
import type { MediaKind } from "@/lib/media";
import { MEDIA_ICONS } from "./media-icons";

export const BRAIN_ICONS: Record<BrainKind, LucideIcon> = { lesson: Lightbulb, idea: Sparkle, memory: Bookmark };

/** The icon of a linked record, by its kind when its type has several. */
export const RECORD_ICONS: Record<Exclude<RecordType, "brain" | "media"> | BrainKind | MediaKind, LucideIcon> = {
  ...BRAIN_ICONS,
  ...MEDIA_ICONS,
  task: CircleCheck,
  habit: Repeat,
  goal: Target,
  trade: ChartCandlestick,
  plan: SquarePen,
  review: CalendarCheck,
  person: UserRound,
};
