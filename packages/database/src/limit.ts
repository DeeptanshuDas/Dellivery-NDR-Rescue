import { Database, lock } from "./index";
export function limiter(
  db: Database,
  max = 30,
  clock?: () => number,
  remaining?: (n: number) => void,
) {
  if (max < 1 || max > 30 || !Number.isInteger(max)) throw Error("LIMIT");
  return windowLimit(db, max, clock, remaining);
}
export function windowLimit(
  db: Database,
  max: number,
  clock?: () => number,
  remaining?: (n: number) => void,
) {
  return async (id: string, cooldown?: number) =>
    db.tx(async (c) => {
      await lock(c, id);
      const now =
        clock?.() ??
        Number(
          (
            await c.query(
              "select extract(epoch from clock_timestamp())*1000 as ms",
            )
          ).rows[0].ms,
        );
      const row = (
        await c.query('select * from "RateLimitReservation" where id=$1', [id])
      ).rows[0];
      const slots: number[] = JSON.parse(row?.slots ?? "[]").filter(
        (x: number) => x > now - 60000,
      );
      const until = Math.max(Number(row?.cooldown ?? 0), now + (cooldown ?? 0));
      const wait = Math.ceil(
        Math.max(until - now, slots.length >= max ? slots[0] + 60000 - now : 0),
      );
      if (!wait && cooldown === undefined) slots.push(now);
      await c.query(
        'insert into "RateLimitReservation"(id,slots,cooldown) values($1,$2,$3) on conflict(id) do update set slots=excluded.slots,cooldown=excluded.cooldown',
        [id, JSON.stringify(slots), String(until)],
      );
      remaining?.(until > now ? 0 : Math.max(0, max - slots.length));
      return wait;
    });
}
