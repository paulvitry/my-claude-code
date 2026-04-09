import { getDb } from "./db.js";
import { log } from "./activity-log.js";
import { transition, isActiveState, type StateEvent } from "./state-machine.js";
import { BudgetExhaustedError, addUsage, ensureBudget } from "./credits.js";
import { generateBacklog } from "./backlog.js";
import { runImplementer } from "./implementer.js";
import { runReviewer } from "./reviewer.js";
import { gh, GhError } from "./gh.js";
import { ensureWorktree, resetWorktreeToMain, worktreePath, mainCheckoutPath } from "./worktree.js";
import { findDenylistViolations } from "./guards.js";
import { runMigration, reconcileMigrationOnBoot } from "./migration.js";
import type {
  OrchestratorState,
  OrchestratorSnapshot,
  Feature,
  FeatureStatus,
  ReviewReasoning,
  DiffStats,
} from "./types.js";
import { execa } from "execa";

/**
 * The singleton evolve orchestrator.
 *
 * Drives the state machine, persists state after every transition, owns the
 * current AbortController, and exposes start/stop/topUp to the route layer.
 *
 * Crash-resume contract: every transition is persisted to `orchestrator_state`
 * BEFORE the side effect for the new state runs. On boot, init() reads the
 * persisted row; if `running=1` it re-enters the same state and the loop
 * picks up from there. The worst case is repeating one step (e.g. retrying
 * a tool call), which is why every effect must be idempotent or guarded.
 */

const MAX_REVIEW_ITERATIONS = 2;
const STEP_BUDGET = 40;
const FEATURE_TOKEN_BUDGET = 200_000;
const FEATURE_DEADLINE_MS = 15 * 60 * 1000;

interface RunCache {
  branch: string;
  commitSha: string | null;
  diff: string;
  changedFiles: string[];
  testOutput: string;
  testsPassed: boolean;
  review: { verdict: "approve" | "request_changes"; reasoning: ReviewReasoning } | null;
  diffStats: DiffStats | null;
  prNumber: number | null;
  prUrl: string | null;
}

class Orchestrator {
  private state: OrchestratorState = "idle";
  private running = false;
  private currentFeatureId: number | null = null;
  private currentPrId: number | null = null;
  private currentIteration = 0;
  private lastError: string | null = null;
  private abortController: AbortController | null = null;
  private loopPromise: Promise<void> | null = null;
  private runCache: RunCache | null = null;

