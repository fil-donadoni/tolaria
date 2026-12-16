/** Geometry contract between the portrait bottom bar (#1759) and everything
 *  that must stay clear of it.
 *
 *  The bar is `fixed` at the bottom edge with `z-40`, and its command row
 *  WRAPS: a one-line bar is ~106px, but a wide DECLARE_ATTACKERS board pushes
 *  the side pills onto their own line and the bar grows to ~150px. A consumer
 *  that reserves a HARD-CODED inset (the old `bottom-32`, 128px) is therefore
 *  correct only for the one-line bar — the grown bar covered the bottom of the
 *  portrait hand strip (eating taps on it) and overlapped the Zones drawer's
 *  own fixed edge.
 *
 *  So the bar publishes its MEASURED height instead, and consumers anchor to
 *  that. {@link useControllerBarHeight} writes the variable; the class below is
 *  the single spelling of "sit just above the bar" every consumer uses. */

/** CSS custom property carrying the bar's measured height, in px. Published on
 *  `document.documentElement` (the consumers are `fixed` elements living in
 *  unrelated subtrees, so the document root is the only shared ancestor) and
 *  removed when the bar unmounts. */
export const CONTROLLER_BAR_HEIGHT_VAR = "--controller-bar-h";

/** Pins a `fixed` element just above the portrait bottom bar, whatever height
 *  the bar currently has. The `8rem` fallback is the old fixed reservation —
 *  it applies only when no bar is mounted (landscape, lobby), where nothing is
 *  overlapped anyway. */
export const ABOVE_CONTROLLER_BAR =
    "bottom-[calc(var(--controller-bar-h,8rem)+0.5rem)]";

/** The SAME clearance as a parenthesised CSS sum expression, so it composes
 *  inside a larger `calc()` (`calc(<EXPR> + …)`, `calc(50% - <EXPR> / 2)`)
 *  instead of only being spellable as a whole class. The portrait band budget
 *  (`portrait-board-bands.ts`) folds it into its own arithmetic: the bands sit
 *  ABOVE the hand, which itself sits above the bar, so the bar's measured
 *  height propagates all the way up the board.
 *
 *  The two spellings are pinned together by
 *  `src/lib/__tests__/portrait-board-bands.test.ts` — `ABOVE_CONTROLLER_BAR`
 *  must stay `bottom-[calc<EXPR>]` with whitespace removed, so neither can
 *  drift from the other. */
export const CONTROLLER_BAR_CLEARANCE_EXPR =
    "(var(--controller-bar-h, 8rem) + 0.5rem)";

/** The SAME contract, rotated 90°, for the landscape-compact control strip
 *  (#1769). Landscape phones are wide but VERY short, so that mode docks its
 *  controls to the RIGHT EDGE rather than the bottom one — height is the scarce
 *  dimension there, and a bottom bar would spend it. What neighbours must
 *  reserve is therefore a WIDTH.
 *
 *  CSS custom property carrying the strip's measured width, in px. Published on
 *  `document.documentElement` by {@link useControllerStripWidth} and removed
 *  when the strip unmounts — which is what lets a single anchor class serve
 *  both the desktop pod branch (no strip → variable absent → fallback) and the
 *  landscape branch, with no consumer branching on the viewport mode itself. */
export const CONTROLLER_STRIP_WIDTH_VAR = "--controller-strip-w";

/** The strip's own FIXED width, in px (issue #2589 — Tailwind's `w-24`, 6rem
 *  on the default 4px-step spacing scale). Named here, not just a literal
 *  class in `controller-landscape-strip.tsx`, so the phone-landscape ≤25%
 *  width-budget arithmetic (`landscape-board-bands.test.ts`) can reference
 *  the SAME number the strip actually renders at instead of a second,
 *  independently-guessed literal. The class itself stays a literal Tailwind
 *  utility in the component (never built from this constant — Tailwind's JIT
 *  scanner greps source text, not runtime string composition); a source-text
 *  guard in `controller-landscape.test.tsx` pins the two together so a
 *  future resize of one without the other fails loudly instead of silently
 *  reopening the width budget. */
export const CONTROLLER_STRIP_FIXED_WIDTH_PX = 96;

/** The strip clearance's rem quantity — the ONE numeric source of truth for
 *  the `0.75rem` that both {@link BESIDE_CONTROLLER_STRIP} and
 *  {@link CONTROLLER_STRIP_CLEARANCE_EXPR} spell (round-3 review finding 2).
 *  `CONTROLLER_STRIP_CLEARANCE_EXPR` is built FROM this constant below —
 *  {@link BESIDE_CONTROLLER_STRIP} itself cannot be (see its own doc comment
 *  for why), but every other consumer of the clearance, including the
 *  ≤25%-width-budget arithmetic in
 *  `src/lib/__tests__/landscape-board-bands.test.ts`, reads THIS export
 *  rather than re-typing `0.75`. A mutation of this one number is what the
 *  budget test must now catch: round-2 review changed `0.75rem` to `1.5rem`
 *  in both the class literal and the expr and the budget test stayed green,
 *  because it had its own untracked `0.75 * REM` copy. */
