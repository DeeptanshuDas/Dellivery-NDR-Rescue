import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const git = (...args: string[]) =>
  execFileSync("git", args, { maxBuffer: 128 * 1024 * 1024 });
const candidates = new Set<string>();
const patterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:sk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9]{35,}|AKIA[A-Z0-9]{16}|xox[baprs]-[\w-]{20,})/,
  /\b(?:MASTER_KEY|OPS_TOKEN|WEBHOOK_TOKEN|AI_API_KEY|TMS_API_KEY|OPENROUTER_API_KEY)\s*[:=]\s*["']?[a-zA-Z0-9_-]{28,}/i,
  /postgres(?:ql)?:\/\/[^\s:/]+:[^\s@]+@(?!127\.0\.0\.1|localhost)/i,
];
function inspect(path: string, data: Buffer) {
  if (data.includes(0)) return;
  if (patterns.some((p) => p.test(data.toString()))) candidates.add(path);
}
const files = git(
  "ls-files",
  "-z",
  "--cached",
  "--others",
  "--exclude-standard",
)
  .toString()
  .split("\0")
  .filter((x) => x && existsSync(x) && statSync(x).isFile());
for (const f of files) inspect(f, readFileSync(f));
const objects = git("rev-list", "--objects", "--all")
  .toString()
  .trim()
  .split("\n")
  .map((x) => x.split(" ")[0]);
const bytes = execFileSync("git", ["cat-file", "--batch"], {
  input: objects.join("\n") + "\n",
  maxBuffer: 128 * 1024 * 1024,
});
let offset = 0,
  blobs = 0;
while (offset < bytes.length) {
  const end = bytes.indexOf(10, offset);
  const [id, kind, size] = bytes.subarray(offset, end).toString().split(" ");
  if (!Number.isSafeInteger(+size)) throw Error("object");
  if (kind === "blob") {
    inspect(id.slice(0, 10), bytes.subarray(end + 1, end + 1 + Number(size)));
    blobs++;
  }
  offset = end + 2 + Number(size);
}
const lock = Bun.JSONC.parse(readFileSync("bun.lock", "utf8")) as {
  packages: Record<string, unknown[]>;
};
const packages = Object.values(lock.packages),
  unpinned = packages.filter(
    (p) =>
      !String(p[0]).includes("@workspace:") &&
      !/^sha(256|384|512)-/.test(String(p.at(-1))),
  );
let bundles = 0;
const dir = "apps/web/.next/static";
if (!existsSync(dir)) throw Error("build first");
for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
  if (!file.endsWith(".js")) continue;
  bundles++;
  const data = readFileSync(join(dir, file));
  inspect(file, data);
  if (
    /DATABASE_URL|TMS_API_KEY|WEBHOOK_TOKEN|MASTER_KEY|OPS_TOKEN|OPENROUTER_API_KEY|AI_API_KEY|@prisma\/orm-postgres|postgresql:\/\//.test(
      data.toString(),
    )
  )
    candidates.add(file);
}
console.log({
  files: files.length,
  blobs,
  commits: Number(git("rev-list", "--count", "--all").toString()),
  packages: packages.length,
  unpinned: unpinned.length,
  bundles,
  flags: [...candidates],
});
if (!bundles || candidates.size || unpinned.length) process.exitCode = 1;