  // ─── Lifecycle ───────────────────────────────────────────────────────────
  init(): void {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT state, running, current_feature_id, current_pr_id,
                current_iteration, last_error
         FROM orchestrator_state WHERE id = 1`
      )
      .get() as
      | {
          state: OrchestratorState;
          running: number;
          current_feature_id: number | null;
          current_pr_id: number | null;
          current_iteration: number;
          last_error: string | null;
        }
      | undefined;

    if (!row) return;

    this.state = row.state;
    this.running = row.running === 1;
    this.currentFeatureId = row.current_feature_id;
    this.currentPrId = row.current_pr_id;
    this.currentIteration = row.current_iteration;
    this.lastError = row.last_error;

    // If a migration was in flight when we exited, reconcile it now that
    // we're back up.
    reconcileMigrationOnBoot();

    // Reset any feature that was mid-flight when we crashed/restarted back
    // to `pending` so it gets retried instead of being silently abandoned.
    // This also covers the fix-and-restart case after a code bug took down
    // the loop.
    const reset = db
      .prepare(
        `UPDATE features
         SET status = 'pending', started_at = NULL, iteration = 0
         WHERE status IN ('implementing', 'reviewing')`
      )
      .run();
    if (reset.changes > 0) {
      log({
        event_type: "state_change",
        payload: { message: `reset ${reset.changes} stuck feature(s) to pending on boot` },
      });
    }

    if (this.running && isActiveState(this.state)) {
      log({
        event_type: "state_change",
        payload: { from: "boot", to: this.state, reason: "resume_after_restart" },
      });
      this.abortController = new AbortController();
      this.startLoop();
    }
  }

  start(): OrchestratorSnapshot {
    if (this.running) return this.snapshot();
    try {
      ensureBudget();
    } catch {
      this.lastError = "Budget exhausted";
      log({ level: "warn", event_type: "budget_exhausted", payload: { reason: "start_blocked" } });
      this.persistState();
      return this.snapshot();
    }

    this.running = true;
    this.lastError = null;
    this.abortController = new AbortController();

    const pendingCount = this.countPending();
    if (pendingCount === 0 && this.state !== "implementing" && this.state !== "reviewing") {
      this.handleEvent({ type: "BACKLOG_NEEDED" });
    } else {
      this.handleEvent({ type: "START" });
    }
    this.startLoop();
    return this.snapshot();
  }

  stop(): OrchestratorSnapshot {
    this.running = false;
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.handleEvent({ type: "STOP" });
    log({ event_type: "state_change", payload: { to: "paused", reason: "user_stop" } });
    return this.snapshot();
  }

  /** Called after a budget top-up — auto-resumes if we were paused on exhaustion. */
  maybeResume(): OrchestratorSnapshot {
    if (this.state === "paused" && this.lastError?.toLowerCase().includes("budget")) {
      return this.start();
    }
    return this.snapshot();
  }

  snapshot(): OrchestratorSnapshot {
    return {
      state: this.state,
      running: this.running,
      current_feature_id: this.currentFeatureId,
      current_pr_id: this.currentPrId,
      current_iteration: this.currentIteration,
      last_error: this.lastError,
      updated_at: Date.now(),
    };
  }

  // ─── Loop driver ─────────────────────────────────────────────────────────
  private startLoop(): void {
    if (this.loopPromise) return;
    this.loopPromise = this.runLoop().finally(() => {
      this.loopPromise = null;
    });
  }

  private async runLoop(): Promise<void> {
    while (this.running && isActiveState(this.state)) {
      try {
        switch (this.state) {
          case "generating_backlog":
            await this.doGenerateBacklog();
            break;
          case "picking_next":
            await this.doPickNext();
            break;
          case "implementing":
            await this.doImplement();
            break;
          case "reviewing":
            await this.doReview();
            break;
          case "pushing_pr":
            await this.doPushPr();
            break;
          case "merging":
            await this.doMerge();
            break;
          case "migrating":
            await this.doMigrate();
            break;
          case "rolling_back":
            await this.doRollback();
            break;
        }
      } catch (err: unknown) {
        if (err instanceof BudgetExhaustedError) {
          this.lastError = "Budget exhausted";
          log({ level: "warn", event_type: "budget_exhausted", payload: {} });
          this.handleEvent({ type: "BUDGET_EXHAUSTED" });
        } else {
          const msg = (err as Error)?.message ?? String(err);
          this.lastError = msg;
          log({ level: "error", event_type: "error", payload: { message: msg } });
          this.handleEvent({ type: "ERROR", message: msg });
        }
      }
    }
  }

  private handleEvent(event: StateEvent): void {
    const result = transition(this.state, event);
    if (result.next !== this.state) {
      log({
        event_type: "state_change",
        payload: { from: this.state, to: result.next, event: event.type },
      });
      this.state = result.next;
    }
    this.running = result.keepRunning && this.running;
    this.persistState();
  }

  private persistState(): void {
    getDb()
      .prepare(
        `UPDATE orchestrator_state
         SET state = ?, running = ?, current_feature_id = ?, current_pr_id = ?,
             current_iteration = ?, last_error = ?, updated_at = ?
         WHERE id = 1`
      )
      .run(
        this.state,
        this.running ? 1 : 0,
        this.currentFeatureId,
        this.currentPrId,
        this.currentIteration,
        this.lastError,
        Date.now()
      );
  }

  // ─── State handlers ──────────────────────────────────────────────────────

  private async doGenerateBacklog(): Promise<void> {
    log({ event_type: "state_change", payload: { message: "calling LLM to generate backlog…" } });
    ensureBudget();

    const backlog = await generateBacklog({
      onTokens: (usage) => addUsage(null, usage),
      signal: this.abortController?.signal,
    });

    // Sort by impact/effort ratio and assign rank.
    const sorted = [...backlog.features]
      .map((f, i) => ({ ...f, _ratio: f.impact_score / f.effort_score, _orig: i }))
      .sort((a, b) => b._ratio - a._ratio);

    const db = getDb();
    const insert = db.prepare(
      `INSERT INTO features
       (slug, title, description, rationale, acceptance_criteria,
        impact_score, effort_score, rank, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    );
    const now = Date.now();
    let inserted = 0;
    const tx = db.transaction(() => {
      for (let i = 0; i < sorted.length; i++) {
        const f = sorted[i];
        try {
          insert.run(
            f.slug,
            f.title,
            f.description,
            f.rationale,
            JSON.stringify(f.acceptance_criteria),
            f.impact_score,
            f.effort_score,
            i + 1,
            now
          );
          inserted += 1;
        } catch {
          // unique constraint on slug — skip duplicates
        }
      }
    });
    tx();

    log({ event_type: "backlog_generated", payload: { count: inserted } });
    this.handleEvent({ type: "BACKLOG_GENERATED" });
  }

