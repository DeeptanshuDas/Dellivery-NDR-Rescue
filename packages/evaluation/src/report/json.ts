import { writeFileSync, renameSync } from "node:fs";
export function save(file: string, value: unknown) {
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, file);
}
