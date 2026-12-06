import { Maximize2 } from "lucide-react";
import type { PendingChoice } from "~/types/game";
import { useMinimizedChoice } from "~/hooks/useMinimizedChoice";
import { usePromptBannerPosition } from "~/hooks/usePromptBannerPosition";
import { pendingChoiceSourceLabel } from "~/lib/pending-choice-labels";
import { Keycap } from "~/components/ui/keycap";
import { HOTKEYS, ariaKeyShortcuts } from "~/lib/hotkeys";
import { cn } from "~/lib/utils";

/** Collapsed stand-in for a minimized blocking choice dialog (issue #315).
 *  Rendered on the board while the chooser has minimized the prompt to
 *  inspect the battlefield. A pulsing accent badge so the player cannot
 *  forget that play is blocked on a Pending Choice (CR 608.2). Clicking it
 *  restores the full dialog with any buffered selection intact — restore is
 *  a pure view toggle (`useMinimizedChoice`), so it does not touch the buffer
 *  or the submission flow.
 *
 *  Positioned via the shared {@link usePromptBannerPosition} (issue #1762
 *  review — this badge used to hardcode the same `absolute top-1/2
 *  left-1/2` dead-center recipe the other prompt banners did, exactly where
 *  a portrait player minimizes the dialog TO reach: a creature to target, a
 *  permanent to sacrifice/tap). Desktop is unchanged (dead center, though the
 *  badge itself never actually drags — its whole clickable area IS the drag
 *  handle, and `useDraggable` never starts a drag from a `button` target).
 *  Portrait: **always** `pinned: true` (review fixup on #1813/#1823) — never
 *  the dynamic `pendingChoiceRequiresBoardTap(choice)` branch the full dialog
 *  uses. Minimizing exists SPECIFICALLY to free up the board (see this
 *  docstring's own opening line) for whatever the player needs to tap next —
 *  a centered badge defeats that purpose for EVERY choice, not just the ones
 *  requiring a board tap: it still renders `w-full max-w-[22rem]
 *  pointer-events-auto`, a 352px-wide clickable target sitting dead center of
 *  the board, which reopens the full dialog on a tap meant for a card
 *  underneath. The full dialog can legitimately center (nothing to click
 *  behind an unminimized modal the player is actively reading), but the
 *  whole point of THIS collapsed badge is to get out of the way. */
export default function MinimizedChoiceIndicator({
    choice,
}: {
    choice: PendingChoice;
}) {
    const { restore } = useMinimizedChoice();
    const label = pendingChoiceSourceLabel(choice);
    const { outerClassName, outerStyle, innerClassName, dragHandlers } =
        usePromptBannerPosition({ pinned: true });

    return (
        <div className={outerClassName} style={outerStyle}>
            {/* v4 (ADR 0103 §3/§5, issue #2730): a quiet HUD chip — a
                display-face label, ONE pulsing status dot (the prototype's
                `.px-hud.pulse .dot` / `px-pulse` box-shadow ring) — replacing
                the bespoke `border-accent bg-accent-soft shadow-[0_0_30px_...]
                animate-pulse` gold glow (whole-button pulse + a second,
                redundant `animate-ping` dot) with the same "this needs your
                input" language every other HUD badge now shares.
                `signal-pending` (amber, "game blocked on you") replaces `accent`,
                which the ADR reserves for the one ivory primary action.
                Edge is `border-border-strong`, NOT `V4_PLATE`'s decorative
                hairline pair: this is a real `<button>` control, and
                `control-edge-usage.test.ts` (issue #2727 round-2 review)
                fails any interactive element whose border is the hairline —
                a control boundary needs the 3:1+ contrast `--hairline`/
                `--hairline-strong` (1.34:1 / 2.37:1) do not clear. */}
            <button
                type="button"
                onClick={restore}
                aria-label={`Restore choice dialog: ${label}`}
                aria-keyshortcuts={ariaKeyShortcuts(HOTKEYS.collapsePrompt)}
                {...dragHandlers}
                className={cn(
                    "rounded-full border border-border-strong bg-surface/85 backdrop-blur-md",
                    "inline-flex items-center justify-center gap-2 px-4 py-2 text-sm text-text transition-colors hover:bg-surface-elevated cursor-pointer",
                    innerClassName
                )}
            >
                <span
                    aria-hidden
                    className="dot-pulse-ring size-2.5 shrink-0 rounded-full bg-signal-pending"
                />
                <span className="text-display">{label} — pending</span>
                {/* The `C` hint (issue #9833): the shared keycap, from the
                    declaration `usePromptCollapseHotkey` matches; hidden with
                    its caption under a coarse pointer. */}
                <span
                    aria-hidden
                    className="inline-flex items-center gap-1 text-[10px] text-text-muted pointer-coarse:hidden"
                >
                    <Keycap hotkey={HOTKEYS.collapsePrompt} />
                    to expand
                </span>
                <Maximize2 className="h-3.5 w-3.5 opacity-80" />
            </button>
        </div>
    );
}