  private async doPickNext(): Promise<void> {
    const db = getDb();
    const next = db
      .prepare(
        `SELECT id, slug, title, description, rationale, acceptance_criteria,
                impact_score, effort_score, rank, status, iteration, tokens_used,
                created_at, started_at, completed_at
         FROM features
         WHERE status = 'pending'
         ORDER BY rank ASC LIMIT 1`
      )
      .get() as
      | (Omit<Feature, "acceptance_criteria"> & { acceptance_criteria: string })
      | undefined;

    if (!next) {
      log({ event_type: "state_change", payload: { message: "backlog exhausted, going idle" } });
      this.currentFeatureId = null;
      this.currentPrId = null;
      this.currentIteration = 0;
      this.runCache = null;
      this.handleEvent({ type: "BACKLOG_EXHAUSTED" });
      return;
    }

    this.currentFeatureId = next.id;
    this.currentIteration = 0;
    this.runCache = null;

    db.prepare(`UPDATE features SET status = 'implementing', started_at = ? WHERE id = ?`).run(
      Date.now(),
      next.id
    );

    // Prepare worktree on a fresh main + branch.
    log({ event_type: "feature_started", payload: { id: next.id, title: next.title }, feature_id: next.id });
    await ensureWorktree();
    await resetWorktreeToMain();
    const branch = `evolve/feat-${next.slug}`;
    await gh.createBranch(branch, worktreePath());

    this.runCache = {
      branch,
      commitSha: null,
      diff: "",
      changedFiles: [],
      testOutput: "",
      testsPassed: false,
      review: null,
      diffStats: null,
      prNumber: null,
      prUrl: null,
    };

    this.handleEvent({ type: "FEATURE_PICKED" });
  }

  private async doImplement(): Promise<void> {
    const fid = this.currentFeatureId!;
    const cache = this.runCache!;
    const feature = this.loadFeature(fid);
    if (!feature) {
      throw new Error(`Feature ${fid} not found`);
    }

    ensureBudget();

    // If we're iterating after a request_changes, leave the previous changes
    // in place and feed the reviewer's notes back in. Otherwise this is a
    // fresh attempt.
    const previousReviewNotes =
      this.currentIteration > 0 && cache.review?.reasoning.requested_changes.length
        ? `\n\nPrevious review (iteration ${this.currentIteration}) requested these changes:\n${cache.review.reasoning.requested_changes
            .map((c) => `- ${c}`)
            .join("\n")}\n\nAddress them and re-run.`
        : "";

    const featureWithNotes: Feature = {
      ...feature,
      description: feature.description + previousReviewNotes,
    };

    const result = await runImplementer({
      feature: featureWithNotes,
      workspace: worktreePath(),
      abortSignal: this.abortController!.signal,
      budgets: {
        maxSteps: STEP_BUDGET,
        maxTokens: FEATURE_TOKEN_BUDGET,
        deadlineMs: Date.now() + FEATURE_DEADLINE_MS,
      },
      onTokens: (u) => addUsage(fid, u),
      onStep: () => {
        /* TODO surface in UI */
      },
    });

    if (!result.ok) {
      log({
        level: "warn",
        event_type: "tool_result",
        payload: { ok: false, reason: result.abortedReason, message: result.finalMessage },
        feature_id: fid,
      });
      this.markFeatureStatus(fid, "failed_no_changes");
      this.handleEvent({ type: "IMPLEMENTATION_FAILED" });
      return;
    }

    // Did the agent actually change anything? Counts both uncommitted edits
    // AND commits the agent may have made on its own (against the prompt).
    const hasChanges = await gh.hasChangesAgainst("origin/main", worktreePath());
    if (!hasChanges) {
      log({
        level: "warn",
        event_type: "tool_result",
        payload: { ok: false, reason: "no_changes", message: result.finalMessage },
        feature_id: fid,
      });
      this.markFeatureStatus(fid, "failed_no_changes");
      this.handleEvent({ type: "IMPLEMENTATION_NO_CHANGES" });
      return;
    }

    // Stage anything still uncommitted and commit it (no-op if the agent
    // already committed everything itself).
    if (await gh.hasChanges(worktreePath())) {
      await gh.addAll(worktreePath());
    }

    // Post-commit denylist guard. We check both the staged set and any
    // changes already committed against origin/main, so we catch agent
    // self-commits too.
    const staged = await this.gitDiffNames("--cached", worktreePath());
    const committed = await gh.changedFiles("origin/main", worktreePath());
    const allChanged = Array.from(new Set([...staged, ...committed]));
    const violations = findDenylistViolations(allChanged);
    if (violations.length > 0) {
      log({
        level: "warn",
        event_type: "error",
        payload: { message: `denylist violations: ${violations.join(", ")}` },
        feature_id: fid,
      });
      // Throw away the staged changes.
      await execa("git", ["reset", "--hard", "HEAD"], { cwd: worktreePath() });
      this.markFeatureStatus(fid, "skipped_self_edit");
      this.handleEvent({ type: "IMPLEMENTATION_FAILED" });
      return;
    }

    // Only commit if there are staged changes; otherwise the agent already
    // did its own commits (which is what we want to detect with the staged
    // check below).
    const hasStaged =
      (await this.gitDiffNames("--cached", worktreePath())).length > 0;
    if (hasStaged) {
      const commitMessage = `feat: ${feature.title}\n\n${feature.description}\n\nFor evolve feature #${feature.id}.`;
      const sha = await gh.commit(commitMessage, worktreePath());
      cache.commitSha = sha;
      log({ event_type: "commit", payload: { sha, message: feature.title }, feature_id: fid });
    } else {
      // Capture the SHA of whatever the agent committed.
      cache.commitSha = await gh.currentSha(worktreePath());
      log({
        event_type: "commit",
        payload: { sha: cache.commitSha, agent_self_committed: true },
        feature_id: fid,
      });
    }

    this.handleEvent({ type: "IMPLEMENTATION_DONE" });
  }

