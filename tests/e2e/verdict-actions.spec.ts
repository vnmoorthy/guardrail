// @ts-nocheck -- @playwright/test is not in devDependencies yet; remove this line once it is.
import fs from "node:fs";
import { test, expect } from "@playwright/test";
import { CHIPS, chipName, resetServer, runChip } from "./helpers";

test.beforeEach(async ({ page, request }) => {
  await resetServer(request);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
});

test("Copy summary copies the verdict text and shows a toast", async ({ page }) => {
  await page.goto("/");
  const card = await runChip(page, CHIPS.coursera, /^Ask me$/);
  await card.getByRole("button", { name: "Copy summary" }).click();
  await expect(page.getByText("Summary copied")).toBeVisible();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toContain("Guardrail: ASK ME");
  expect(clip).toMatch(/Coursera/);
  expect(clip).toContain("On the page:");
});

test("Download trial reminder (.ics) downloads a calendar file", async ({ page }) => {
  await page.goto("/");
  const card = await runChip(page, CHIPS.coursera, /^Ask me$/);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    card.getByRole("button", { name: "Download trial reminder (.ics)" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.ics$/);
  const file = await download.path();
  const ics = fs.readFileSync(file, "utf8");
  expect(ics).toContain("BEGIN:VCALENDAR");
  expect(ics).toContain("END:VCALENDAR");
  expect(ics).toContain("BEGIN:VEVENT");
  await expect(page.getByText(/Reminder saved/)).toBeVisible();
});

test("Approve anyway records an override and disables the button", async ({ page }) => {
  await page.goto("/");
  const card = await runChip(page, CHIPS.adt, /^Block$/);
  const approve = card.getByRole("button", { name: "Approve anyway" });
  await approve.click();
  await expect(card.getByRole("button", { name: "Approved anyway ✓" })).toBeDisabled();
  await expect(page.getByText("Approved — your override is in the activity log")).toBeVisible();
  // It landed in the activity log as an override.
  const res = await page.request.get("/api/log");
  const json = await res.json();
  expect(json.entries.some((e: { kind: string; decision: string }) => e.kind === "override" && e.decision === "BLOCK")).toBeTruthy();
});

test("Check another clears the verdict and restores the form", async ({ page }) => {
  await page.goto("/");
  const card = await runChip(page, CHIPS.pragprog, /^Allow$/);
  // The chip filled Paste text with the example.
  await expect(page.getByRole("tab", { name: "Paste text" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#check-text")).not.toHaveValue("");
  await card.getByRole("button", { name: "Check another" }).click();
  await expect(page.locator("article[aria-labelledby='verdict-title']")).toHaveCount(0);
  await expect(page.locator("#check-text")).toHaveValue("");
  await expect(page.locator("#check-intent")).toHaveValue("");
  await expect(page.getByRole("button", { name: chipName(CHIPS.pragprog) })).toHaveAttribute(
    "aria-pressed",
    "false"
  );
});
