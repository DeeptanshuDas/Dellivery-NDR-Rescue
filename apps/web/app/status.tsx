"use client";
import { useEffect, useState } from "react";
import { request } from "./ui";
type Snapshot = {
  database: string;
  worker: string;
  carrier: string;
  lastSync: string | null;
  provider: string;
};
export function Status() {
  const [state, set] = useState<Snapshot | "loading" | "offline">("loading");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    request<Snapshot>("/status")
      .then((x) => {
        if (active) set(x);
      })
      .catch(() => {
        if (active) set("offline");
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  return (
    <div aria-live="polite">
      {typeof state === "string" ? (
        <p>
          {state === "loading"
            ? "Checking services…"
            : "Status unavailable. Check the API and database configuration."}
        </p>
      ) : (
        <p>
          PostgreSQL {state.database} · Worker {state.worker} · TMS{" "}
          {state.carrier} · Agent configured for {state.provider}
          {state.lastSync ? " · Last open feed sync " + state.lastSync : ""}
        </p>
      )}
      <button
        disabled={state === "loading"}
        onClick={() => {
          set("loading");
          retry(attempt + 1);
        }}
      >
        Refresh status
      </button>
    </div>
  );
}
