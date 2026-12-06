// Typed mirror of the design tokens declared in `src/index.css`
// (ADR 0101 §2 — design system v3, issue #2581).
//
// WHY A MIRROR AT ALL. CSS custom properties are invisible to TypeScript and to
// every test that does not run a browser: `getComputedStyle` under happy-dom
// resolves nothing, and the stylesheet is a string. So the values live twice —
// once where the browser reads them (`src/index.css`) and once here, typed —
// and `src/__tests__/design-tokens.test.ts` re-parses the stylesheet and fails
// on ANY divergence between the two. That drift guard is the only thing that
// makes a mirror safe; without it a mirror is just a stale copy.
//
// Consumers:
//   - `src/routes/design-system/**` renders the census FROM this file, so the
//     page cannot describe a token the stylesheet no longer declares.
//   - `src/__tests__/design-tokens.test.ts` checks CSS ↔ mirror agreement and
//     the Panel bracket/title clearance arithmetic.
//
// Adding a token: declare it in `src/index.css` (`@layer base :root` for
// non-colour tokens, `@theme inline` for `--color-*`), then add the row here.
// The test fails until both sides agree.

/** One token: its CSS custom-property name, the value declared in
 *  `src/index.css`, and the role it plays in the system. */
export type TokenSpec = {
    /** Custom-property name including the leading `--`. */
    readonly name: string;
    /** The value EXACTLY as declared in `src/index.css` (whitespace is
     *  normalised before comparison, nothing else). */
    readonly value: string;
    readonly role: string;
};

/** A named group of tokens, as the census page renders them. */
export type TokenGroup = {
    readonly id: string;
    readonly title: string;
    readonly blurb: string;
    readonly tokens: readonly TokenSpec[];
};

