// surface-form: focused-choice
import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { PendingTarget, Player, StackItem } from "~/types/game";
import { getEligibleGraveyards } from "~/lib/graveyard-targets";
import { graveyardTargetPrompt } from "~/lib/graveyard-target-prompt";
import { describeTargetSource } from "~/lib/target-source";
import { useMinimizedChoice } from "~/hooks/useMinimizedChoice";
import FocusedChoice from "~/components/ui/focused-choice";
import GraveyardTabs from "./graveyard-tabs";
import GraveyardCardPicker from "./graveyard-card-picker";

/** The graveyard target picker (issue #314), a Focused Choice. When a pending
 *  target lives in the graveyard zone (CR 115.2) it opens by itself
 *  and the chooser picks a card without hunting through the board piles.
 *
 *   - The eligible graveyards (those holding ≥1 legal card) come from the
 *     client mirror of the backend filter.
 *   - When ≥2 graveyards are eligible, a persistent tab strip ("My graveyard"
 *     / "Opponent's graveyard") stays above the cards, so the chooser can
 *     switch at any time (Arena parity). With one, the tabs are omitted.
 *   - Picking a card submits it at once, with its owner's id; the last pick
 *     commits the selection.
 *   - "Look at the board" only hides the picker. Backing out is always a
 *     labelled button, because for a TRIGGER it declines the target for good
 *     (CR 603.3d): no Escape and no click outside reaches `cancelTarget`. */
export default function GraveyardTargetDialog({
    pendingTarget,
    allPlayers,
    stack,
    gameId,
    playerId,
    activePlayerId,
}: {
    pendingTarget: PendingTarget;
    allPlayers: Player[];
    /** Names a trigger, whose source is its own stack item (CR 603.3d). */
    stack: StackItem[];
    gameId: Id<"games">;
    playerId: string;
    /** CR 102.1 — the current active player, for a `controller: "active"`
     *  filter. */
    activePlayerId: string;
}) {
    const { isMinimized, minimize } = useMinimizedChoice();
    const selectTarget = useMutation(api.game.selectTarget);
    const cancelTarget = useMutation(api.game.cancelTarget);
    const confirmTargets = useMutation(api.game.confirmTargets);
    const [isPending, setIsPending] = useState(false);
    const [chosenGraveyardId, setChosenGraveyardId] = useState<string | null>(
        null
    );

    const eligible = useMemo(
        () =>
            getEligibleGraveyards(
                pendingTarget,
                allPlayers,
                playerId,
                activePlayerId
            ),
        [pendingTarget, allPlayers, playerId, activePlayerId]
    );
    const selectedIds = pendingTarget.selected
        .filter((t) => t.type === "graveyard-card")
        .map((t) => t.id);

    const prompt = graveyardTargetPrompt(
        pendingTarget,
        describeTargetSource(pendingTarget, allPlayers, stack),
        eligible.some((g) => g.cards.some((c) => !selectedIds.includes(c.id)))
    );

    // The active graveyard defaults to the first eligible one so its cards show
    // immediately; the tab strip lets the chooser switch at will.
    const activeGraveyard =
        eligible.find((g) => g.playerId === chosenGraveyardId) ??
        eligible[0] ??
        null;

    async function run(mutation: () => Promise<unknown>) {
        if (isPending) return;
        setIsPending(true);
        try {
            await mutation();
        } finally {
            setIsPending(false);
        }
    }

    const picker = activeGraveyard ? (
        <GraveyardCardPicker
            cards={activeGraveyard.cards}
            isPending={isPending}
            selectedIds={selectedIds}
            onPick={(cardId) =>
                void run(() =>
                    selectTarget({
                        gameId,
                        playerId,
                        targetType: "graveyard-card",
                        targetId: cardId,
                        targetPlayerId: activeGraveyard.playerId,
                    })
                )
            }
        />
    ) : null;

    const leave = prompt.cancelLabel
        ? {
              label: prompt.cancelLabel,
              disabled: isPending,
              onClick: () => void run(() => cancelTarget({ gameId, playerId })),
          }
        : undefined;
    return (
        <FocusedChoice
            collapsed={isMinimized}
            onCollapse={minimize}
            title={prompt.title}
            subtitle={prompt.subtitle}
            counter={prompt.counter}
            // Leaving a trigger's target unchosen ("Choose no target") is an
            // answer; leaving a spell's takes the cast back.
            {...(pendingTarget.kind === "trigger"
                ? { alternative: leave }
                : { cancel: leave })}
            confirm={
                prompt.confirm
                    ? {
                          label: prompt.confirm.label,
                          disabled: isPending || !prompt.confirm.enabled,
                          onClick: () =>
                              void run(() =>
                                  confirmTargets({ gameId, playerId })
                              ),
                      }
                    : undefined
            }
        >
            {eligible.length > 1 && activeGraveyard ? (
                <GraveyardTabs
                    graveyards={eligible}
                    activeId={activeGraveyard.playerId}
                    onSelect={(id) => setChosenGraveyardId(id)}
                    isPending={isPending}
                >
                    {picker}
                </GraveyardTabs>
            ) : (
                picker
            )}
        </FocusedChoice>
    );
}
