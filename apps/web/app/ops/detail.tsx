"use client";
import { useState, useRef, useEffect } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Clock3,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { Bar, label, age } from "./queue";
import type { CaseRow } from "../../../../packages/contracts/src/portal";
import {
  Bubbles,
  Notice,
  RequestError,
  request,
  useSnapshot,
  type Data,
} from "../ui";
type Stamp = {
  id: string;
  occurred: string;
  recorded: string;
  kind: string;
  operation: string | null;
  actor: string;
  source: string;
};
type Revision = {
  revision: number;
  status: string;
  consent: string;
  confirmed: string;
  confirmation: number;
  steps: {
    kind: string;
    status: string;
    slot: string | null;
    verified: string;
    evidence: boolean;
    reason: string;
    attempts: number;
    checks: number;
  }[];
};
type Case = Data & {
  demo?: boolean;
  row: CaseRow;
  notes: { actor: string; text: string; at: string }[];
  revisions: Revision[];
  timeline: Stamp[];
  available: string[];
};
const stamp = (x: string) =>
  new Date(x).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
function Timeline({ events }: { events: Stamp[] }) {
  const [filter, select] = useState("");
  const visible = events.filter((x) => !filter || x.source === filter);
  const show = (x: Stamp) => (
    <li key={x.id}>
      <div className="row">
        {x.kind.includes("VERIFIED") ? (
          <CheckCircle2 size={15} />
        ) : x.kind.includes("TIMEOUT") || x.kind.includes("FAILED") ? (
          <TriangleAlert size={15} />
        ) : (
          <Clock3 size={15} />
        )}
        {label(x.kind)}
      </div>
      <small>
        {x.source} · {x.actor} · {stamp(x.occurred)}
      </small>
      {Math.abs(Date.parse(x.recorded) - Date.parse(x.occurred)) > 1000 && (
        <small>Recorded {stamp(x.recorded)}</small>
      )}
    </li>
  );
  return (
    <section className="panel investigation">
      <div className="row">
        <h2>Timeline</h2>
        <select
          className="ml-auto"
          aria-label="Event source"
          value={filter}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">All events</option>
          {["Worker", "TMS", "Conversation", "Operator"].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      <ol>
        {visible.map((x, i) =>
          !x.operation ? (
            show(x)
          ) : visible.findIndex((y) => y.operation === x.operation) === i ? (
            <li key={x.id}>
              <b>{x.operation}</b>
              <ol>
                {visible.filter((y) => x.operation === y.operation).map(show)}
              </ol>
            </li>
          ) : null,
        )}
      </ol>
      {!visible.length && <p>No events for this source</p>}
    </section>
  );
}
export function Detail({ id }: { id: string }) {
  const path = "/ops/cases/" + id;
  const { data, error, live, synced, refresh } = useSnapshot<Case>(path, null);
  const [tab, view] = useState("Conversation"),
    [draft, type] = useState(""),
    [note, write] = useState(""),
    [feedback, say] = useState(""),
    [busy, wait] = useState(false);
  const [reason, justify] = useState("address-check"),
    [secret, reveal] = useState(""),
    [kind, choose] = useState("reattempt"),
    [proposal, prepare] = useState<{
      kind: string;
      request: string;
      sequence: number;
    } | null>(null);
  const [selectedDay, pickDay] = useState("");
  const [older, add] = useState<Data["messages"]>([]),
    [last, stop] = useState(false);
  const messages = useRef<HTMLDivElement>(null),
    near = useRef(true),
    key = useRef(new Map<string, string>());
  const end = data?.messages.at(-1)?.sequence;
  // A concurrent stream refresh can supersede the read following Send reply.
  // Keep the sequence fence closed until this operator sees their committed reply.
  const [awaitingReply, setAwaitingReply] = useState<string>();
  const syncingReply =
    !!awaitingReply &&
    !data?.messages.some((m) => m.clientId === awaitingReply);
  useEffect(() => {
    const m = messages.current;
    if (m && near.current) m.scrollTop = m.scrollHeight;
  }, [end, tab]);
  useEffect(() => {
    if (secret) {
      const t = setTimeout(() => reveal(""), 30000);
      return () => clearTimeout(t);
    }
  }, [secret]);
  useEffect(() => {
    reveal("");
    setAwaitingReply(undefined);
    prepare(null);
    type("");
    write("");
  }, [data?.row.fence]);
  if (!data) return <Notice reason={error} />;
  const { row: r, identity: who } = data;
  const mine =
    who.role !== "viewer" && r.owner === "HUMAN" && r.actor === who.actor;
  const closed =
    !r.conversation || ["CLOSED", "OPTED_OUT", "RESOLVED"].includes(r.status);
  const allowed = who.role !== "viewer" && !closed;
  const rows = [
    ...new Map([...older, ...data.messages].map((m) => [m.id, m])).values(),
  ];
  async function act(op: string, fields: object = {}) {
    wait(true);
    say("");
    try {
      const result = await request<{ text?: string }>(path + "/" + op, {
        version: r.fence,
        ...fields,
      });
      if (result.text) reveal(result.text);
      if (op === "messages") {
        type("");
        setAwaitingReply(Reflect.get(fields, "clientMessageId"));
      }
      if (op === "notes") write("");
      if (op === "resume") prepare(null);
      await refresh();
      return true;
    } catch (e) {
      say(
        e instanceof RequestError && e.status === 409
          ? "Case changed or ineligible. Check ownership and pending writes."
          : e instanceof RequestError && e.status === 400
            ? "Please check the details and serviceability."
            : "Could not complete this request. Check the latest state.",
      );
      await refresh();
    } finally {
      wait(false);
    }
  }
  function submit(op: string, text: string) {
    const k = op + r.fence + ":" + text;
    if (!key.current.has(k)) key.current.set(k, crypto.randomUUID());
    void act(op, { text, clientMessageId: key.current.get(k) }).then((ok) => {
      if (ok) key.current.delete(k);
    });
  }
  async function simulate() {
    const popup = window.open("", "_blank");
    if (!popup) {
      say("Allow a new tab to open customer chat.");
      return;
    }
    popup.opener = null;
    wait(true);
    try {
      const result = await request<{ path: string }>(path + "/simulator", {});
      if (!/^\/chat\/[a-f0-9-]+#invite=[a-f0-9]{64}$/.test(result.path))
        throw Error();
      popup.location.replace(result.path);
      await refresh();
    } catch {
      popup.close();
      say(
        "Unable to open this shipment. Check sandbox availability and refresh the queue.",
      );
    } finally {
      wait(false);
    }
  }
  const customer = rows.filter((m) => m.sender === "CUSTOMER").at(-1);
  return (
    <div className="ops">
      <Bar who={who} synced={synced} live={live} />
      <main className="wide">
        <div className="row heading">
          <a
            className="row link"
            href="/ops"
            onClick={(e) => {
              const url = sessionStorage.getItem("backQueue");
              if (url && /^\/ops(?:\/metrics)?(?:\?|$)/.test(url)) {
                e.preventDefault();
                location.assign(url);
              }
            }}
          >
            <ArrowLeft size={16} />
            Queue
          </a>
          <h1>{r.awb}</h1>
          <span className={"tag " + (r.review ? "attention" : "blue")}>
            {label(r.status)}
          </span>
          <span>{r.brand}</span>
          {data.demo &&
            who.role !== "viewer" &&
            !r.blocked &&
            (!closed ||
              (!r.conversation &&
                ["QUEUED", "READY_FOR_CONVERSATION"].includes(r.status))) && (
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={simulate}
              >
                {r.conversation ? "Open customer chat" : "Start customer chat"}
              </button>
            )}
          <b className="ml-auto">{r.actor ?? label(r.owner)}</b>
        </div>
        {(error || feedback) && (
          <p className="warning" role="alert">
            {error || feedback}
          </p>
        )}
        <div className="segments row tabs">
          {["Conversation", "Timeline", "Actions"].map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => view(t)}>
              {t}
            </button>
          ))}
        </div>
        <div className="panes" data-tab={tab}>
          <div className="thread panel">
            <div className="row tools">
              <h2>Conversation</h2>
              <small className="ml-auto">{label(r.language)} · Masked</small>
            </div>
            <div
              className="scroll"
              role="log"
              ref={messages}
              onScroll={(e) => {
                const m = e.currentTarget;
                near.current =
                  m.scrollHeight - m.scrollTop - m.clientHeight < 60;
              }}
            >
              {data.hasMore && !last && (
                <button
                  className="chip"
                  onClick={async () => {
                    try {
                      const prev = await request<Case>(
                        path + "?before=" + rows[0]?.sequence,
                      );
                      add([...prev.messages, ...older]);
                      stop(!prev.hasMore);
                    } catch {
                      say("History unavailable");
                    }
                  }}
                >
                  Earlier messages
                </button>
              )}
              <Bubbles messages={rows} ops />
              {!rows.length && <small>No outreach recorded</small>}
            </div>
            {allowed && mine ? (
              <div className="row tools">
                <textarea
                  aria-label="Customer reply"
                  placeholder="Reply to customer…"
                  value={draft}
                  onChange={(e) => type(e.target.value)}
                />
                <button
                  className="primary"
                  disabled={busy || !draft.trim()}
                  onClick={() => submit("messages", draft)}
                >
                  Send reply
                </button>
              </div>
            ) : (
              <small className="tools">
                {closed
                  ? "Contact unavailable"
                  : who.role === "viewer"
                    ? "Read only"
                    : "Only the assigned operator can reply."}
              </small>
            )}
          </div>
          <Timeline events={data.timeline} />
          <aside className="panel investigation">
            <h2>Actions</h2>
            <b>{label(r.reason)}</b>
            <small>
              Open since {stamp(r.opened)} · {age(r.opened)}
            </small>
            <p>
              {r.next}
              {r.unattended ? " · Unattended" : ""}
            </p>
            {allowed && r.owner !== "HUMAN" && (
              <button
                disabled={busy}
                className="primary"
                onClick={() => act("claim")}
              >
                Claim case
              </button>
            )}
            {allowed &&
              r.owner === "HUMAN" &&
              !mine &&
              who.role === "supervisor" && (
                <button
                  disabled={busy}
                  className="btn"
                  onClick={() => act("transfer")}
                >
                  Transfer to me
                </button>
              )}
            {r.blocked && (
              <p className="warning">
                Carrier write unresolved. Reconcile before proposing changes or
                resuming.
              </p>
            )}
            {allowed && mine && (
              <>
                <button
                  disabled={busy || r.blocked || data.busy || syncingReply}
                  className="btn"
                  onClick={() => act("resume", { sequence: end })}
                >
                  Resume automation
                </button>
                {!r.blocked && (
                  <details>
                    <summary>Propose a change</summary>
                    <form
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = new FormData(e.currentTarget);
                        const request =
                          kind === "reattempt"
                            ? f.get("date") + " " + f.get("slot")
                            : kind === "payment-mode"
                              ? "prepaid"
                              : kind === "rto"
                                ? "return order"
                                : "Address: " +
                                  f.get("street") +
                                  ", landmark " +
                                  f.get("landmark") +
                                  ", " +
                                  f.get("city") +
                                  ", " +
                                  f.get("pin");
                        prepare({ kind, request, sequence: end! });
                      }}
                      onChange={() => prepare(null)}
                    >
                      <select
                        aria-label="Change"
                        value={kind}
                        onChange={(e) => choose(e.target.value)}
                      >
                        <option value="reattempt">Reschedule</option>
                        <option value="address">Correct address</option>
                        {data.prepaid && (
                          <option value="payment-mode">
                            Switch to prepaid
                          </option>
                        )}
                        <option value="rto">Return to sender</option>
                      </select>
                      {kind === "reattempt" && (
                        <>
                          <select
                            name="date"
                            aria-label="Date"
                            onChange={(e) => pickDay(e.target.value)}
                          >
                            {data.available.map((x) => (
                              <option key={x}>{x}</option>
                            ))}
                          </select>
                          <select name="slot" aria-label="Slot">
                            {data.slots[selectedDay || data.available[0]!]?.map(
                              (slot) => (
                                <option key={slot}>{slot}</option>
                              ),
                            )}
                          </select>
                        </>
                      )}
                      {kind === "address" &&
                        ["street", "city", "landmark", "pin"].map((k) => (
                          <input
                            required
                            key={k}
                            name={k}
                            placeholder={label(k)}
                            aria-label={label(k)}
                          />
                        ))}
                      <button className="btn">Review proposal</button>
                    </form>
                    {proposal && (
                      <>
                        <p>{proposal.request}</p>
                        <small>
                          Resumes automation and asks the customer for fresh
                          consent.
                        </small>
                        <button
                          className="primary"
                          disabled={
                            busy || syncingReply || end !== proposal.sequence
                          }
                          onClick={() =>
                            act("resume", {
                              sequence: proposal.sequence,
                              proposal: { kind, request: proposal.request },
                            })
                          }
                        >
                          Request confirmation
                        </button>
                      </>
                    )}
                  </details>
                )}
              </>
            )}
            <h2 className="row">
              <ShieldCheck size={17} />
              Evidence
            </h2>
            <p>
              Shipment · {label(r.shipmentState ?? "Unknown")}
              <br />
              Verification · {label(r.verification)}
              <br />
              Reminder · {label(r.reminder ?? "None")}
            </p>
            <small>Latest request</small>
            <p>{customer?.text ?? "No customer message"}</p>
            {allowed && mine && customer && (
              <details>
                <summary>Reveal latest request</summary>
                <select
                  aria-label="Justification"
                  value={reason}
                  onChange={(e) => justify(e.target.value)}
                >
                  <option value="address-check">Check an address</option>
                  <option value="customer-dispute">
                    Investigate a dispute
                  </option>
                </select>
                <button
                  className="link"
                  onClick={() => act("reveal", { reason })}
                >
                  Audit and reveal for 30s
                </button>
                <p>{secret}</p>
              </details>
            )}
            <details open>
              <summary>Why was this scheduled?</summary>
              {!data.revisions.length && <small>No plan recorded</small>}
              {data.revisions.map((p) => (
                <div className="evidence" key={p.revision}>
                  <b>
                    Revision {p.revision} · {label(p.status)}
                  </b>
                  <small>
                    {p.confirmation
                      ? "Customer message #" +
                        p.confirmation +
                        " · " +
                        p.consent +
                        " · " +
                        stamp(p.confirmed)
                      : "No confirmed authorization"}
                  </small>
                  {p.confirmation && (
                    <small>
                      Evidence ·{" "}
                      {rows.some((m) => m.sequence === p.confirmation) ? (
                        <a
                          className="link"
                          href={"#message-" + p.confirmation}
                          onClick={() => view("Conversation")}
                        >
                          {
                            rows.find((m) => m.sequence === p.confirmation)
                              ?.text
                          }
                        </a>
                      ) : (
                        "Load earlier messages"
                      )}
                    </small>
                  )}
                  {p.steps.map((s, i) => (
                    <div key={i}>
                      {i + 1}. {label(s.kind)}{" "}
                      {s.slot && (
                        <>
                          <br />
                          Previous plan ·{" "}
                          {data.revisions
                            .filter((v) => v.revision < p.revision)
                            .flatMap((v) => v.steps)
                            .find((step) => step.slot)?.slot ?? "Unknown"}
                          <br />
                          Requested · {s.slot}
                        </>
                      )}
                      <small>
                        {label(s.status)} · {s.reason ?? "No reason recorded"}
                      </small>
                      <small>
                        {s.attempts
                          ? "Executed by worker"
                          : "No dispatch recorded"}{" "}
                        ·{" "}
                        {s.evidence && s.verified
                          ? "Verified evidence"
                          : "Evidence unavailable"}
                        {s.verified ? " · " + stamp(s.verified) : ""}
                        {s.attempts ? " · Worker attempts " + s.attempts : ""}
                      </small>
                    </div>
                  ))}
                </div>
              ))}
            </details>
            <h2>Internal notes</h2>
            {data.notes.map((n) => (
              <p key={n.at}>
                <small>
                  {n.actor} · {stamp(n.at)}
                </small>
                {n.text}
              </p>
            ))}
            {allowed && mine && (
              <>
                <textarea
                  value={note}
                  onChange={(e) => write(e.target.value)}
                  placeholder="Private note"
                  aria-label="Private note"
                />
                <button
                  className="btn"
                  disabled={busy || !note.trim()}
                  onClick={() => submit("notes", note)}
                >
                  Save note
                </button>
              </>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
