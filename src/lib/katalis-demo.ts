import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Pool, type PoolClient } from "pg";

// Public demo data lives in its own schema, never in the student schema or the
// Payload content tables. Accounts and receipts below are entirely fictional.
const DEMO_SCHEMA = "katalis_demo";
const DEMO_SLUG = "demo-pengajuan-sekolah";
const DEMO_DEADLINE = "2099-01-10";
const SESSION_HOURS = 8;
const TOKEN = /^[0-9a-f]{64}$/;
const SESSION = /^[0-9a-f]{64}$/;

const STAGES = [
  { name: "Penyisihan Demo", date: "2099-01-15" },
  { name: "Final Demo", date: "2099-01-16" },
] as const;

const GROUPS = {
  "demo-a": {
    label: "Kelompok Demo A",
    outcome: "clear",
    stages: [
      { ...STAGES[0], outcome: "clear", reason: "no-conflict" },
      { ...STAGES[1], outcome: "clear", reason: "no-conflict" },
    ],
  },
  "demo-b": {
    label: "Kelompok Demo B",
    outcome: "conflict",
    stages: [
      { ...STAGES[0], outcome: "conflict", reason: "lab" },
      { ...STAGES[1], outcome: "unknown", reason: "uncovered" },
    ],
  },
  "demo-c": {
    label: "Kelompok Demo C",
    outcome: "unknown",
    stages: [
      { ...STAGES[0], outcome: "unknown", reason: "uncovered" },
      { ...STAGES[1], outcome: "unknown", reason: "uncovered" },
    ],
  },
} as const;

const DEMO_NIS = ["00017001", "00017002", "00017003", "00017004"] as const;

type Group = keyof typeof GROUPS;
type Session = { nis: string };
type Receipt = { group: Group; outcome: string; stages: unknown };

export function demoEnabled(env = process.env) {
  const { KATALIS_DEMO: demo, KATALIS_DEMO_TOKEN: token, KATALIS_DEMO_KEY: key } = env;
  return demo === "1" && Boolean(token && key && TOKEN.test(token) && TOKEN.test(key) && token !== key);
}

export function isDemoGroup(value: unknown): value is Group {
  return typeof value === "string" && Object.hasOwn(GROUPS, value);
}

function isDemoNis(value: unknown): value is (typeof DEMO_NIS)[number] {
  return typeof value === "string" && DEMO_NIS.includes(value as (typeof DEMO_NIS)[number]);
}

function isDemoSession(value: unknown): value is string {
  return typeof value === "string" && SESSION.test(value);
}

function panel(receipts: Receipt[]) {
  return receipts.map(receipt => ({ label: GROUPS[receipt.group].label, ...receipt }));
}

function authorize(request: Request) {
  const token = process.env.KATALIS_DEMO_TOKEN;
  const value = request.headers.get("authorization");
  if (!token || !value?.startsWith("Bearer ")) return false;
  const supplied = value.slice(7);
  return TOKEN.test(supplied) && timingSafeEqual(Buffer.from(supplied), Buffer.from(token));
}

function digest(purpose: string, value: string) {
  const key = process.env.KATALIS_DEMO_KEY;
  if (!key) throw new Error("Demo key is missing.");
  return createHmac("sha256", Buffer.from(key, "hex")).update(`${purpose}:${value}`).digest("hex");
}

let demoPool: Pool | null = null;

function pool() {
  if (!demoPool) {
    demoPool = new Pool({
      connectionString: process.env.DATABASE_URI,
      ssl: process.env.KATALIS_DEMO_SSL === "0" ? false : { rejectUnauthorized: false },
      max: 2,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
    });
    demoPool.on("error", () => {});
  }
  return demoPool;
}

let schemaReady: Promise<void> | null = null;

