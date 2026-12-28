import { Package } from "lucide-react";
import Link from "next/link";
import { statusWords, whenText } from "@/lib/parcels";
import type { ParcelView } from "@/server/services/parcels";

/** What may come today, or is waiting for him: a line each, and nothing on other days. */
export function ParcelsToday({ parcels, today }: { parcels: ParcelView[]; today: string }) {
  return (
    <section aria-label="Parcels">
      <ul className="flex flex-col gap-2 desk:flex-row desk:flex-wrap desk:gap-x-6 desk:gap-y-4">
        {parcels.map((one) => (
          <li key={one.id} className="min-w-0 desk:flex-[1_1_18rem]">
            <Link href={`/track/parcels/${one.id}`} className="row pressable flex h-full min-h-14 items-center gap-3.5 rounded-[14px] px-4 py-2.5 desk:rounded-2xl desk:px-5 desk:py-3">
              <Package aria-hidden strokeWidth={1.8} className="size-5 shrink-0 text-ink-2" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-control font-medium wrap-anywhere">{one.name}</span>
                <span className="text-small block text-ink-2">{statusWords(one)}</span>
              </span>
              {one.status !== "collect" && <span className="shrink-0 text-sm font-medium">{whenText(one, today)}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
