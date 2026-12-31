"use client";

import { useState, useEffect, useRef } from "react";
import {
  PackageCheck,
  RotateCcw,
  Send,
  Check,
  Headphones,
  MessagesSquare,
  ArrowLeft,
  Repeat2,
} from "lucide-react";
import { understand } from "../../../../packages/agent/src/understand";
import {
  plan,
  dates,
  type Memory,
} from "../../../../packages/agent/src/planner";
import { opening, describe, say } from "../../../../packages/agent/src/replies";
import type { Language, Action } from "../../../../packages/contracts/src";

const languages = {
  en: ["English", "Tomorrow", "Yes"],
  hi: ["हिन्दी", "कल", "हाँ"],
  hinglish: ["Hinglish", "Kal", "Haan"],
  ta: ["தமிழ்", "நாளை", "ஆம்"],
  "ta-latin": ["Tamil (Latin)", "Naalaikku", "Aama"],
} as const;
const cases = {
  FUTURE_DELIVERY_REQUESTED: "Change delivery time",
  ADDRESS_ISSUE: "Fix address",
  COD_NOT_READY: "Switch from cash",
  CUSTOMER_REFUSED: "Return order",
};
type Scenario = keyof typeof cases;
type Bubble = { by: "Agent" | "Customer" | "Operator"; text: string };
const initial = "Waiting for customer";
const confirmed = "Recorded in practice";
const review = "Needs an operator";
const claimed = "Operator in control";
const stopped = "Messages stopped";
const closed = "Chat closed";

function nextSlot(now: number, lang: Language, slot: "morning" | "evening") {
  const tomorrow = new Date(now + 19800000 + 86400000);
  const day =
    tomorrow.getUTCDay() === 0
      ? dates(now).find((d) => d > tomorrow.toISOString().slice(0, 10))
      : languages[lang][1];
  return day + " " + say(lang, slot);
}

