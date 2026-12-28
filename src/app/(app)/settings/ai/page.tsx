import { Sparkles } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { Section } from "@/components/Section";
import { getAiQueue } from "@/server/queries";
import { PhoneHeader } from "../ui";

const HINT = "Say “do all AI tasks” to Claude";

/** Everything waiting for Claude, by kind. */
export default async function AiPage() {
  const queue = await getAiQueue();
  return (
    <div className="flex flex-col gap-6">
      <PhoneHeader title="AI" subtitle={HINT} />
      <p className="text-small text-ink-2 max-desk:hidden">{HINT}</p>
      {queue.total === 0 ? (
        <EmptyState icon={Sparkles} title="Nothing waiting" />
      ) : (
        queue.groups.map(({ type, label, jobs }) => (
          <Section key={type} label={label} aside={<span className="mono">{jobs.length}</span>}>
            <ListGroup label={label}>
              {jobs.map((job) => <ListRow key={job.id} title={job.summary} subtitle={job.status === "claimed" ? "Claude has read it" : undefined} />)}
            </ListGroup>
          </Section>
        ))
      )}
    </div>
  );
}
