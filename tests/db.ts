import { Database, uuid } from "../packages/database/src";
const connectionString = process.env.DATABASE_URL!;
const url = new URL(connectionString);
if (
  !["localhost", "127.0.0.1"].includes(url.hostname) ||
  !/^\/\w+_test$/.test(url.pathname) ||
  url.search
)
  throw Error("Require local *_test database");
export const db = new Database({ connectionString, max: 12 });
export async function tenant() {
  const t = uuid();
  await db.query('insert into "Tenant"(id,credential) values($1,$2)', [
    t,
    "test",
  ]);
  return t;
}
