import { notFound } from "next/navigation";
import { findReview } from "../../../find";
import { MonthSteps, WeekSteps } from "../../../ReviewSteps";

export default async function GoThroughRoute({ params }: { params: Promise<{ kind: string; period: string }> }) {
  const found = await findReview(params);
  // A quarter's is done in a chat with Claude.
  if (found.kind === "quarter") notFound();
  return found.kind === "week" ? <WeekSteps review={found.review} /> : <MonthSteps review={found.review} />;
}
