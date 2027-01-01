// surface-form: focused-choice
import { useContext, useEffect, useState } from "react";
import { usePresence } from "motion/react";
import type { Id } from "@convex/_generated/dataModel";
import type { MulliganState, PendingChoice, Player } from "~/types/game";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { PendingChoiceBufferContext } from "~/hooks/usePendingChoiceBuffer";
import {
    clearHandOrder,
    handOrderKey,
    useHandOrder,
} from "~/hooks/useHandOrder";
import { handSizeAfterNextMulligan } from "~/lib/opening-hand";
import {
    isZonePickConfirmEnabled,
    pendingChoiceMax,
} from "~/lib/pending-choice-confirm";
import { useLocalFocusedChoice } from "~/hooks/useLocalFocusedChoice";
import { openingHandStatus } from "~/lib/opening-hand";
import { SCENE_EXIT_S } from "~/lib/opening-hand-motion";
import FocusedChoice from "~/components/ui/focused-choice";
import { Button } from "~/components/ui/button";
import { tryGetDefinition } from "@convex/cards";
import OpeningHandCards from "./opening-hand-cards";

const NO_PICKS: string[] = [];

/** The keep-or-mulligan decision as a Focused Choice (CR 103.5, London
 *  mulligan; issues #11682, #11651): the board blurred, the hand large, the
 *  opponent's status live, and the bottoming pick made in the same place.
 *  Shown from the first declaration until the last card is bottomed;
 *  `OpeningHandScene` owns when that is, and the scene stays up while the kept
 *  hand is dealt down (`usePresence`).
 *
 *  `onOpenMenu` keeps the Game Menu (concede, report a bug) within reach. */
