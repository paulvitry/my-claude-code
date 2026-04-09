import * as net from "net";

/**
 * Unix domain socket client used by the backend to talk to the
 * `scripts/evolve-runner.mjs` supervisor.
 *
 * The orchestrator calls `requestRestart()` after a successful migration.
 * The supervisor responds with RESTART_ACK; the orchestrator then closes
 * the SQLite handle and `process.exit(0)`s. The supervisor sees the child
 * exit and respawns it from the freshly-built dist/.
 *
 * If `EVOLVE_RUNNER_SOCKET` env is not set, the backend was started without
 * the supervisor (e.g. plain `node dist/index.js` for testing) and
 * `isAvailable()` returns false. Migration handlers in this case skip the
 * restart and just record the migration as succeeded — the new code lives
 * on disk and origin/main, but doesn't go live until the user manually
 * restarts.
 */

let socketPath: string | null = null;

export function init(path: string | undefined): void {
  socketPath = path && path.length > 0 ? path : null;
  if (socketPath) {
    console.log(`[runner-ipc] connected to supervisor at ${socketPath}`);
  } else {
    console.log("[runner-ipc] no supervisor (EVOLVE_RUNNER_SOCKET unset)");
  }
}

export function isAvailable(): boolean {
  return socketPath !== null;
}

interface RestartResult {
  acked: boolean;
}

export function requestRestart(reason: string, targetSha: string): Promise<RestartResult> {
  if (!socketPath) {
    return Promise.reject(new Error("runner socket not configured"));
  }
  const path = socketPath;
  return new Promise((resolve, reject) => {
    const client = net.createConnection(path);
    let buffer = "";
    let settled = false;

    const safeReject = (err: Error) => {
      if (settled) return;
      settled = true;
      try {
        client.destroy();
      } catch {
        /* ignore */
      }
      reject(err);
    };

    const timer = setTimeout(() => safeReject(new Error("runner ipc timeout")), 5000);

    client.on("connect", () => {
      client.write(
        JSON.stringify({ type: "RESTART_REQUEST", reason, targetSha }) + "\n"
      );
    });

    client.on("data", (data) => {
      buffer += data.toString();
      const newlineIdx = buffer.indexOf("\n");
      if (newlineIdx === -1) return;
      const line = buffer.slice(0, newlineIdx);
      try {
        const msg = JSON.parse(line);
        if (msg.type === "RESTART_ACK") {
          clearTimeout(timer);
          settled = true;
          client.end();
          resolve({ acked: true });
        }
      } catch (err) {
        safeReject(err as Error);
      }
    });

    client.on("error", (err) => {
      clearTimeout(timer);
      safeReject(err);
    });
  });
}
