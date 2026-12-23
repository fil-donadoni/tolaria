// surface-form: focused-choice
import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { CardInstance, Player } from "~/types/game";
import type { EffectCardFilter } from "@convex/cards/types";
import { getDefinition } from "@convex/cards";
import { matchesHandCardFilter } from "~/lib/card-utils";
import FocusedChoice from "~/components/ui/focused-choice";
import { useLocalFocusedChoice } from "~/hooks/useLocalFocusedChoice";
import CardImage from "~/components/cards/card-image";
import { PILE_GRID_TILE_W } from "~/lib/card-layout";
import { pickerRingClass } from "~/lib/picker-ring";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** "Discard a card matching <filter>" ACTIVATION-cost picker (CR 602.1 /
 *  118.3 — Survival of the Fittest "Discard a creature card"). Active when
 *  this player's `pendingActivation` is waiting for them to pick the card(s)
 *  the `discardFilter` cost requires — always an explicit choice, never
 *  auto-picked (mirrors `ExileCostDialog` / `sacrificeFilter`'s player-choice
 *  discipline). The player selects `count` matching cards from their OWN
 *  hand, then submits via `selectActivationDiscardCost`. Dismissing cancels
 *  the activation (parity with the payment banner's Cancel). */
export default function DiscardCostDialog({
    choice,
    me,
    gameId,
    playerId,
}: {
    choice: {
        filter: EffectCardFilter;
        count: number;
        action?: "exile";
    };
    me: Player | undefined;
    gameId: Id<"games">;
    playerId: string;
}) {
    const selectDiscardCost = useMutation(api.game.selectActivationDiscardCost);
    const cancelActivation = useMutation(api.game.cancelActivation);
    const [isPending, setIsPending] = useState(false);
    const [selected, setSelected] = useState<string[]>([]);
    // CR 701.13 — the same picker pays "Exile a card from your hand".
    const verb = choice.action === "exile" ? "Exile" : "Discard";
    const { collapsed, collapse } = useLocalFocusedChoice(verb);

    const eligible = useMemo(
        () =>
            (me?.hand ?? []).filter(
                (card): card is CardInstance =>
                    card !== null && matchesHandCardFilter(card, choice.filter)
            ),
        [me?.hand, choice.filter]
    );

    async function handleCancel() {
        if (isPending) return;
        setIsPending(true);
        try {
            await cancelActivation({ gameId, playerId });
        } finally {
            setIsPending(false);
        }
    }

    function toggle(cardId: string) {
        setSelected((prev) => {
            if (prev.includes(cardId))
                return prev.filter((id) => id !== cardId);
            if (prev.length >= choice.count) return prev; // cap at count
            return [...prev, cardId];
        });
    }

    async function handleConfirm() {
        if (isPending || selected.length !== choice.count) return;
        setIsPending(true);
        try {
            await selectDiscardCost({
                gameId,
                playerId,
                cardInstanceIds: selected,
            });
        } finally {
            setIsPending(false);
        }
    }

    return (
        <FocusedChoice
            collapsed={collapsed}
            onCollapse={collapse}
            title={`${verb} a card`}
            subtitle={`Select ${choice.count} card(s) to ${verb.toLowerCase()}`}
            counter={`${selected.length} of ${choice.count}`}
            cancel={{
                label: "Cancel",
                disabled: isPending,
                onClick: () => void handleCancel(),
            }}
            confirm={{
                label: verb,
                disabled: isPending || selected.length !== choice.count,
                onClick: () => void handleConfirm(),
            }}
        >
            <div className="flex flex-wrap justify-center gap-2 p-1">
                {eligible.map((card) => {
                    const isSel = selected.includes(card.id);
                    return (
                        <ControlTooltip
                            key={card.id}
                            label={getDefinition(card.card.id).name}
                            trigger={
                                <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() => toggle(card.id)}
                                    className={`relative ${PILE_GRID_TILE_W} aspect-5/7 overflow-hidden transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${pickerRingClass(isSel)}`}
                                >
                                    <CardImage card={card} />
                                </button>
                            }
                        />
                    );
                })}
            </div>
        </FocusedChoice>
    );
}
