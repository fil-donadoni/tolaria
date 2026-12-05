import { Button } from "~/components/ui/button";
import { HOTKEYS, ariaKeyShortcuts } from "~/lib/hotkeys";

/**
 * The desktop Draft Room's confirm slot (issue #11658, PRD #11621 §G): a
 * primary "Pick <card>" and a "To sideboard" button, parked on the right of
 * the pool header. A single click on a pack card only SELECTS it; this is
 * where the player commits (Enter does the same, `useDraftKeyboardPicks`).
 *
 * The slot is a FIXED width and both buttons are always mounted: with nothing
 * selected they are disabled (the quiet state), with a selection the primary
 * one speaks the card's name — truncated, never wrapped — so activating the
 * buttons moves and resizes nothing around them. Desktop only: the phone
 * layouts keep their own CTA row (`draft-selection-actions.tsx`).
 */
export default function DraftPickConfirm({
    cardName,
    disabled,
    onPick,
    onPickToSideboard,
}: {
    /** The Selected Card's name, `null` when nothing is selected. */
    cardName: string | null;
    /** A pick is in flight. */
    disabled: boolean;
    onPick: () => void;
    onPickToSideboard: () => void;
}) {
    const idle = cardName === null || disabled;
    return (
        <div
            data-slot="draft-pick-confirm"
            data-active={cardName === null ? undefined : "true"}
            className="flex w-80 shrink-0 items-center gap-2"
        >
            <Button
                variant="primary"
                className="min-w-0 flex-1"
                disabled={idle}
                onClick={onPick}
                aria-keyshortcuts={ariaKeyShortcuts(HOTKEYS.draftPick)}
                title={cardName ? `Pick ${cardName}` : undefined}
            >
                <span className="truncate">
                    {cardName ? `Pick ${cardName}` : "Pick"}
                </span>
            </Button>
            <Button
                variant="secondary"
                className="shrink-0"
                disabled={idle}
                onClick={onPickToSideboard}
            >
                To sideboard
            </Button>
        </div>
    );
}
