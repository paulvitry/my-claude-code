import { execa } from "execa";
import * as fs from "fs/promises";
import * as path from "path";
import { gh, GhError } from "./gh.js";
import { mainCheckoutPath } from "./worktree.js";
import { getDb, closeDb } from "./db.js";
import { log } from "./activity-log.js";
import * as runnerIpc from "./runner-ipc.js";

/**
 * Migration: after a feature is merged on origin/main, pull it into the
 * main checkout, build, test, and restart the backend via the supervisor.
 *
 * On failure: revert the merge, record the rollback, and let the orchestrator
 * keep going with the next feature.
 *
 * If no supervisor is configured (dev mode without `dev:evolve`), the
 * migration still pulls + builds + tests, but skips the restart and just
 * records success. The new code lives on disk; the running backend keeps
 * running the old code until manually restarted.
 */

export interface MigrationResult {
  ok: boolean;
  fromSha: string;
  toSha: string | null;
  rollback?: boolean;
  error?: string;
}

export async function runMigration(featureId: number): Promise<MigrationResult> {
  const cwd = mainCheckoutPath();
  const db = getDb();

  const fromSha = await gh.currentSha(cwd);
  log({
    event_type: "migration_started",
    payload: { from_sha: fromSha.slice(0, 7) },
    feature_id: featureId,
  });

  const insert = db
    .prepare(
      `INSERT INTO migrations_history (from_sha, status, feature_id, created_at)
       VALUES (?, 'pending', ?, ?)`
    )
    .run(fromSha, featureId, Date.now());
  const migrationId = insert.lastInsertRowid as number;

  try {
    // 1. Pull main into the main checkout.
    await gh.pullMain(cwd);
    const toSha = await gh.currentSha(cwd);
    db.prepare(`UPDATE migrations_history SET to_sha = ? WHERE id = ?`).run(toSha, migrationId);

    if (toSha === fromSha) {
      // Nothing actually moved (e.g. fast-forward already done elsewhere).
      db.prepare(
        `UPDATE migrations_history SET status = 'succeeded', completed_at = ? WHERE id = ?`
      ).run(Date.now(), migrationId);
      log({
        event_type: "migration_succeeded",
        payload: { reason: "no_change", to_sha: toSha.slice(0, 7) },
        feature_id: featureId,
      });
      return { ok: true, fromSha, toSha };
    }

    // 2. Build.
    db.prepare(`UPDATE migrations_history SET status = 'building' WHERE id = ?`).run(migrationId);
    log({ event_type: "build_started", payload: { stage: "main_checkout" }, feature_id: featureId });

    const build = await execa("npm", ["run", "build", "--workspaces"], { cwd, reject: false });
    const buildOutput = `${build.stdout ?? ""}\n${build.stderr ?? ""}`;
    db.prepare(`UPDATE migrations_history SET test_output = ? WHERE id = ?`).run(
      buildOutput.slice(-8000),
      migrationId
    );
    log({
      event_type: "build_result",
      payload: { passed: build.exitCode === 0 },
      feature_id: featureId,
    });

    if (build.exitCode !== 0) {
      return await rollback(
        cwd,
        migrationId,
        featureId,
        fromSha,
        toSha,
        `build failed: ${buildOutput.slice(-1500)}`
      );
    }

    // 3. Test (if a test script exists in backend).
    db.prepare(`UPDATE migrations_history SET status = 'testing' WHERE id = ?`).run(migrationId);
    const hasBackendTest = await packageHasScript(
      path.join(cwd, "packages/backend/package.json"),
      "test"
    );
    if (hasBackendTest) {
      const test = await execa("npm", ["test", "--workspace=packages/backend"], {
        cwd,
        reject: false,
      });
      const testOutput = `${test.stdout ?? ""}\n${test.stderr ?? ""}`;
      log({
        event_type: "test_result",
        payload: { passed: test.exitCode === 0 },
        feature_id: featureId,
      });
      if (test.exitCode !== 0) {
        db.prepare(`UPDATE migrations_history SET test_output = ? WHERE id = ?`).run(
          testOutput.slice(-8000),
          migrationId
        );
        return await rollback(
          cwd,
          migrationId,
          featureId,
          fromSha,
          toSha,
          `tests failed: ${testOutput.slice(-1500)}`
        );
      }
    }

    // 4. Restart via supervisor — or skip if not configured.
    db.prepare(`UPDATE migrations_history SET status = 'restarting' WHERE id = ?`).run(migrationId);

    if (runnerIpc.isAvailable()) {
      try {
        await runnerIpc.requestRestart("feature_merged", toSha);
      } catch (err) {
        return await rollback(
          cwd,
          migrationId,
          featureId,
          fromSha,
          toSha,
          `restart request failed: ${(err as Error).message}`
        );
      }
      // Success path: mark succeeded so the post-restart boot can verify it,
      // then exit. The supervisor respawns us.
      db.prepare(
        `UPDATE migrations_history SET status = 'succeeded', completed_at = ? WHERE id = ?`
      ).run(Date.now(), migrationId);
      log({
        event_type: "migration_succeeded",
        payload: { to_sha: toSha.slice(0, 7), restarting: true },
        feature_id: featureId,
      });

      // Give SSE clients a beat to receive the event before we close down.
      await new Promise((r) => setTimeout(r, 200));
      closeDb();
      // The supervisor will see code 0 + restartRequested and respawn.
      process.exit(0);
    } else {
      // No supervisor — record success but warn that the running process is
      // still on the old code.
      db.prepare(
        `UPDATE migrations_history SET status = 'succeeded', completed_at = ? WHERE id = ?`
      ).run(Date.now(), migrationId);
      log({
        level: "warn",
        event_type: "migration_succeeded",
        payload: {
          to_sha: toSha.slice(0, 7),
          restart_skipped: "no supervisor — restart manually to pick up changes",
        },
        feature_id: featureId,
      });
      return { ok: true, fromSha, toSha };
    }
  } catch (err) {
    const msg = (err as Error).message;
    return await rollback(cwd, migrationId, featureId, fromSha, null, msg);
  }
}

