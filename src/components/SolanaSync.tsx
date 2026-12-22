"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { pressField } from "@/components/shell/press";
import { timeAgo } from "@/lib/dates";
import { syncWallet } from "@/server/actions/solana";
import type { SolanaStatus } from "@/server/services/solana-sync";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { useToast } from "./Toast";

const ASK_AGAIN_MS = 2_000;

/** When the wallet was synced, how far a sync is, and the button for one. */
export function SolanaSync({ status, now, primary }: { status: SolanaStatus; now: number; primary?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [starting, setStarting] = useState(false);
  const running = status.progress !== null;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => router.refresh(), ASK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [running, router]);

  async function sync() {
    setStarting(true);
    const result = await syncWallet();
    setStarting(false);
    if (!result.ok) return toast(result.error, { tone: "error" });
    pressField();
  }

  const percent = Math.round((status.progress ?? 0) * 100);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-small flex min-w-0 flex-wrap items-center gap-2 text-ink-2" role="status">
          {running ? (
            <>{status.wallet?.imported ? "Syncing" : "Importing"} <span className="mono">{percent}%</span></>
          ) : status.lastError ? (
            <><Badge tone="danger">Sync failed</Badge>{status.lastError}</>
          ) : !status.ready ? (
            <><Badge tone="warn">No key yet</Badge>Syncs once the server has a Helius key</>
          ) : status.lastSyncAt ? (
            `Synced ${timeAgo(status.lastSyncAt, now)}`
          ) : (
            "Not synced yet"
          )}
        </p>
        {status.ready && (
          <Button variant={primary ? "primary" : "quiet"} size={primary ? "large" : "small"} working={running || starting} onClick={sync}>
            {running || starting ? "Syncing…" : "Sync now"}
          </Button>
        )}
      </div>
      {running && (
        <div aria-hidden className="h-2 overflow-hidden rounded-[4px] bg-track">
          <div className="h-full rounded-[4px] bg-ink" style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
}
