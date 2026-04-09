import { ChatAnthropic } from "@langchain/anthropic";
import { config } from "../config.js";
import { ReviewVerdictSchema } from "../evolve/schemas.js";
import { TokenTrackerCallback, type TokenUsage } from "../evolve/token-tracker.js";

/**
 * The reviewer is a single-shot adversarial LLM call. No tools, no agent loop.
 *
 * It sees ONLY:
 *   - the original feature spec
 *   - the unified diff against main
 *   - the list of changed files
 *   - the test/build output
 *
 * It does NOT see the implementer's reasoning or any previous reviews —
 * deliberately stateless so it can be skeptical without anchoring.
 *
 * Output is a structured ReviewVerdict (zod). Returns a fresh callable per
 * invocation so token tracking can be scoped per feature.
 */

const REVIEWER_SYSTEM = `You are a senior engineer reviewing someone else's pull request.
Be skeptical and concrete. Approve only if:

  1. The change actually implements the spec (each acceptance criterion verifiable in the diff)
  2. The change does not touch orchestrator/evolve internals or unrelated files
  3. The build and tests passed
  4. The change is small enough to be safely merged without further work

If any of those fail, request_changes and list specific, actionable items.

Be honest about risk_level:
  - low: docs, type-only changes, additive non-critical features
  - med: behavior changes in user-facing code paths
  - high: anything touching core agent loops, build, or persistence

Your output is consumed by an autonomous merge bot. Approving wrong code will
cause production breakage. Requesting unnecessary changes wastes the agent's
token budget. Be calibrated.`;

export interface ReviewerInput {
  featureTitle: string;
  featureDescription: string;
  acceptanceCriteria: string[];
  changedFiles: string[];
  diff: string;
  testOutput: string;
  testsPassed: boolean;
}

export function createReviewer(onTokens: (usage: TokenUsage) => void) {
  const model = new ChatAnthropic({
    model: config.modelName,
    anthropicApiKey: config.anthropicApiKey,
    callbacks: [new TokenTrackerCallback(onTokens)],
  });

  const structured = model.withStructuredOutput(ReviewVerdictSchema, {
    name: "review_verdict",
  });

  return async function review(
    input: ReviewerInput,
    signal?: AbortSignal
  ): Promise<{
    verdict: "approve" | "request_changes";
    summary: string;
    strengths: string[];
    concerns: string[];
    requested_changes: string[];
    risk_level: "low" | "med" | "high";
  }> {
    const MAX_DIFF = 30_000;
    const diffTrimmed =
      input.diff.length > MAX_DIFF
        ? input.diff.slice(0, MAX_DIFF) + "\n\n…(diff truncated)"
        : input.diff;

    const userPrompt = `${REVIEWER_SYSTEM}

# Feature spec
**Title:** ${input.featureTitle}

**Description:** ${input.featureDescription}

**Acceptance criteria:**
${input.acceptanceCriteria.map((c) => `- ${c}`).join("\n")}

# Changed files (${input.changedFiles.length})
${input.changedFiles.join("\n")}

# Build / test output
\`\`\`
${input.testOutput.slice(-4000)}
\`\`\`
Tests passed: ${input.testsPassed ? "YES" : "NO"}

# Diff
\`\`\`diff
${diffTrimmed}
\`\`\`

Now produce your structured verdict.`;

    const result = await structured.invoke(userPrompt, { signal });
    return result;
  };
}
