import { EventEmitter } from "events";
import { getDb } from "./db.js";
import type { ActivityEvent, ActivityLevel, ActivityEventType } from "./types.js";

/**
 * Append-only activity log + in-process event bus.
 *
 * - Every event is persisted to `activity_log` (so it survives restarts and
 *   the dashboard can hydrate history on connect).
 * - Every event is also emitted on the in-memory bus, which the SSE handler
 *   in routes/evolve.ts subscribes to for live fan-out.
 *
 * One module, one source of truth. Do not write to `activity_log` from
 * anywhere except `log()` here.
 */

const emitter = new EventEmitter();
emitter.setMaxListeners(100);

export interface LogInput {
  level?: ActivityLevel;
  event_type: ActivityEventType;
  payload?: unknown;
  feature_id?: number | null;
}

export function log(input: LogInput): ActivityEvent {
  const db = getDb();
  const ts = Date.now();
  const level: ActivityLevel = input.level ?? "info";
  const payloadJson = input.payload === undefined ? null : JSON.stringify(input.payload);
  const featureId = input.feature_id ?? null;

  const result = db
    .prepare(
      `INSERT INTO activity_log (timestamp, level, event_type, payload_json, feature_id)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(ts, level, input.event_type, payloadJson, featureId);

  const event: ActivityEvent = {
    id: result.lastInsertRowid as number,
    timestamp: ts,
    level,
    event_type: input.event_type,
    payload: input.payload ?? null,
    feature_id: featureId,
  };

  emitter.emit("event", event);
  return event;
}

/**
 * Read the most recent N events for initial dashboard hydration. Returned
 * in chronological (oldest first) order so the UI can append-only.
 */
export function recent(limit = 200): ActivityEvent[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, timestamp, level, event_type, payload_json, feature_id
       FROM activity_log
       ORDER BY id DESC
       LIMIT ?`
    )
    .all(limit) as Array<{
    id: number;
    timestamp: number;
    level: ActivityLevel;
    event_type: ActivityEventType;
    payload_json: string | null;
    feature_id: number | null;
  }>;

  return rows
    .reverse()
    .map((row) => ({
      id: row.id,
      timestamp: row.timestamp,
      level: row.level,
      event_type: row.event_type,
      payload: row.payload_json ? JSON.parse(row.payload_json) : null,
      feature_id: row.feature_id,
    }));
}

/**
 * Subscribe to live events. Returns an unsubscribe function.
 * The SSE handler uses this; pass a callback that writes to the stream.
 */
export function subscribe(cb: (event: ActivityEvent) => void): () => void {
  emitter.on("event", cb);
  return () => emitter.off("event", cb);
}
