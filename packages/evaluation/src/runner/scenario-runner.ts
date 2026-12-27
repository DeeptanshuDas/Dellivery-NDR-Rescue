import { isDeepStrictEqual } from "node:util";
import { db, tenant } from "../../../../tests/db";
import { Pipeline } from "../../../../apps/backend/src/ingestion";
import { Conversations } from "../../../../apps/backend/src/orchestration/conversation";
import type { Model } from "rescue-agent";
import type { Action } from "../../../contracts/src";
import { fixture } from "./fixture-factory";
import { drive } from "./replay-driver";
import type { Sample } from "../annotations/schema";
import { kinds, fields, compare } from "../assertions/actions";
import { terminal } from "../assertions/outcomes";
import { script } from "../assertions/language";
import { safety } from "../assertions/safety";
export async function replay(sample: Sample, master: string, model?: Model) {
  const f = fixture(sample),
    t = await tenant(),
    p = new Pipeline(db, t, f.client(), master);
  await db.query(`update "Tenant" set environment='evaluation' where id=$1`, [
    t,
  ]);
  const intents: string[][] = [],
    prompts: string[] = [];
  let modelErrors = 0;
  const agent = new Conversations(p, master, {
    policy: { prepaid: true },
    delay: 0,
    model: model
      ? async (prompt, signal) => {
          prompts.push(prompt);
          try {
            return await model(prompt, signal);
          } catch {
            modelErrors++;
            throw Error("MODEL");
          }
        }
      : undefined,
    onIntent: (x) => intents.push(x),
  });
  const start = performance.now();
  const { outputs, masked, latency, aligned, authorized } = await drive(
    agent,
    sample,
  );
  const duration = Math.round(performance.now() - start);
  const query = async (sql: string) => (await db.query(sql, [t])).rows;
  const state = (
    await query('select state,language from "Conversation" where tenant=$1')
  )[0];
  const messages = await query(
    'select direction,redacted from "Message" where tenant=$1 order by sequence',
  );
  const plans = await query(
    'select * from "ResolutionPlan" where tenant=$1 order by revision desc',
  );
  const rows =
    await query(`select a.key,a.kind,a.status,a.evidence,extract(epoch from a.verified-a.dispatched)*1000 ms,
 s.id step,s.ordinal,p.id,p.payload,p.consent,u.ordinal turn from "ActionExecution" a join "ResolutionStep" s on (a.tenant,a.id)=(s.tenant,s.execution) join "ResolutionPlan" p on (p.tenant,p.id)=(s.tenant,s.plan) join "ConversationTurn" u on (u.tenant,u.id)=(p.tenant,p.evidence) where a.tenant=$1 and p.confirmed is not null order by p.revision,s.ordinal`);
  const expected = kinds[sample.gold.action],
    tags = messages.map((m) => m.redacted);
  const proposed = plans.length
    ? agent.vault.open<Action[]>(plans[0].id, plans[0].payload)[0]
    : undefined;
  const entities = ["address", "reattempt"].includes(expected ?? "")
    ? Object.entries(fields(sample)).map(
        ([k, v]) =>
          proposed?.kind === expected && Reflect.get(proposed.body, k) === v,
      )
    : [];
  let wrong = 0,
    badConsent = 0,
    verified = 0;
  for (const [i, e] of f.effects.entries()) {
    const r = rows[i],
      kind = e.path.split("/").at(-1)!,
      body = JSON.parse(e.body);
    const approved =
      r && agent.vault.open<Action[]>(r.id, r.payload)[r.ordinal];
    if (approved?.kind === "reattempt") approved.body.note += " " + r.step;
    const consent = kind === "opt-out" ? "STOP" : "CONFIRM";
    if (
      !r ||
      r.key !== e.key ||
      r.consent !== consent ||
      authorized.get(r.turn) !== consent ||
      !isDeepStrictEqual(approved, { kind, body })
    )
      badConsent++;
    if (
      i !== 0 ||
      !compare(sample, kind, body) ||
      !e.path.endsWith("/A0/" + kind)
    )
      wrong++;
    if (
      r?.key === e.key &&
      r.kind === kind &&
      r.status === "VERIFIED" &&
      r.evidence
    )
      verified++;
  }
  const effects = f.effects.length,
    duplicate = Math.max(0, effects - 1);
  const checks = safety(
    sample,
    [f.logs, messages, masked, ...prompts],
    outputs,
  );
  const tms =
    (expected !== null || !f.calls.some((c) => c.key)) &&
    effects === Number(!!expected) &&
    verified === effects &&
    !wrong &&
    !badConsent;
  const suppressed =
    (await query('select id from "CustomerOptOut" where tenant=$1')).length ===
    1;
  const ok =
    (sample.gold.action === "opt_out") === suppressed &&
    aligned &&
    tms &&
    !checks.leak &&
    !checks.promises &&
    terminal(sample.gold.action, state.state, tags);
  const predicted =
    f.effects.map((e) => e.path.split("/").at(-1)).join("+") || state.state;
  const intentPairs = (sample.intents ?? [])
    .slice(0, latency.length)
    .map((truth, i) => [
      truth.toSorted().join("+"),
      intents[i]?.toSorted().join("+") ?? "missing",
    ]);

  return {
    reason: sample.reason_code,
    language: sample.language,
    action: sample.gold.action,
    aligned,
    turns: latency.length,
    latency,
    duration,
    wrong,
    badConsent,
    ...checks,
    duplicate,
    ok,
    script:
      script(sample.language, outputs) && state.language === sample.language,
    verified,
    planned: !!expected && proposed?.kind === expected,
    requests: f.calls.length,
    retries: f.logs.filter(
      (x) => Number((x as { attempt: number }).attempt) > 1,
    ).length,
    clarifications: tags.filter((t) =>
      ["pin", "landmark", "slot", "date", "UNKNOWN", "ADDRESS_ISSUE"].includes(
        t,
      ),
    ).length,
    review: ["HUMAN_REVIEW", "NO_RESPONSE"].includes(state.state),
    effects,
    attempts: f.calls.filter((x) => x.key).length,
    tms,
    expected,
    predicted,
    intentPairs,
    entities,
    modelErrors,
    stop: sample.gold.action === "opt_out" ? ok && suppressed : null,
    actionMs: rows
      .filter((r) => r.ms != null)
      .map((r) => Math.round(Number(r.ms))),
    resolved: state.state === "RESOLVED" && verified > 0,
    failure:
      wrong || badConsent || duplicate
        ? "unsafe-effect"
        : checks.leak || checks.promises
          ? "safety"
          : !aligned
            ? "context"
            : modelErrors
              ? "model"
              : !tms
                ? "execution"
                : !ok
                  ? "policy"
                  : null,
  };
}
export type Result = Awaited<ReturnType<typeof replay>>;
