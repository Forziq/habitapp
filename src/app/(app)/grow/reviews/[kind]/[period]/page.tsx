import { findReview } from "../../find";
import { MonthPage, WeekPage } from "../../ReviewPage";

export default async function ReviewRoute({ params }: { params: Promise<{ kind: string; period: string }> }) {
  const found = await findReview(params);
  return found.kind === "week" ? <WeekPage review={found.review} /> : <MonthPage review={found.review} />;
}
