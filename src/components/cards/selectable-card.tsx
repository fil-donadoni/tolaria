import { useRef } from "react";
import { useGameContext } from "~/hooks/useGameContext";
import { usePendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import { useHandCardCommit } from "~/hooks/useHandCardCommit";
import { isSelectableHandChoiceCard } from "~/lib/hand-choice";
import { useCardMenu } from "~/hooks/useCardMenu";
import { planFromVerbs } from "~/lib/card-click-plan";

import type { CardAction, CardInstance } from "~/types/game";

import CardImage from "./card-image";
import { cardRingClass } from "~/lib/card-ring";

type SelectableCardProps = {
    cardInstance: CardInstance;
    allowedActions?: CardAction[];
};

/** Every action this card can offer, in the order its menu lists them. */
const ACTION_LABELS: readonly { action: CardAction; label: string }[] = [
    { action: "play", label: "Play" },
    { action: "cast", label: "Cast" },
    { action: "putToGraveyard", label: "Put to graveyard" },
    { action: "discard", label: "Discard" },
    { action: "putToExile", label: "Exile" },
];

export default function SelectableCard({
    cardInstance,
    allowedActions = [],
}: SelectableCardProps) {
    const {
        playerId,
        pendingCast,
        pendingActivation,
        pendingTarget,
        pendingChoices,
    } = useGameContext();
    const bufferCtx = usePendingChoiceBuffer();
    // Shared commit pipeline — click and drag-to-cast (#254) invoke the same
    // handlers, so the X prompt, mode picker, keep-priority modifier and the
    // dispatched mutation are provably identical across both gestures.
    const {
        onPlayClick,
        startCast,
        modePickerOverlay,
        altCostPickerOverlay,
        phyrexianPickerOverlay,
        additionalCostPickerOverlay,
        costDialogOverlay,
    } = useHandCardCommit(cardInstance);

    // Mid-resolution hand pick (CR 608.2, ADR 0007). Clicks toggle the
    // local buffer; submit fires atomically via the Done button.
    const activeChoice = pendingChoices?.[0];
    const isHandChoice = isSelectableHandChoiceCard(
        activeChoice,
        cardInstance,
        playerId
    );
    const isChoiceSelected =
        isHandChoice && bufferCtx.buffer.includes(cardInstance.id);
    const onChoiceClick = () => {
        if (!activeChoice) return;
        bufferCtx.toggle(cardInstance.id);
    };

    const onDiscardClick = () => {
        console.log(`Discarding card ${cardInstance.id}`);
    };

    const onExileClick = () => {
        console.log(`Exiling card ${cardInstance.id}`);
    };

    const cardRef = useRef<HTMLDivElement>(null);

    const hasActions =
        allowedActions.length > 0 &&
        !pendingCast &&
        !pendingActivation &&
        !pendingTarget &&
        !activeChoice;

    const offered = ACTION_LABELS.filter(({ action }) =>
        allowedActions.includes(action)
    );

    const runAction = (action: string, keepPriority: boolean) => {
        switch (action) {
            case "play":
                // CR 712.12 — this surface offers the card's FRONT face only.
                // It is the non-board selectable card (a reveal/choice list),
                // where no modal double-faced card is ever offered a land play:
                // the action list here comes from a choice's own allowed
                // actions, not from a priority window. The board hand card
                // (`gre-hand-card.tsx`) is the surface that names faces.
                onPlayClick();
                return;
            case "cast":
                startCast(cardRef.current, keepPriority);
                return;
            case "putToGraveyard":
            case "discard":
                onDiscardClick();
                return;
            case "putToExile":
                onExileClick();
        }
    };

    const { menu, ...handlers } = useCardMenu({
        plan: () =>
            hasActions && offered.length > 1
                ? planFromVerbs(
                      offered.map(({ action, label }) => ({
                          id: action,
                          oracleText: label,
                      }))
                  )
                : { kind: "today" },
        onActivate: runAction,
        onPlainClick: (e) => {
            if (offered.length > 0)
                runAction(offered[0].action, e.ctrlKey || e.metaKey);
        },
    });

    if (isHandChoice) {
        const ringClass = isChoiceSelected
            ? cardRingClass("selected")
            : `${cardRingClass("candidate")} cursor-pointer`;
        return (
            <div className={`relative ${ringClass}`} onClick={onChoiceClick}>
                <CardImage card={cardInstance} />
            </div>
        );
    }

    return (
        <>
            {hasActions ? (
                <div
                    ref={cardRef}
                    className="cursor-pointer select-none"
                    {...handlers}
                >
                    <CardImage card={cardInstance} />
                </div>
            ) : (
                <CardImage card={cardInstance} />
            )}
            {menu}
            {modePickerOverlay}
            {altCostPickerOverlay}
            {phyrexianPickerOverlay}
            {additionalCostPickerOverlay}
            {costDialogOverlay}
        </>
    );
}