function ensureSchema() {
  schemaReady ??= (async () => {
    const connection = await pool().connect();
    try {
      await connection.query("BEGIN");
      await connection.query("SELECT pg_advisory_xact_lock(hashtext('katalis_public_demo_schema'))");
      await connection.query(`
        CREATE SCHEMA IF NOT EXISTS ${DEMO_SCHEMA};
        CREATE TABLE IF NOT EXISTS ${DEMO_SCHEMA}.session (
          digest text PRIMARY KEY,
          nis text NOT NULL,
          expires_at timestamptz NOT NULL
        );
        CREATE TABLE IF NOT EXISTS ${DEMO_SCHEMA}.receipt (
          nis text NOT NULL,
          contest_slug text NOT NULL,
          class_group text NOT NULL,
          outcome text NOT NULL,
          stages jsonb NOT NULL,
          created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
          PRIMARY KEY (nis, contest_slug)
        );
      `);
      await connection.query("COMMIT");
    } catch (error) {
      await connection.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
  })().catch(error => {
    schemaReady = null;
    throw error;
  });
  return schemaReady;
}

async function readSession(connection: PoolClient, value: unknown): Promise<Session | null> {
  if (!isDemoSession(value)) return null;
  const result = await connection.query<{ nis: string }>(
    `SELECT nis FROM ${DEMO_SCHEMA}.session
     WHERE digest = $1 AND expires_at > clock_timestamp()`, [digest("demo-session", value)],
  );
  return result.rows[0] ? { nis: result.rows[0].nis } : null;
}

async function readReceipt(connection: PoolClient, nis: string) {
  return (await connection.query<Receipt>(
    `SELECT class_group AS "group", outcome, stages FROM ${DEMO_SCHEMA}.receipt
     WHERE nis = $1 AND contest_slug = $2`, [nis, DEMO_SLUG],
  )).rows[0];
}

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function postDemo(request: Request) {
  if (!demoEnabled() || !authorize(request)) return json({ status: "invalid" }, 404);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return json({ status: "invalid" }, 400);
  }
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > 4096)) {
    return json({ status: "invalid" }, 400);
  }
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return json({ status: "invalid" }, 400);
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ status: "invalid" }, 400);
  }

  await ensureSchema();
  const connection = await pool().connect();

  try {
    switch (body.action) {
      case "login": {
        if (!isDemoNis(body.nis) || body.password !== body.nis) return json({ status: "invalid" });
        const session = randomBytes(32).toString("hex");
        await connection.query("BEGIN");
        await connection.query(`DELETE FROM ${DEMO_SCHEMA}.session WHERE nis = $1`, [body.nis]);
        await connection.query(
          `INSERT INTO ${DEMO_SCHEMA}.session (digest, nis, expires_at)
           VALUES ($1, $2, clock_timestamp() + interval '${SESSION_HOURS} hours')`,
          [digest("demo-session", session), body.nis],
        );
        await connection.query("COMMIT");
        return json({ status: "ok", session });
      }
      case "session": {
        return json({ status: await readSession(connection, body.session) ? "ok" : "invalid" });
      }
      case "logout": {
        if (isDemoSession(body.session)) {
          await connection.query(`DELETE FROM ${DEMO_SCHEMA}.session WHERE digest = $1`,
            [digest("demo-session", body.session)]);
        }
        return json({ status: "ok" });
      }
      case "status": {
        const session = await readSession(connection, body.session);
        if (!session) return json({ status: "invalid" });
        const receipt = await readReceipt(connection, session.nis);
        return json(receipt ? { status: "saved", ...receipt } : { status: "open", deadline: DEMO_DEADLINE });
      }
      case "submit": {
        const session = await readSession(connection, body.session);
        if (!session) return json({ status: "invalid" });
        if (!isDemoGroup(body.group)) return json({ status: "group" });
        const group = GROUPS[body.group];
        await connection.query(
          `INSERT INTO ${DEMO_SCHEMA}.receipt (nis, contest_slug, class_group, outcome, stages)
           VALUES ($1, $2, $3, $4, $5::jsonb)
           ON CONFLICT (nis, contest_slug) DO NOTHING`,
          [session.nis, DEMO_SLUG, body.group, group.outcome, JSON.stringify(group.stages)],
        );
        const receipt = await readReceipt(connection, session.nis);
        return receipt ? json({ status: "saved", ...receipt }) : json({ status: "invalid" });
      }
      case "panel": {
        const receipts = (await connection.query<Receipt>(
          `SELECT class_group AS "group", outcome, stages FROM ${DEMO_SCHEMA}.receipt
           WHERE contest_slug = $1 ORDER BY created_at`, [DEMO_SLUG],
        )).rows;
        return json({ status: "ok", receipts: panel(receipts) });
      }
      default:
        return json({ status: "invalid" });
    }
  } finally {
    connection.release();
  }
}
