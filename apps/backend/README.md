# Backend

Run from the monorepo root using bun run dev. See the root README for database setup and the safe local smoke test. The Hono app factory is independent of boot. Two worker loops share a tenant-scoped PostgreSQL queue.