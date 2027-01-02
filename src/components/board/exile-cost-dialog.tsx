// surface-form: focused-choice
import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import {
    canCollectEvidence,
    collectEvidenceSatisfied,
    totalManaValue,
} from "@convex/gre/collectEvidence";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { CardInstance, Player } from "~/types/game";
import { getDefinition } from "@convex/cards";
import FocusedChoice from "~/components/ui/focused-choice";
import { useLocalFocusedChoice } from "~/hooks/useLocalFocusedChoice";
import { Button } from "~/components/ui/button";
import CardImage from "~/components/cards/card-image";
import { PILE_GRID_TILE_W } from "~/lib/card-layout";
import { pickerRingClass } from "~/lib/picker-ring";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** Exile-from-graveyard activation-cost picker (FEM Night Soil, CR 602.1 /
 *  118.5 / 406). Active when this player's `pendingActivation` is waiting for
 *  them to pick the cards the exile cost requires. The whole cost must come
 *  from ONE graveyard (CR 118.5), so the player first picks a graveyard that
 *  holds enough matching cards, then selects EXACTLY `count` of them, then
 *  submits via `selectActivationExileCost`. Dismissing cancels the activation
 *  (parity with the payment banner's Cancel). "Collect evidence N" (CR 701.59a)
 *  is this picker's threshold mode: any number of the activator's own cards
 *  whose total mana value reaches N, priced by the helpers the server validates
 *  with. */
export default function ExileCostDialog({
    choice,
    allPlayers,
    gameId,
    playerId,
}: {
    choice: {
        count: number;
        cardType?: string;
        owner?: "you";
        destination?: "library-bottom";
        /** CR 701.59a — exile ANY number of cards with total mana value ≥ this.
         *  When set, `count` is not an exact size. */
        minTotalManaValue?: number;
    };
    allPlayers: Player[];
    gameId: Id<"games">;
    playerId: string;
}) {
    const selectExileCost = useMutation(api.game.selectActivationExileCost);
    const cancelActivation = useMutation(api.game.cancelActivation);
    const [isPending, setIsPending] = useState(false);
    const { collapsed, collapse } = useLocalFocusedChoice("Exile cost");
    const [chosenOwnerId, setChosenOwnerId] = useState<string | null>(null);
    const [selected, setSelected] = useState<string[]>([]);

    const toBottom = choice.destination === "library-bottom";
    const evidenceThreshold = choice.minTotalManaValue;
    const isEvidence = evidenceThreshold !== undefined;

    const matches = (card: CardInstance): boolean =>
        choice.cardType === undefined ||
        getDefinition(card.card.id).types.includes(choice.cardType as never);

    // Graveyards that hold enough matching cards to pay the whole cost from one
    // pile (CR 118.5). When `owner === "you"` the cost is restricted to the
    // activating player's own graveyard (Grim Lavamancer "your graveyard").
    const eligible = useMemo(
        () =>
            allPlayers
                .filter((p) => choice.owner !== "you" || p.id === playerId)
                .map((p) => ({
                    ownerId: p.id,
                    name: p.name,
                    cards: p.graveyard.filter(matches),
                }))
                .filter(
                    (g) =>
                        g.cards.length >= choice.count &&
                        (evidenceThreshold === undefined ||
                            canCollectEvidence(g.cards, evidenceThreshold))
                ),
        // oxlint-disable-next-line react/exhaustive-deps
        [
            allPlayers,
            choice.count,
            choice.cardType,
            choice.owner,
            evidenceThreshold,
            playerId,
        ]
    );

    const needsOwnerChoice = eligible.length > 1 && chosenOwnerId === null;
    const activeGraveyard =
        eligible.length === 1
            ? eligible[0]
            : (eligible.find((g) => g.ownerId === chosenOwnerId) ?? null);

    const selectedCards = (activeGraveyard?.cards ?? []).filter((c) =>
        selected.includes(c.id)
    );
    const selectedManaValue = totalManaValue(selectedCards);
    const requirementMet = isEvidence
        ? collectEvidenceSatisfied(selectedCards, evidenceThreshold)
        : selected.length === choice.count;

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
            if (!isEvidence && prev.length >= choice.count) return prev; // cap at count
            return [...prev, cardId];
        });
    }

    async function handleConfirm() {
        if (isPending || !activeGraveyard || !requirementMet) {
            return;
        }
        setIsPending(true);
        try {
            await selectExileCost({
                gameId,
                playerId,
                graveyardOwnerId: activeGraveyard.ownerId,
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
            title={
                isEvidence
                    ? "Collect evidence"
                    : toBottom
                      ? "Put cards from your graveyard on the bottom of your library"
                      : "Exile from a graveyard"
            }
            subtitle={
                isEvidence
                    ? `Exile any number of cards with total mana value ${evidenceThreshold} or greater (${selectedManaValue} selected)`
                    : needsOwnerChoice
                      ? "Choose a graveyard"
                      : `Select ${choice.count} ${choice.cardType ?? "card"} card(s) to ${toBottom ? "put on the bottom of your library" : "exile"}`
            }
            counter={
                needsOwnerChoice
                    ? undefined
                    : isEvidence
                      ? `${selectedManaValue} of ${evidenceThreshold}`
                      : `${selected.length} of ${choice.count}`
            }
            cancel={{
                label: "Cancel",
                disabled: isPending,
                onClick: () => void handleCancel(),
            }}
            confirm={{
                label: toBottom ? "Put on bottom" : "Exile",
                disabled: isPending || !requirementMet || needsOwnerChoice,
                onClick: () => void handleConfirm(),
            }}
        >
            {needsOwnerChoice ? (
                <div className="flex flex-col gap-2 mt-2">
                    {eligible.map((g) => (
                        <Button
                            key={g.ownerId}
                            type="button"
                            disabled={isPending}
                            onClick={() => setChosenOwnerId(g.ownerId)}
                            variant="secondary"
                            size="large"
                            className="justify-start"
                        >
                            {g.ownerId === playerId
                                ? "Your graveyard"
                                : `${g.name}'s graveyard`}{" "}
                            ({g.cards.length})
                        </Button>
                    ))}
                </div>
            ) : activeGraveyard ? (
                <>
                    <div className="flex flex-wrap justify-center gap-2 mt-2">
                        {activeGraveyard.cards.map((card) => {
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
                </>
            ) : null}
        </FocusedChoice>
    );
}
