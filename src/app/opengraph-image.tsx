import { ImageResponse } from "next/og";

export const alt = "Guardrail — your money rules, enforced on every AI agent";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const PILLS = [
  { label: "Allow", color: "#0b7a5f", bg: "#e3f3ed" },
  { label: "Ask me", color: "#a15c00", bg: "#fdf1dd" },
  { label: "Block", color: "#b42318", bg: "#fde8e6" },
];

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#f7f7f5",
          padding: "72px 80px",
          color: "#17171a",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <svg width="56" height="56" viewBox="0 0 32 32">
            <path
              d="M16 2.5 4.5 6.8v8.4c0 7.2 4.9 12.4 11.5 14.3 6.6-1.9 11.5-7.1 11.5-14.3V6.8L16 2.5Z"
              fill="#0b7a5f"
            />
            <path d="m10.2 16.4 4 4 7.6-8.3" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div style={{ fontSize: 40, fontWeight: 700 }}>Guardrail</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ fontSize: 76, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2, maxWidth: 950 }}>
            Your money rules, enforced on every AI agent.
          </div>
          <div style={{ fontSize: 30, color: "#64646b", maxWidth: 900 }}>
            Reads the checkout page, quotes the real terms, and answers before money moves.
          </div>
        </div>
        <div style={{ display: "flex", gap: 16 }}>
          {PILLS.map((p) => (
            <div
              key={p.label}
              style={{
                display: "flex",
                fontSize: 30,
                fontWeight: 700,
                color: p.color,
                background: p.bg,
                padding: "10px 26px",
                borderRadius: 999,
              }}
            >
              {p.label}
            </div>
          ))}
        </div>
      </div>
    ),
    size
  );
}
