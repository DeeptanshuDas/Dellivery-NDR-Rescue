import { resolve } from "node:path";
import { config } from "dotenv";
import "dotenv/config";
import { defineConfig as ormConfig } from "@prisma/orm-postgres/config";
import { definePrismaConfig } from "prisma/config";
import { migrationUrl } from "./src/connection";
config({
  path: resolve(__dirname, "../../.env"),
});

function connection() {
  // Offline generation must work on a runtime-only deployment.
  if (process.argv.includes("emit") && process.argv.includes("contract"))
    return undefined;
  const raw = migrationUrl();
  if (!raw) return undefined;
  const url = new URL(raw);
  if (!url.hostname.endsWith(".pooler.supabase.com")) return raw;
  url.searchParams.set("sslmode", "verify-full");
  url.searchParams.set(
    "sslrootcert",
    resolve(__dirname, "src/supabase-root.crt"),
  );
  return url.href;
}

export default definePrismaConfig({
  orm: ormConfig({
    contract: "./src/prisma/contract.prisma",
    db: {
      connection: connection()!,
    },
  }),
});
