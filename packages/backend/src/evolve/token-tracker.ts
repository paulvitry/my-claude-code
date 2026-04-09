import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { LLMResult } from "@langchain/core/outputs";

/**
 * LangChain callback handler that captures token usage from every LLM
 * invocation in an agent run and forwards it via a callback. The orchestrator
 * uses this to bill per-feature credits.
 *
 * Anthropic exposes usage in three slightly different shapes depending on the
 * code path (streaming vs non-streaming, ChatAnthropic vs withStructuredOutput).
 * `extractUsage` tries them all so we don't lose accounting.
 */

export interface TokenUsage {
  input: number;
  output: number;
}

function extractUsage(output: LLMResult): TokenUsage | null {
  // 1) llmOutput.usage (Anthropic non-streaming, also returned by some calls)
  const llmOutput = (output as { llmOutput?: Record<string, unknown> }).llmOutput;
  if (llmOutput) {
    const usage = (llmOutput.usage ?? llmOutput.tokenUsage) as
      | { input_tokens?: number; output_tokens?: number; promptTokens?: number; completionTokens?: number }
      | undefined;
    if (usage) {
      return {
        input: usage.input_tokens ?? usage.promptTokens ?? 0,
        output: usage.output_tokens ?? usage.completionTokens ?? 0,
      };
    }
  }

  // 2) generations[].generationInfo.usage_metadata (streaming, message chunks)
  let total: TokenUsage = { input: 0, output: 0 };
  let any = false;
  for (const gen of output.generations ?? []) {
    for (const g of gen) {
      const info = (g as { generationInfo?: Record<string, unknown> }).generationInfo;
      if (!info) continue;
      const meta = (info.usage_metadata ?? info.usage) as
        | { input_tokens?: number; output_tokens?: number }
        | undefined;
      if (meta) {
        total.input += meta.input_tokens ?? 0;
        total.output += meta.output_tokens ?? 0;
        any = true;
      }
    }
  }
  return any ? total : null;
}

export class TokenTrackerCallback extends BaseCallbackHandler {
  name = "evolve_token_tracker";
  constructor(private onTokens: (usage: TokenUsage) => void) {
    super();
  }
  async handleLLMEnd(output: LLMResult): Promise<void> {
    const usage = extractUsage(output);
    if (usage && (usage.input > 0 || usage.output > 0)) {
      try {
        this.onTokens(usage);
      } catch {
        /* never let accounting break the run */
      }
    }
  }
}
