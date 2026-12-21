# APPLY: theme v2 in 10 steps (about 12 minutes for a coding agent)

Read `THEME_V2.md` for the why. Every step is shippable alone, in order. Steps 1 to 4 carry most of the visual change. Only CSS, class names and decorative markup change: no logic, API, data, copy or test hooks. After each step: `npm run build` must pass; after step 4 and at the end run `npx playwright test --trace off` (or at least `tests/e2e/home.spec.ts` and `decide.spec.ts`).

Test hooks that must stay exactly as they are (used in `tests/e2e/`): the h1 text; buttons "Check before I pay", "Save rules", "Approve anyway", "I bought this", "Don’t buy", "Download trial reminder (.ics)", "Strict…", "Block…"; tabs "Paste text"; switch "Monthly total"; form "Check a purchase"; list "Activity entries"; `article[aria-labelledby='verdict-title']`; `dl[aria-label='Summary']`; ids `#main`, `#check-url`, `#check-text`, `#check-intent`, `#rule-budget`, `#rule-budget-range`, `#rule-fees`, `#rule-commitment`; `button.btn-danger` "Clear log"; `data-testid="cost-receipt"`; texts "All changes saved", "No checks yet", "Cleared by your rules", "Running · v". Decorative additions below are `aria-hidden="true"` so accessible names do not change.

---

## 1. Colour tokens (`src/app/globals.css`, `src/app/layout.tsx`)

- Replace the whole `:root { … }` and `.dark { … }` blocks with the two blocks between `/* BEGIN tokens */` and `/* END tokens */` in `docs/design/mockup/tokens.css` (same variable names, 7 new ones marked NEW).
- In `@theme inline { … }` add:
  ```css
  --color-accent: var(--accent);
  --color-accent-strong: var(--accent-strong);
  --color-accent-fg: var(--accent-fg);
  --color-accent-soft: var(--accent-soft);
  ```
- In `layout.tsx` `viewport.themeColor`: light `#f6f3ec` to `#f4f1e8`, dark `#08130f` to `#07110d`.

Looks like: a cleaner bone page, deeper greens, darker night mode. Nothing moves.

## 2. Lime action, deeper cards, stage light (`src/app/globals.css`)

In `@layer components` replace `.card`, `.btn-brand`, `.btn-brand:hover…`, `.surface-ink` and delete `.dark .btn-brand { color: #04130d; }`:
```css
.card {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 18px;
  box-shadow: var(--card-hi), var(--shadow);
}
.btn-brand {
  background: var(--accent);
  color: var(--accent-fg);
  font-weight: 650;
  box-shadow: var(--glow);
}
.btn-brand:hover:not(:disabled) {
  background: var(--accent-strong);
}
.surface-ink {
  background:
    radial-gradient(90% 70% at 100% 0%, color-mix(in oklab, var(--accent) 16%, transparent), transparent 60%),
    radial-gradient(70% 60% at 0% 100%, color-mix(in oklab, var(--brand) 22%, transparent), transparent 65%),
    linear-gradient(180deg, var(--ink-2), var(--ink));
  color: var(--ink-fg);
}
.mark {
  background-image: linear-gradient(transparent 58%, var(--accent) 58%, var(--accent) 92%, transparent 92%);
  -webkit-box-decoration-break: clone;
  box-decoration-break: clone;
}
.dark .mark {
  background-image: linear-gradient(transparent 60%, color-mix(in oklab, var(--accent) 55%, transparent) 60%, color-mix(in oklab, var(--accent) 55%, transparent) 92%, transparent 92%);
}
```
In `@layer base` add (the page-top stage: lime and emerald light over a fading dot grid; no horizontal overflow because it is sized to `body`):
```css
body {
  position: relative;
  isolation: isolate;
}
body::before {
  content: "";
  position: absolute;
  inset: 0 0 auto 0;
  height: 56rem;
  z-index: -1;
  pointer-events: none;
  background-image:
    radial-gradient(42rem 26rem at 80% 6%, color-mix(in oklab, var(--accent) 30%, transparent), transparent 70%),
    radial-gradient(36rem 26rem at 8% 0%, color-mix(in oklab, var(--brand) 16%, transparent), transparent 70%),
    radial-gradient(circle at 1px 1px, var(--dot) 1.1px, transparent 1.6px);
  background-size: auto, auto, 22px 22px;
  -webkit-mask-image: linear-gradient(to bottom, #000 30%, transparent);
  mask-image: linear-gradient(to bottom, #000 30%, transparent);
}
```
Looks like: every `btn-brand` ("Check before I pay", "Connect Claude", "Set your rules") becomes a glowing lime button with ink text; cards get a crisp top highlight; the dark panels get lime/emerald light; a soft lime glow and dot grid sit behind the hero.

