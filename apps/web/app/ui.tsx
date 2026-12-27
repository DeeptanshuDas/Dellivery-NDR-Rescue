"use client";
import {
  useEffect,
  useState,
  useRef,
  useCallback,
  useLayoutEffect,
} from "react";
import {
  PackageOpen,
  Send,
  ShieldCheck,
  BadgeCheck,
  Truck,
  MapPin,
  Check,
  ChevronDown,
  X,
  CalendarDays,
  RotateCw,
} from "lucide-react";
import type { Thread, Identity } from "../../../packages/contracts/src/portal";
export type Data = Thread & { identity: Identity };
export class RequestError extends Error {
  constructor(public status: number) {
    super("Request failed");
  }
}
export async function request<T>(path: string, body?: object): Promise<T> {
  const res = await fetch("/api/portal" + path, {
    cache: "no-store",
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Rescue": "1" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new RequestError(res.status);
  return res.json();
}
let exchanging: Promise<unknown> | undefined;
export async function exchange(conversation: string | null) {
  const token = new URLSearchParams(location.hash.slice(1)).get("invite");
  if (token) {
    history.replaceState(null, "", location.pathname + location.search);
    exchanging = request("/exchange", { token, conversation }).finally(() => {
      exchanging = undefined;
    });
  }
  try {
    await exchanging;
  } catch (e) {
    if (!(e instanceof RequestError && e.status === 401)) throw e;
  }
}
export function Notice({ reason }: { reason: string }) {
  return (
    <main className="notice">
      <PackageOpen size={38} />
      <h1>Dellivery</h1>
      <p role="status">{reason}</p>
    </main>
  );
}
export const time = (at: string) =>
  new Date(at).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
type Pending = {
  clientMessageId: string;
  text: string;
  revision: number;
  version?: number;
  failed?: boolean;
};
export function Bubbles({
  messages,
  ops = false,
}: {
  messages: Data["messages"];
  ops?: boolean;
}) {
  return (
    <>
      {messages.map((m) => (
        <article
          className={"bubble " + m.sender}
          id={"message-" + m.sequence}
          key={m.id}
        >
          <b>
            {m.sender === "CUSTOMER"
              ? ops
                ? "Customer"
                : "You"
              : m.sender === "HUMAN"
                ? "Support team"
                : "Dellivery assistant"}
          </b>
          <p dir="auto">{m.text}</p>
          <time dateTime={m.at}>
            {time(m.at)}
            {m.sender === "CUSTOMER" && !ops && (
              <span aria-label="Accepted">
                <Check size={14} />
              </span>
            )}
          </time>
        </article>
      ))}
    </>
  );
}
export function useSnapshot<T extends { cursor: string | null }>(
  path: string,
  scope: string | null,
  query?: string,
) {
  const [data, set] = useState<T>(),
    [error, fail] = useState("Connecting…"),
    [synced, sync] = useState(0),
    [live, status] = useState("Connecting");
  const serial = useRef(0),
    cursor = useRef<string | null | undefined>(undefined),
    expired = useRef(false);
  const refresh = useCallback(async () => {
    const n = ++serial.current;
    try {
      await exchange(scope);
      const x = await request<T>(path, query ? JSON.parse(query) : undefined);
      if (n !== serial.current) return;
      if (cursor.current === undefined) cursor.current = x.cursor;
      set(x);
      sync(Date.now());
      fail("");
    } catch (e) {
      if (n !== serial.current) return;
      if (e instanceof RequestError && [401, 403, 404].includes(e.status)) {
        expired.current = true;
        set(undefined);
        status("Expired");
        fail(
          "This link is unavailable or expired. Please request a fresh invitation.",
        );
      } else {
        status("Reconnecting");
        fail("Service unavailable. Reconnecting…");
      }
    }
  }, [path, scope, query]);
  useEffect(() => {
    let es: EventSource | undefined,
      dead = false,
      attempt = 0,
      beat = 0,
      retry = 0,
      queued = 0,
      version = 0,
      lastSync = Date.now();
    expired.current = false;
    cursor.current = undefined;
    status("Connecting");
    function reload() {
      if (!queued)
        queued = window.setTimeout(() => {
          queued = 0;
          void refresh();
        }, 70);
    }
    function connect() {
      if (dead || expired.current || !navigator.onLine) return;
      if (!window.EventSource) {
        status("Polling");
        return;
      }
      if (cursor.current === undefined) {
        disconnect();
        return;
      }
      if (es) return;
      const path = scope ? "/chat/" + scope : "/ops";
      beat = Date.now();
      es = new EventSource(
        "/api/portal" +
          path +
          "/events" +
          (cursor.current ? "?cursor=" + cursor.current : ""),
      );
      function alive() {
        beat = Date.now();
        attempt = 0;
        status("Live");
      }
      es.onopen = alive;
      es.addEventListener("heartbeat", alive);
      es.addEventListener("expired", () => {
        es?.close();
        void refresh();
      });
      es.addEventListener("reset", (e) => {
        cursor.current = e.lastEventId || null;
        version = 0;
        reload();
      });
      es.onmessage = (e) => {
        alive();
        const x = JSON.parse(e.data);
        if (x.eventId === cursor.current || x.version <= version) return;
        version = x.version;
        cursor.current = x.cursor;
        reload();
      };
      es.onerror = disconnect;
    }
    function disconnect() {
      es?.close();
      es = undefined;
      beat = 0;
      if (dead || expired.current) return;
      status("Reconnecting");
      clearTimeout(retry);
      if (!navigator.onLine) return;
      retry = window.setTimeout(
        async () => {
          await refresh();
          connect();
        },
        Math.min(15000, 600 * 2 ** attempt++) + Math.random() * 400,
      );
    }
    function online() {
      if (dead || expired.current) return;
      clearTimeout(retry);
      es?.close();
      es = undefined;
      beat = 0;
      attempt = 0;
      void refresh().then(connect);
    }
    window.addEventListener("offline", disconnect);
    window.addEventListener("online", online);
    function newLink() {
      if (location.hash.startsWith("#invite=")) location.reload();
    }
    window.addEventListener("hashchange", newLink);
    void refresh().then(connect);
    const timer = setInterval(() => {
      if (expired.current) es?.close();
      else if (beat && Date.now() - beat > 22000) disconnect();
      else if (navigator.onLine && (!es || Date.now() - lastSync > 15000)) {
        lastSync = Date.now();
        void refresh();
      }
    }, 4500);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("hashchange", newLink);
      dead = true;
      es?.close();
      serial.current++;
      clearInterval(timer);
      clearTimeout(queued);
      clearTimeout(retry);
    };
  }, [refresh, scope]);
  return { data, error, live, synced, refresh };
}
export function Chat({ id, ops = false }: { id: string; ops?: boolean }) {
  const path = ops ? "/ops/cases/" + id : "/chat/" + id;
  const { data, error, live, refresh } = useSnapshot<Data>(
    path,
    ops ? null : id,
  );
  const [draft, edit] = useState(""),
    [pending, queue] = useState<Pending[]>([]),
    [panel, open] = useState(""),
    [day, choose] = useState(""),
    [notice, announce] = useState(""),
    [unread, mark] = useState(false);
  const [earlier, prepend] = useState<Data["messages"]>([]),
    [last, end] = useState(false);
  const scroll = useRef<HTMLDivElement>(null),
    near = useRef(true),
    height = useRef(0);
  useEffect(() => {
    open("");
    choose("");
  }, [data?.version]);
  const latest = data?.messages.at(-1)?.id;
  useLayoutEffect(() => {
    const s = scroll.current;
    if (!s) return;
    if (height.current) {
      s.scrollTop += s.scrollHeight - height.current;
      height.current = 0;
    } else if (near.current) s.scrollTop = s.scrollHeight;
    else mark(true);
  }, [latest, earlier, pending.length]);
  useEffect(() => {
    if (live === "Expired") {
      edit("");
      queue([]);
      prepend([]);
      open("");
    }
  }, [live]);
  async function dispatch(item: Pending) {
    const key = item.clientMessageId;
    queue((old) => [...old.filter((x) => x.clientMessageId !== key), item]);
    announce("");
    try {
      await request(path + "/messages", item);
      await refresh();
      queue((old) => old.filter((x) => x.clientMessageId !== key));
    } catch (e) {
      if (e instanceof RequestError && [400, 401, 409].includes(e.status)) {
        queue((old) => old.filter((x) => x.clientMessageId !== key));
        announce("This choice has changed. Check the latest message.");
        await refresh();
      } else
        queue((old) =>
          old.map((x) =>
            x.clientMessageId === key ? { ...x, failed: true } : x,
          ),
        );
    }
  }
  function send(text: string, quick = false) {
    if (!text.trim() || !data) return;
    if (!quick) edit("");
    open("");
    choose("");
    void dispatch({
      clientMessageId: crypto.randomUUID(),
      text: text.trim(),
      revision: data.revision,
      ...(quick || data.state === "AWAITING_CONFIRMATION"
        ? { version: data.version }
        : {}),
    });
  }
  if (!data) return <Notice reason={error} />;
  const messages = [
    ...new Map([...earlier, ...data.messages].map((m) => [m.id, m])).values(),
  ];
  async function older() {
    try {
      const page = await request<Data>(
        path + "?before=" + messages[0]?.sequence,
      );
      height.current = scroll.current?.scrollHeight ?? 0;
      prepend((v) => [...page.messages, ...v]);
      end(!page.hasMore);
    } catch {
      announce("Unable to load history. Try again.");
    }
  }
  const closed = ["RESOLVED", "OPTED_OUT", "CLOSED"].includes(data.state);
  const status =
    live !== "Live" && live !== "Polling"
      ? live
      : data.state === "OPTED_OUT"
        ? "Automated messages stopped"
        : data.verification === "PARTIAL"
          ? "Address updated · Delivery unconfirmed"
          : data.state === "RESOLVED"
            ? "Verified update"
            : data.owner === "HUMAN"
              ? "Support team"
              : data.state === "EXECUTING"
                ? "Verifying with the carrier…"
                : data.state === "HUMAN_REVIEW"
                  ? "Waiting for the team"
                  : data.state === "AWAITING_CONFIRMATION"
                    ? "Waiting for your confirmation"
                    : data.busy
                      ? "Checking your request…"
                      : closed
                        ? "Chat closed"
                        : "Delivery assistance";
  return (
    <main
      className="chat"
      lang={data.language === "hinglish" ? "hi-Latn" : data.language}
    >
      <header>
        <span className="brand">
          <PackageOpen size={24} />
        </span>
        <div>
          <h1>
            Dellivery {ops ? "operations" : "support"} <BadgeCheck size={16} />
          </h1>
          <small role="status">
            {status}
            {live === "Polling" ? " · Polling" : ""}
          </small>
        </div>
        <ShieldCheck className="ml-auto" />
      </header>
      {error && (
        <p className="warning" role="alert">
          {error}
        </p>
      )}
      <div
        className="scroll"
        ref={scroll}
        role="log"
        aria-label="Messages"
        onScroll={(e) => {
          const s = e.currentTarget;
          near.current = s.scrollHeight - s.scrollTop - s.clientHeight < 65;
          if (near.current) mark(false);
        }}
      >
        {data.hasMore && !last && (
          <button className="chip" onClick={older}>
            Earlier messages
          </button>
        )}
        <div className="daystamp">
          {messages[0] &&
            new Date(messages[0].at).toLocaleDateString("en-IN", {
              day: "numeric",
              month: "short",
              year: "numeric",
              timeZone: "Asia/Kolkata",
            })}
        </div>
        <Bubbles messages={messages} ops={ops} />
        {pending
          .filter(
            (x) => !messages.some((m) => m.clientId === x.clientMessageId),
          )
          .map(({ failed, ...item }) => (
            <article key={item.clientMessageId} className="bubble CUSTOMER">
              <p>{item.text}</p>
              {failed ? (
                <button onClick={() => dispatch(item)}>
                  <RotateCw size={14} /> Retry
                </button>
              ) : (
                <small>Sending…</small>
              )}
            </article>
          ))}
        {data.processing && <small role="status">Assistant is typing…</small>}
      </div>
      {unread && (
        <button
          className="chip unread"
          onClick={() =>
            scroll.current?.scrollTo(0, scroll.current.scrollHeight)
          }
        >
          New messages <ChevronDown size={16} />
        </button>
      )}
      {notice && (
        <p role="alert" className="warning">
          {notice}
        </p>
      )}
      {!ops && !closed && (
        <>
          {panel ? (
            <section className="choices">
              <button
                className="chip"
                aria-label="Close options"
                onClick={() => open("")}
              >
                <X size={16} />
              </button>
              {panel === "date" ? (
                <>
                  {data.dates.map((date) => (
                    <button
                      key={date}
                      aria-pressed={date === day}
                      className="chip"
                      onClick={() => choose(date)}
                    >
                      {new Date(date + "T00:00:00Z").toLocaleDateString(
                        "en-IN",
                        {
                          weekday: "short",
                          day: "numeric",
                          month: "short",
                          timeZone: "Asia/Kolkata",
                        },
                      )}
                    </button>
                  ))}
                  {day && (
                    <div className="row">
                      {(data.slots[day] ?? []).map((slot) => (
                        <button
                          className="chip"
                          key={slot}
                          onClick={() => send(day + " " + slot, true)}
                        >
                          {slot}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <form
                  className="fields"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const d = new FormData(e.currentTarget);
                    send(
                      "Address: " +
                        d.get("street") +
                        ", landmark " +
                        d.get("landmark") +
                        ", " +
                        d.get("city") +
                        ", " +
                        d.get("pin"),
                      true,
                    );
                  }}
                >
                  <input
                    name="street"
                    required
                    placeholder="House and street"
                    aria-label="House and street"
                  />
                  <input
                    name="landmark"
                    required
                    placeholder="Landmark"
                    aria-label="Landmark"
                  />
                  <input
                    name="city"
                    required
                    placeholder="City"
                    aria-label="City"
                  />
                  <input
                    name="pin"
                    required
                    pattern="[1-9][0-9]{5}"
                    inputMode="numeric"
                    placeholder="Pincode"
                    aria-label="Pincode"
                  />
                  <button className="chip">Check address</button>
                </form>
              )}
            </section>
          ) : (
            <div className="choices">
              {data.choices.map((x) => (
                <button
                  className="chip"
                  key={x.text}
                  onClick={() => send(x.text, true)}
                >
                  {x.label}
                </button>
              ))}
              {!!data.dates.length && (
                <>
                  <button className="chip" onClick={() => open("date")}>
                    <CalendarDays size={15} />
                    Choose a slot
                  </button>
                  <button className="chip" onClick={() => open("address")}>
                    <MapPin size={15} />
                    Edit address
                  </button>
                </>
              )}
            </div>
          )}
          <footer>
            <textarea
              aria-label="Message"
              rows={1}
              maxLength={4000}
              placeholder="Write a message…"
              value={draft}
              onChange={(e) => {
                edit(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height =
                  Math.min(e.target.scrollHeight + 2, 120) + "px";
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  e.keyCode !== 229
                ) {
                  e.preventDefault();
                  send(draft);
                }
              }}
            />
            <button
              aria-label="Send"
              disabled={!draft.trim()}
              onClick={() => send(draft)}
            >
              <Send size={19} />
            </button>
          </footer>
        </>
      )}
      {closed && (
        <div className="closed">
          <Truck size={16} />
          {status}
        </div>
      )}
    </main>
  );
}
