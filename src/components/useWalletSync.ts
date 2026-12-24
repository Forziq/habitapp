"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import { syncWallet } from "@/server/actions/solana";
import type { SolanaStatus } from "@/server/services/solana-sync";

const ASK_AGAIN_MS = 2_000;

/** Starts a sync and follows it to its end. What it brought is only said for one that was started here. */
export function useWalletSync({ progress, lastRun }: Pick<SolanaStatus, "progress" | "lastRun">) {
  const router = useRouter();
  const toast = useToast();
  const [starting, setStarting] = useState(false);
  /** The run before the one started here. undefined: none was. */
  const before = useRef<number | null | undefined>(undefined);
  const running = progress !== null;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => router.refresh(), ASK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [running, router]);

  useEffect(() => {
    if (before.current === undefined || running || !lastRun || lastRun.id === before.current) return;
    before.current = undefined;
    if (lastRun.ok) toast(lastRun.added === 0 ? "Synced. Nothing new" : `Synced. ${lastRun.added} new ${lastRun.added === 1 ? "trade" : "trades"}`);
  }, [running, lastRun, toast]);

  async function sync() {
    setStarting(true);
    before.current = lastRun?.id ?? null;
    const result = await syncWallet();
    setStarting(false);
    if (!result.ok) {
      before.current = undefined;
      return toast(result.error, { tone: "error" });
    }
    pressField();
    // A sync with nothing to fetch can be over before the page has seen it run.
    router.refresh();
  }

  return { busy: running || starting, percent: running ? Math.round(progress * 100) : null, sync };
}
