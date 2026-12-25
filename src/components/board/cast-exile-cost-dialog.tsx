// surface-form: focused-choice
import { useMemo, useState } from "react";
import {
    collectEvidenceSatisfied,
    totalManaValue,
} from "@convex/gre/collectEvidence";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import type { CardInstance, Player } from "~/types/game";
import type { Color } from "@convex/cards/types";
import { getDefinition } from "@convex/cards";
import { isExileCostEligible } from "@convex/cards/exileCostEligibility";
import { displayCardId } from "~/lib/card-utils";
import { presentInOrder } from "@convex/gre/payWith";
import FocusedChoice from "~/components/ui/focused-choice";
import { useLocalFocusedChoice } from "~/hooks/useLocalFocusedChoice";
import CardImage from "~/components/cards/card-image";
import { PILE_GRID_TILE_W } from "~/lib/card-layout";
import { pickerRingClass } from "~/lib/picker-ring";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** Flashback "exile X <colour> cards from your graveyard" CAST-cost picker
 *  (CR 702.34a / 118.5 — Flash of Insight). Active when this player's
 *  `pendingCast` is waiting for them to pick the cards the flashback exile cost
 *  requires. The whole cost comes from the caster's OWN graveyard; the player
 *  selects EXACTLY `count` cards matching the `color` filter (CR 105.2), never
 *  the flashback card itself (`excludeInstanceId`, CR 601.2a), then submits via
 *  `selectCastExileCost`. Dismissing cancels the cast (parity with the payment
 *  banner's Cancel). Mirrors the activation-path `ExileCostDialog`. */
export default function CastExileCostDialog({
    choice,
    me,
    gameId,
    playerId,
}: {
    choice: {
        count: number;
        color?: Color;
        excludeInstanceId: string;
        zone?: "graveyard" | "hand" | "battlefield";
        /** CR 701.21a — the permanents a `"battlefield"` pick may sacrifice. */
        candidateIds?: string[];
        /** CR 702.138a (Nethergoyf escape) — variable exile cost: exile ANY
         *  number of other cards with ≥ this many distinct card types among
         *  them. When set, `count` is ignored. */
        minCardTypes?: number;
        /** CR 702.66 (Delve) — the `payWith` VARIABLE-OFFSET cost (CR 601.2g,
         *  ADR 0063): exile ANY number of cards in `min..max` from `zone`, each
         *  paying for `perCard` (default {1}) of the spell's generic cost. When set, `count` is
         *  ignored. `min` > 0 means the caster's mana can't cover the shortfall
         *  — that many exiles are forced, and are pre-seeded below. */
        offsetGeneric?: { min: number; max: number; perCard?: number };
        /** CR 701.59a (collect evidence) — exile ANY number of cards with
         *  total mana value ≥ this. When set, `count` is ignored. */
        minTotalManaValue?: number;
    };
    me: Player | undefined;
    gameId: Id<"games">;
    playerId: string;
}) {
    const selectExileCost = useMutation(api.game.selectCastExileCost);
    const cancelCast = useMutation(api.game.cancelCast);
    const [isPending, setIsPending] = useState(false);
    const { collapsed, collapse } = useLocalFocusedChoice("Exile cost");

    // CR 702.34a / 118.5 — the cost cards come from the caster's own graveyard
    // (default, Flash of Insight) or hand (`zone: "hand"`, the exile-a-card-
    // from-hand flashback cost).
    const zone = choice.zone ?? "graveyard";
    // CR 701.21a — a battlefield pick is SACRIFICED ("you may sacrifice any
    // number of nonland permanents"), from the candidates the server baked in.
    const isSacrifice = zone === "battlefield";
    const sourceCards = isSacrifice
        ? presentInOrder(me?.battlefield ?? [], choice.candidateIds)
        : zone === "hand"
          ? me?.hand
          : me?.graveyard;

    // Eligible payment cards: the caster's own zone, matching the colour
    // filter (CR 105.2) and excluding the flashback card itself (CR 601.2a)
    // via the shared `isExileCostEligible` — the server (`recordCastExileCostPick`,
    // through `graveyardCardMatchesColor`, which delegates its colour leg
    // straight to this function) and the bot's view builder
    // (`buildCastExileChoiceView`) both call the SAME function, so the three
    // can never drift apart (issue #1659).
    const eligible = useMemo(
        () =>
            (sourceCards ?? []).filter(
                (card): card is CardInstance =>
                    card !== null &&
                    isExileCostEligible(
                        card,
                        choice.excludeInstanceId,
                        choice.color
                    )
            ),
        [sourceCards, choice.color, choice.excludeInstanceId]
    );

    // Arena-style prompt policy (ADR 0063): a partly-forced delve
    // (`offsetGeneric.min > 0`) opens with the FORCED MINIMUM already selected,
    // so the caster only has to confirm (or swap which cards pay). Seeded once,
    // at mount, from the front of the graveyard — the picker's bounds are fixed
    // for the life of the parked cast, so there is nothing to re-sync.
    const [selected, setSelected] = useState<string[]>(() =>
        eligible
            .slice(0, Math.max(0, choice.offsetGeneric?.min ?? 0))
            .map((c) => c.id)
    );

    async function handleCancel() {
        if (isPending) return;
        setIsPending(true);
        try {
            await cancelCast({ gameId, playerId });
        } finally {
            setIsPending(false);
        }
    }

    // CR 702.138a — the variable escape cost (Nethergoyf) takes ANY number of
    // cards as long as their combined DISTINCT card types reach `minCardTypes`;
    // the fixed cost (Flashback, Uro/Phlage escape) takes EXACTLY `count`.
    const isVariable = choice.minCardTypes !== undefined;
    // CR 702.66 — Delve: a bounded free-count selection, distinct from the
    // Nethergoyf card-type threshold above.
    const offset = choice.offsetGeneric;
    const isDelve = offset !== undefined;
    const selectedTypeCount = useMemo(() => {
        if (!isVariable) return 0;
        const types = new Set<string>();
        for (const id of selected) {
            const card = eligible.find((c) => c.id === id);
            if (card) {
                for (const t of getDefinition(card.card.id).types) types.add(t);
            }
        }
        return types.size;
    }, [isVariable, selected, eligible]);
    // CR 701.59a — collect evidence N: any number of cards whose TOTAL mana
    // value reaches N, priced by the same helper the server validates with.
    const evidenceThreshold = choice.minTotalManaValue;
    const isEvidence = evidenceThreshold !== undefined;
    const selectedCards = useMemo(
        () => eligible.filter((c) => selected.includes(c.id)),
        [eligible, selected]
    );
    const selectedManaValue = totalManaValue(selectedCards);
    const requirementMet = isDelve
        ? selected.length >= offset.min && selected.length <= offset.max
        : isEvidence
          ? collectEvidenceSatisfied(selectedCards, evidenceThreshold)
          : isVariable
            ? selectedTypeCount >= (choice.minCardTypes ?? 0)
            : selected.length === choice.count;

    function toggle(cardId: string) {
        setSelected((prev) => {
            if (prev.includes(cardId))
                return prev.filter((id) => id !== cardId);
            // Delve caps at `max`; the fixed cost caps at `count`; the
            // Nethergoyf card-type cost has no cap.
            if (isDelve && prev.length >= offset.max) return prev;
            if (
                !isDelve &&
                !isVariable &&
                !isEvidence &&
                prev.length >= choice.count
            )
                return prev;
            return [...prev, cardId];
        });
    }

    async function handleConfirm() {
        if (isPending || !requirementMet) return;
        setIsPending(true);
        try {
            await selectExileCost({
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
            title={
                isDelve
                    ? isSacrifice
                        ? "Sacrifice permanents to reduce the cost"
                        : zone === "hand"
                          ? "Exile cards to reduce the cost"
                          : "Delve"
                    : isEvidence
                      ? "Collect evidence"
                      : isVariable
                        ? "Escape cost"
                        : "Flashback cost"
            }
            subtitle={
                isDelve
                    ? (isSacrifice
                          ? `Sacrifice up to ${offset.max} permanent(s) you control — each pays for {${offset.perCard ?? 1}}`
                          : `Exile up to ${offset.max} card(s) from your ${zone} — each pays for {${offset.perCard ?? 1}}`) +
                      (offset.min > 0
                          ? ` (at least ${offset.min} required)`
                          : "")
                    : isEvidence
                      ? `Exile any number of cards with total mana value ${evidenceThreshold} or greater (${selectedManaValue} selected)`
                      : isVariable
                        ? `Exile any number of cards with ${choice.minCardTypes}+ card types among them (${selectedTypeCount} selected)`
                        : `Exile ${choice.count} ${choice.color === "U" ? "blue " : ""}card(s) from your ${zone}`
            }
            counter={
                isDelve
                    ? `${selected.length} of ${offset.max}`
                    : isEvidence
                      ? `${selectedManaValue} of ${evidenceThreshold}`
                      : isVariable
                        ? `${selectedTypeCount} of ${choice.minCardTypes} types`
                        : `${selected.length} of ${choice.count}`
            }
            cancel={{
                label: "Cancel",
                disabled: isPending,
                onClick: () => void handleCancel(),
            }}
            confirm={{
                label: isSacrifice ? "Sacrifice" : "Exile",
                disabled: isPending || !requirementMet,
                onClick: () => void handleConfirm(),
            }}
        >
            <div className="flex flex-wrap justify-center gap-2 p-1">
                {eligible.map((card) => {
                    const isSel = selected.includes(card.id);
                    return (
                        <ControlTooltip
                            key={card.id}
                            label={getDefinition(displayCardId(card)).name}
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
