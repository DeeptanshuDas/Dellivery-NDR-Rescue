import { expect, test } from "bun:test";
import { Database } from "../../packages/database/src";
import {
  migrationUrl,
  supabaseUrls,
} from "../../packages/database/src/connection";
import { X509Certificate } from "node:crypto";

test("Supabase separates session traffic and escapes reserved password characters", () => {
  const secret = "a:@/ %+#$&?ü";
  const urls = supabaseUrls(secret);
  const pool = new URL(urls.DATABASE_URL);
  const session = new URL(migrationUrl(urls)!);
  expect(pool.port).toBe("6543");
  expect(pool.searchParams.get("pgbouncer")).toBe("true");
  expect(session.port).toBe("5432");
  expect(session.searchParams.has("pgbouncer")).toBeFalse();
  expect(decodeURIComponent(pool.password)).toBe(secret);
  expect(decodeURIComponent(session.password)).toBe(secret);
  expect(() => supabaseUrls("[YOUR-PASSWORD]")).toThrow();
});

test("Hosted migrations reject another project or transaction endpoint and respect local test overrides", () => {
  const urls = supabaseUrls("example");
  expect(() => migrationUrl({ DATABASE_URL: urls.DATABASE_URL })).toThrow();
  expect(() =>
    migrationUrl({ ...urls, DIRECT_URL: urls.DATABASE_URL }),
  ).toThrow();
  const other = new URL(urls.DIRECT_URL);
  other.username = "postgres.other";
  expect(() => migrationUrl({ ...urls, DIRECT_URL: other.href })).toThrow();
  const local = "postgresql://localhost/rescue_test";
  expect(migrationUrl({ ...urls, DATABASE_URL: local })).toBe(local);
});

test("pg uses the pinned Supabase root and enforces peer certificate validation", async () => {
  const { DATABASE_URL } = supabaseUrls("example");
  const db = new Database({ connectionString: DATABASE_URL });
  try {
    const ssl = db.options.ssl;
    if (!ssl || typeof ssl === "boolean" || typeof ssl.ca !== "string")
      throw Error("Missing CA");
    expect(ssl.rejectUnauthorized).toBeTrue();
    const file = await Bun.file(
      "packages/database/src/supabase-root.crt",
    ).text();
    expect(new X509Certificate(ssl.ca).fingerprint256).toBe(
      new X509Certificate(file).fingerprint256,
    );
    expect(
      new X509Certificate(ssl.ca).fingerprint256
        .replaceAll(":", "")
        .toLowerCase(),
    ).toBe("807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa");
    expect(
      new URL(db.options.connectionString!).searchParams.has("sslmode"),
    ).toBeFalse();
  } finally {
    await db.end();
  }
});
