import type { HabitSummary } from "@/server/services/habits";

/** The habit's name with its emoji in front, if it has one. Screen readers only get the name. */
export function HabitName({ habit }: { habit: Pick<HabitSummary, "name" | "emoji"> }) {
  return (
    <>
      {habit.emoji && <span aria-hidden className="mr-[0.4em]">{habit.emoji}</span>}
      {habit.name}
    </>
  );
}