  private async doReview(): Promise<void> {
    const fid = this.currentFeatureId!;
    const cache = this.runCache!;
    const feature = this.loadFeature(fid)!;

    ensureBudget();

    log({ event_type: "build_started", payload: {}, feature_id: fid });
    const buildResult = await this.runBuildAndTests(worktreePath());
    cache.testOutput = buildResult.output;
    cache.testsPassed = buildResult.passed;
    log({
      event_type: "test_result",
      payload: { passed: buildResult.passed },
      feature_id: fid,
    });

    cache.diff = await gh.diffAgainst("main", worktreePath());
    cache.changedFiles = await gh.changedFiles("main", worktreePath());
    cache.diffStats = await gh.diffStats("main", worktreePath());

    const review = await runReviewer({
      feature,
      diff: cache.diff,
      changedFiles: cache.changedFiles,
      testOutput: cache.testOutput,
      testsPassed: cache.testsPassed,
      abortSignal: this.abortController?.signal,
      onTokens: (u) => addUsage(fid, u),
    });
    cache.review = review;

    log({
      event_type: "review_posted",
      payload: {
        verdict: review.verdict,
        summary: review.reasoning.summary,
        risk_level: review.reasoning.risk_level,
        iteration: this.currentIteration,
      },
      feature_id: fid,
    });

    if (review.verdict === "approve" && cache.testsPassed) {
      this.handleEvent({ type: "REVIEW_APPROVED" });
      return;
    }

    if (this.currentIteration < MAX_REVIEW_ITERATIONS) {
      this.currentIteration += 1;
      this.persistState();
      this.handleEvent({ type: "REVIEW_REQUEST_CHANGES" });
      return;
    }

    // Out of iterations — mark failed, push the branch and PR for inspection,
    // but do NOT merge.
    this.markFeatureStatus(fid, cache.testsPassed ? "failed_review" : "failed_tests");
    await this.pushAndOpenFailedPr(fid, feature, cache);
    this.handleEvent({ type: "REVIEW_EXHAUSTED" });
  }

