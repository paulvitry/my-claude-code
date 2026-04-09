import { createReviewer, type ReviewerInput } from "../graph/reviewer-agent.js";
import type { TokenUsage } from "./token-tracker.js";
import type { Feature, ReviewReasoning } from "./types.js";

/**
 * Glue between the orchestrator and the standalone reviewer agent.
 *
 * Builds the input bundle (spec + diff + tests), invokes the structured
 * output reviewer, and returns a verdict the orchestrator can persist.
 *
 * Stateless. One review per feature iteration.
 */

export interface ReviewInput {
  feature: Feature;
  diff: string;
  changedFiles: string[];
  testOutput: string;
  testsPassed: boolean;
  abortSignal?: AbortSignal;
  onTokens: (usage: TokenUsage) => void;
}

export interface ReviewOutput {
  verdict: "approve" | "request_changes";
  reasoning: ReviewReasoning;
}

export async function runReviewer(input: ReviewInput): Promise<ReviewOutput> {
  const reviewer = createReviewer(input.onTokens);

  const reviewerInput: ReviewerInput = {
    featureTitle: input.feature.title,
    featureDescription: input.feature.description,
    acceptanceCriteria: input.feature.acceptance_criteria,
    changedFiles: input.changedFiles,
    diff: input.diff,
    testOutput: input.testOutput,
    testsPassed: input.testsPassed,
  };

  const result = await reviewer(reviewerInput, input.abortSignal);

  return {
    verdict: result.verdict,
    reasoning: {
      summary: result.summary,
      strengths: result.strengths,
      concerns: result.concerns,
      requested_changes: result.requested_changes,
      risk_level: result.risk_level,
    },
  };
}