async function rollback(
  cwd: string,
  migrationId: number,
  featureId: number,
  fromSha: string,
  toSha: string | null,
  reason: string
): Promise<MigrationResult> {
  const db = getDb();
  log({ level: "error", event_type: "migration_failed", payload: { reason }, feature_id: featureId });

  // Try a git revert -m 1 of the merge commit (the current HEAD on main).
  let reverted = false;
  if (toSha && toSha !== fromSha) {
    try {
      await gh.revertMerge(toSha, cwd);
      reverted = true;
      log({
        event_type: "rollback",
        payload: { reverted_sha: toSha.slice(0, 7) },
        feature_id: featureId,
      });
    } catch (err) {
      // Try a hard reset as last resort
      try {
        await gh.resetHard(fromSha, cwd);
        log({
          event_type: "rollback",
          payload: { hard_reset_to: fromSha.slice(0, 7), revert_failed: (err as Error).message },
          feature_id: featureId,
        });
        reverted = true;
      } catch (resetErr) {
        log({
          level: "error",
          event_type: "rollback",
          payload: { error: (resetErr as Error).message },
          feature_id: featureId,
        });
      }
    }
  }

  db.prepare(
    `UPDATE migrations_history
     SET status = 'rolled_back', error = ?, completed_at = ?
     WHERE id = ?`
  ).run(reason.slice(0, 4000), Date.now(), migrationId);

  return { ok: false, fromSha, toSha, rollback: reverted, error: reason };
}

async function packageHasScript(pkgPath: string, scriptName: string): Promise<boolean> {
  try {
    const json = JSON.parse(await fs.readFile(pkgPath, "utf-8"));
    return Boolean(json?.scripts?.[scriptName]);
  } catch {
    return false;
  }
}

/**
 * Called from the orchestrator boot path to reconcile any in-flight migration
 * row that was `restarting` when we exited. If we're back up and the row
 * still says restarting, the restart succeeded — promote to `succeeded`.
 */
export function reconcileMigrationOnBoot(): void {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, to_sha FROM migrations_history WHERE status = 'restarting' ORDER BY id DESC LIMIT 1`
    )
    .get() as { id: number; to_sha: string | null } | undefined;
  if (!row) return;
  db.prepare(
    `UPDATE migrations_history SET status = 'succeeded', completed_at = ? WHERE id = ?`
  ).run(Date.now(), row.id);
  log({
    event_type: "migration_succeeded",
    payload: { id: row.id, to_sha: row.to_sha?.slice(0, 7), reconciled: true },
  });
}
