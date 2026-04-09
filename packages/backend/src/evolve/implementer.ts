import { ChatAnthropic } from "@langchain/anthropic";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { HumanMessage } from "@langchain/core/messages";
import { config } from "../config.js";
import { createCoreTools } from "../tools/index.js";
import { TokenTrackerCallback, type TokenUsage } from "./token-tracker.js";
import { log } from "./activity-log.js";
import { SELF_EDIT_DENYLIST } from "./guards.js";
import type { AgentRunContext } from "../context.js";
import type { Feature } from "./types.js";

/**
 * Runs an implementer agent inside the worktree to make the changes for one
 * feature.
 *
 * - Builds a fresh AgentRunContext scoped to the worktree.
 * - Constructs a sandboxed tool list via createCoreTools(ctx).
 * - Spins up a NEW main-agent instance (so there's no shared memory between
 *   features).
 * - Invokes via streamEvents so we can mirror tool calls into the activity log.
 * - Honors the abort signal + step counter + wall-clock deadline.
 * - Token usage is captured by a callback handler and forwarded to the
 *   orchestrator's per-feature billing function.
 *
 * Returns when the agent finishes (or aborts). Does NOT commit — the caller
 * does that after checking `git status`.
 */

const IMPLEMENTER_SYSTEM = `You are an autonomous implementer. You are working inside an
isolated git worktree to implement a single feature. The worktree is your sandbox —
you can read, write, edit, search, and run shell commands inside it.

Hard rules:
- All file paths are RELATIVE to the worktree root. Do not use absolute paths.
- You CANNOT touch any of the orchestrator's own files (paths under
  packages/backend/src/evolve, the routes/evolve.ts file, the reviewer agent,
  the runner script). Attempts will be refused.
- You CANNOT cd elsewhere — your shell working directory is locked.
- Make ONLY the changes required for the feature. Do not refactor surrounding
  code, add unrelated improvements, or "clean up" things you weren't asked to.
- Verify your changes by running the build: \`npm run build --workspaces\`.
- Do NOT commit yourself — the orchestrator will commit after you finish.
- Do NOT push or run git operations beyond \`git status\` and \`git diff\`.
- If you cannot complete the feature, explain why in your final message and stop.
- Be concise. The token budget is finite.`;

export interface ImplementerOpts {
  feature: Feature;
  workspace: string; // worktree path
  abortSignal: AbortSignal;
  budgets: { maxSteps: number; maxTokens: number; deadlineMs: number };
  onTokens: (usage: TokenUsage) => void;
  onStep: () => void;
}

export interface ImplementerResult {
  ok: boolean;
  finalMessage: string;
  stepsTaken: number;
  abortedReason?: "abort" | "deadline" | "steps" | "error";
  errorMessage?: string;
}

export async function runImplementer(opts: ImplementerOpts): Promise<ImplementerResult> {
  let stepsTaken = 0;
  let abortedReason: ImplementerResult["abortedReason"];

  const ctx: AgentRunContext = {
    workspace: opts.workspace,
    runId: `feat-${opts.feature.id}-${Date.now()}`,
    featureId: opts.feature.id,
    abortSignal: opts.abortSignal,
    budgets: opts.budgets,
    callbacks: {
      onStep: () => {
        stepsTaken += 1;
        opts.onStep();
      },
      onTokens: opts.onTokens,
    },
  };

  const tools = createCoreTools(ctx);

  const model = new ChatAnthropic({
    model: config.modelName,
    anthropicApiKey: config.anthropicApiKey,
    streaming: true,
    callbacks: [new TokenTrackerCallback(opts.onTokens)],
  });

  const agent = createReactAgent({
    llm: model,
    tools,
    prompt: IMPLEMENTER_SYSTEM,
  });

  const denylistText = SELF_EDIT_DENYLIST.map((p) => `  - ${p}`).join("\n");
  const acceptanceText =
    opts.feature.acceptance_criteria.map((c) => `  - ${c}`).join("\n") || "  (none)";

  const userMessage = `# Feature: ${opts.feature.title}

${opts.feature.description}

**Rationale:** ${opts.feature.rationale}

**Acceptance criteria:**
${acceptanceText}

**Files you cannot touch (orchestrator denylist):**
${denylistText}

You are inside the worktree at \`${opts.workspace}\`. Implement the feature now.
When you're done (or stuck), summarize what you did in your final message and stop.`;

  let finalMessage = "";

  try {
    const events = agent.streamEvents(
      { messages: [new HumanMessage(userMessage)] },
      {
        version: "v2",
        signal: opts.abortSignal,
        recursionLimit: opts.budgets.maxSteps * 3, // safety net
      }
    );

    const wallClockTimer = setInterval(() => {
      if (Date.now() > opts.budgets.deadlineMs && !opts.abortSignal.aborted) {
        abortedReason = "deadline";
        // Cannot abort the iterator from here directly; the caller's
        // abortController must be wired to the deadline. Best-effort:
        // bail out by throwing on next iteration.
      }
      if (stepsTaken >= opts.budgets.maxSteps && !opts.abortSignal.aborted) {
        abortedReason = "steps";
      }
    }, 500);

    try {
      for await (const event of events as AsyncIterable<{
        event: string;
        name?: string;
        data?: { input?: unknown; output?: unknown };
      }>) {
        if (
          opts.abortSignal.aborted ||
          stepsTaken >= opts.budgets.maxSteps ||
          Date.now() > opts.budgets.deadlineMs
        ) {
          if (!abortedReason) abortedReason = "abort";
          break;
        }
        if (event.event === "on_tool_start") {
          log({
            event_type: "tool_call",
            payload: { tool: event.name, input: event.data?.input },
            feature_id: opts.feature.id,
          });
        } else if (event.event === "on_tool_end") {
          const out = event.data?.output;
          const summary =
            typeof out === "string" ? out.slice(0, 400) : JSON.stringify(out)?.slice(0, 400);
          log({
            event_type: "tool_result",
            payload: { tool: event.name, output: summary },
            feature_id: opts.feature.id,
          });
        } else if (event.event === "on_chain_end" && event.name === "LangGraph") {
          // Final message extraction
          const out = event.data?.output as { messages?: Array<{ content?: unknown }> } | undefined;
          if (out?.messages?.length) {
            const last = out.messages[out.messages.length - 1];
            finalMessage =
              typeof last.content === "string"
                ? last.content
                : JSON.stringify(last.content);
          }
        }
      }
    } finally {
      clearInterval(wallClockTimer);
    }

    if (abortedReason) {
      return {
        ok: false,
        finalMessage: finalMessage || `Aborted (${abortedReason})`,
        stepsTaken,
        abortedReason,
      };
    }
    return { ok: true, finalMessage, stepsTaken };
  } catch (err: unknown) {
    const message = (err as Error)?.message ?? String(err);
    return {
      ok: false,
      finalMessage: message,
      stepsTaken,
      abortedReason: "error",
      errorMessage: message,
    };
  }
}