export function Practice({ home }: { home?: string }) {
  const [lang, setLang] = useState<Language>("en");
  const [scenario, setScenario] = useState<Scenario>(
    "FUTURE_DELIVERY_REQUESTED",
  );
  const [run, restart] = useState(0);
  return (
    <main className="walk">
      <nav>
        <a href={home}>
          {home && <ArrowLeft size={17} />}
          <PackageCheck />
          DeliveryRescue
        </a>
        <button onClick={() => restart(run + 1)}>
          <RotateCcw size={16} />
          Start over
        </button>
      </nav>
      <div className="walk-intro">
        <div>
          <small>Practice mode · Simulated carrier</small>
          <h1>Rescue a missed delivery</h1>
          <p>
            Play the customer and watch the operations timeline. Messages stay
            in this tab. Use sample details only.
          </p>
        </div>
      </div>
      <div className="walk-controls">
        <label>
          Scenario
          <select
            value={scenario}
            onChange={(e) => setScenario(e.target.value as Scenario)}
          >
            {Object.entries(cases).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Starting language
          <select
            value={lang}
            onChange={(e) => setLang(e.target.value as Language)}
          >
            {Object.entries(languages).map(([key, [name]]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Conversation
        key={[lang, scenario, run].join("-")}
        start={lang}
        scenario={scenario}
      />
      {home && (
        <div className="walk-links">
          <a href={home + "#results"}>View recorded sandbox results</a>
          <a href={home + "ops"}>Live operations · Invitation required</a>
        </div>
      )}
    </main>
  );
}

function Conversation({
  start,
  scenario,
}: {
  start: Language;
  scenario: Scenario;
}) {
  const [lang, setLang] = useState(start);
  const [chat, setChat] = useState<Bubble[]>([
    { by: "Agent", text: opening(start, scenario) },
  ]);
  const [timeline, setTimeline] = useState([
    "Missed delivery · " + cases[scenario],
  ]);
  const [state, setState] = useState<string>(initial);
  const [memory, setMemory] = useState<Memory>({});
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [ledger, setLedger] = useState(new Map<string, Action>());
  const [now, setNow] = useState<number>();
  const [replays, setReplays] = useState(0);
  const history = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (history.current)
      history.current.scrollTop = history.current.scrollHeight;
  }, [chat]);
  const manual = state === claimed;
  const done = [confirmed, review, stopped, closed].includes(state);
  const pending = memory.pending;
  const otherSlot = memory.slot === "morning" ? "evening" : "morning";
  function record(actions: Action[]) {
    const next = new Map(ledger);
    for (const action of actions) {
      const key = JSON.stringify(action);
      if (!next.has(key)) next.set(key, action);
    }
    setLedger(next);
    return next.size - ledger.size;
  }
  async function send(raw: string) {
    const text = raw.trim();
    if (!text || busy || done) return;
    setError(false);
    if (manual) {
      setChat([...chat, { by: "Operator", text }]);
      setTimeline([...timeline, "Operator replied · Automation paused"]);
      setValue("");
      return;
    }
    setBusy(true);
    try {
      const x = await understand(
        text,
        lang,
        chat.map((m) => m.text),
      );
      const d = await plan(
        text,
        x,
        memory,
        Date.now(),
        { prepaid: true, enforceSlots: true },
        async (pin) => pin === "110016",
      );
      let reply = d.reply;
      const events = [
        ...timeline,
        languages[x.language][0] +
          " · " +
          x.intents.join(" + ").toLowerCase().replaceAll("_", " "),
      ];
      if (d.state === "EXECUTING" || d.state === "OPTED_OUT") {
        if (!d.actions?.length || !d.consent) throw Error("Missing consent");
        const added = record(d.actions);
        events.push(
          d.consent === "STOP" ? "Opt-out requested" : "Customer confirmed",
          added + " simulated change" + (added === 1 ? "" : "s") + " recorded",
        );
        reply = describe(x.language, d.actions, true);
        setState(d.state === "OPTED_OUT" ? stopped : confirmed);
      } else {
        const status = {
          AWAITING_CONFIRMATION: "Awaiting confirmation",
          COLLECTING_INFORMATION: "Needs more details",
          HUMAN_REVIEW: review,
          CLOSED: closed,
        }[d.state];
        events.push(status);
        setState(status);
      }
      const messages: Bubble[] = [...chat, { by: "Customer", text }];
      if (reply) messages.push({ by: "Agent", text: reply });
      setChat(messages);
      setMemory(d.memory);
      setLang(x.language);
      setTimeline(events);
      setValue("");
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const sample =
    scenario === "ADDRESS_ISSUE"
      ? memory.missingLandmark
        ? "Landmark: Green Park"
        : "Address: 42 Example Road, Delhi, 110016"
      : scenario === "COD_NOT_READY"
        ? "Switch to prepaid"
        : scenario === "CUSTOMER_REFUSED"
          ? "Return this order"
          : now
            ? nextSlot(now, lang, "morning")
            : "";
  return (
    <div className="walk-panels">
      <section>
        <header>
          <MessagesSquare size={21} />
          <h2>Customer chat</h2>
          <span>{languages[lang][0]}</span>
        </header>
        <div
          className="walk-history"
          ref={history}
          role="log"
          aria-label="Conversation"
        >
          {chat.map(({ by, text }, i) => (
            <div className={"walk-bubble " + by} key={i}>
              <b>{by}</b>
              {text}
            </div>
          ))}
        </div>
        {done ? (
          <div className="walk-finish">
            {state === review
              ? "Take over in the operations timeline."
              : state + ". Start over to try another rescue."}
          </div>
        ) : (
          <div className="walk-compose">
            {!manual && (
              <div className="walk-choices">
                {pending ? (
                  <>
                    <button onClick={() => send(languages[lang][2])}>
                      <Check size={15} />
                      {languages[lang][2]}
                    </button>
                    {memory.slot && now && (
                      <button
                        onClick={() => send(nextSlot(now, lang, otherSlot))}
                      >
                        {nextSlot(now, lang, otherSlot)}
                      </button>
                    )}
                  </>
                ) : (
                  sample && (
                    <button onClick={() => send(sample)}>{sample}</button>
                  )
                )}
                <button onClick={() => send("I need a human operator")}>
                  Ask a person
                </button>
                <button onClick={() => send("STOP")}>STOP</button>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send(value);
              }}
            >
              <input
                aria-label={manual ? "Operator message" : "Customer message"}
                value={value}
                autoComplete="off"
                maxLength={500}
                onChange={(e) => setValue(e.target.value)}
                placeholder={
                  manual
                    ? "Reply as the operator"
                    : "Type a reply or use a suggestion"
                }
              />
              <button
                disabled={busy || !value.trim()}
                aria-label="Send message"
              >
                <Send size={18} />
              </button>
            </form>
            {error && (
              <p role="alert">
                Unable to process this reply. Try a shorter message or start
                over.
              </p>
            )}
          </div>
        )}
      </section>
      <section aria-label="Operations timeline">
        <header>
          <Headphones size={21} />
          <h2>Operations timeline</h2>
        </header>
        <div className="walk-summary" aria-live="polite">
          <small>Practice shipment · 1010</small>
          <h3>{state}</h3>
          <p>
            Simulated carrier changes <strong>{ledger.size}</strong>
          </p>
          {Array.from(ledger.values()).map((a) => (
            <p key={a.kind}>{describe("en", [a], true)}</p>
          ))}
          {state === confirmed && (
            <button
              onClick={() => {
                const count = record([...ledger.values()]);
                setReplays(replays + 1);
                setTimeline([
                  ...timeline,
                  "Replay " + (replays + 1) + " · " + count + " new changes",
                ]);
              }}
            >
              <Repeat2 size={16} />
              Replay last write
            </button>
          )}
          {state === review && (
            <button
              onClick={() => {
                setState(claimed);
                setTimeline([...timeline, "Operator took over · Agent paused"]);
              }}
            >
              Take over chat
            </button>
          )}
        </div>
        <ol aria-label="Events">
          {timeline.map((event, i) => (
            <li key={i}>{event}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}