  private async doPushPr(): Promise<void> {
    const fid = this.currentFeatureId!;
    const cache = this.runCache!;
    const feature = this.loadFeature(fid)!;

    await gh.push(cache.branch, worktreePath());

    const body = `## Feature

${feature.description}

**Rationale:** ${feature.rationale}

**Acceptance criteria:**
${feature.acceptance_criteria.map((c) => `- ${c}`).join("\n")}

---

🤖 Generated autonomously by my-claude-code's evolve loop.`;

    const pr = await gh.openPr({
      title: feature.title,
      body,
      base: "main",
      head: cache.branch,
      cwd: worktreePath(),
    });
    cache.prNumber = pr.number;
    cache.prUrl = pr.url;

    const review = cache.review!;
    const reviewBody = `## Self-review

**Verdict:** ${review.verdict}
**Risk:** ${review.reasoning.risk_level}

${review.reasoning.summary}

${review.reasoning.strengths.length ? `### Strengths\n${review.reasoning.strengths.map((s) => `- ${s}`).join("\n")}\n` : ""}
${review.reasoning.concerns.length ? `### Concerns\n${review.reasoning.concerns.map((s) => `- ${s}`).join("\n")}\n` : ""}
${review.reasoning.requested_changes.length ? `### Requested changes (overridden — out of iterations or already addressed)\n${review.reasoning.requested_changes.map((s) => `- ${s}`).join("\n")}\n` : ""}`;

    await gh.commentPr(pr.number, reviewBody, worktreePath());

    // Persist PR row
    const insertRes = getDb()
      .prepare(
        `INSERT INTO prs
         (feature_id, branch, gh_number, url, head_sha, state, review_verdict,
          review_reasoning, diff_stats, test_output, created_at)
         VALUES (?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)`
      )
      .run(
        fid,
        cache.branch,
        pr.number,
        pr.url,
        cache.commitSha,
        review.verdict,
        JSON.stringify(review.reasoning),
        JSON.stringify(cache.diffStats),
        cache.testOutput.slice(-4000),
        Date.now()
      );
    this.currentPrId = insertRes.lastInsertRowid as number;

    log({ event_type: "pr_opened", payload: { number: pr.number, url: pr.url }, feature_id: fid });
    this.handleEvent({ type: "PR_OPENED" });
  }

  private async doMerge(): Promise<void> {
    const fid = this.currentFeatureId!;
    const cache = this.runCache!;
    if (!cache.prNumber) throw new Error("doMerge: no PR number");

    let mergeSha: string | null = null;
    try {
      mergeSha = await gh.mergePr(cache.prNumber, "squash", worktreePath());
    } catch (err) {
      const msg = err instanceof GhError ? err.message : (err as Error).message;
      // Verify actual state on GitHub: if the PR is already merged, treat the
      // exception as a local-cleanup failure and continue. This handles the
      // pre-fix case where `gh pr merge --delete-branch` succeeded remotely
      // but failed to delete the local branch.
      try {
        const state = await gh.getPrState(cache.prNumber, worktreePath());
        if (state === "MERGED") {
          log({
            level: "warn",
            event_type: "merge",
            payload: { number: cache.prNumber, recovered: true, original_error: msg },
            feature_id: fid,
          });
          // Best-effort: pull main to get the merge SHA.
          try {
            await execa("git", ["fetch", "origin", "main"], { cwd: worktreePath() });
            const r = await execa("git", ["rev-parse", "origin/main"], { cwd: worktreePath() });
            mergeSha = (r.stdout ?? "").trim() || null;
          } catch {
            /* leave mergeSha null */
          }
        } else {
          log({ level: "error", event_type: "error", payload: { message: `merge failed: ${msg}` }, feature_id: fid });
          this.handleEvent({ type: "MERGE_FAILED" });
          return;
        }
      } catch (verifyErr) {
        log({
          level: "error",
          event_type: "error",
          payload: { message: `merge failed and could not verify: ${msg}` },
          feature_id: fid,
        });
        this.handleEvent({ type: "MERGE_FAILED" });
        return;
      }
    }

    getDb()
      .prepare(`UPDATE prs SET state = 'merged', merged_at = ?, head_sha = ? WHERE id = ?`)
      .run(Date.now(), mergeSha, this.currentPrId!);
    this.markFeatureStatus(fid, "merged");
    log({ event_type: "merge", payload: { number: cache.prNumber, sha: mergeSha }, feature_id: fid });
    this.handleEvent({ type: "MERGE_DONE" });
  }

  private async doMigrate(): Promise<void> {
    const fid = this.currentFeatureId!;
    const result = await runMigration(fid);
    if (result.ok) {
      // If runMigration didn't process.exit (no supervisor), we end up here.
      this.handleEvent({ type: "MIGRATION_DONE" });
    } else {
      // Mark the feature so we don't keep retrying it.
      this.markFeatureStatus(fid, "failed_at_migration");
      this.handleEvent({ type: "MIGRATION_FAILED" });
    }
  }

  private async doRollback(): Promise<void> {
    log({ event_type: "rollback", payload: {}, feature_id: this.currentFeatureId });
    await this.sleep(200);
    this.handleEvent({ type: "ROLLBACK_DONE" });
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────

  private async pushAndOpenFailedPr(fid: number, feature: Feature, cache: RunCache): Promise<void> {
    try {
      await gh.push(cache.branch, worktreePath());
      const body = `## Feature (FAILED)\n\n${feature.description}\n\n**Note:** the autonomous agent failed to satisfy this feature within the iteration budget. The branch is left for inspection.\n\nLast self-review: ${cache.review?.reasoning.summary ?? "(none)"}`;
      const pr = await gh.openPr({
        title: `[FAILED] ${feature.title}`,
        body,
        base: "main",
        head: cache.branch,
        cwd: worktreePath(),
      });
      cache.prNumber = pr.number;
      cache.prUrl = pr.url;

      getDb()
        .prepare(
          `INSERT INTO prs
           (feature_id, branch, gh_number, url, head_sha, state, review_verdict,
            review_reasoning, diff_stats, test_output, created_at)
           VALUES (?, ?, ?, ?, ?, 'failed', ?, ?, ?, ?, ?)`
        )
        .run(
          fid,
          cache.branch,
          pr.number,
          pr.url,
          cache.commitSha,
          cache.review?.verdict ?? null,
          cache.review ? JSON.stringify(cache.review.reasoning) : null,
          JSON.stringify(cache.diffStats),
          cache.testOutput.slice(-4000),
          Date.now()
        );
      log({ event_type: "pr_opened", payload: { number: pr.number, url: pr.url, failed: true }, feature_id: fid });
    } catch (err) {
      log({ level: "error", event_type: "error", payload: { message: `failed to open failed PR: ${(err as Error).message}` }, feature_id: fid });
    }
  }

  private async runBuildAndTests(cwd: string): Promise<{ output: string; passed: boolean }> {
    let output = "";
    try {
      const build = await execa("npm", ["run", "build", "--workspaces"], { cwd, reject: false });
      output += `=== build ===\n${build.stdout ?? ""}\n${build.stderr ?? ""}\n`;
      if (build.exitCode !== 0) return { output, passed: false };

      // Detect test script in backend; if absent, treat build as smoke test.
      const hasBackendTest = await this.hasNpmScript(`${cwd}/packages/backend/package.json`, "test");
      if (hasBackendTest) {
        const test = await execa("npm", ["test", "--workspace=packages/backend"], { cwd, reject: false });
        output += `=== backend test ===\n${test.stdout ?? ""}\n${test.stderr ?? ""}\n`;
        if (test.exitCode !== 0) return { output, passed: false };
      }
      return { output, passed: true };
    } catch (err) {
      output += `\n=== build error ===\n${(err as Error).message}`;
      return { output, passed: false };
    }
  }

  private async hasNpmScript(pkgPath: string, scriptName: string): Promise<boolean> {
    try {
      const fs = await import("fs/promises");
      const json = JSON.parse(await fs.readFile(pkgPath, "utf-8"));
      return Boolean(json?.scripts?.[scriptName]);
    } catch {
      return false;
    }
  }

  private async gitDiffNames(arg: string, cwd: string): Promise<string[]> {
    const { stdout } = await execa("git", ["diff", "--name-only", arg], { cwd });
    return (stdout ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
  }

  private loadFeature(id: number): Feature | null {
    const row = getDb()
      .prepare(
        `SELECT id, slug, title, description, rationale, acceptance_criteria,
                impact_score, effort_score, rank, status, iteration, tokens_used,
                created_at, started_at, completed_at
         FROM features WHERE id = ?`
      )
      .get(id) as
      | (Omit<Feature, "acceptance_criteria"> & { acceptance_criteria: string })
      | undefined;
    if (!row) return null;
    return { ...row, acceptance_criteria: JSON.parse(row.acceptance_criteria) };
  }

  private markFeatureStatus(featureId: number, status: FeatureStatus): void {
    getDb()
      .prepare(`UPDATE features SET status = ?, completed_at = ? WHERE id = ?`)
      .run(status, Date.now(), featureId);
  }

  private countPending(): number {
    const row = getDb()
      .prepare(`SELECT COUNT(*) AS n FROM features WHERE status = 'pending'`)
      .get() as { n: number };
    return row.n;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

export const orchestrator = new Orchestrator();
export type { Orchestrator };
