// Prisma migrations and the transactional backfill use the same session pool.
// Tests set DATABASE_URL explicitly and must never inherit a hosted DIRECT_URL.
export function migrationUrl(env: NodeJS.ProcessEnv = process.env) {
  const runtime = env.DATABASE_URL;
  if (!runtime) return env.DIRECT_URL || undefined;
  const pool = new URL(runtime);
  if (["localhost", "127.0.0.1", "[::1]"].includes(pool.hostname))
    return runtime;
  const shared = pool.hostname.endsWith(".pooler.supabase.com");
  if (!env.DIRECT_URL) {
    if (shared && pool.port === "6543")
      throw Error("Set DIRECT_URL to the Supabase session pooler on port 5432");
    return runtime;
  }
  const session = new URL(env.DIRECT_URL);
  if (shared || session.hostname.endsWith(".pooler.supabase.com")) {
    if (
      !shared ||
      pool.hostname !== session.hostname ||
      pool.username !== session.username ||
      pool.pathname !== session.pathname ||
      session.port !== "5432" ||
      session.searchParams.has("pgbouncer") ||
      !["postgres:", "postgresql:"].includes(session.protocol)
    )
      throw Error(
        "DIRECT_URL must use the same Supabase project and database on port 5432",
      );
  }
  return env.DIRECT_URL;
}

export function supabaseUrls(password: string | undefined) {
  if (!password || password.includes("[YOUR-PASSWORD]"))
    throw Error("Set SUPABASE_DB_PASSWORD in the private root .env");
  const session = new URL(
    "postgresql://postgres.qdozyxqkdcsdzqwjdnno@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres",
  );
  // Encode reserved characters exactly once. Never concatenate raw passwords into a URI.
  session.password = encodeURIComponent(password);
  session.searchParams.set("sslmode", "verify-full");
  const pool = new URL(session);
  pool.port = "6543";
  pool.searchParams.set("pgbouncer", "true");
  return { DATABASE_URL: pool.href, DIRECT_URL: session.href };
}
