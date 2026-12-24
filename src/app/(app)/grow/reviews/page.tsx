import { getReviewsView } from "@/server/queries";
import { ReviewsScreen } from "./ReviewsScreen";

export default async function ReviewsPage() {
  return <ReviewsScreen {...await getReviewsView()} />;
}
