import { useState } from "react";
import type { CardInstance } from "~/types/game";
import CardsPile from "./cards-pile";
import { CARD_TILE_BUTTON_CLASS } from "~/lib/card-layout";

/** Corner peek-stack for the cards a battlefield permanent holds in exile
 *  (Parallax Wave / Banishing Light, `exiledByPermanentId`): the front card
 *  sits in the host's top-left corner overhang and each further one peeks a
 *  thin sliver from behind it, a one-glance "there are N here" cue. Clicking
 *  the ×N badge or the stack itself opens the full pile in a graveyard-style
 *  {@link CardsPile} dialog. Attached permanents have their own peek and
 *  spread: `attachment-peek.tsx`, in the top-left corner; on a
 *  host that has both, this stack moves to the top-right one (`onRight`).
 *
 *  The stack paints BEHIND the host: the caller renders the host art at `z-10`
 *  above this component, so only the corner overhang shows and the host is never
 *  obscured. */

// Thin sliver revealed per extra card; a handful is enough to read "several".
const STEP_PCT = 3;
const MAX_PEEK = 5;
// Corner overhang of the front satellite, and satellite size, as a % of the
// host box. A satellite sits close to its host — a tight overhang reads as
// "attached to THIS card" rather than as a loose neighbour.
const BASE_OUT_PCT = 12;
const SIZE_PCT = 58;

type AttachedCardsClusterProps = {
    cards: CardInstance[];
    /** Render one satellite's art to fill a `w-full h-full` box. */
    renderMember: (card: CardInstance) => React.ReactNode;
    pileTitle: string;
    /** The top-left corner is taken by the host's attachments. */
    onRight?: boolean;
    /** Per-card action rendered on each card in the pile dialog — cast-from-exile
     *  (Ice Cauldron / Dauthi). */
    renderPileAction?: (
        card: CardInstance,
        onClose: () => void
    ) => React.ReactNode;
};

export default function AttachedCardsCluster({
    cards,
    renderMember,
    pileTitle,
    onRight = false,
    renderPileAction,
}: AttachedCardsClusterProps) {
    const [open, setOpen] = useState(false);
    const n = cards.length;
    if (n === 0) return null;

    // Only a few slivers are worth showing; the badge carries the true count.
    const shown = cards.slice(0, MAX_PEEK);

    return (
        <>
            {/* Peek-stack layer — sits behind the host (host art is z-10). */}
            <div className="absolute inset-0 z-0">
                {/* Paint back-to-front so the first card ends up on top. */}
                {[...shown].reverse().map((card, ri) => {
                    const i = shown.length - 1 - ri; // 0 = front
                    const out = BASE_OUT_PCT + i * STEP_PCT;
                    return (
                        <div
                            key={card.id}
                            className="absolute"
                            style={{
                                top: `-${out}%`,
                                [onRight ? "right" : "left"]: `-${out}%`,
                                width: `${SIZE_PCT}%`,
                                height: `${SIZE_PCT}%`,
                                zIndex: 9 - i,
                            }}
                        >
                            <button
                                type="button"
                                onClick={() => setOpen(true)}
                                className={CARD_TILE_BUTTON_CLASS}
                                aria-label={`${n} attached — open pile`}
                            >
                                <div
                                    className="w-full h-full card-corner shadow-resting"
                                    style={{ pointerEvents: "auto" }}
                                >
                                    {renderMember(card)}
                                </div>
                            </button>
                        </div>
                    );
                })}
            </div>

            {/* ×N badge — in front of the host so the count always reads. */}
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    setOpen(true);
                }}
                className={`absolute -top-2 ${onRight ? "-right-2" : "-left-2"} z-20 rounded-full bg-black/85 px-1.5 py-0.5 type-secondary font-bold leading-none text-white ring-1 ring-white/30 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] cursor-pointer`}
                aria-label={`${n} attached — open pile`}
            >
                ×{n}
            </button>

            <CardsPile
                cards={cards}
                title={pileTitle}
                layout="grid"
                open={open}
                onOpenChange={setOpen}
                renderCardAction={renderPileAction}
            />
        </>
    );
}