export const CONTROLLER_STRIP_CLEARANCE_REM = 0.75;

/** Anchors a right-edge `fixed` element just LEFT of the landscape-compact
 *  strip, whatever width the strip currently has.
 *
 *  The `0px` fallback is load-bearing, not defensive: with no strip mounted
 *  (desktop, portrait) this evaluates to `calc(0px + 0.75rem)` = 12px, i.e.
 *  exactly the `right-3` the phase panel has always used — so the desktop pod's
 *  phase panel keeps its pixel position while the landscape panel slides clear
 *  of the strip automatically.
 *
 *  Stays a LITERAL string, not built from {@link CONTROLLER_STRIP_CLEARANCE_REM}
 *  by template interpolation: this constant IS a Tailwind arbitrary-value
 *  class, and Tailwind's v4 scanner extracts candidates by grepping raw
 *  SOURCE TEXT for a complete `utility-[value]` token, not by evaluating JS —
 *  a build with this string template-interpolated confirmed the scanner emits
 *  a dead rule for the literal `${…}` text and never generates CSS for the
 *  real runtime class, silently dropping the strip clearance (same
 *  constraint {@link CONTROLLER_STRIP_FIXED_WIDTH_PX}'s doc comment already
 *  documents for the strip's own `w-24`). The pinning test below is what
 *  keeps this literal from drifting instead. */
export const BESIDE_CONTROLLER_STRIP =
    "right-[calc(var(--controller-strip-w,0px)+0.75rem)]";

/** The SAME clearance as a parenthesised CSS sum expression, so it composes
 *  inside a larger `calc()` instead of only being spellable as a whole class —
 *  the lateral twin of {@link CONTROLLER_BAR_CLEARANCE_EXPR}. The landscape
 *  band budget (`landscape-board-bands.ts`, #1768) folds it into its own
 *  arithmetic: the pile column sits beside the strip and the board's bands stop
 *  before BOTH, so the strip's measured width propagates all the way across the
 *  board.
 *
 *  Built from {@link CONTROLLER_STRIP_CLEARANCE_REM} — safe to interpolate
 *  here, unlike {@link BESIDE_CONTROLLER_STRIP} above, because this constant
 *  is never itself consumed as a Tailwind class token; every consumer either
 *  composes it into a `calc()` set at RUNTIME via an inline `style` (no JIT
 *  scan involved) or, in the pinning test below, compares it as a plain
 *  string.
 *
 *  The two spellings are pinned together by
 *  `src/lib/__tests__/landscape-board-bands.test.ts` —
 *  {@link BESIDE_CONTROLLER_STRIP} must stay `right-[calc<EXPR>]` with
 *  whitespace removed, so neither can drift from the other. */
export const CONTROLLER_STRIP_CLEARANCE_EXPR = `(var(--controller-strip-w, 0px) + ${CONTROLLER_STRIP_CLEARANCE_REM}rem)`;

/** The DESKTOP controller pod's own measured HEIGHT (issue #6970), the vertical
 *  twin of {@link CONTROLLER_STRIP_WIDTH_VAR}. The pod is `fixed bottom-32
 *  right-4` and ~330px tall, so on a short viewport (1180x820 measured) its
 *  Pass CTA sits exactly at the vertical middle where the always-on desktop
 *  stack panel is centred — and the panel (z-modal) covered it. The panel
 *  therefore anchors ABOVE the pod instead of centring, via
 *  {@link ABOVE_CONTROLLER_POD_EXPR}. Published on `document.documentElement`
 *  by `useControllerPodHeight`, removed when the pod unmounts. */
export const CONTROLLER_POD_HEIGHT_VAR = "--controller-pod-h";

/** The pod's `bottom-32` inset, in rem — the pod class stays a literal;
 *  `game-stack-order.test.tsx` pins it to this number. */
export const CONTROLLER_POD_BOTTOM_REM = 8;

/** Gap between the stack panel's bottom edge and the pod's top edge, in rem. */
export const CONTROLLER_POD_GAP_REM = 0.5;

/** Distance from the viewport bottom to the top of the pod plus a gap, as a
 *  parenthesised CSS sum so it composes inside a `calc()`. With no pod mounted
 *  (variable absent) it falls back to the bare bottom inset. */
export const ABOVE_CONTROLLER_POD_EXPR = `(${CONTROLLER_POD_BOTTOM_REM}rem + var(${CONTROLLER_POD_HEIGHT_VAR}, 0px) + ${CONTROLLER_POD_GAP_REM}rem)`;

/** Height the stop panel may use when it opens above the pod (issue #11654):
 *  the viewport minus everything from the bottom up to the pod's top and its
 *  gap, minus a top margin — so the panel never leaves the viewport and scrolls
 *  inside instead. */
export const PHASE_PANEL_FREE_HEIGHT_EXPR = `calc(100dvh - ${ABOVE_CONTROLLER_POD_EXPR} - 0.5rem)`;
