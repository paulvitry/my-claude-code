#!/usr/bin/env node
/**
 * Evolve supervisor.
 *
 * Started by `npm run dev:evolve`. Spawns the backend as a child and listens
 * on a Unix domain socket for IPC messages from the orchestrator. Restarts
 * the backend on RESTART_REQUEST. If the backend fails to boot too many times
 * in a row, performs a hard rollback to the last known-good SHA.
 *
 * macOS / Linux only — Windows would need named pipes.
 */

import { spawn, execSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, unlinkSync } from "node:fs";
import * as path from "node:path";
import * as url from "node:url";

const __filename = url.fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const SOCKET_PATH = process.env.EVOLVE_RUNNER_SOCKET || "/tmp/evolve-runner.sock";
const BACKEND_ENTRY = path.join("packages", "backend", "dist", "index.js");
const MAX_BOOT_FAILURES = 2;
const BOOT_HEALTHY_AFTER_MS = 5000; // child must stay alive this long to count as a healthy boot

let child = null;
let bootFailures = 0;
let lastGoodSha = null;
let restartRequested = false;
let bootHealthyTimer = null;
let shuttingDown = false;

function logRunner(msg, ...rest) {
  console.log(`[runner] ${msg}`, ...rest);
}

function captureSha() {
  try {
    return execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim();
  } catch {
    return null;
  }
}

function buildBackend() {
  logRunner("building backend…");
  try {
    execSync("npm run build --workspaces", { stdio: "inherit", cwd: ROOT });
    return true;
  } catch (err) {
    console.error("[runner] build failed:", err.message);
    return false;
  }
}

function spawnBackend() {
  if (shuttingDown) return;
  if (!buildBackend()) {
    handleBootFailure("build_failed");
    return;
  }

  logRunner("spawning backend…");
  child = spawn("node", [BACKEND_ENTRY], {
    cwd: ROOT,
    env: { ...process.env, EVOLVE_RUNNER_SOCKET: SOCKET_PATH },
    stdio: "inherit",
  });

  // If the child stays alive past this timer, we consider the boot healthy
  // and reset the failure counter + record the SHA as good.
  bootHealthyTimer = setTimeout(() => {
    if (child) {
      bootFailures = 0;
      lastGoodSha = captureSha();
      logRunner("boot healthy, last_good_sha =", lastGoodSha?.slice(0, 7));
    }
  }, BOOT_HEALTHY_AFTER_MS);

  child.on("exit", (code, signal) => {
    if (bootHealthyTimer) {
      clearTimeout(bootHealthyTimer);
      bootHealthyTimer = null;
    }
    logRunner(`backend exited code=${code} signal=${signal} restartRequested=${restartRequested}`);
    child = null;

    if (shuttingDown) return;

    if (restartRequested) {
      // Planned restart from a successful migration — refresh build and respawn.
      restartRequested = false;
      bootFailures = 0;
      lastGoodSha = captureSha();
      setTimeout(spawnBackend, 250);
      return;
    }

    if (code === 0) {
      logRunner("clean exit; supervisor exiting too");
      shutdown(0);
      return;
    }

    handleBootFailure(`crash (code=${code})`);
  });
}

function handleBootFailure(reason) {
  bootFailures += 1;
  logRunner(`boot failure ${bootFailures}/${MAX_BOOT_FAILURES} — ${reason}`);
  if (bootFailures >= MAX_BOOT_FAILURES) {
    logRunner("too many failures, rolling back to", lastGoodSha?.slice(0, 7));
    if (lastGoodSha) {
      try {
        execSync(`git reset --hard ${lastGoodSha}`, { stdio: "inherit", cwd: ROOT });
        bootFailures = 0;
        setTimeout(spawnBackend, 500);
      } catch (err) {
        console.error("[runner] rollback failed:", err.message);
        shutdown(1);
      }
    } else {
      console.error("[runner] no last_good_sha; giving up");
      shutdown(1);
    }
    return;
  }
  setTimeout(spawnBackend, 1000 * bootFailures);
}

function shutdown(code = 0) {
  shuttingDown = true;
  if (child) {
    try {
      child.kill();
    } catch {
      /* ignore */
    }
  }
  if (existsSync(SOCKET_PATH)) {
    try {
      unlinkSync(SOCKET_PATH);
    } catch {
      /* ignore */
    }
  }
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

// IPC server
if (existsSync(SOCKET_PATH)) {
  try {
    unlinkSync(SOCKET_PATH);
  } catch {
    /* ignore */
  }
}

const server = createServer((conn) => {
  let buffer = "";
  conn.on("data", (data) => {
    buffer += data.toString();
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.type === "RESTART_REQUEST") {
          logRunner("RESTART_REQUEST", msg.reason ?? "(no reason)", msg.targetSha?.slice(0, 7));
          restartRequested = true;
          conn.write(JSON.stringify({ type: "RESTART_ACK" }) + "\n");
        } else if (msg.type === "HEALTH_PING") {
          conn.write(JSON.stringify({ type: "HEALTH_PONG" }) + "\n");
        }
      } catch (err) {
        console.error("[runner] bad ipc message:", err.message);
      }
    }
  });
  conn.on("error", (err) => {
    console.error("[runner] ipc connection error:", err.message);
  });
});

server.on("error", (err) => {
  console.error("[runner] ipc server error:", err.message);
  shutdown(1);
});

server.listen(SOCKET_PATH, () => {
  logRunner("IPC server listening on", SOCKET_PATH);
  lastGoodSha = captureSha();
  spawnBackend();
});
