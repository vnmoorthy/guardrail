import { describe, expect, it } from "vitest";
import { escapeIcsText, foldLine, icsFilename, reminderLeadDays, trialReminderIcs } from "../src/lib/ics";

const start = new Date(2026, 11, 20, 10, 0, 0); // Dec 20 2026, local time

describe("trialReminderIcs", () => {
  const ics = trialReminderIcs({ title: "Audible Premium Plus", trialDays: 30, start, url: "https://www.audible.com/", details: "$14.95/month after trial" });
  const unfolded = ics.replace(/\r\n /g, "");

  it("is a valid calendar with CRLF line endings", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("schedules the reminder 2 days before a 30-day trial converts", () => {
    // Dec 20 + 28 days = Jan 17 2027
    expect(unfolded).toContain("DTSTART;VALUE=DATE:20270117");
    expect(unfolded).toContain("DTEND;VALUE=DATE:20270118");
  });

  it("includes summary, alarm, url and escaped details", () => {
    expect(unfolded).toContain("SUMMARY:Cancel Audible Premium Plus trial before it converts");
    expect(unfolded).toContain("BEGIN:VALARM");
    expect(unfolded).toContain("URL:https://www.audible.com/");
    expect(unfolded).toContain("converts to paid on");
  });

  it("keeps every physical line within 75 octets", () => {
    for (const line of ics.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
  });

  it("uses a 1-day lead for very short trials", () => {
    expect(reminderLeadDays(3)).toBe(1);
    expect(reminderLeadDays(7)).toBe(2);
    const short = trialReminderIcs({ title: "X", trialDays: 3, start });
    expect(short).toContain("DTSTART;VALUE=DATE:20261222");
  });
});

describe("ics helpers", () => {
  it("escapes commas, semicolons, backslashes and newlines", () => {
    expect(escapeIcsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });
  it("folds long lines and never splits a multi-byte character", () => {
    const long = "DESCRIPTION:" + "é".repeat(80);
    const folded = foldLine(long);
    expect(folded.replace(/\r\n /g, "")).toBe(long);
    expect(folded).not.toContain("\uFFFD");
  });
  it("makes safe filenames", () => {
    expect(icsFilename("Audible Premium Plus!")).toBe("audible-premium-plus-reminder.ics");
    expect(icsFilename("???")).toBe("trial-reminder.ics");
  });
});