export default function MulliganPrompt({
    gameId,
    viewerId,
    mulligan,
    allPlayers,
    pendingChoices = [],
    onOpenMenu,
}: {
    gameId: Id<"games">;
    viewerId: string;
    mulligan: MulliganState;
    allPlayers: Player[];
    pendingChoices?: PendingChoice[];
    onOpenMenu?: () => void;
}) {
    // False while the deal-down plays: the scene takes no input, and stays
    // until the last card is down.
    const [isPresent, safeToRemove] = usePresence();
    useEffect(() => {
        if (isPresent || !safeToRemove) return;
        const timer = setTimeout(safeToRemove, SCENE_EXIT_S * 1000);
        return () => clearTimeout(timer);
    }, [isPresent, safeToRemove]);
    const { collapsed, collapse } = useLocalFocusedChoice("Opening hand");
    const declareMulligan = useMutation(api.game.declareMulligan);
    const [isBusy, setIsBusy] = useState(false);
    // Only a bottoming choice reads the board's buffer (ADR 0007): the same
    // client buffer and `submitResolutionChoice` path as every other hand pick.
    const buffer = useContext(PendingChoiceBufferContext);
    const picked = buffer?.buffer ?? NO_PICKS;
    // The buffer empties the moment the choice is answered, while the scene
    // is still leaving: keep the last pick so only the KEPT hand is dealt down.
    const [lastPick, setLastPick] = useState(picked);
    if (isPresent && lastPick !== picked) setLastPick(picked);
    const viewerIdx = allPlayers.findIndex((p) => p.id === viewerId);
    const viewerMulls = viewerIdx >= 0 ? mulligan.mulligansTaken[viewerIdx] : 0;
    const opponentIdx = allPlayers.findIndex((p) => p.id !== viewerId);
    const opponent = allPlayers[opponentIdx];
    const byId = new Map(
        (allPlayers[viewerIdx]?.hand ?? []).flatMap((c) =>
            c ? [[c.id, c] as const] : []
        )
    );
    const orderKey = handOrderKey(gameId, viewerId);
    const { order, setOrder } = useHandOrder(orderKey, [...byId.keys()]);
    const cards = order.map((id) => byId.get(id)!);

    const head = pendingChoices[0];
    const bottomChoice =
        head?.kind === "mulligan-bottom" && head.playerId === viewerId
            ? head
            : undefined;
    const isDeclarer =
        !mulligan.bottoming && mulligan.declaringPlayerId === viewerId;
    const waitingForId = mulligan.bottoming
        ? head?.playerId
        : mulligan.declaringPlayerId;
    const waitingFor = allPlayers.find((p) => p.id === waitingForId);

    const scene = {
        collapsed,
        onCollapse: collapse,
        onMenu: onOpenMenu,
        status: opponent
            ? `Opponent: ${openingHandStatus(mulligan, opponentIdx, opponent.id, pendingChoices)}`
            : undefined,
    };
    const subtitle =
        viewerMulls > 0
            ? `you have taken ${viewerMulls} mulligan${viewerMulls === 1 ? "" : "s"}`
            : "review your opening hand";

    if (bottomChoice && buffer) {
        const max = pendingChoiceMax(bottomChoice.count);
        return (
            <FocusedChoice
                {...scene}
                title="Mulligan"
                subtitle={bottomChoice.prompt}
                counter={`${picked.length} of ${max}`}
                confirm={{
                    label: "Put on bottom",
                    disabled:
                        !isPresent ||
                        buffer.isPending ||
                        !isZonePickConfirmEnabled(
                            bottomChoice.count,
                            picked.length
                        ),
                    onClick: () => void buffer.submit(),
                }}
            >
                <OpeningHandCards
                    cards={
                        isPresent
                            ? cards
                            : cards.filter((c) => !lastPick.includes(c.id))
                    }
                    picked={picked}
                    onSort={setOrder}
                    onToggle={(id) => {
                        if (picked.includes(id) || picked.length < max)
                            buffer.toggle(id);
                    }}
                />
            </FocusedChoice>
        );
    }
    const hand = <OpeningHandCards cards={cards} onSort={setOrder} />;
    if (isDeclarer) {
        const nextHandSize = handSizeAfterNextMulligan(viewerMulls);
        // CR 103.5b — a card in hand that exiles the hand and redraws.
        const canExileHand = cards.some(
            (c) =>
                tryGetDefinition(c.card.id)?.mulliganAction ===
                "exile-hand-redraw"
        );
        const declare = async (decision: "keep" | "mull" | "exile-hand") => {
            if (isBusy) return;
            setIsBusy(true);
            try {
                await declareMulligan({
                    gameId,
                    playerId: viewerId,
                    decision,
                });
                // The cards drawn next are another hand.
                if (decision !== "keep") clearHandOrder(orderKey);
            } finally {
                setIsBusy(false);
            }
        };
        return (
            <FocusedChoice
                {...scene}
                title="Keep this hand?"
                subtitle={subtitle}
                alternative={{
                    label:
                        nextHandSize >= 0
                            ? `Mulligan to ${nextHandSize}`
                            : "Cannot mulligan further",
                    hint:
                        nextHandSize >= 0
                            ? `Draw seven new cards, put ${viewerMulls + 1} on the bottom`
                            : undefined,
                    disabled: !isPresent || isBusy || nextHandSize < 0,
                    onClick: () => void declare("mull"),
                }}
                confirm={{
                    label: "Keep",
                    hint:
                        viewerMulls > 0
                            ? `Then put ${viewerMulls} on the bottom`
                            : cards.length === 7
                              ? "Play with these seven cards"
                              : "Play with these cards",
                    disabled: !isPresent || isBusy,
                    onClick: () => void declare("keep"),
                }}
            >
                {hand}
                {canExileHand && (
                    <Button
                        type="button"
                        variant="secondary"
                        className="self-center"
                        disabled={!isPresent || isBusy}
                        onClick={() => void declare("exile-hand")}
                    >
                        Exile hand and draw that many
                    </Button>
                )}
            </FocusedChoice>
        );
    }
    return (
        <FocusedChoice
            {...scene}
            title="Mulligan"
            subtitle={subtitle}
            confirm={{ label: "Waiting", disabled: true, onClick: () => {} }}
        >
            {hand}
            <p className="text-center type-body text-text-muted">
                Waiting for{" "}
                <span className="text-display text-text">
                    {waitingFor?.name ?? "opponent"}
                </span>
            </p>
        </FocusedChoice>
    );
}
