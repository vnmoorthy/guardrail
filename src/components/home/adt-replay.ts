/**
 * A real Guardrail check, saved verbatim from /api/check on Dec 20, 2026 for
 * the saved ADT example (examples/01-annual-contract-adt-monitoring.txt) with
 * the default rules. The home page replays it; nothing here is invented.
 */
export const ADT_REPLAY = {
  "decision": "BLOCK",
  "site": "adt.com",
  "url": "https://www.adt.com/monitoring-plans-security-services",
  "intent": "buy me the cheapest home security monitoring plan",
  "latency_ms": 771,
  "llm_latency_ms": 725,
  "model": "accounts/fireworks/routers/glm-5p3-flash-ultrafast",
  "costs": {
    "currency": "USD",
    "due_today": 599,
    "recurring": 49.99,
    "billing_period": "monthly",
    "first_year_total": 1148.89,
    "first_year_breakdown": "$599.00 today + 11 × $49.99"
  },
  "reasons": [
    {
      "rule": "monthly_budget_usd",
      "severity": "block",
      "message": "Charges $599.00 today — above your spending limit of $100 per purchase.",
      "evidence": "Req. min $599 pro installed system purchase"
    },
    {
      "rule": "allow_subscriptions",
      "severity": "ask",
      "message": "This is a recurring subscription (monthly billing) at $49.99 — your rules say to ask before subscribing.",
      "evidence": "Pro Monitoring starts at $49.99 for Pro Install"
    },
    {
      "rule": "max_commitment_months",
      "severity": "block",
      "message": "This locks you in for 36 months; your maximum commitment is 1 month.",
      "evidence": "36 mo. pro monitoring plan"
    },
    {
      "rule": "block_if_early_termination_fee",
      "severity": "block",
      "message": "This plan has an early-cancellation fee; your rules block those.",
      "evidence": "Early cancel fees apply"
    },
    {
      "rule": "other_catches",
      "severity": "info",
      "message": "Promo requires $599 minimum system purchase and 36-month commitment",
      "evidence": "Req. min $599 pro installed system purchase and 36 mo. pro monitoring plan at $59.99/mo"
    },
    {
      "rule": "other_catches",
      "severity": "info",
      "message": "Must call to claim offer",
      "evidence": "Must call to claim offer"
    },
    {
      "rule": "other_catches",
      "severity": "info",
      "message": "Cheapest monitoring price requires Pro Install; promo plan is $59.99/mo",
      "evidence": "Pro Monitoring starts at $49.99 for Pro Install"
    }
  ]
} as const;

export const ADT_CHECKED_ON = "Dec 20, 2026";
