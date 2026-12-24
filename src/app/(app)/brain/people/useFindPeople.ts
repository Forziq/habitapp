"use client";

import { useEffect, useState } from "react";
import { findPeople } from "@/server/actions/people";
import type { PersonResult } from "@/server/services/people";

const TYPING_PAUSE_MS = 120;

/** Who fits what is being typed. The last answer stays until the next one is there. on: also ask when nothing is typed, for everyone. */
export function useFindPeople(query: string, on = false): PersonResult[] | null {
  const [found, setFound] = useState<PersonResult[] | null>(null);
  const text = query.trim();
  const asks = on || text !== "";

  useEffect(() => {
    if (!asks) return;
    let stale = false;
    const timer = setTimeout(async () => {
      const result = await findPeople(text).catch(() => null);
      if (!stale && result?.ok) setFound(result.data);
    }, text === "" ? 0 : TYPING_PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [text, asks]);

  return asks ? found : null;
}
