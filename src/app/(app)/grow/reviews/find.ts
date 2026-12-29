import { notFound } from "next/navigation";
import { isValidDate } from "@/lib/day";
import { isMonth } from "@/lib/money";
import { isQuarter } from "@/lib/reviews";
import { getMonthReview, getQuarterReview, getWeekReview } from "@/server/queries";

/** The review an address names, or a 404. */
export async function findReview(params: Promise<{ kind: string; period: string }>) {
  const { kind, period } = await params;
  if (kind === "week" && isValidDate(period)) {
    const review = await getWeekReview(period);
    if (review) return { kind, review } as const;
  }
  if (kind === "month" && isMonth(period)) {
    const review = await getMonthReview(period);
    if (review) return { kind, review } as const;
  }
  if (kind === "quarter" && isQuarter(period)) {
    const review = await getQuarterReview(period);
    if (review) return { kind, review } as const;
  }
  notFound();
}