## 3. The stamp moment (`src/app/globals.css`)

Replace `.stamp { … }` in `@layer components` and replace the old `@keyframes stamp-land` and `.animate-stamp` (outside the layer) with:
```css
.stamp {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
  padding: 0.38em 0.75em;
  border: 3px double currentColor;
  border-radius: 10px;
  font-weight: 850;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  line-height: 1;
  transform: rotate(-6deg);
  background: color-mix(in oklab, currentColor 9%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in oklab, currentColor 25%, transparent);
}
```
```css
@keyframes stamp-land {
  0% { opacity: 0; transform: rotate(-14deg) scale(2.3); filter: blur(3px); }
  55% { opacity: 1; transform: rotate(-5deg) scale(0.92); filter: blur(0); }
  75% { transform: rotate(-6.5deg) scale(1.03); }
  100% { opacity: 1; transform: rotate(-6deg) scale(1); }
}
@keyframes stamp-ring {
  0% { opacity: 0.55; transform: scale(0.9); }
  100% { opacity: 0; transform: scale(1.55); }
}
@keyframes thud {
  0%, 100% { transform: none; }
  30% { transform: translateY(3px) scale(0.995); }
}
.animate-stamp {
  animation: stamp-land 520ms cubic-bezier(0.2, 0.9, 0.25, 1.15) both;
}
.animate-stamp::after {
  content: "";
  position: absolute;
  inset: -8px;
  border: 2px solid currentColor;
  border-radius: 14px;
  opacity: 0;
  animation: stamp-ring 600ms 260ms ease-out both;
  pointer-events: none;
}
.receipt:has(.animate-stamp) {
  animation: thud 260ms 250ms ease-out both;
}
@media (prefers-reduced-motion: reduce) {
  .animate-stamp::after { display: none; }
  .receipt:has(.animate-stamp) { animation: none; }
}
```
Looks like: on the hero replay and on every verdict, the stamp drops in big and blurred, overshoots, settles, an ink ring spreads from it and the hero receipt dips 3px. Reduced motion: stamp simply shown.

## 4. The checkpoint barrier in the hero (`src/components/home/CheckpointReplay.tsx` + `globals.css`)

In `CheckpointReplay.tsx`, between the closing `</div>` of block "1. The agent's request" and the `<div className={`relative mt-4 ${fade(1)}`}>` of block "2. The receipt", insert:
```tsx
<div aria-hidden="true" className={`barrier relative mt-4 ${on(1) ? "is-down" : ""}`}>
  <span className="barrier-post" />
  <span className="barrier-arm" />
  <span className="barrier-post" />
</div>
```
In the same file: the figcaption dot `bg-brand` becomes `bg-accent ring-4 ring-accent/25`; the label `Agent → check_purchase` class `text-ink-muted` becomes `text-accent`.
In `globals.css` `@layer components` add:
```css
.barrier { display: flex; align-items: center; gap: 0.6rem; }
.barrier-post { flex: none; width: 10px; height: 22px; border-radius: 3px; background: var(--ink-fg); opacity: 0.9; }
.barrier-arm {
  flex: 1;
  height: 8px;
  border-radius: 4px;
  background: repeating-linear-gradient(-45deg, var(--accent) 0 12px, var(--ink) 12px 24px);
  box-shadow: 0 0 18px color-mix(in oklab, var(--accent) 45%, transparent);
  transform-origin: left center;
  transform: rotate(-24deg);
  opacity: 0;
  transition: transform 700ms cubic-bezier(0.3, 1.4, 0.5, 1), opacity 200ms;
}
.barrier.is-down .barrier-arm { transform: none; opacity: 1; }
@media (prefers-reduced-motion: reduce) { .barrier-arm { transform: none; opacity: 1; transition: none; } }
```
Looks like: the agent's request, then a lime and ink striped boom drops across the dark panel, then the receipt, highlights and the Block stamp. In 5 seconds the viewer sees an agent stopped at a checkpoint. The figure has `overflow-hidden`, so the raised arm never spills out.

## 5. Hero type and marker (`src/app/page.tsx`)

