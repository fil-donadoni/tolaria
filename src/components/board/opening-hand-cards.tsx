import { motion, useIsPresent } from "motion/react";
import type { CardInstance } from "~/types/game";
import CardImage from "~/components/cards/card-image";
import { cardRingClass, CARD_RING_TILE_CLASS } from "~/lib/card-ring";
import { useGridSort } from "~/hooks/useGridSort";
import { openingHandCardMotion } from "~/lib/opening-hand-motion";

/** The hand laid out large inside the opening-hand scene. With `onToggle` the
 *  cards are the bottoming picker (CR 103.5): the badge is the pick order,
 *  first picked ending topmost of the bottomed group. */
export default function OpeningHandCards({
    cards,
    picked,
    onToggle,
    onSort,
}: {
    cards: CardInstance[];
    picked?: string[];
    onToggle?: (id: string) => void;
    /** Dragging a card sorts the hand: how it is shown, never the game's own
     *  order. */
    onSort?: (order: string[]) => void;
}) {
    // False while the scene is leaving: the cards are being dealt down.
    const isPresent = useIsPresent();
    const { cardProps, shown } = useGridSort(
        cards.map((c) => c.id),
        isPresent ? onSort : undefined
    );
    const byId = new Map(cards.map((card) => [card.id, card]));
    return (
        <div className="opening-hand-stage">
            <div className="flex w-full flex-wrap content-center justify-center gap-2">
                {shown.map((id, index) => {
                    const card = byId.get(id);
                    if (!card) return null;
                    const order = picked?.indexOf(card.id) ?? -1;
                    const isPicked = order >= 0;
                    return (
                        <motion.div
                            key={card.id}
                            className="opening-hand-card"
                            {...openingHandCardMotion(index, !isPresent)}
                        >
                            <div
                                data-opening-hand-card={card.id}
                                {...cardProps(card.id, index)}
                                {...(onToggle
                                    ? {
                                          role: "button",
                                          tabIndex: 0,
                                          "aria-pressed": isPicked,
                                          onClick: () => onToggle(card.id),
                                          onKeyDown: (
                                              e: React.KeyboardEvent
                                          ) => {
                                              if (e.key !== "Enter") return;
                                              e.preventDefault();
                                              onToggle(card.id);
                                          },
                                      }
                                    : {})}
                                className={`relative aspect-[5/7] w-full ${onSort ? "touch-none select-none" : ""} ${CARD_RING_TILE_CLASS} ${
                                    onToggle
                                        ? `cursor-pointer ${cardRingClass(isPicked ? "selected" : "candidate")}`
                                        : onSort
                                          ? "cursor-grab active:cursor-grabbing"
                                          : ""
                                }`}
                            >
                                <CardImage card={card} sizes="240px" />
                                {isPicked && (
                                    <span className="pointer-events-none absolute left-1 top-1 z-10 flex size-6 items-center justify-center rounded-round bg-background text-sm text-text shadow-raised">
                                        {order + 1}
                                    </span>
                                )}
                            </div>
                        </motion.div>
                    );
                })}
            </div>
        </div>
    );
}
