import { describe, expect, it } from "vitest";
import { comingUp, entryPrice, isUndecided, undecidedFirst } from "../src/components/activity-utils";
import type { LogEntry } from "../src/lib/store";

const base: LogEntry = {
  id: "a",
  timestamp: "2026-12-01T10:00:00.000Z",
  kind: "check",
  source: "web",
  decision: "ASK",
  site: "example.com",
  url: null,
  intent: null,
  price_today: null,
  recurring_price: null,
  billing_period: null,
  currency: "USD",
  top_reason: null,
  latency_ms: 1,
  model: "m",
  override_of: null,
};
const e = (over: Partial<LogEntry>): LogEntry => ({ ...base, ...over });

describe("entryPrice", () => {
  it("shows today and the recurring price when both exist", () => {
    expect(entryPrice(e({ price_today: 599, recurring_price: 49.99, billing_period: "monthly" }))).toBe(
      "$599.00 today, then $49.99/mo"
    );
  });
  it("shows one price when they are the same or one is missing", () => {
    expect(entryPrice(e({ price_today: 9.99, recurring_price: 9.99, billing_period: "monthly" }))).toBe("$9.99/mo");
    expect(entryPrice(e({ price_today: 39.99, billing_period: "one_time" }))).toBe("$39.99");
    expect(entryPrice(e({}))).toBe("—");
  });
});

describe("undecided Ask-me items", () => {
  it("puts undecided Ask-me checks first and leaves decided ones in place", () => {
    const allow = e({ id: "1", decision: "ALLOW" });
    const askApproved = e({ id: "2" });
    const override = e({ id: "3", kind: "override", override_of: "2" });
    const askDeclined = e({ id: "4", declined_at: "2026-12-02T00:00:00.000Z" });
    const askOpen = e({ id: "5" });
    const all = [allow, askApproved, override, askDeclined, askOpen];
    expect(isUndecided(askApproved, all)).toBe(false);
    expect(isUndecided(askDeclined, all)).toBe(false);
    expect(isUndecided(askOpen, all)).toBe(true);
    expect(undecidedFirst(all, all).map((x) => x.id)).toEqual(["5", "1", "2", "3", "4"]);
  });
});

describe("comingUp", () => {
  const now = new Date(2026, 11, 20, 9, 0); // Dec 20, 2026, local time
  it("lists monthly renewals in the next 14 days by calendar date", () => {
    const bought = new Date(2026, 10, 30, 12, 0).toISOString(); // Nov 30
    const out = comingUp([e({ id: "m", purchased_at: bought, recurring_price: 49.99, billing_period: "monthly" })], now);
    expect(out).toHaveLength(1);
    expect(out[0].date.getMonth()).toBe(11);
    expect(out[0].date.getDate()).toBe(30); // Dec 30
    expect(out[0].amount).toBe("$49.99/mo");
  });
  it("clamps to the end of a short month", () => {
    const bought = new Date(2026, 0, 31, 12, 0).toISOString(); // Jan 31
    const feb = new Date(2026, 1, 20, 9, 0);
    const out = comingUp([e({ purchased_at: bought, recurring_price: 5, billing_period: "monthly" })], feb);
    expect(out[0].date.getDate()).toBe(28);
  });
  it("skips unconfirmed, one-time and far-off items", () => {
    const bought = new Date(2026, 11, 1).toISOString();
    expect(
      comingUp(
        [
          e({ recurring_price: 10, billing_period: "monthly" }),
          e({ purchased_at: bought, price_today: 10, billing_period: "one_time" }),
          e({ purchased_at: bought, recurring_price: 100, billing_period: "annual" }),
        ],
        now
      )
    ).toEqual([]);
  });
});
