/**
 * The shared modal's class recipes (issue #11623): the shadcn dialog and the
 * shadcn alert dialog (`alert-dialog.tsx`) paint the SAME scrim, the same
 * centred popup and the same footer, so a confirm can never drift from the
 * modal it sits beside. Values are today's; changing them is the style PRD's.
 */

/** The scrim behind every modal (`.modal-scrim`, the one scrim recipe). */
export const DIALOG_OVERLAY_CLASS =
    "z-modal fixed inset-0 isolate modal-scrim duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0";

/**
 * Centering (issue #10008): NOT a `-50%` translate. Half a
 * fractional popup size is a fractional translate, and WebKit
 * rasterises a translated composited layer off the pixel grid
 * (text and art blur). The popup is instead an absolutely
 * positioned box with `inset-y-0` + `m-auto` + `h-fit`/`w-fit`,
 * whose layout position paints pixel-snapped in every engine.
 * In-game the board publishes `--right-piles-w` (the right
 * pile-column strip width) to documentElement; the shared
 * `.play-area-center-box` utility (index.css) insets the
 * containing box by that strip on the right, so the popup
 * centers over the play area, not the full viewport. The
 * transform stays free for the zoom/fade enter-exit animation.
 * Lobby: var absent ⇒ 0px ⇒ full-viewport centering.
 *
 * `max-h-[calc(100dvh-2rem)]` (issue #2666): this popup used
 * to carry NO height constraint at all — it centers via
 * `inset-y-0 m-auto` (was a translate) and sizes to its child's
 * natural height, so a tall child (a form, a long dialog
 * body) simply ran off both the top and bottom of the
 * viewport with nothing to scroll it back into view. `dvh`,
 * not `vh`/`100vh`: with a mobile browser's URL/toolbar
 * showing, `vh` resolves against the LARGE viewport (the
 * size once the chrome has scrolled away), so a cap
 * expressed in `vh` still overflows the SMALL viewport the
 * page is actually laid out in right now — `dvh` tracks the
 * viewport as it actually is. `2rem` is a flat top+bottom
 * margin (1rem each), not a percentage, so it holds at any
 * viewport height instead of degrading at short ones the
 * way a `vh`/`dvh` PERCENTAGE cap does.
 *
 * This is a backstop for every `DialogContent` consumer —
 * `GameDialog`'s own `Panel` (game-dialog.tsx) carries the
 * SAME cap and is what actually splits a tall dialog into a
 * pinned header, a scrolling body and a pinned footer; this
 * cap alone does not add that internal scroll region, it
 * only guarantees the popup itself can never exceed the
 * dynamic viewport (so a consumer that manages its own
 * internal scrolling, like `GameDialog`, never conflicts
 * with it — the popup simply never needs to shrink below
 * its already-capped child).
 */
export const DIALOG_POPUP_CLASS =
    "play-area-center-box z-modal fixed inset-y-0 grid m-auto h-fit max-h-[calc(100dvh-2rem)] w-fit gap-4 rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-border-accent/40 duration-100 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95";

/** The fixed action footer: actions on the right, primary last (owner
 *  ruling C on issue #11664). The rule above it stays and is the project
 *  hairline; the fill was shadcn's stock `bg-muted/50` and is gone (issue
 *  #11623). Stacks on a phone, primary on top (`flex-col-reverse`). */
export const DIALOG_FOOTER_CLASS =
    "-mx-4 -mb-4 flex flex-col-reverse gap-2 border-t border-[var(--hairline)] p-4 sm:flex-row sm:justify-end";

export const DIALOG_HEADER_CLASS = "flex flex-col gap-2";

export const DIALOG_TITLE_CLASS = "text-base leading-none font-medium";

export const DIALOG_DESCRIPTION_CLASS =
    "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground";
