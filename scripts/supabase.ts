// Explicit release operation. Never called by the standard install or build.
import { Database } from "../packages/database/src";
import { matchesProtectedSchema } from "./supabase-verify";
import {
  migrationUrl,
  supabaseUrls,
} from "../packages/database/src/connection";
import contract from "../packages/database/src/prisma/contract.json";

const log = (msg: string) => console.log("RELEASE_CHECK " + msg);
const tables = Object.keys(contract.roots);
const apply = process.argv.includes("--apply");

function target() {
  const input = process.env.DATABASE_URL;
  const url = input ? new URL(input) : undefined;
  const provided = url?.hostname.endsWith(".pooler.supabase.com");
  const urls = supabaseUrls(
    provided
      ? decodeURIComponent(url!.password)
      : process.env.SUPABASE_DB_PASSWORD,
  );
  const expected = new URL(urls.DATABASE_URL);
  if (
    provided &&
    (url!.host !== expected.host ||
      url!.username !== expected.username ||
      url!.pathname !== expected.pathname ||
      url!.hash)
  )
    throw Error("TARGET");
  if (process.env.DIRECT_URL)
    migrationUrl({ ...urls, DIRECT_URL: process.env.DIRECT_URL });
  return urls;
}
async function main() {
  const urls = target();
  const session = new Database({
    connectionString: urls.DIRECT_URL,
    max: 1,
    connectionTimeoutMillis: 12000,
  });
  const pool = new Database({
    connectionString: urls.DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 12000,
  });
  async function run(stage: string, args: string[]) {
    const child = Bun.spawn([process.execPath, ...args], {
      env: { ...process.env, ...urls },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (code) {
      if (stage === "verify" && code === 4) {
        const line = out
          .split(/\r?\n/)
          .find((l) => l.startsWith('{"formatVersion":'));
        if (line && matchesProtectedSchema(JSON.parse(line))) {
          log(
            "Prisma reports 23 RLS differences. Exact protected schema snapshot matched.",
          );
          return;
        }
      }
      // Only stable error categories are safe for CI output.
      const errors = (out + " " + err).match(
        /\b(?:[A-Z_]+\.[A-Z_]+|SELF_SIGNED_CERT_IN_CHAIN|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|P\d{4})\b/g,
      );
      log(stage + " failed " + [...new Set(errors)].slice(0, 5).join(" "));
      throw Error("CLI");
    }
    log(stage + " passed");
  }
  const prisma = ["run", "--cwd", "packages/database", "prisma", "db"];
  try {
    const snapshot = async (db: Database) =>
      (
        await db.query(
          `select current_setting('server_version_num')::int as version,
      (select count(*)::int from pg_tables where schemaname='public') as total,
      (select count(*)::int from pg_tables where schemaname='public' and tablename=any($1)) as managed,
      to_regnamespace('prisma') is not null as ledger`,
          [tables],
        )
      ).rows[0];
    const state = await snapshot(session);
    if (JSON.stringify(state) !== JSON.stringify(await snapshot(pool)))
      throw Error("TARGET");
    log("verified both poolers " + JSON.stringify(state));
    if (state.managed === 0 && (state.total || state.ledger))
      throw Error("NONEMPTY");
    if (
      state.managed !== 0 &&
      (state.managed !== tables.length || !state.ledger)
    )
      throw Error("PARTIAL");
    await run("plan", [...prisma, "migrate", "--dry-run", "--no-advance-ref"]);
    if (!apply && state.managed === 0) return;
    if (apply && state.managed === 0) {
      await run("deploy", ["run", "db:deploy"]);
      await session.tx(async (tx) => {
        for (const table of tables) {
          if (!/^[A-Za-z]+$/.test(table)) throw Error("TABLE");
          const name = 'public."' + table + '"';
          await tx.query("alter table " + name + " enable row level security");
          await tx.query(
            "revoke all on table " + name + " from anon, authenticated, public",
          );
        }
        await tx.query(
          "revoke execute on function public.rescue_change() from anon, authenticated, public",
        );
      });
      log("removed public API grants on application tables");
    }
    await run("signature", [...prisma, "verify", "--signature-only"]);
    await run("verify", [...prisma, "verify", "--json"]);
    const check = (
      await pool.query(
        `select count(*)::int as secured from pg_tables where schemaname='public' and tablename=any($1) and rowsecurity
       and not has_table_privilege('anon',format('public.%I',tablename),'select, insert, update, delete')
       and not has_table_privilege('authenticated',format('public.%I',tablename),'select, insert, update, delete')`,
        [tables],
      )
    ).rows[0];
    if (check.secured !== tables.length) throw Error("PERMISSIONS");
    const triggers = await pool.query(
      `select count(*)::int as n from pg_trigger g join pg_class c on c.oid=g.tgrelid
      where c.relnamespace='public'::regnamespace and c.relname=any($1)
      and g.tgfoid='public.rescue_change()'::regprocedure and g.tgenabled='O'`,
      [tables],
    );
    if (triggers.rows[0].n !== 9) throw Error("TRIGGERS");
    log("nine portal triggers enabled");
    await pool.tx(async (tx) => {
      await tx.query('select 1 from "PortalGrant", "ActionExecution" limit 0');
    });
    log("schema and restricted API access passed " + check.secured);
  } finally {
    await Promise.all([session.end(), pool.end()]);
  }
}
main().catch((error) => {
  const code = String(error.code || error.message);
  log(/^[A-Z0-9_]{2,40}$/.test(code) ? code : "failed");
  process.exitCode = 1;
});
