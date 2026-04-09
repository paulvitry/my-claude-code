/**
 * Per-run context passed to tool factories during evolve loops.
 *
 * The chat path (`/api/chat`) does NOT use this — it keeps the original
 * unscoped tools. Only the orchestrator's implementer constructs an
 * AgentRunContext, scoping every tool to the worktree directory and
 * enforcing budgets + abort signals.
 */
export interface AgentRunBudgets {
  maxSteps: number;
  maxTokens: number;
  deadlineMs: number; // absolute Date.now() value at which to abort
}

export interface AgentRunCallbacks {
  /** Called once per tool invocation; orchestrator counts steps and may abort. */
  onStep?: () => void;
  /** Called when an LLM response reports usage. */
  onTokens?: (usage: { input: number; output: number }) => void;
}

export interface AgentRunContext {
  /** Absolute path to the workspace (worktree). All file ops resolve here. */
  workspace: string;
  /** Stable id for this run (used in logs and activity events). */
  runId: string;
  /** The feature being implemented. */
  featureId: number;
  /** Aborted by the orchestrator on stop / budget breach. */
  abortSignal: AbortSignal;
  budgets: AgentRunBudgets;
  callbacks: AgentRunCallbacks;
}

export function isAborted(ctx: AgentRunContext): boolean {
  return ctx.abortSignal.aborted || Date.now() > ctx.budgets.deadlineMs;
}
