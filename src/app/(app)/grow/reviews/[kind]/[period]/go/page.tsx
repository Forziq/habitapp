import { findReview } from "../../../find";
import { MonthSteps, WeekSteps } from "../../../ReviewSteps";

export default async function GoThroughRoute({ params }: { params: Promise<{ kind: string; period: string }> }) {
  const found = await findReview(params);
  return found.kind === "week" ? <WeekSteps review={found.review} /> : <MonthSteps review={found.review} />;
}
