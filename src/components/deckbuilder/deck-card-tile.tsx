import CardTile from "~/components/cards/card-tile";
import type { CardDragData } from "~/components/lobby/deck-builder/dnd-types";

/** The deckbuilder's ZONE caller of the one `CardTile` (issue #11638;
 *  issue #1581, re-homed here by #1632) — a single draggable + clickable
 *  card face rendered by EVERY zone surface:
 *  the Constructed Maindeck/Sideboard, the Limited build view's, and the
 *  draft-time Pool's. It replaced the forked tiles (`LimitedPoolCardTile` /
 *  `BuilderPile`'s inner `DraggableCard`); it lived under
 *  `components/limited/` until the draft Pool stopped having a column
 *  implementation of its own (#1632), which left the last file in that
 *  directory importing it with none.
 *
 *  Surface-specific concerns are props, not sibling components: the drag
 *  identity/payload (`dragId` / `dragData`), the gesture callbacks, and the
 *  tooltip. Every card renders as one member of an overlaid pile, so
 *  `stackIndex` is always set and the tile is `absolute`-positioned at its
 *  staggered `top`. */
export interface DeckCardTileProps {
    /** Registry Card ID — the card the tile stands for. */
    cardId: string;
    /** The printing to render when it is not `cardId`'s own (issue #5473):
     *  a Limited Pool card shows the print its booster contained. */
    printId?: string;
    /** dnd-kit draggable id (unique within the surface's DragDropProvider). */
    dragId: string;
    /** Drag payload the surface's `onDragEnd` reads to resolve the move. One
     *  shape across every surface: the `cardId`-keyed `CardDragData`, whose
     *  optional `pinKey` names the physical COPY being dragged (issue #1626 —
     *  the draft Pool's `poolIndex`, stringified). */
    dragData: CardDragData;
    /** Tooltip; also the queryable handle tests match (`Remove <name> …`). */
    title: string;
    /** Fired on a plain click — the primary tap gesture (move zone / toggle). */
    onClick: () => void;
    /** Fired on a native double click (issue #2861, Draft Room desktop
     *  Pool/Sideboard only — see that surface's own doc comment for why this
     *  is safe there but was rejected for the BUILD view's own single click
     *  (PR #2641): there, `onClick` already MOVES the card, so double-click
     *  shares its prefix with the gesture it would have to arbitrate against.
     *  Here `onClick` only opens a (deliberately delayed) menu, so there is
     *  no move to race. Absent ⇒ no `dblclick` listener at all, which is
     *  every other caller (unchanged). */
    onDoubleClick?: () => void;
    /** Position in the overlaid pile — the tile renders `absolute` at the
     *  staggered `top` so only a sliver of each lower card shows and the
     *  topmost reads as the primary target. */
    stackIndex?: number;
    /** This card is the deck's Featured Card (PRD #589, issue #599) — draws
     *  the persistent indicator ring. Constructed only; the Limited builder
     *  and the draft Pool leave it unset. */
    isFeatured?: boolean;
    /** This card is the SELECTED card of its surface (issue #2584) — the one
     *  the Peek Panel is showing. Draws a selection ring; purely a cue, the
     *  panel itself is the parent's. */
    isSelected?: boolean;
    /** READ-ONLY mount (issue #3167) — the explicit opt-out of every gesture
     *  this tile otherwise binds. The Limited "Review the Table" disclosure
     *  renders a finished event's deck and Pool through the same surface as
     *  the deckbuilder, and there is nothing left to edit there: the tile must
     *  not be draggable (there is no `DragDropProvider` and no drop that could
     *  mean anything), must not be a tab stop promising an activation, and
     *  must not paint the destructive "this click removes" hover ring.
     *
     *  An opt-out rather than a second tile component (issue #3167's own
     *  instruction): a forked read-only tile is a second place for the card
     *  face, the ring recipe and the count badge to drift.
     *
     *  It also flips the two `CardImage` choices an EDITING surface makes for
     *  reasons that stop applying here — the hold-preview comes back (reading
     *  the card is the whole point of a review surface, and no 250ms hold is
     *  a drag any more), and the art loads lazily, because a completed 8-seat
     *  table mounts hundreds of these at once inside collapsed disclosures. */
    readOnly?: boolean;
    /** How many identical copies this tile stands for (issue #2584's MV rows).
     *  `undefined` or `1` renders no badge; `>1` renders a `×N` badge. The
     *  badge is `pointer-events-none` — it is a LABEL, not one of the overlay
     *  buttons this issue removed. */
    count?: number;
    /** This tile is an Unattended Pick (ADR 0095, issue #2271) — the draft
     *  Pool ONLY (`limited-draft-pool.tsx`); every other zone leaves it
     *  unset. Draws a ring the caller's `title` already explains (no new
     *  chrome). Distinct from `isFeatured`/`isSelected`'s accent tones — see
     *  the ring's own comment below for why. */
    isUnattended?: boolean;
}

export default function DeckCardTile({
    cardId,
    printId,
    dragId,
    dragData,
    title,
    onClick,
    onDoubleClick,
    stackIndex,
    isFeatured,
    isSelected,
    readOnly = false,
    count,
    isUnattended,
}: DeckCardTileProps) {
    // ONE pointer gesture, the primary click (PR #2641): a double-click
    // shares its prefix with the click that MOVES the card, and the
    // secondary button is `CardPreview`'s right-click pin. Card reading goes
    // through that pin (mouse) or tap -> Peek Panel -> Inspect (touch).
    //
    // A READ-ONLY mount (issue #3167) is the `preview` context: no drag, no
    // tab stop, no "this click removes" ring, the hold-preview back on and
    // the art lazy (a finished 8-seat table mounts hundreds of these).
    return (
        <CardTile
            cardId={printId ?? cardId}
            size="small"
            context={readOnly ? "preview" : "zone"}
            title={title}
            stackIndex={stackIndex}
            selected={isSelected}
            featured={isFeatured}
            signal={isUnattended ? "unattended" : undefined}
            count={count}
            drag={readOnly ? undefined : { id: dragId, data: dragData }}
            onClick={readOnly ? undefined : onClick}
            onDoubleClick={readOnly ? undefined : onDoubleClick}
            // The COPY this tile draws (issue #5395) — the handle the card
            // fly measures a move from and to (`deckCardFly.ts`).
            attrs={{ "data-card-copy": dragData.pinKey ?? cardId }}
        />
    );
}