- h1 class: `sm:text-6xl xl:text-[4.25rem]` becomes `sm:text-[3.5rem] xl:text-[3.9rem]`, `tracking-[-0.035em]` becomes `tracking-[-0.042em]`. Wrap the last words, keeping the text identical: `Your money rules, enforced on <span className="mark">every AI agent.</span>`
- Intro pill dot: `h-1.5 w-1.5 rounded-full bg-brand` becomes `h-2 w-2 rounded-full bg-accent ring-4 ring-accent/25`.
- Lead paragraph: `text-lg` becomes `text-[1.0625rem]`.
- Section eyebrows stay `text-brand`. The "How a check works" step numbers `<span className="num mr-2 font-mono text-subtle">01</span>` (also 02, 03) become `<span className="num mr-2 inline-grid h-7 w-7 place-items-center rounded-lg bg-accent font-mono text-xs font-extrabold text-accent-fg">01</span>`.
- "For AI agents" eyebrow in the ink section: `text-brand` becomes `text-accent`; the `●` before `guardrail · check_purchase` `text-brand` becomes `text-accent`.

Looks like: the headline fits in 3 lines at 1440 with "every AI agent." on a lime marker, so the form and its lime button sit higher on the first screen.

## 6. Form and example cards (`src/components/Checker.tsx`)

- Submit button: keep classes and text; add a decorative arrow after the idle label: `Check before I pay <span aria-hidden="true">→</span>` (accessible name unchanged).
- Example cards: `card card-lift group …` add `hover:border-accent/60`; the "→" span stays.
- Tabs container `bg-surface-2 p-1` unchanged; active tab keeps `bg-surface` and gains `shadow-sm`.

## 7. Verdict card (`src/components/VerdictCard.tsx`)

- Article: `card scroll-mt-24 overflow-hidden shadow-lift` unchanged (gets step 2 and 3 for free).
- Header band: `pb-6 pt-6` becomes `pb-7 pt-7`; the summary `sm:text-2xl` becomes `sm:text-[1.75rem]`. Tone classes stay; the stamp already gets steps 2 and 3. Target look: `mockup/verdict.html`.
- `CostReceipt` `<p>`: classes `font-mono text-xs leading-snug text-muted break-words` become `font-mono text-xs leading-snug break-words rounded-lg bg-paper px-3 py-2 text-paper-muted ring-1 ring-paper-line`. Keep `data-testid="cost-receipt"` and the text.

## 8. Nav (`src/components/SiteNav.tsx`)

- Active link `bg-surface-2 font-medium text-fg` becomes `bg-surface font-semibold text-fg ring-1 ring-line shadow-[var(--card-hi)]`. Keep `aria-current`.
- Header `bg-bg/80` becomes `bg-bg/75`.

## 9. Switch (`src/components/Switch.tsx`)

- Track: `checked ? "bg-brand" : "bg-line-strong"` becomes `checked ? "bg-accent ring-1 ring-accent-fg/15" : "bg-line-strong"`.
- Knob: `bg-white` becomes `${checked ? "bg-accent-fg" : "bg-white"}`. Role, `aria-checked` and name unchanged.

## 10. Optional polish (only if time is left)

- Activity empty state: copy `docs/design/assets/empty-receipt.svg` to `public/empty-receipt.svg` and, inside the existing `aria-hidden` ghost receipt column of `ActivityLog.tsx`, it may replace the ghost receipt with `<img src="/empty-receipt.svg" width={160} height={128} alt="" className="mx-auto" />`. Keep "No checks yet" and both links.
- Hero lane: `docs/design/assets/checkpoint-hero.svg` can be inlined in the Connect page MCP section (decorative, `aria-hidden`).
- Paper grain (skip if any doubt): copy `docs/design/assets/grain.svg` to `public/grain.svg` and add `.receipt::after { content: ""; position: absolute; inset: 0; pointer-events: none; background: var(--paper-fg); opacity: 0.05; -webkit-mask: url(/grain.svg); mask: url(/grain.svg); }`.
- The SVGs read theme variables only when inlined. As `<img>` they fall back to built-in colours that follow the OS dark setting, not the site toggle. `checkpoint-hero.svg` uses `--stamp-block` (fallback #b42318) because the dark `--block` is too faint on paper.

## Check before you stop

- `/`, `/rules`, `/activity`, `/connect` at 1440 and 375 in light and dark: no horizontal scroll, lime only behind dark text or on the ink stage.
- Reduced motion (DevTools rendering panel): stamp and barrier appear in their final state.
- `npx playwright test --trace off` passes.
