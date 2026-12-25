import { test, expect } from "bun:test";
import { app } from "../../apps/backend/src/app";
import { config } from "../../apps/backend/src/config";
test("health and safe errors", async () => {
  const api = app(async () => {
    throw Error("canary");
  });
  expect((await api.request("/health/live")).status).toBe(200);
  expect((await api.request("/health/ready")).status).toBe(503);
  expect(() => config({})).toThrow("Invalid environment configuration");
});
