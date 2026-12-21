"use client";

import { useState } from "react";
import type { Rules } from "@/lib/types";
import { MAX_STORES } from "@/lib/types";
import { Switch } from "../Switch";
import { useToast } from "../Toast";

type List = "blocked" | "trusted";

const LISTS: { list: List; key: "blocked_stores" | "trusted_stores"; title: string; help: string }[] = [
  {
    list: "blocked",
    key: "blocked_stores",
    title: "Blocked stores",
    help: "Always Block, without reading the page. Subdomains count (shop.example.com is example.com); look-alike addresses don't.",
  },
  {
    list: "trusted",
    key: "trusted_stores",
    title: "Trusted stores",
    help: "Every rule still applies. The only change: a subscription here is a note, not “ask before subscribing”.",
  },
];

/**
 * The pause switch and the store lists. Unlike the rules above they apply as
 * soon as you change them (no Save), so an agent can be stopped at once.
 */
export function SpendingControls({ saved, onSaved }: { saved: Rules; onSaved: (r: Rules) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState<Record<List, string>>({ blocked: "", trusted: "" });
  const paused = Boolean(saved.agent_purchases_paused);

  async function send(url: string, body: unknown, message: (store?: string) => string): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      onSaved(json.rules);
      toast(message(json.store));
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save that change", "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="pause-label"
        className={`card flex items-start justify-between gap-6 px-5 py-5 sm:px-6 ${
          paused ? "border-block-line! bg-block-soft" : ""
        }`}
      >
        <div>
          <h2 id="pause-label" className="text-lg font-bold tracking-tight">
            Pause agent buying
          </h2>
          <p id="pause-help" className="mt-1 text-sm leading-relaxed text-muted">
            {paused
              ? "On: every AI agent check is a Block, without reading the page. Agents can turn this on, never off: only you can."
              : "Stops every AI agent purchase at once. Checks from this site and the Chrome extension still work."}
          </p>
          <p className={`mt-2 text-sm font-semibold ${paused ? "text-block" : "text-muted"}`} aria-live="polite">
            {paused ? "Agent purchases are paused" : "Agents can buy within your rules"}
          </p>
        </div>
        <Switch
          id="pause-agents"
          checked={paused}
          labelledBy="pause-label"
          describedBy="pause-help"
          onChange={(v) => {
            if (busy) return;
            void send("/api/rules/pause", { paused: v }, () =>
              v ? "Agent purchases paused" : "Agent buying is back on, within your rules"
            );
          }}
        />
      </section>

      <div className="card divide-y divide-line px-5 sm:px-6">
        {LISTS.map(({ list, key, title, help }) => {
          const stores = saved[key] ?? [];
          const full = stores.length >= MAX_STORES;
          return (
            <section key={list} aria-labelledby={`${list}-stores-label`} className="py-6">
              <h3 id={`${list}-stores-label`} className="font-semibold">
                {title} <span className="num font-normal text-subtle">({stores.length})</span>
              </h3>
              <p id={`${list}-stores-help`} className="mt-1 text-sm leading-relaxed text-muted">
                {help}
              </p>
              <form
                className="mt-3 flex gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!input[list].trim()) return;
                  const ok = await send(
                    "/api/rules/stores",
                    { list, action: "add", store: input[list] },
                    (s) => `${list === "blocked" ? "Blocked" : "Trusted"} ${s ?? "store"}`
                  );
                  if (ok) setInput((i) => ({ ...i, [list]: "" }));
                }}
              >
                <input
                  className="field min-w-0 flex-1"
                  placeholder="example.com"
                  aria-label={`Add to ${title.toLowerCase()}`}
                  aria-describedby={`${list}-stores-help`}
                  value={input[list]}
                  maxLength={2048}
                  disabled={full}
                  onChange={(e) => setInput((i) => ({ ...i, [list]: e.target.value }))}
                />
                <button type="submit" className="btn btn-secondary h-10 shrink-0" disabled={busy || full || !input[list].trim()}>
                  Add
                </button>
              </form>
              {full ? <p className="mt-1.5 text-sm text-muted">The list is full ({MAX_STORES}). Remove one to add another.</p> : null}
              {stores.length > 0 ? (
                <ul className="mt-3 flex flex-wrap gap-2" aria-label={title}>
                  {stores.map((s) => (
                    <li
                      key={s}
                      className="flex items-center gap-1 rounded-full border border-line-strong bg-surface py-0.5 pl-3 pr-1 text-sm"
                    >
                      <span className="break-all">{s}</span>
                      <button
                        type="button"
                        className="btn btn-ghost h-7 rounded-full px-2 text-xs"
                        aria-label={`Remove ${s} from ${title.toLowerCase()}`}
                        disabled={busy}
                        onClick={() =>
                          void send("/api/rules/stores", { list, action: "remove", store: s }, () => `Removed ${s}`)
                        }
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}
