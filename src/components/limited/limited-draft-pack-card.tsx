import type { LimitedEventSeatView } from "~/hooks/useLimitedEvent";
import CardTile from "~/components/cards/card-tile";
import { openedPrintId } from "@convex/limited/poolArrangement";
import DraftAutopickBadge from "./draft-room/draft-autopick-badge";
import type { BoosterDragData } from "./limitedDraftDrag";

type DraftPackCard = NonNullable<LimitedEventSeatView["currentPack"]>[number];

/** One pickable card in the pack in front of the viewer (PRD #1107; gestures
 *  per ADR 0060; the desktop pack menu was retired by issue #11658):
 *
 *  - single click → always SELECTS (`onSelect`) — never commits a Pick by
 *    itself and opens no menu (issue #11658). The Selected Card is what a
 *    timer expiry Auto-Picks (ADR 0095); on desktop the pool header's
 *    "Pick <card>" button confirms it.
 *  - double click → commits the Pick (`onPick`) into the card's Mana-Value
 *    column by default, on BOTH phone and desktop.
 *  - right click → phone opens the "Pick" / "Pick to sideboard" context menu
 *    (`onOpenContextMenu`). Desktop has NO handler at all (issue #2889): a real right-click means the app's ordinary
 *    anchored card preview everywhere else, and the Draft Room does not get
 *    to be a special case — this component neither intercepts the event nor
 *    calls `preventDefault`, so `CardImage`'s own `CardPreview` (its
 *    pointerdown-driven pin, unmodified here) is what the player sees.
 *  - drag → also commits the Pick, to whichever Pool column or the
 *    Sideboard it's dropped on (handled by the shared `DragDropProvider` in
 *    `limited-draft-table.tsx`; this component only registers the
 *    draggable).
 *
 *  Renders the card's face (Draftmancer-style) rather than its name — the
 *  whole tile is the interaction surface, and the card's own `CardPreview`
 *  hover/zoom rides along via `CardImage`. `pickId` (not array position)
 *  identifies the physical card, so display sorting never changes which
 *  card gets picked/selected. */
export default function LimitedDraftPackCard({
    card,
    selected,
    isDefault,
    onSelect,
    onPick,
    onOpenContextMenu,
    pending,
    autopickSeconds = null,
}: {
    card: DraftPackCard;
    /** True when this card is the seat's current Selected Card
     *  (`seat.selectedPickId`). */
    selected: boolean;
    /** True when this card is the seat's Default Pick (ADR 0095, issue
     *  #2271) AND the caller's "Show autopick" toggle is on — `false`
     *  otherwise (the caller nulls out `defaultPickId` when the toggle is
     *  off, `limited-draft-pack.tsx`). Renders a ring SUBORDINATE to
     *  `selected`'s: thinner, dimmed, painted first so a card that is
     *  somehow both reads as "mine" — the Selected Card's solid ring always
     *  outranks the engine's. */
    isDefault: boolean;
    onSelect: (pickId: string) => void;
    /** Double-click commits the Pick, on both phone and desktop (issue
     *  #2894, reverting the desktop part of #2861). */
    onPick?: (pickId: string) => void;
    /** Real right-click opens the phone's "Pick" / "Pick to sideboard" menu.
     *  Absent on desktop (issue #2889) — there, a right-click falls through
     *  to the ordinary `CardPreview` pin, same as everywhere else. */
    onOpenContextMenu?: (pickId: string, x: number, y: number) => void;
    pending: boolean;
    /** Seconds left when THIS tile is what the clock will take and the last
     *  seconds have begun (issue #9165) — pulsing ring + centred badge,
     *  regardless of the "Show autopick" toggle. `null` otherwise. */
    autopickSeconds?: number | null;
}) {
    // The printing this booster actually contained (issue #5473) — the face
    // the tile, and the drag overlay lifted from it, show.
    const printId = openedPrintId(card);
    const data: BoosterDragData = {
        kind: "booster",
        pickId: card.pickId,
        cardId: card.cardId,
        cardName: card.cardName,
        printId,
    };
    return (
        <CardTile
            cardId={printId ?? card.cardId}
            size="large"
            context="pack"
            fill
            selected={selected}
            pending={pending}
            signal={isDefault ? "default-pick" : undefined}
            countdown={
                autopickSeconds !== null ? (
                    <DraftAutopickBadge seconds={autopickSeconds} />
                ) : undefined
            }
            drag={{ id: `booster-${card.pickId}`, data }}
            title={card.cardName}
            ariaLabel={`Draft pick: ${card.cardName}${selected ? " (selected)" : ""}`}
            ariaPressed={selected}
            attrs={{
                // The Draft Room's pick affordance, addressed by a seam
                // rather than by its accessible name (issue #3650): the name
                // carries a " (selected)" suffix the walk itself toggles.
                "data-draft-pick-tile": "",
                // The tile a pick flies from (`draftPickFly.ts`, issue #5397).
                "data-pick-id": card.pickId,
            }}
            onClick={() => {
                if (pending) return;
                onSelect(card.pickId);
            }}
            onDoubleClick={
                onPick
                    ? () => {
                          if (pending) return;
                          onPick(card.pickId);
                      }
                    : undefined
            }
            onContextMenu={
                onOpenContextMenu
                    ? (e) => {
                          e.preventDefault();
                          if (pending) return;
                          onOpenContextMenu(card.pickId, e.clientX, e.clientY);
                      }
                    : undefined
            }
        />
    );
}
