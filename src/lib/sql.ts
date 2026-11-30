import fs from "fs";
import path from "path";

export type Row = Record<string, unknown>;

/** A tiny query surface shared by local SQLite and hosted Postgres. */
export type Sql = {
  exec(sql: string): Promise<void>;
  all<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Row>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<void>;
  tx<T>(fn: (sql: Sql) => Promise<T>): Promise<T>;
};

/** Turn `?` placeholders into `$1`, `$2`, … for node-postgres. */
export function numberPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => {
    index += 1;
    return `$${index}`;
  });
}

export function databaseUrl(): string | undefined {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL;
  if (url && /^postgres(ql)?:\/\//i.test(url)) return url;
  return undefined;
}

const globalSql = globalThis as unknown as { tokenOptimizerSql?: Promise<Sql> };

export function database(): Promise<Sql> {
  if (!globalSql.tokenOptimizerSql) {
    globalSql.tokenOptimizerSql = open().catch((error) => {
      globalSql.tokenOptimizerSql = undefined;
      throw error;
    });
  }
  return globalSql.tokenOptimizerSql;
}

async function open(): Promise<Sql> {
  const url = databaseUrl();
  if (url) return openPostgres(url);
  if (process.env.VERCEL) {
    throw new Error(
      "AgentLedger needs a Postgres database on Vercel. Set DATABASE_URL (Neon, Vercel Postgres POSTGRES_URL, or any postgres:// URL). LLM_API_KEY is optional.",
    );
  }
  return openSqlite();
}

async function openSqlite(): Promise<Sql> {
  const { DatabaseSync } = await import("node:sqlite");
  // v2 file: per-user schema. The old single-workspace file (token-optimizer.db) is left untouched.
  const file = process.env.TOKEN_OPTIMIZER_DB || path.join(process.cwd(), "data", "agentledger-v2.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL");
  const sql = sqliteSql(db);
  await migrate(sql);
  return sql;
}

function sqliteSql(db: import("node:sqlite").DatabaseSync): Sql {
  const sql: Sql = {
    async exec(text) {
      db.exec(text);
    },
    async all<T = Row>(text: string, params: unknown[] = []) {
      return db.prepare(text).all(...(params as never[])) as T[];
    },
    async get<T = Row>(text: string, params: unknown[] = []) {
      return db.prepare(text).get(...(params as never[])) as T | undefined;
    },
    async run(text, params = []) {
      db.prepare(text).run(...(params as never[]));
    },
    async tx(fn) {
      db.exec("BEGIN");
      try {
        const result = await fn(sql);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return sql;
}

async function openPostgres(url: string): Promise<Sql> {
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString: url,
    max: 1,
    ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false },
  });
  const sql = postgresSql(pool);
  await migrate(sql);
  return sql;
}

function postgresSql(pool: import("pg").Pool, client?: import("pg").PoolClient): Sql {
  const runner = client ?? pool;
  const sql: Sql = {
    async exec(text) {
      const statements = text
        .split(";")
        .map((statement) => statement.trim())
        .filter(Boolean);
      for (const statement of statements) await runner.query(statement);
    },
    async all<T = Row>(text: string, params: unknown[] = []) {
      const result = await runner.query(numberPlaceholders(text), params);
      return result.rows as T[];
    },
    async get<T = Row>(text: string, params: unknown[] = []) {
      const rows = await sql.all<T>(text, params);
      return rows[0];
    },
    async run(text, params = []) {
      await runner.query(numberPlaceholders(text), params);
    },
    async tx(fn) {
      if (client) return fn(sql);
      const held = await pool.connect();
      const scoped = postgresSql(pool, held);
      try {
        await held.query("BEGIN");
        const result = await fn(scoped);
        await held.query("COMMIT");
        return result;
      } catch (error) {
        await held.query("ROLLBACK");
        throw error;
      } finally {
        held.release();
      }
    },
  };
  return sql;
}

/**
 * Every user-owned table carries user_id. On Supabase the same layout is created by the
 * agentledger_per_user_data migration (user_id uuid -> auth.users, RLS on); these statements
 * are no-ops there and build the schema for local SQLite or a bare Postgres.
 */
export async function migrate(db: Sql) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS settings (user_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (user_id, key));
    CREATE TABLE IF NOT EXISTS models (
      user_id TEXT NOT NULL, id TEXT NOT NULL, label TEXT NOT NULL, provider TEXT NOT NULL, litellm_model TEXT NOT NULL,
      tier TEXT NOT NULL, input_per_mtok REAL NOT NULL, output_per_mtok REAL NOT NULL,
      cache_read REAL NOT NULL, notes TEXT NOT NULL, price_as_of TEXT NOT NULL, sort_order INTEGER NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE TABLE IF NOT EXISTS calls (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, request_id TEXT, workflow_id TEXT, workflow_name TEXT, task_id TEXT,
      step TEXT, team TEXT, model TEXT, input_tokens INTEGER, cached_tokens INTEGER, cache_write_tokens INTEGER,
      output_tokens INTEGER, latency_ms INTEGER, timestamp TEXT, source TEXT, meta_json TEXT,
      UNIQUE (user_id, request_id)
    );
    CREATE INDEX IF NOT EXISTS calls_user_workflow ON calls (user_id, workflow_id, task_id);
    CREATE INDEX IF NOT EXISTS calls_user_time ON calls (user_id, timestamp);
    CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL, plan_json TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS plans_user ON plans (user_id);
    CREATE TABLE IF NOT EXISTS budgets (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, scope TEXT NOT NULL, scope_id TEXT NOT NULL,
      amount_usd REAL NOT NULL, webhook_url TEXT NOT NULL, email TEXT NOT NULL, degrade_json TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS budgets_user ON budgets (user_id);
    CREATE TABLE IF NOT EXISTS alerts (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, budget_id TEXT NOT NULL, level INTEGER NOT NULL, month_key TEXT NOT NULL,
      spend REAL NOT NULL, budget_amount REAL NOT NULL, projected REAL NOT NULL, message TEXT NOT NULL,
      degrade TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS alerts_user ON alerts (user_id);
    CREATE TABLE IF NOT EXISTS deliveries (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, alert_id TEXT NOT NULL, channel TEXT NOT NULL, target TEXT NOT NULL,
      payload TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS deliveries_user ON deliveries (user_id);
    CREATE TABLE IF NOT EXISTS routes (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, yaml TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS routes_user ON routes (user_id);
    CREATE TABLE IF NOT EXISTS bookmarks (user_id TEXT NOT NULL, ref TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (user_id, ref));
    CREATE TABLE IF NOT EXISTS devices (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS devices_user ON devices (user_id);
    CREATE TABLE IF NOT EXISTS ingest_keys (
      user_id TEXT PRIMARY KEY, key_hash TEXT NOT NULL UNIQUE, key_hint TEXT NOT NULL, created_at TEXT NOT NULL
    );
  `);
}
