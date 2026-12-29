import { findReview } from "../../find";
import { QuarterPage } from "../../QuarterPage";
import { MonthPage, WeekPage } from "../../ReviewPage";

export default async function ReviewRoute({ params }: { params: Promise<{ kind: string; period: string }> }) {
  const found = await findReview(params);
  if (found.kind === "quarter") return <QuarterPage review={found.review} />;
  return found.kind === "week" ? <WeekPage review={found.review} /> : <MonthPage review={found.review} />;
}
