// Typed mirror of the CATALOGUE SCALE declared in `src/index.css` (PRD #11621
// §I, issue #11625) — same contract as `src/lib/design-tokens.ts`: the values
// live twice and `src/__tests__/design-tokens.test.ts` fails on any drift.
// Its own module, not a section of `design-tokens.ts`, because `cn()`
// (`src/lib/utils.ts`) reads these names and so ships them in every chunk.
import type { TokenSpec } from "@/lib/design-tokens";

//
// The named text steps, radii, shadow levels, bevel, uppercase tracking and
// focus ring every component uses. Text steps are top-level `@utility type-*` blocks, radii / shadows /
// tracking live in `@theme inline` (so Tailwind emits `rounded-control`,
// `shadow-raised`, `tracking-caps`), the focus ring in `@layer base :root`.
// `design-tokens.test.ts` re-parses each from `src/index.css`; the
// design-system foundations section renders its specimens from here; `cn()`
// (`src/lib/utils.ts`) reads the names so tailwind-merge resolves them.

/** One named text step: its utility, size, line height and register. */
export type TextStepSpec = {
    /** The step's name as the PRD writes it. */
    readonly step: string;
    /** The `@utility` class a call site writes. */
    readonly utility: string;
    /** `font-size` EXACTLY as declared. */
    readonly size: string;
    /** `line-height` EXACTLY as declared. */
    readonly lineHeight: string;
    /** Rendered size in px (16px root). */
    readonly px: number;
    /** `display` = the chrome display treatment (ADR 0103 §4), `ui` = body. */
    readonly register: "display" | "ui";
    /** Only the label is uppercase — and only it may sit under 12px. */
    readonly uppercase: boolean;
    readonly role: string;
};

/** The text scale, largest first: the PRD's six steps plus the owner's
 *  "display" (issue #11664, row I). Values are today's Tailwind rungs. */
export const TEXT_STEPS: readonly TextStepSpec[] = [
    {
        step: "display",
        utility: "type-display",
        size: "3rem",
        lineHeight: "1",
        px: 48,
        register: "display",
        uppercase: false,
        role: "life total, game result, die roll (today's text-5xl)",
    },
    {
        step: "page title",
        utility: "type-page-title",
        size: "1.875rem",
        lineHeight: "calc(2.25 / 1.875)",
        px: 30,
        register: "display",
        uppercase: false,
        role: "the one title of a page (today's text-3xl)",
    },
    {
        step: "section title",
        utility: "type-section-title",
        size: "1.25rem",
        lineHeight: "calc(1.75 / 1.25)",
        px: 20,
        register: "display",
        uppercase: false,
        role: "a section of a page, a dialog title (today's text-xl)",
    },
    {
        step: "panel title",
        utility: "type-panel-title",
        size: "1rem",
        lineHeight: "1.5",
        px: 16,
        register: "display",
        uppercase: false,
        role: "a panel's or a menu group's title (today's text-base)",
    },
    {
        step: "body",
        utility: "type-body",
        size: "0.875rem",
        lineHeight: "calc(1.25 / 0.875)",
        px: 14,
        register: "ui",
        uppercase: false,
        role: "running text, control labels (today's text-sm)",
    },
    {
        step: "secondary",
        utility: "type-secondary",
        size: "0.75rem",
        lineHeight: "calc(1 / 0.75)",
        px: 12,
        register: "ui",
        uppercase: false,
        role: "hints, captions, rules text — the floor (today's text-xs)",
    },
    {
        step: "label",
        utility: "type-label",
        size: "0.6875rem",
        lineHeight: "calc(1 / 0.6875)",
        px: 11,
        register: "ui",
        uppercase: true,
        role: "uppercase eyebrow / field label — the only step under 12px",
    },
] as const;

/** The three radii (`rounded-control` / `-panel` / `-round`). The CARD
 *  corner is deliberately not one of them: it stays the proportional
 *  `--card-radius`. */
export const RADIUS_TOKENS: readonly TokenSpec[] = [
    {
        name: "--radius-control",
        value: "calc(var(--radius) * 0.6)",
        role: "6px — buttons, inputs, segments, chips (today's rounded-sm)",
    },
    {
        name: "--radius-panel",
        value: "var(--panel-radius)",
        role: "6px — panels, dialogs, popovers (the --panel-radius corner)",
    },
    {
        name: "--radius-round",
        value: "calc(infinity * 1px)",
        role: "dots, avatars, counts only (today's rounded-full)",
    },
] as const;

/** The three elevation levels (`shadow-resting` / `-raised` / `-floating`),
 *  at the style PRD's "discreet" intensity (PRD #11670, issue #11671). */
export const SHADOW_TOKENS: readonly TokenSpec[] = [
    {
        name: "--shadow-resting",
        value: "0 3px 8px rgb(0 0 0 / 0.45)",
        role: "a card on the table, a control lifted off its ground",
    },
    {
        name: "--shadow-raised",
        value: "0 14px 30px -12px rgb(0 0 0 / 0.85)",
        role: "panel, popover, menu, sheet",
    },
    {
        name: "--shadow-floating",
        value: "0 26px 60px -12px rgb(0 0 0 / 0.95)",
        role: "action sheet, card preview, controller pod",
    },
] as const;

/** The ONE bevel (`inset-shadow-bevel`): a top-lit 1px inner highlight that
 *  composes with any shadow level in the same `box-shadow`. */
export const BEVEL_TOKEN: TokenSpec = {
    name: "--inset-shadow-bevel",
    value: "inset 0 1px 0 rgb(255 255 255 / 0.12)",
    role: "top-lit edge of a surface: panels, the pod, seats, tiles",
};

/** The one letter-spacing for uppercase text (`tracking-caps`). */
export const CAPS_TRACKING_TOKEN: TokenSpec = {
    name: "--tracking-caps",
    value: "0.025em",
    role: "every uppercase run — today's tracking-wide",
};

/** The one focus ring, painted by the unlayered `:focus-visible` rule. */
export const FOCUS_RING_TOKENS: readonly TokenSpec[] = [
    { name: "--focus-ring-width", value: "2px", role: "outline width" },
    {
        name: "--focus-ring-color",
        value: "var(--color-accent-strong)",
        role: "ivory, ≥3:1 on every surface",
    },
    {
        name: "--focus-ring-offset",
        value: "2px",
        role: "gap between the control and its ring",
    },
] as const;

/** The one disabled recipe (`@utility control-disabled`). */
export const DISABLED_RECIPE_UTILITY = "control-disabled";

/** The Tailwind suffix of a `--radius-*` / `--shadow-*` / `--inset-shadow-*`
 *  / `--tracking-*` token: `--radius-control` → `control`. */
export function themeSuffix(token: TokenSpec): string {
    return token.name.replace(
        /^--(?:radius|inset-shadow|shadow|tracking)-/,
        ""
    );
}
