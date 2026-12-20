/**
 * Calendar reminder for a free trial, as an RFC 5545 .ics file. Pure and
 * browser-safe: used by the web app, the extension (ported copy) and tests.
 */
export type TrialReminderInput = {
  /** What the trial is for, e.g. "Audible Premium Plus". */
  title: string;
  /** Trial length in days. */
  trialDays: number;
  /** When the trial starts (defaults to now). */
  start?: Date;
  /** Page the user signed up on. */
  url?: string;
  /** What it converts to, e.g. "$14.95/month after 30 days". */
  details?: string;
};

/** Days before conversion to be reminded (2, or 1 for very short trials). */
export function reminderLeadDays(trialDays: number): number {
  return trialDays > 3 ? 2 : 1;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function dateOnly(d: Date): string {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

function utcStamp(d: Date): string {
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

export function escapeIcsText(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Fold lines longer than 75 octets, as RFC 5545 §3.1 requires. */
export function foldLine(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const ch of line) {
    const len = new TextEncoder().encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (currentBytes + len > limit) {
      parts.push(current);
      current = "";
      currentBytes = 0;
    }
    current += ch;
    currentBytes += len;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function trialReminderIcs(input: TrialReminderInput): string {
  const start = input.start ?? new Date();
  const lead = reminderLeadDays(input.trialDays);
  const remindOn = new Date(start);
  remindOn.setDate(remindOn.getDate() + Math.max(0, input.trialDays - lead));
  const dayAfter = new Date(remindOn);
  dayAfter.setDate(dayAfter.getDate() + 1);
  const converts = new Date(start);
  converts.setDate(converts.getDate() + input.trialDays);

  const description = [
    `Your ${input.trialDays}-day free trial of ${input.title} converts to paid on ${converts.toDateString()}.`,
    input.details ? `Terms: ${input.details}` : "",
    "Cancel before then if you don't want to keep it.",
    input.url ? `Manage it here: ${input.url}` : "",
    "Reminder created by Guardrail.",
  ]
    .filter(Boolean)
    .join("\n");

  const uid = `${utcStamp(start)}-${Math.random().toString(36).slice(2, 10)}@guardrail.local`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Guardrail//Trial reminder//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${utcStamp(new Date())}`,
    `DTSTART;VALUE=DATE:${dateOnly(remindOn)}`,
    `DTEND;VALUE=DATE:${dateOnly(dayAfter)}`,
    `SUMMARY:${escapeIcsText(`Cancel ${input.title} trial before it converts`)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    ...(input.url ? [`URL:${input.url}`] : []),
    "TRANSP:TRANSPARENT",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(`${input.title} trial converts to paid in ${lead} day${lead === 1 ? "" : "s"}`)}`,
    "TRIGGER:PT9H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

export function icsFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${slug || "trial"}-reminder.ics`;
}
