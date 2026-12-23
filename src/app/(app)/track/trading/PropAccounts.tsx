import { Badge } from "@/components/Badge";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { RULE_LABELS, roomToday, shortMoney, STAGE_LABELS } from "@/lib/prop-firm";
import type { PropAccount } from "@/server/services/prop-firms";

/** Each prop firm account and what it can still lose today. Nothing without one. */
export function PropAccounts({ accounts }: { accounts: PropAccount[] }) {
  if (accounts.length === 0) return null;
  return (
    <Section label="Prop firm">
      <ListGroup label="Prop firm accounts">
        {accounts.map(({ id, name, currency, stage, status }) => {
          const { left, rule } = roomToday(status);
          return (
            <ListRow
              key={id}
              href={`/track/trading/account/${id}`}
              title={name}
              subtitle={
                <>
                  {STAGE_LABELS[stage]}
                  {status.target && <> · <span className="mono">{Math.floor(status.target.part * 100)}%</span> of the target</>}
                  {(status.broken || status.reached) && <span className="mt-1 block"><StateBadge status={status} /></span>}
                </>
              }
              after={
                <span className="shrink-0 text-right">
                  <span className={`mono block font-medium ${left === 0 ? "text-danger" : ""}`}>{shortMoney(left, currency)}</span>
                  <span className="block text-xs leading-5 text-ink-2">to the {rule === "drawdown" ? "floor" : "daily limit"}</span>
                </span>
              }
            />
          );
        })}
      </ListGroup>
    </Section>
  );
}

/** A broken rule, or the target made. Nothing in between. */
export function StateBadge({ status }: { status: PropAccount["status"] }) {
  if (status.broken) return <Badge tone="danger">{RULE_LABELS[status.broken.rule].replace(/^./, (letter) => letter.toUpperCase())} broken</Badge>;
  return status.reached ? <Badge tone="good">Target reached</Badge> : null;
}
