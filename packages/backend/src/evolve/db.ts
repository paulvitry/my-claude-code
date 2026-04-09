import Database from "better-sqlite3";
import * as path from "path";
import * as fs from "fs";
import { fileURLToPath } from "url";

// better-sqlite3 uses CJS `export = Database` with a merged namespace.
// `Database.Database` is the instance type alias the namespace exposes.
type DatabaseType = Database.Database;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Singleton SQLite handle for the evolve subsystem.
 *
 * Schema migrations live as inline SQL in the `MIGRATIONS` array below.
 * They run sequentially on first connect; the `_db_migrations` table tracks
 * which versions have already been applied.
 *
 * DB file lives outside of dist/ so it survives backend rebuilds:
 *   <repo>/packages/backend/data/evolve.sqlite
 */

// __dirname is packages/backend/dist/evolve at runtime, so two levels up
// lands inside packages/backend (where we want the data dir to live).
const DB_DIR = path.resolve(__dirname, "../../data");
const DB_PATH = path.join(DB_DIR, "evolve.sqlite");

let dbInstance: DatabaseType | null = null;

interface MigrationDef {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: MigrationDef[] = [
  {
    version: 1,
    name: "initial",
    sql: `
      CREATE TABLE IF NOT EXISTS orchestrator_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        state TEXT NOT NULL DEFAULT 'idle',
        running INTEGER NOT NULL DEFAULT 0,
        current_feature_id INTEGER,
        current_pr_id INTEGER,
        current_iteration INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        updated_at INTEGER NOT NULL
      );

      INSERT OR IGNORE INTO orchestrator_state (id, state, running, updated_at)
        VALUES (1, 'idle', 0, strftime('%s','now') * 1000);

      CREATE TABLE IF NOT EXISTS features (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        rationale TEXT NOT NULL,
        acceptance_criteria TEXT NOT NULL,
        impact_score INTEGER NOT NULL,
        effort_score INTEGER NOT NULL,
        rank INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        iteration INTEGER NOT NULL DEFAULT 0,
        tokens_used INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        completed_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_features_status ON features(status);
      CREATE INDEX IF NOT EXISTS idx_features_rank ON features(rank);

      CREATE TABLE IF NOT EXISTS prs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        feature_id INTEGER NOT NULL REFERENCES features(id),
        branch TEXT NOT NULL,
        gh_number INTEGER,
        url TEXT,
        head_sha TEXT,
        state TEXT NOT NULL DEFAULT 'draft',
        review_verdict TEXT,
        review_reasoning TEXT,
        diff_stats TEXT,
        test_output TEXT,
        merged_at INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_prs_feature ON prs(feature_id);
      CREATE INDEX IF NOT EXISTS idx_prs_state ON prs(state);

      CREATE TABLE IF NOT EXISTS activity_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp INTEGER NOT NULL,
        level TEXT NOT NULL DEFAULT 'info',
        event_type TEXT NOT NULL,
        payload_json TEXT,
        feature_id INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_activity_timestamp ON activity_log(timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_activity_feature ON activity_log(feature_id);

      CREATE TABLE IF NOT EXISTS credits (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        budget_tokens INTEGER NOT NULL DEFAULT 0,
        used_tokens INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );

      INSERT OR IGNORE INTO credits (id, budget_tokens, used_tokens, updated_at)
        VALUES (1, 0, 0, strftime('%s','now') * 1000);

      CREATE TABLE IF NOT EXISTS migrations_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        from_sha TEXT,
        to_sha TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        test_output TEXT,
        error TEXT,
        feature_id INTEGER,
        created_at INTEGER NOT NULL,
        completed_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_migrations_status ON migrations_history(status);
    `,
  },
];

function ensureDataDir() {
  if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
  }
}

function runMigrations(db: DatabaseType) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _db_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at INTEGER NOT NULL
    );
  `);

  const applied = new Set(
    db
      .prepare("SELECT version FROM _db_migrations")
      .all()
      .map((r: any) => r.version as number)
  );

  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    const tx = db.transaction(() => {
      db.exec(m.sql);
      db.prepare(
        "INSERT INTO _db_migrations (version, name, applied_at) VALUES (?, ?, ?)"
      ).run(m.version, m.name, Date.now());
    });
    tx();
    console.log(`[evolve/db] applied migration ${m.version}: ${m.name}`);
  }
}

export function getDb(): DatabaseType {
  if (dbInstance) return dbInstance;
  ensureDataDir();
  dbInstance = new Database(DB_PATH);
  dbInstance.pragma("journal_mode = WAL");
  dbInstance.pragma("foreign_keys = ON");
  runMigrations(dbInstance);
  return dbInstance;
}

export function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

/**
 * For tests / dev resets only — drops and recreates the entire schema.
 */
export function resetDb() {
  closeDb();
  if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
  return getDb();
}

export const DB_FILE_PATH = DB_PATH;
