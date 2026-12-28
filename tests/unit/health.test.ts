import { test, expect } from "bun:test";
import { app } from "../../apps/backend/src/app";
import { config, webOrigin } from "../../apps/backend/src/config";
test("Vercel origins use trusted environment metadata and isolate previews", () => {
  const env = {
    VERCEL: "1",
    VERCEL_ENV: "production",
    VERCEL_PROJECT_PRODUCTION_URL: "rescue.example",
    VERCEL_URL: "preview.example",
  };
  expect(webOrigin(env)).toBe("https://rescue.example");
  expect(webOrigin({ ...env, VERCEL_ENV: "preview" })).toBe(
    "https://preview.example",
  );
  expect(webOrigin({ ...env, WEB_ORIGIN: "https://custom.example" })).toBe(
    "https://custom.example",
  );
  expect(
    webOrigin({ ...env, VERCEL_PROJECT_PRODUCTION_URL: "bad.example/path" }),
  ).toBeUndefined();
});
test("health and safe errors", async () => {
  const api = app(async () => {
    throw Error("canary");
  });
  expect((await api.request("/health/live")).status).toBe(200);
  expect((await api.request("/health/ready")).status).toBe(503);
  expect(() => config({})).toThrow("Invalid environment configuration");
});
