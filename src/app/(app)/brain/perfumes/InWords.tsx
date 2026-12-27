import type { InWords } from "@/lib/perfume-words";
import { NoteTile } from "./parts";

/** What the odd words in it mean. */
export function Meanings({ meanings, className = "" }: { meanings: InWords["meanings"]; className?: string }) {
  if (meanings.length === 0) return null;
  return (
    <ul aria-label="Words in it" className={`grid gap-x-6 gap-y-2.5 ${className}`}>
      {meanings.map(({ note, means }) => (
        <li key={note.name} className="flex items-center gap-2.5">
          <NoteTile note={note} className="size-9 rounded-[10px]" picture="size-5" />
          <span className="min-w-0 text-sm"><b className="font-medium">{note.name}</b> <span className="text-ink-2">{means}</span></span>
        </li>
      ))}
    </ul>
  );
}
