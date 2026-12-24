import { Badge } from "@/components/Badge";
import type { AttemptState } from "@/server/services/practice";

/** Where a practice attempt stands. */
export function AttemptBadge({ state }: { state: AttemptState }) {
  if (state === "failed") return <Badge tone="danger">Failed</Badge>;
  if (state === "passed") return <Badge tone="good">Passed</Badge>;
  if (state === "paused") return <Badge tone="warn">Paused</Badge>;
  return state === "stopped" ? <Badge>Stopped</Badge> : <Badge tone="good">On track</Badge>;
}
