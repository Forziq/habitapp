"use server";

import * as quarters from "@/server/services/quarter-reviews";
import * as reviews from "@/server/services/reviews";
import { runService, type ActionResult } from "./result";

export async function saveReview(input: reviews.ReviewPlanInput): Promise<ActionResult> {
  return runService(() => reviews.saveReview(input));
}

export async function correctAnswer(answerId: number, answer: string): Promise<ActionResult> {
  return runService(() => quarters.correctAnswer(answerId, answer));
}

export async function saveQuestions(input: quarters.QuestionsInput): Promise<ActionResult> {
  return runService(() => quarters.updateQuestions(input));
}
