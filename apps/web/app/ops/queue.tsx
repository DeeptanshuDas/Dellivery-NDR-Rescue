"use client";
import { useState, useEffect, useRef } from "react";
import {
  PackageOpen,
  Inbox,
  ChartNoAxesCombined,
  SlidersHorizontal,
  Search,
  ChevronRight,
  ChevronLeft,
  UserRound,
  Bot,
  TriangleAlert,
  MessagesSquare,
  Timer,
  Truck,
  CheckCheck,
} from "lucide-react";
import type {
  Listing,
  Identity,
  Filters,
  Scorecard,
} from "../../../../packages/contracts/src/portal";
import { Notice, time, useSnapshot } from "../ui";
export const label = (s: string) =>
  ({
    en: "English",
    hi: "Hindi",
    hinglish: "Hinglish",
    ta: "Tamil",
    BOT: "Assistant",
    NONE: "No action",
    HUMAN_REVIEW: "Needs review",
    CUSTOMER_NOT_REACHABLE: "Unreachable",
    FUTURE_DELIVERY_REQUESTED: "Later delivery",
    COD_NOT_READY: "COD not ready",
  })[s] ??
  s
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (v) => v.toUpperCase());
export function age(at: string) {
  const m = Math.max(0, Math.floor((Date.now() - Date.parse(at)) / 60000));
  return m < 1
    ? "Just now"
    : m < 60
      ? m + "m"
      : m < 1440
        ? Math.floor(m / 60) + "h"
        : Math.floor(m / 1440) + "d";
}
export function Bar({
  who,
  live,
  synced,
  metrics = false,
}: {
  who: Identity;
  live: string;
  synced: number;
  metrics?: boolean;
}) {
  return (
    <header className="bar">
      <div className="row wide">
        <a href="/ops" className="row logo">
          <PackageOpen size={28} /> Dellivery
        </a>
        <span className="tag">
          {who.environment} · {who.tenant}
        </span>
        <nav className="row">
          <a aria-current={!metrics ? "page" : undefined} href="/ops">
            <Inbox size={16} />
            Case queue
          </a>
          <a aria-current={metrics ? "page" : undefined} href="/ops/metrics">
            <ChartNoAxesCombined size={16} />
            Performance
          </a>
        </nav>
        <small className="ml-auto" role="status">
          <span className={live === "Live" ? "dot" : "dot amber"} />
          {live} · Last synced {time(new Date(synced).toISOString())}
        </small>
        <span className="avatar">{who.actor[0]}</span>
        <b>{who.actor}</b>
      </div>
    </header>
  );
}
const dimensions = [
  "status",
  "reason",
  "language",
  "brand",
  "owner",
  "verification",
] as const;
function read(): Filters {
  const p = new URLSearchParams(location.search);
  const f = Object.fromEntries(
    [...p].filter(([key]) =>
      [...dimensions, "view", "from", "to", "metric"].includes(key),
    ),
  );
  return { ...f, page: Math.max(1, Number(p.get("page")) || 1) };
}
export function Queue({ metrics = false }: { metrics?: boolean }) {
  const [f, change] = useState<Filters>(),
    [more, show] = useState(false),
    [search, enter] = useState("");
  useEffect(() => {
    change(read());
  }, []);
  if (!f) return <Notice reason="Connecting…" />;
  function apply(p: Partial<Filters>, reset = false) {
    const next = { ...(reset ? {} : f), page: 1, ...p };
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(next))
      if (v && k !== "search" && !(k === "page" && v === 1))
        q.set(k, String(v));
    history.replaceState(
      history.state,
      "",
      location.pathname + (q.size ? "?" + q : ""),
    );
    if (reset) enter("");
    change(next);
  }
  return <Results {...{ metrics, f, apply, more, show, search, enter }} />;
}
function Scorecards({
  m,
  full,
  selected,
  apply,
}: {
  m: Scorecard;
  full: boolean;
  selected: Filters["metric"];
  apply: (change: Partial<Filters>) => void;
}) {
  const pct = (n: number | null) => (n === null ? "—" : n + "%");
  const duration = (n: number | null) =>
    n === null ? "—" : (n < 1 ? "<1" : Math.round(n)) + " min";
  const cards = [
    [
      "contacted",
      "Contacted",
      m.contacted,
      pct(m.coverage) + " of " + m.eligible + " eligible cases",
      MessagesSquare,
      "Cases with visible outreach or channel acceptance",
    ],
    [
      "resolved",
      "Resolved",
      m.resolved,
      m.confirmedReturns + " confirmed returns",
      CheckCheck,
      "Cases with a verified decision, excluding opt-outs and partial updates",
    ],
    [
      "rescued",
      "Rescued",
      pct(m.rescueRate),
      m.deliveryAvailable
        ? m.rescued + " of " + m.matured + " mature shipments"
        : "Delivery outcome unavailable",
      Truck,
      "Delivered after a verified intervention, divided by mature shipments",
    ],
    [
      "timed",
      "Median resolution",
      duration(m.median),
      "P90 " + duration(m.p90) + " · " + m.timed + " cases",
      Timer,
      "Elapsed time from first outreach to verified resolution",
    ],
    [
      "reattempt",
      "Reattempt success",
      pct(m.successRate),
      m.reattempt + " delivered of " + m.completed + " completed",
      Truck,
      "Shipments delivered after rescheduling, divided by completed reattempt outcomes",
    ],
    [
      "returned",
      "Final RTO",
      pct(m.returnRate),
      m.deliveryAvailable
        ? m.returned + " of " + m.matured + " mature shipments"
        : "Delivery outcome unavailable",
      PackageOpen,
      "Completed returns divided by mature shipments",
    ],
  ] as const;
  return (
    <>
      <section
        className={full ? "scores full" : "scores"}
        aria-label="Rescue metrics"
      >
        {cards
          .slice(0, full ? 6 : 4)
          .map(([key, name, value, detail, Icon, tip]) => (
            <button
              type="button"
              className="panel score"
              key={key}
              title={tip}
              aria-pressed={selected === key}
              onClick={() =>
                apply({ metric: selected === key ? undefined : key })
              }
            >
              <span className="row">
                {name}
                <Icon className="ml-auto" size={18} />
              </span>
              <strong>{value}</strong>
              <small>{detail}</small>
            </button>
          ))}
      </section>
      {full && (
        <section className="panel cohort">
          <h2>Shipment outcomes</h2>
          <p>
            {m.eligible + m.excluded} NDR cases · {m.addresses} verified address
            changes · {m.optOuts} opt-outs · {m.escalated} escalated cases
          </p>
          <small>
            Cost per delivered rescue is unavailable until operating costs and
            final outcomes are observed.
          </small>
          <p>
            {m.scheduled} verified reattempt schedules · {m.matured} mature
            shipments · {m.observing} still observing · {m.unknown} mature with
            unknown outcomes
          </p>
          <small>
            Each shipment enters once at its earliest matching NDR. Maturity
            takes {m.days} days. {m.excluded} cases excluded. Updated{" "}
            {new Date(m.asOf).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            })}{" "}
            IST.
          </small>
          <small>
            Observed deliveries do not establish incremental impact. Select a
            metric to see the contributing cases below.
          </small>
        </section>
      )}
      {selected && (
        <button
          className="chip drill"
          onClick={() => apply({ metric: undefined })}
        >
          {cards.find(([key]) => key === selected)?.[1]} · Clear drill-down ×
        </button>
      )}
    </>
  );
}
function Results({
  metrics,
  f,
  apply,
  more,
  show,
  search,
  enter,
}: {
  metrics: boolean;
  f: Filters;
  apply: (p: Partial<Filters>, reset?: boolean) => void;
  more: boolean;
  show: (v: boolean) => void;
  search: string;
  enter: (v: string) => void;
}) {
  const query = JSON.stringify(f);
  const { data, error, live, synced } = useSnapshot<Listing>(
    "/ops/cases",
    null,
    query,
  );
  const [held, keep] = useState<Listing>(),
    prev = useRef(query),
    initial = useRef(true);
  useEffect(() => {
    if (!data) return;
    if (
      prev.current !== query ||
      !held ||
      data.items.map((r) => r.id).join() === held.items.map((r) => r.id).join()
    )
      keep(data);
    prev.current = query;
    if (initial.current) {
      initial.current = false;
      const pos = sessionStorage.getItem("returnY");
      if (pos) requestAnimationFrame(() => scrollTo(0, Number(pos)));
      sessionStorage.removeItem("returnY");
    }
  }, [data]);
  if (!data) return <Notice reason={error} />;
  const list = prev.current === query && held ? held : data;
  return (
    <div className="ops">
      <Bar who={data.identity} live={live} synced={synced} metrics={metrics} />
      <main className="wide">
        {error && (
          <p className="warning">{error} Showing last known results.</p>
        )}
        <div className="row heading">
          <h1>{metrics ? "Performance" : "Case queue"}</h1>
          <span className="tag">{data.total} cases</span>
          {data.identity.environment !== "operational" && (
            <span className="tag attention">
              Demo analytics · excluded from operations
            </span>
          )}
        </div>
        <Scorecards
          m={data.metrics}
          full={metrics}
          selected={f.metric}
          apply={apply}
        />
        <section className="panel">
          <div className="row tools">
            <div className="row segments">
              {(["", "review", "unassigned", "mine"] as const).map((v, i) => (
                <button
                  key={v}
                  aria-pressed={(f.view ?? "") === v}
                  onClick={() => apply({ view: v || undefined })}
                >
                  {["All cases", "Needs review", "Unassigned", "My cases"][i]}
                </button>
              ))}
            </div>
            <form
              className="row lookup"
              onSubmit={(e) => {
                e.preventDefault();
                apply({ search: search.trim() });
              }}
            >
              <button aria-label="Search">
                <Search size={16} />
              </button>
              <input
                aria-label="Shipment lookup"
                type="search"
                placeholder="AWB or last 4 digits"
                maxLength={100}
                value={search}
                onChange={(e) => enter(e.target.value)}
              />
            </form>
            <button
              className="btn"
              aria-expanded={more}
              onClick={() => show(!more)}
            >
              <SlidersHorizontal size={15} />
              Filters
            </button>
            {Object.values({ ...f, page: 0 }).some(Boolean) && (
              <button className="link" onClick={() => apply({}, true)}>
                Clear all
              </button>
            )}
          </div>
          {more && (
            <div className="row tools">
              {dimensions.map((k) => (
                <label key={k}>
                  {label(k)}
                  <select
                    value={f[k] ?? ""}
                    onChange={(e) =>
                      apply({ [k]: e.target.value || undefined })
                    }
                  >
                    <option value="">All</option>
                    {data.options[k]?.map((x) => (
                      <option key={x} value={x}>
                        {label(x)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {(["from", "to"] as const).map((k) => (
                <label key={k}>
                  {label(k)} (IST)
                  <input
                    type="date"
                    value={f[k] ?? ""}
                    onChange={(e) =>
                      apply({ [k]: e.target.value || undefined })
                    }
                  />
                </label>
              ))}
            </div>
          )}
          {held && held !== data && (
            <button className="chip" onClick={() => keep(data)}>
              Show new results
            </button>
          )}
          <div className="tablebox">
            <table>
              <thead>
                <tr>
                  {[
                    "Shipment",
                    "NDR reason",
                    "Language",
                    "Status",
                    "Owner",
                    "Activity",
                    "Next action",
                    "Verification",
                    "",
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <a
                        href={"/ops/cases/" + r.id}
                        onClick={() => {
                          sessionStorage.setItem("returnY", String(scrollY));
                          sessionStorage.setItem(
                            "backQueue",
                            location.pathname + location.search,
                          );
                        }}
                      >
                        {r.awb}
                      </a>
                      <small>{r.brand}</small>
                    </td>
                    <td>{label(r.reason)}</td>
                    <td>{label(r.language)}</td>
                    <td>
                      <span
                        className={
                          "tag " +
                          (r.review
                            ? "attention"
                            : r.status === "RESOLVED"
                              ? "good"
                              : "blue")
                        }
                      >
                        {r.review && <TriangleAlert size={13} />}
                        {label(r.status)}
                      </span>
                    </td>
                    <td>
                      <span className="row">
                        {r.actor ? <UserRound size={16} /> : <Bot size={16} />}
                        {r.actor ?? label(r.owner)}
                      </span>
                    </td>
                    <td title={new Date(r.activity).toLocaleString()}>
                      {age(r.activity)}
                    </td>
                    <td>{r.next}</td>
                    <td>{label(r.verification)}</td>
                    <td>
                      <ChevronRight size={16} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!list.items.length && (
            <div className="empty">
              <Inbox />
              <h2>No matching cases</h2>
              <button className="link" onClick={() => apply({}, true)}>
                Clear filters
              </button>
            </div>
          )}
          <div className="row tools pager">
            <small>{list.total} results</small>
            <button
              className="btn ml-auto"
              disabled={f.page <= 1}
              onClick={() => apply({ page: f.page - 1 })}
            >
              <ChevronLeft size={14} />
              Previous
            </button>
            Page {f.page}
            <button
              className="btn"
              disabled={f.page * 12 >= list.total}
              onClick={() => apply({ page: f.page + 1 })}
            >
              Next
              <ChevronRight size={14} />
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
