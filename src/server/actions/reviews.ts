"use server";

import * as reviews from "@/server/services/reviews";
import { runService, type ActionResult } from "./result";

export async function saveReview(input: reviews.ReviewPlanInput): Promise<ActionResult> {
  return runService(() => reviews.saveReview(input));
}
