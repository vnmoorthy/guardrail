# Guardrail theme v2: "Checkpoint at night"

Status: design spec for the Nexus session (see `APPLY.md`). Nothing in `src/` is changed by this folder.

## Direction

Keep the product's own idea, a checkpoint that stamps a receipt, and stage it like a funded consumer product.

1. One strong accent: signal lime (`--accent` #c6f24e) on deep ink green. It marks the main action, the checkpoint barrier and "live" dots. It is never body text on a light background.
2. A stage for the 5 second read: the hero replay is a dark ink panel with a lime and ink striped barrier between the agent's request and the paper receipt. The barrier drops, the fine print is highlighted, then the red Block stamp lands.
3. Real depth: three layer shadows, a 1px top inner highlight on cards, a fading dot grid and soft lime/emerald light behind the top of every page.
4. The memorable moment: the stamp falls from 2.3x with blur, overshoots, settles at -6deg, an ink ring spreads and the receipt takes a 3px "thud". About 0.8 s in total. Reduced motion shows the final state.
5. Everything else stays calm: warm bone background, white cards, verdict colours used only for verdicts.

What does not change: layout structure, copy, logic, API, data, accessible names and test hooks. No external fonts or scripts; the system font stack stays.

## References (checked with the GitHub API on Dec 21, 2026, 03:09 UTC)

| Project | Stars | Licence | Last push | What we took (idea only, no code or artwork copied) |
|---|---|---|---|---|
| [shadcn-ui/ui](https://github.com/shadcn-ui/ui) | 131,140 | MIT | 2026-12-19 | Semantic CSS variables per role, every surface paired with its text colour, themed by a `.dark` class. We keep our existing variable names and only add pairs. |
| [supabase/supabase](https://github.com/supabase/supabase) | 116,246 | Apache-2.0 | 2026-12-21 | Restraint of a dark green product UI with one saturated brand colour. Our ink stage and single lime accent follow that rule. |
| [saadeghi/daisyui](https://github.com/saadeghi/daisyui) | 43,227 | MIT | 2026-12-10 | Role colour plus a matching "content" colour (`primary` / `primary-content`). Ours: `--accent` + `--accent-fg`. |
| [motiondivision/motion](https://github.com/motiondivision/motion) | 37,060 | MIT | 2026-12-20 | Spring-like overshoot instead of linear easing, and reduced motion as a first-class switch. Done here with CSS keyframes; no library is added. |
| [magicuidesign/magicui](https://github.com/magicuidesign/magicui) | 24,371 | MIT | 2026-12-20 | Dot pattern backgrounds faded out with a mask behind a hero. Ours is a plain CSS `body::before` layer. |
| [emilkowalski/sonner](https://github.com/emilkowalski/sonner) | 13,558 | MIT | 2026-12-13 | Small physical feedback that makes UI feel solid (short, eased, interruptible). Ours: the receipt "thud" when the stamp lands. |
| [radix-ui/colors](https://github.com/radix-ui/colors) | 1,780 | MIT | 2025-12-17 | Contrast first colour steps: text steps chosen against background steps in both themes. Every token pair below is checked. |

Not used: Cal.com and Dub. The GitHub search API refused both from this session (HTTP 422), so their stars and licence could not be checked. Honest note: the ideas above come from these projects' public components and docs as known; their sites were not re-browsed in this 25 minute session.

## Colour tokens

Exact values live in `mockup/tokens.css` between `BEGIN tokens` and `END tokens`, ready to paste over the `:root` and `.dark` blocks of `src/app/globals.css`. Names are the existing ones; NEW marks additions.

| Token | Light | Dark | Note |
|---|---|---|---|
| `--bg` | #f4f1e8 | #07110d | bone / night green |
| `--surface` | #fffefa | #0e1a15 | cards |
| `--surface-2` | #eeeadf | #14241d | tabs, hovers |
| `--line` | #e2dccd | #1e3329 | |
| `--line-strong` | #c9c1ae | #2c473b | |
| `--fg` | #0b1f18 | #eef5f0 | |
| `--muted` | #4d5952 | #a6bab0 | |
| `--subtle` | #636d67 | #869a90 | darker than v1 in light so it passes AA on every surface |
| `--brand` | #08734f | #45d6a3 | links, logo |
| `--brand-strong` | #055a3d | #7fe6c2 | |
| `--brand-soft` | #dcf0e5 | #0e2a21 | |
| `--ring` | #08734f | #c6f24e | focus ring is lime in dark |
| `--allow` / `-soft` / `-line` | #08734f / #dcf0e5 / #a3d6bf | #45d6a8 / #0d2a20 / #1d5546 | |
| `--ask` / `-soft` / `-line` | #8f4f00 / #fcefd6 / #ebc684 | #f4b547 / #2a1f0b / #5c4415 | |
| `--block` / `-soft` / `-line` | #b42318 / #fde5e1 / #f0aca3 | #ff7b6e / #2c1210 / #6a2a24 | |
| `--ink` / `--ink-2` | #0a1c16 / #11291f | #040b08 / #0b1813 | the stage |
| `--ink-fg` / `--ink-muted` | #f1f6f2 / #a9bfb5 | #eef5f0 / #98aea4 | |
| `--paper` / `--paper-line` | #fffdf5 / #e6dfcc | #f7f2e6 / #e0d7c3 | receipts stay light in both themes |
| `--paper-fg` / `--paper-muted` | #1b221e / #5f665f | #1d2420 / #5f655f | |
| `--highlight` / `--highlight-block` | #ffe27a / #ffc6bd | #ffe07a / #ffc2b8 | |
| `--accent` NEW | #c6f24e | #c6f24e | signal lime, the one accent |
| `--accent-strong` NEW | #b3e238 | #d7f97f | hover |
| `--accent-fg` NEW | #0b1f18 | #07110d | text on lime |
| `--accent-soft` NEW | #eef9cf | #1d2b0c | tints |
| `--dot` NEW | ink 9% | white 7% | hero dot grid |
| `--card-hi` NEW | inset white 70% | inset white 4.5% | 1px top highlight |
| `--glow` NEW | ink hairline + lime glow | lime hairline + glow | primary button |
| `--shadow`, `--shadow-lg` | 3 layers | 3 layers | deeper, softer than v1 |

### Contrast (WCAG 2.1, computed from the hex values by `contrast.js`, re-derived not estimated)

| Pair (text on background) | Light | Dark | Needs |
|---|---|---|---|
| `--fg` on `--bg` | 15.20  | 17.31  | 4.5:1 |
| `--fg` on `--surface` | 17.01  | 16.10  | 4.5:1 |
| `--muted` on `--bg` | 6.49  | 9.38  | 4.5:1 |
| `--muted` on `--surface` | 7.26  | 8.73  | 4.5:1 |
| `--muted` on `--surface-2` | 6.09  | 7.90  | 4.5:1 |
| `--subtle` on `--bg` | 4.75  | 6.43  | 4.5:1 |
| `--subtle` on `--surface` | 5.32  | 5.98  | 4.5:1 |
| `--brand` on `--bg` | 5.20  | 10.41  | 4.5:1 |
| `--brand` on `--surface` | 5.82  | 9.68  | 4.5:1 |
| `--allow` on `--surface` | 5.82  | 9.72  | 4.5:1 |
| `--allow` on `--allow-soft` | 4.93  | 8.35  | 4.5:1 |
| `--ask` on `--surface` | 6.33  | 9.81  | 4.5:1 |
| `--ask` on `--ask-soft` | 5.62  | 8.89  | 4.5:1 |
| `--block` on `--surface` | 6.51  | 7.06  | 4.5:1 |
| `--block` on `--block-soft` | 5.47  | 6.92  | 4.5:1 |
| `--accent-fg` on `--accent` | 13.25  | 14.81  | 4.5:1 |
| `--ink-fg` on `--ink` | 16.13  | 17.94  | 4.5:1 |
| `--ink-muted` on `--ink` | 9.08  | 8.45  | 4.5:1 |
| `--ink-muted` on `--ink-2` | 7.94  | 7.73  | 4.5:1 |
| `--accent` on `--ink-2` | 11.91  | 14.05  | 4.5:1 |
| `--paper-fg` on `--paper` | 15.93  | 14.18  | 4.5:1 |
| `--paper-muted` on `--paper` | 5.80  | 5.35  | 4.5:1 |
| `--paper-fg` on `--highlight` | 12.68  | 12.22  | 4.5:1 |
| `--paper-fg` on `--highlight-block` | 10.87  | 10.31  | 4.5:1 |
| `--ring` on `--bg` | 5.20  | 14.81  | 3:1 |
| `--ring` on `--surface` | 5.82  | 13.77  | 3:1 |
| `--line-strong` on `--surface` | 1.78  | 1.76  | info |
| receipt stamp #b42318 on `--paper` | 6.46 | 5.89 | 4.5:1 |
| receipt stamp #9a5600 on `--paper` | 5.57 | 5.07 | 4.5:1 |
| receipt stamp #0a7a5a on `--paper` | 5.23 | 4.77 | 4.5:1 |

All text pairs pass AA (4.5:1). The lime accent is only used as a fill behind dark text (13:1+) or as text on the ink stage. Lime on the bone background is about 1.2:1, so it is never used for text or as the only outline of a control there; the primary button has a 1px ink hairline in `--glow`.

## Type scale (system font stack, no web fonts)

| Role | Size | Weight | Line height | Tracking | Where |
|---|---|---|---|---|---|
| Display | clamp(2.6rem, 4.6vw, 3.9rem): 42 to 62px | 850 | 0.98 | -0.042em | hero h1, 3 lines at 1440 |
| H2 | clamp(1.75rem, 3.4vw, 2.5rem): 28 to 40px | 780 | 1.08 | -0.03em | section titles |
| H3 | 18px | 650 | 1.3 | -0.015em | card titles |
| Lead | 17px | 400 | 1.6 | 0 | hero paragraph |
| Body | 15px | 400 | 1.6 | 0 | |
| Small | 13px | 500 | 1.45 | 0 | help text |
| XS | 12px | 500 | 1.4 | 0 | captions, meta |
| Eyebrow | 11px mono | 600 | 1 | 0.12em, uppercase | section labels |
| Receipt | 13px mono | 400/700 | 1.55 | 0 | receipts, tabular numbers |
| Stamp | 12 / 18 / 30 to 36px | 850 | 1 | 0.1em, uppercase | sm / md / lg |

## Spacing, radius, shadows

- Spacing: 4px base. Sections 80px vertical (64px on phones). Cards 20px padding (16px phones). Hero column gap 48px.
- Radius: fields 10px, large buttons 12px, cards 18px, stage panels 28px (22px phones), receipt top 6px, stamp 10px, pills full.
- Shadows: `--shadow` for cards (with `--card-hi`), `--shadow-lg` for the stage, verdict and form card, `--glow` for the primary button only.

## Motion

| Motion | Duration | Delay | Easing | Reduced motion |
|---|---|---|---|---|
| Barrier arm drops (hero) | 700ms | 300ms | cubic-bezier(0.3, 1.4, 0.5, 1) | final state |
| Highlighter sweep (existing) | 600ms | per step | cubic-bezier(0.6, 0, 0.2, 1) | shown |
| Stamp lands | 520ms | at step | cubic-bezier(0.2, 0.9, 0.25, 1.15), overshoot | final state |
| Ink ring | 600ms | 260ms | ease-out | hidden |
| Receipt thud | 260ms | 250ms | ease-out | none |
| Hover lift / colour | 150 to 200ms | 0 | cubic-bezier(0.2, 0.8, 0.2, 1) | instant |

The existing global `prefers-reduced-motion` rule in `globals.css` stays and still collapses every animation; the new ring and thud are also switched off explicitly.

## Files

- `mockup/tokens.css`: tokens and component CSS to paste (`BEGIN`/`END` markers).
- `mockup/mockup.css`: current component rules plus layout helpers, for the mockups only.
- `mockup/*.html` and `mockup/shots/*.png`: home, verdict, rules, activity at 1440 and 390, light and dark.
- `assets/`: original SVGs (hero lane animation, grain texture, empty state).
- `APPLY.md`: the ordered steps.
- `contrast.js`: recomputes the contrast table (`node docs/design/contrast.js`).

Mockup caveats: copy and numbers come from the app, `examples/` and `src/lib/rules-engine.ts` templates. Exceptions, marked here so nobody ships them: the entry sources and times on `activity.html` are placeholders, and the verdict summary sentence on `verdict.html` is composed from the example's facts (the app writes its own summary). The rules page save bar is static in the mockup; the app keeps it sticky.