// ─────────────────────────────────────────────────────────────────────────────
// 1. Fluid type — clamp() between the phone (390px) and desktop (1440px) ends
//    of the ADR 0101 §1 viewport matrix.
// ─────────────────────────────────────────────────────────────────────────────
export const FLUID_TYPE_TOKENS: readonly TokenSpec[] = [
    {
        name: "--t-xs",
        value: "clamp(0.6875rem, 0.6643rem + 0.0952vw, 0.75rem)",
        role: "11 → 12px · labels, badges",
    },
    {
        name: "--t-sm",
        value: "clamp(0.75rem, 0.7036rem + 0.1905vw, 0.875rem)",
        role: "12 → 14px · fine print, hints",
    },
    {
        name: "--t-base",
        value: "clamp(0.875rem, 0.8286rem + 0.1905vw, 1rem)",
        role: "14 → 16px · body",
    },
    {
        name: "--t-lg",
        value: "clamp(1rem, 0.9536rem + 0.1905vw, 1.125rem)",
        role: "16 → 18px · panel titles",
    },
    {
        name: "--t-xl",
        value: "clamp(1.125rem, 1.0321rem + 0.381vw, 1.375rem)",
        role: "18 → 22px · section headings",
    },
    {
        name: "--t-2xl",
        value: "clamp(1.375rem, 1.1893rem + 0.7619vw, 1.875rem)",
        role: "22 → 30px · hero / title treatment",
    },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// 2. Density — three rungs, base units 8 / 10 / 12px.
// ─────────────────────────────────────────────────────────────────────────────
export const DENSITY_TOKENS: readonly TokenSpec[] = [
    {
        name: "--density-unit-compact",
        value: "8px",
        role: "banners, pickers, board prompts",
    },
    {
        name: "--density-unit-comfortable",
        value: "10px",
        role: "phone-aware dialogs (default rhythm)",
    },
    {
        name: "--density-unit-roomy",
        value: "12px",
        role: "lobby, dialogs, full-page surfaces",
    },
    {
        name: "--density-unit",
        value: "var(--density-unit-comfortable)",
        role: "the active rhythm; set by [data-density]",
    },
    {
        name: "--panel-pad",
        value: "24px",
        role: "the active Panel padding; set by [data-density]",
    },
] as const;

/** The three v3 density rungs, with the outer Panel padding each resolves to.
 *  Rendered by the census; the padding values are asserted against the
 *  `[data-density]` rules in `src/index.css` by the drift guard. */
export const DENSITY_RUNGS = [
    {
        density: "compact",
        unit: "8px",
        panelPad: "8px",
        panelPadWide: null,
        replaces: 'v2 "compact" (p-2)',
    },
    {
        density: "comfortable",
        unit: "10px",
        panelPad: "12px",
        panelPadWide: "24px",
        replaces: 'v2 "compact-mobile" (p-3 / p-6 at 420px)',
    },
    {
        density: "roomy",
        unit: "12px",
        panelPad: "24px",
        panelPadWide: null,
        replaces: 'v2 "default" (p-6) — still the Panel default',
    },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// 3. Pointer-aware control heights.
// ─────────────────────────────────────────────────────────────────────────────
export const CONTROL_HEIGHT_TOKENS: readonly TokenSpec[] = [
    {
        name: "--control-h-fine",
        value: "32px",
        role: "mouse / trackpad (pointer: fine)",
    },
    {
        name: "--control-h-coarse",
        value: "44px",
        role: "touch (pointer: coarse) — WCAG 2.5.8",
    },
    {
        name: "--control-h",
        value: "var(--control-h-fine)",
        role: "the active height; coarse under @media (pointer: coarse)",
    },
    {
        name: "--control-h-sm",
        value: "calc(var(--control-h) - 4px)",
        role: "dense rung: small buttons, segmented pills",
    },
    {
        name: "--touch-min",
        value: "0px",
        role: "touch floor for dense Button rungs (xs, icon*): 0px on fine, var(--control-h-coarse) under @media (pointer: coarse) — issue #2792",
    },
    {
        name: "--control-h-xs",
        value: "28px",
        role: "short-viewport floor (landscape phone contextual bar, issue #2662) — WCAG 2.5.8 AA minimum (24x24) with margin, not pointer-aware",
    },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// 4. Motion.
// ─────────────────────────────────────────────────────────────────────────────
export const MOTION_TOKENS: readonly TokenSpec[] = [
    { name: "--motion-fast", value: "120ms", role: "hover, press, tone swap" },
    {
        name: "--motion-base",
        value: "200ms",
        role: "panel/sheet enter, tab change",
    },
    { name: "--motion-slow", value: "320ms", role: "route + overlay entrance" },
    {
        name: "--motion-sweep",
        value: "700ms",
        role: "a band of light crossing once (turn sweep, primary button sweep)",
    },
    {
        name: "--motion-light",
        value: "900ms",
        role: "a light coming on or off (turn light, seat ring, arrival glow)",
    },
    {
        name: "--motion-ritual",
        value: "1700ms",
        role: "the game's set pieces (the die's tumble and landing)",
    },
    {
        name: "--motion-breathe",
        value: "2800ms",
        role: "loop: gentle attention (the controller pod on your go)",
    },
    {
        name: "--motion-ambient",
        value: "9000ms",
        role: "loop: unnoticed life (the lobby's living ground)",
    },
    {
        name: "--motion-ease-standard",
        value: "cubic-bezier(0.2, 0, 0, 1)",
        role: "default easing",
    },
    {
        name: "--motion-ease-emphasis",
        value: "cubic-bezier(0.22, 1, 0.36, 1)",
        role: "arrivals, one-shot flourishes",
    },
    {
        name: "--motion-ease-symmetric",
        value: "ease-in-out",
        role: "loops and sweeps",
    },
    {
        name: "--motion-ease-settle",
        value: "cubic-bezier(0.15, 0.7, 0.2, 1)",
        role: "something thrown that comes to rest (the die)",
    },
] as const;

/** The LOOP durations among `MOTION_TOKENS`: reduced motion collapses them to
 *  `0s`, never `1ms` — an infinite animation at 1ms strobes, a 0s one has a
 *  zero active duration and, with no fill mode, rests on its base style. Every other duration
 *  collapses to `1ms` so its end event still fires. */
export const MOTION_LOOP_TOKENS: readonly string[] = [
    "--motion-breathe",
    "--motion-ambient",
] as const;

/** A motion token is an easing when its name says so; otherwise a duration. */
export function isMotionEasing(token: TokenSpec): boolean {
    return token.name.startsWith("--motion-ease-");
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Panel v3 frame.
// ─────────────────────────────────────────────────────────────────────────────
export const PANEL_FRAME_TOKENS: readonly TokenSpec[] = [
    {
        name: "--panel-header-pad-x",
        value: "20px",
        role: "title inset from the panel border",
    },
] as const;

/** Every v3 group, in census order. Identity v4 adds three more families —
 *  see `V4_TOKEN_GROUPS` below; `ALL_TOKEN_GROUPS` is what the drift guard
 *  and the census walk. */
export const V3_TOKEN_GROUPS: readonly TokenGroup[] = [
    {
        id: "fluid-type",
        title: "Fluid type",
        blurb: "Each step interpolates between its 390px and 1440px value and clamps outside. Replaces the fixed text-xs…text-2xl jumps that made a phone read the desktop scale verbatim.",
        tokens: FLUID_TYPE_TOKENS,
    },
    {
        id: "density",
        title: "Density",
        blurb: "Three rungs, base units 8 / 10 / 12px. --density-unit is the internal rhythm, --panel-pad the outer Panel padding; both are set by [data-density].",
        tokens: DENSITY_TOKENS,
    },
    {
        id: "control-heights",
        title: "Pointer control heights",
        blurb: "Chosen by the input device, never by viewport width: 44px on a coarse pointer, 32px on a fine one.",
        tokens: CONTROL_HEIGHT_TOKENS,
    },
    {
        id: "motion",
        title: "Motion",
        blurb: "Named durations and easings. All three durations collapse to 1ms (not 0 — transitionend must still fire) under prefers-reduced-motion: reduce.",
        tokens: MOTION_TOKENS,
    },
    {
        id: "panel-frame",
        title: "Panel header inset",
        blurb: "The Panel v3 corner bracket/filigree frame was retired by ADR 0103 §5 (issue #2734) — the frame is now the panel's own hairline edge. The one surviving layout term is the title inset from the panel border.",
        tokens: PANEL_FRAME_TOKENS,
    },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// 6. Identity v4 — display type (ADR 0103 §4, issue #2722).
//    The FACE is `--font-display` (Geist) in `@theme inline`; these three are
//    its treatment. Beleren is retired from the chrome and reserved for the
//    card domain, so there is no second face here.
// ─────────────────────────────────────────────────────────────────────────────
export const DISPLAY_TYPE_TOKENS: readonly TokenSpec[] = [
    {
        name: "--display-weight",
        value: "500",
        role: "display weight — titles, buttons, life totals",
    },
    {
        name: "--display-tracking",
        value: "-0.025em",
        role: "display tracking (negative — Geist sets wide by default)",
    },
    {
        name: "--display-numerals",
        value: "lining-nums tabular-nums",
        role: "numbers keep their width as they tick — no jitter",
    },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// 7. Identity v4 — frame: hairlines + the proportional card corner
//    (ADR 0103 §5, §7).
// ─────────────────────────────────────────────────────────────────────────────
export const FRAME_V4_TOKENS: readonly TokenSpec[] = [
    { name: "--hairline-w", value: "1px", role: "the one hairline width" },
    {
        name: "--hairline",
        value: "rgb(232 226 210 / 0.12)",
        role: "ivory/12 — panel, bar and tile edges",
    },
    {
        name: "--hairline-strong",
        value: "rgb(232 226 210 / 0.3)",
        role: "ivory/30 — rules, dividers, emphasised edges",
    },
    {
        name: "--card-radius",
        value: "8%",
        role: "the card corner as a fraction of the card, so every card size shows the same corner (applied by .card-corner; call sites migrated in #2724)",
    },
    {
        name: "--panel-radius",
        value: "6px",
        role: "the panel/dialog corner (ADR 0103 §5, 4–6px) — a length, not the card's fraction",
    },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// 8. Identity v4 — page-ground grain (ADR 0103 §5).
// ─────────────────────────────────────────────────────────────────────────────
export const GRAIN_TOKENS: readonly TokenSpec[] = [
    {
        name: "--grain-image",
        value: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.9 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E\")",
        role: "SVG fractal-noise tile — no ';' in the data URI, or it terminates the declaration",
    },
    { name: "--grain-size", value: "180px", role: "tile size" },
    {
        name: "--grain-blend",
        value: "overlay",
        role: "2·B·S on a near-black ground — modulates, never blows out",
    },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// 9. Identity v4 — menu rows (ADR 0103 §5, issue #2731). Anchored pickers,
//    ContextMenu rows and ActionSheet items share one row height and gap.
// ─────────────────────────────────────────────────────────────────────────────
export const MENU_ROW_TOKENS: readonly TokenSpec[] = [
    {
        name: "--menu-row-h",
        value: "44px",
        role: "popover/menu row MIN height — ADR 0103 §5 'Popovers and menus get 44px rows'",
    },
    {
        name: "--menu-row-gap",
        value: "4px",
        role: "vertical gap between menu rows",
    },
] as const;

/** The identity-v4 families (ADR 0103), in census order. */
export const V4_TOKEN_GROUPS: readonly TokenGroup[] = [
    {
        id: "v4-display",
        title: "Display type",
        blurb: "Geist is the one chrome face. Weight 500, −0.025em tracking, lining tabular numerals so a life total never changes width as it ticks. Beleren is retired from the chrome and reserved for the card domain — it is declared in :root but no longer exported through @theme inline, so no font-beleren utility exists to resolve to.",
        tokens: DISPLAY_TYPE_TOKENS,
    },
    {
        id: "v4-frame",
        title: "Hairlines & card corner",
        blurb: "One hairline width, two strengths (ivory/12 and ivory/30), kept translucent so an edge over card art composites instead of painting a grey line. --card-radius is a percentage, not a length: the card corner is a fraction of the card, so one token serves every card size.",
        tokens: FRAME_V4_TOKENS,
    },
    {
        id: "v4-grain",
        title: "Page-ground grain",
        blurb: "A fine noise material so the graphite ground reads as a surface. Applied once, on <body>, as a background layer — a fixed full-viewport overlay would have read as occluding every element to the ui-gate probe.",
        tokens: GRAIN_TOKENS,
    },
    {
        id: "v4-menu-row",
        title: "Menu rows",
        blurb: "Anchored pickers (mode, alt cost, Phyrexian, additional cost, mana), ContextMenu rows and ActionSheet items all read one row-height/gap pair instead of each hard-coding its own padding, so a choice reads as the same size wherever it appears (ADR 0103 §5, issue #2731).",
        tokens: MENU_ROW_TOKENS,
    },
] as const;

/** Every mirrored non-colour family. The drift guard and the census both walk
 *  THIS, so a new family is picked up by adding it to one of the two arrays
 *  above and declaring it in `@layer base :root`. */
export const ALL_TOKEN_GROUPS: readonly TokenGroup[] = [
    ...V3_TOKEN_GROUPS,
    ...V4_TOKEN_GROUPS,
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Semantic colour palette (ADR 0007, phase 3). Moved out of
// `src/routes/design-system/sections-foundations.tsx`, where the same hexes
// were hand-maintained and could drift from `src/index.css` unnoticed; the
// drift guard now checks these against the `@theme inline` block too.
// ─────────────────────────────────────────────────────────────────────────────
export type ColorTokenSpec = {
    readonly name: string;
    readonly hex: string;
    readonly role: string;
};

export const PALETTE_TOKENS: readonly ColorTokenSpec[] = [
    { name: "surface-base", hex: "#0b0d11", role: "app ground — graphite" },
    { name: "surface", hex: "#14171c", role: "panel ground" },
    { name: "surface-elevated", hex: "#1c2027", role: "raised plate" },
    { name: "border-subtle", hex: "#2d2f32", role: "hairline (ivory/12)" },
    {
        name: "border-accent",
        hex: "#545453",
        role: "strong hairline (ivory/30)",
    },
    { name: "accent", hex: "#efe9da", role: "ivory — the chrome" },
    {
        name: "accent-strong",
        hex: "#f7f3ea",
        role: "brightest ivory (role retired in v4, kept for 149 call sites)",
    },
    {
        name: "accent-soft",
        hex: "#2a2d33",
        role: "selection wash (role retired in v4, kept for 59 call sites)",
    },
    { name: "secondary-accent", hex: "#5f97a8", role: "cool teal" },
    { name: "secondary-accent-strong", hex: "#9cc6d4", role: "bright teal" },
    { name: "secondary-accent-soft", hex: "#1d333b", role: "teal wash" },
    { name: "danger", hex: "#b1473a", role: "garnet fill" },
    { name: "danger-strong", hex: "#e89384", role: "danger text" },
    { name: "danger-soft", hex: "#4a1a14", role: "danger wash" },
    { name: "success", hex: "#6fa05a", role: "success fill" },
    { name: "success-strong", hex: "#a8d292", role: "success text" },
    { name: "success-soft", hex: "#274a1f", role: "success wash" },
    { name: "parchment", hex: "#f6f2e6", role: "brightest text" },
    { name: "text", hex: "#e8e2d2", role: "body text" },
    { name: "text-muted", hex: "#b0aba0", role: "secondary text" },
    { name: "text-disabled", hex: "#949089", role: "labels / disabled" },
] as const;

export const SIGNAL_TOKENS: readonly ColorTokenSpec[] = [
    { name: "border-strong", hex: "#6f6b62", role: "input/control edges" },
    { name: "signal-self", hex: "#34d399", role: "my turn/priority/selection" },
    { name: "signal-self-strong", hex: "#6ee7b7", role: "self, bright" },
    { name: "signal-opponent", hex: "#fb7185", role: "opponent turn" },
    {
        name: "signal-opponent-strong",
        hex: "#fda4af",
        role: "opponent, bright",
    },
    { name: "signal-pending", hex: "#fbbf24", role: "game blocked on you" },
    { name: "signal-pending-strong", hex: "#fcd34d", role: "pending, bright" },
    { name: "signal-target", hex: "#a78bfa", role: "targetable/pickable" },
    { name: "signal-target-strong", hex: "#c4b5fd", role: "target, bright" },
    {
        name: "signal-actionable",
        hex: "#f5f5f4",
        role: "card has a legal action",
    },
    {
        name: "signal-actionable-strong",
        hex: "#ffffff",
        role: "actionable, bright",
    },
    { name: "combat-1", hex: "#ef4444", role: "combat group ring" },
    { name: "combat-2", hex: "#3b82f6", role: "combat group ring" },
    { name: "combat-3", hex: "#22c55e", role: "combat group ring" },
    { name: "combat-4", hex: "#eab308", role: "combat group ring" },
] as const;

/** Categorical chart-series hues (issue #2586, dataviz skill) — identity
 *  color for a chart series (e.g. deck-stats type band segments), never
 *  status/signal meaning. Eight-slot FIXED order, validated against this
 *  app's own dark chart surface (`--color-surface`); see the token's own
 *  comment in `src/index.css` for the exact `validate_palette.js` command
 *  and results. Consumers assign slots by presence-order within a fixed
 *  canonical entity list (never by count/rank) so any two rendered-adjacent
 *  segments are always a validated adjacent pair. */
export const CHART_CATEGORICAL_TOKENS: readonly ColorTokenSpec[] = [
    { name: "chart-cat-1", hex: "#3987e5", role: "chart series 1" },
    { name: "chart-cat-2", hex: "#d95926", role: "chart series 2" },
    { name: "chart-cat-3", hex: "#199e70", role: "chart series 3" },
    { name: "chart-cat-4", hex: "#c98500", role: "chart series 4" },
    { name: "chart-cat-5", hex: "#d55181", role: "chart series 5" },
    { name: "chart-cat-6", hex: "#008300", role: "chart series 6" },
    { name: "chart-cat-7", hex: "#9085e9", role: "chart series 7" },
    { name: "chart-cat-8", hex: "#e66767", role: "chart series 8" },
] as const;

// The catalogue scale (text steps, radii, shadows, caps tracking, focus ring;
// issue #11625) is mirrored in `src/lib/catalogue-scale.ts` — a separate,
// small module because `cn()` reads its names and so ships in every chunk.

/** Parse a `<n>px` token value to a number. Throws on anything else, so a
 *  token that stops being a plain pixel length fails loudly instead of
 *  silently comparing as NaN. */
export function pxValue(value: string): number {
    const m = /^(-?[\d.]+)px$/.exec(value.trim());
    if (!m) throw new Error(`not a px length: ${value}`);
    return Number(m[1]);
}
