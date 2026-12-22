import { ChevronLeft, Sparkles } from "lucide-react";
import { RunButton } from "@/components/Ai";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ListGroup, ListRow } from "@/components/ListGroup";
import { PageHeader } from "@/components/PageHeader";
import { Section } from "@/components/Section";
import { getAiView } from "@/server/queries";

const HINT = "Say “do all AI tasks” to Claude";

/** Everything waiting for Claude, by kind. With OpenRouter on, each can be run from here. */
export default async function AiQueuePage() {
  const { queue } = await getAiView();
  return (
    <div className="flex flex-col gap-6">
      <div className="desk:hidden">
        <PageHeader title="Queue" subtitle={HINT} back={{ href: "/settings/ai", label: "AI" }} />
      </div>
      <div className="flex items-center justify-between gap-3 max-desk:hidden">
        <Button variant="ghost" size="small" href="/settings/ai" className="-ml-3">
          <ChevronLeft aria-hidden strokeWidth={1.8} className="size-4.5" />
          AI
        </Button>
        <p className="text-small text-ink-2">{HINT}</p>
      </div>
      {queue.total === 0 ? (
        <EmptyState icon={Sparkles} title="Nothing waiting" />
      ) : (
        queue.groups.map(({ type, label, jobs }) => (
          <Section key={type} label={label} aside={<span className="mono">{jobs.length}</span>}>
            <ListGroup label={label}>
              {jobs.map((job) => (
                <ListRow
                  key={job.id}
                  title={job.summary}
                  subtitle={job.status === "claimed" ? "Claude has read it" : undefined}
                  trailing={<RunButton job={{ type, targetId: job.targetId }} name={job.summary} />}
                />
              ))}
            </ListGroup>
          </Section>
        ))
      )}
    </div>
  );
}
