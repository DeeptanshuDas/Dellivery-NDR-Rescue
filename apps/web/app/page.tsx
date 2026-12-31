import {
  PackageCheck,
  ArrowUpRight,
  MessagesSquare,
  ClipboardList,
  Activity,
} from "lucide-react";
import evidenceReport from "../../../reports/pilot-summary.json";
import evaluation from "../../../docs/evaluation-results.json";
import { Status } from "./status";
import css from "./page.module.css";

const { meta, summary } = evaluation.pilot;
const { overall } = summary;
const { hosted, fixture } = evidenceReport.evidence;
const runs = fixture.results.map(({ scenario }) => {
  const r = hosted.results.find((item) => item.scenario === scenario);
  const result = !r
    ? "Skipped"
    : r.pass && r.verified && r.exact && r.attributable
      ? "Pass"
      : r.newEvents === undefined
        ? "Inconclusive"
        : "Fail";
  return {
    scenario,
    result,
    events: r?.newEvents,
    loss:
      r?.ackLost &&
      r.trace?.includes("UNKNOWN") &&
      r.trace.includes("VERIFIED"),
  };
});
function Breakdown({
  title,
  rows,
}: {
  title: string;
  rows: Record<string, { outcome: { n: number; hit: number } }>;
}) {
  return (
    <div>
      <h3>{title}</h3>
      {Object.entries(rows).map(([name, { outcome }]) => (
        <div className={css.line} key={name}>
          <span>{name.replaceAll("_", " ").toLowerCase()}</span>
          <b>
            {outcome.hit} / {outcome.n}
          </b>
        </div>
      ))}
    </div>
  );
}
export default function Home() {
  const verified = runs.filter(
    (r) => r.result === "Pass" && r.events === 1,
  ).length;
  return (
    <main className={css.home}>
      <header>
        <strong>
          <PackageCheck /> DeliveryRescue
        </strong>
        <nav>
          <a href="#results">Evaluations</a>
          <a href="#guide">Demo guide</a>
          <a href="#health">Health</a>
        </nav>
      </header>
      <section className={css.hero}>
        <div>
          <small>DELIVERY OPERATIONS</small>
          <h1>Give failed deliveries a second chance.</h1>
          <p>
            Ask the customer what needs to change. Confirm the details in their
            language, then check the carrier’s records before reporting success.
          </p>
          <a className={css.cta} href="/demo">
            Try the demo <ArrowUpRight size={19} />
          </a>
        </div>
        <aside>
          <h2>Explore the sandbox</h2>
          <a href="/ops">
            <ClipboardList /> Open operations <ArrowUpRight />
          </a>
          <a href="/demo">
            <MessagesSquare /> Practice chat &amp; timeline <ArrowUpRight />
          </a>
          <a href="/ops/metrics">
            <Activity /> Delivery outcomes <ArrowUpRight />
          </a>
          <p>
            Practice in your browser with a simulated carrier. Live shipments
            and outcomes require an operator invitation.
          </p>
        </aside>
      </section>
      <section id="results">
        <small>RECORDED EVIDENCE</small>
        <h2>How the agent performed</h2>
        <div className={css.grid}>
          <article>
            <h3>Historical pilot · fixture carrier</h3>
            <strong>
              {overall.outcome.hit} / {overall.outcome.n}
            </strong>
            <p>
              Correct outcomes from {overall.tested} conversations.{" "}
              {evidenceReport.source.events.rows.toLocaleString("en-US")}{" "}
              historical NDRs imported separately.
            </p>
            <p>
              {overall.outcome.n - overall.outcome.hit} incorrect ·{" "}
              {overall.tested - overall.outcome.n} unscored · {overall.verified}{" "}
              verified fixture changes · {overall.duplicates} duplicates
            </p>
            <details>
              <summary>Language, reason and safety checks</summary>
              <Breakdown title="By language" rows={summary.language} />
              <Breakdown title="By failure reason" rows={summary.reason} />
              <p>
                {overall.stop.hit} / {overall.stop.n} STOP checks passed.{" "}
                {overall.leaks} leak detections and {overall.promises} promise
                flags.
              </p>
              <p>
                {meta.mode} replay · seed {meta.seed} · model spend USD{" "}
                {summary.cost.provider} · {meta.started}
              </p>
              <p>
                The pilot informed development. These results measure regression
                performance on known examples.
              </p>
            </details>
          </article>
          <article>
            <h3>Hosted TMS · recorded scenarios</h3>
            <strong>{verified} verified writes</strong>
            <p>
              {["Pass", "Fail", "Inconclusive", "Skipped"]
                .map(
                  (s) =>
                    runs.filter((r) => r.result === s).length +
                    " " +
                    s.toLowerCase(),
                )
                .join(" · ")}
            </p>
            <p>
              {
                runs.filter((r) => r.events !== undefined && r.events > 1)
                  .length
              }{" "}
              observed multi-event writes. Missing evidence stays inconclusive.
            </p>
            <details>
              <summary>Inspect scenarios and recovery</summary>
              {"interruptedAttempts" in hosted && (
                <p>
                  The first address attempt hit a rate limit before dispatch. It
                  added no event. The address result below used a fresh
                  shipment.
                </p>
              )}
              {runs.map((r) => (
                <div className={css.line} key={r.scenario}>
                  <span>{r.scenario}</span>
                  <b>
                    {r.result}
                    {r.events !== undefined ? " · " + r.events + " added" : ""}
                  </b>
                </div>
              ))}
              {runs
                .filter((r) => r.loss)
                .map((r) => (
                  <p key={r.scenario}>
                    {r.scenario} lost its acknowledgement. Reconciliation moved
                    the write from unknown to verified with {r.events} new
                    event.
                  </p>
                ))}
              <p>Recorded {hosted.at}</p>
            </details>
          </article>
        </div>
      </section>
      <section id="guide" className={css.guide}>
        <small>OPERATOR GUIDE</small>
        <h2>Follow one shipment</h2>
        <ol>
          <li>
            Open your invitation, then choose an unassigned sandbox case with a
            future delivery request. Check the failure reason.
          </li>
          <li>
            Select <b>Start customer chat</b> for a new case or{" "}
            <b>Open customer chat</b> to resume. Try "kal subah", "कल सुबह",
            "நாளை காலை” or “tomorrow morning”. Check the proposed date and slot
            before confirming. Confirmation can change sandbox data.
          </li>
          <li>
            Return to the case and open <b>Timeline</b> and <b>Actions</b>. A
            verified reattempt is a booking. Delivery requires a later carrier
            observation.
          </li>
        </ol>
        <a href="/ops?view=review">Inspect cases needing review →</a>
      </section>
      <section id="health">
        <small>SYSTEM HEALTH</small>
        <Status />
      </section>
    </main>
  );
}
