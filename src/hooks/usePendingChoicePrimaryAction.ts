import { useCallback, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import {
    mayPayCanAfford,
    mayPaySacrificeCount,
    mayPaySacrificePower,
    mayPaySacrificePickSatisfied,
    mayPayDiscardPickSatisfied,
    mayPayGraveyardPickSatisfied,
    mayPayBeholdAffordable,
    mayPayBeholdPickSatisfied,
    normalizeMayPayCost,
} from "~/lib/card-utils";
import { mayPayUnitIsEligible } from "@convex/gre/state";
import { isZonePickConfirmEnabled } from "~/lib/pending-choice-confirm";
import { pendingChoiceRoutesToBattlefield } from "~/lib/pending-choice-labels";
import { isOrderingChoice } from "~/lib/focused-choice";
import { optionalPromptStatus } from "~/lib/yields";
import { useGameContext } from "./useGameContext";
import { useSeatYields } from "./useYieldPreferences";
import { usePendingChoiceBuffer } from "./usePendingChoiceBuffer";

export type PendingChoicePrimaryAction = {
    /** Whether the affirmative button is currently legal to fire (mana
     *  covered — by the pool or by Auto-Tap — for `may-pay`; buffer within [min, max] for zone picks). */
    canConfirm: boolean;
    /** Commit the primary choice (Pay/Yes for `may-pay`, Done/Skip for zone
     *  picks). No-op while a submission is in flight. */
    confirm: () => void;
    /** True between dispatch and resolution of the primary submission. */
    isPending: boolean;
};

/** Resolves the PRIMARY confirm action of the active pending choice when the
 *  viewer is its chooser — the affirmative button that
 *  {@link PendingChoicePrompt} renders (Pay/Yes for `may-pay`, Done/Skip for
 *  zone picks). Shared by that button and the Space hotkey so both commit
 *  through one code path. Returns `null` when there is no active choice or the
 *  viewer is not the chooser (the Space hotkey then falls through to its
 *  default Pass behaviour). */
export function usePendingChoicePrimaryAction(): PendingChoicePrimaryAction | null {
    const { gameId, playerId, pendingChoices, allPlayers, stackItems } =
        useGameContext();
    const seat = useSeatYields();
    const bufferCtx = usePendingChoiceBuffer();
    const submitMayPay = useMutation(api.game.submitMayPay);
    const submitLandEntryChoice = useMutation(api.game.submitLandEntryChoice);
    const submitDrawReplacementPay = useMutation(
        api.game.submitDrawReplacementPay
    );
    const submitMiracleReveal = useMutation(api.game.submitMiracleReveal);
    const submitReplacementOrder = useMutation(api.game.submitReplacementOrder);
    const [isBusy, setIsBusy] = useState(false);

    const choice = pendingChoices?.[0];
    const isChooser = !!choice && choice.playerId === playerId;
    // CR 118.3 / 614.12 / 614 (#735) — the yes-no "pay a cost or not" families
    // share the affordability + affirmative rendering; only the submit mutation
    // differs (`may-pay` → submitMayPay, `land-entry-tapped` →
    // submitLandEntryChoice, `draw-replacement` → submitDrawReplacementPay).
    const isYesNoPay =
        choice?.kind === "may-pay" ||
        choice?.kind === "land-entry-tapped" ||
        choice?.kind === "draw-replacement";

    // CR 701.4a — a behold leg's hand pick also rides `zone: "hand"`; its
    // buffer is the cards to REVEAL (`beholdIds`), never cards to discard.
    const beholdPick =
        !!choice?.cost &&
        choice.zone === "hand" &&
        !!normalizeMayPayCost(choice.cost).behold;

    const confirm = useCallback(async () => {
        if (!choice || isBusy) return;
        if (choice.kind === "may-pay") {
            setIsBusy(true);
            try {
                // CR 701.21a — a sacrifice leg with a real victim choice sets
                // `zone: "battlefield"`; the chosen victims are the picks the
                // player accumulated in the shared choice buffer. A plain
                // yes/no (or auto-resolving) may-pay carries no zone → no ids.
                const sacrificeIds = pendingChoiceRoutesToBattlefield(choice)
                    ? bufferCtx.buffer
                    : undefined;
                // CR 701.9 / 118.3 (issue #899) — a discard leg with a real
                // card choice sets `zone: "hand"`; the chosen cards are the
                // picks the player accumulated in the same shared buffer.
                const discardIds =
                    choice.zone === "hand" && !beholdPick
                        ? bufferCtx.buffer
                        : undefined;
                const beholdIds = beholdPick ? bufferCtx.buffer : undefined;
                // CR 118.3 / 118.12a — a graveyard leg always sets
                // `zone: "graveyard"`; the cards to return are the buffer.
                const graveyardIds =
                    choice.zone === "graveyard" ? bufferCtx.buffer : undefined;
                await submitMayPay({
                    gameId,
                    playerId,
                    accept: true,
                    ...(sacrificeIds ? { sacrificeIds } : {}),
                    ...(discardIds ? { discardIds } : {}),
                    ...(graveyardIds ? { graveyardIds } : {}),
                    ...(beholdIds ? { beholdIds } : {}),
                });
            } finally {
                setIsBusy(false);
            }
        } else if (choice.kind === "land-entry-tapped") {
            setIsBusy(true);
            try {
                await submitLandEntryChoice({
                    gameId,
                    playerId,
                    accept: true,
                    ...(beholdPick ? { beholdIds: bufferCtx.buffer } : {}),
                });
            } finally {
                setIsBusy(false);
            }
        } else if (choice.kind === "draw-replacement") {
            setIsBusy(true);
            try {
                await submitDrawReplacementPay({
                    gameId,
                    playerId,
                    accept: true,
                });
            } finally {
                setIsBusy(false);
            }
        } else if (choice.kind === "replacement-order") {
            // CR 616.1 (ADR 0190) — the affirmative answer is the first
            // offered effect: the engine's default order.
            const first = choice.options?.[0];
            if (!first) return;
            setIsBusy(true);
            try {
                await submitReplacementOrder({
                    gameId,
                    playerId,
                    optionId: first.id,
                });
            } finally {
                setIsBusy(false);
            }
        } else if (choice.kind === "miracle-reveal") {
            // CR 702.94a — the affirmative answer is Reveal.
            setIsBusy(true);
            try {
                await submitMiracleReveal({ gameId, playerId, reveal: true });
            } finally {
                setIsBusy(false);
            }
        } else {
            // Zone picks route through the buffer, which owns its own
            // in-flight + error state (see usePendingChoiceBuffer).
            await bufferCtx.submit();
        }
    }, [
        choice,
        beholdPick,
        isBusy,
        submitMayPay,
        submitLandEntryChoice,
        submitDrawReplacementPay,
        submitMiracleReveal,
        submitReplacementOrder,
        gameId,
        playerId,
        bufferCtx,
    ]);

    if (!choice || !isChooser) return null;

    // An ordering choice is answered by its own container: the buffer holds
    // none of it, so Space would submit an EMPTY answer (scry everything
    // away). Not `null` — that would hand Space back to Pass (issue #11648).
    // A pile pick keeps the buffer, so Space confirms it as before.
    if (isOrderingChoice(choice))
        return { canConfirm: false, confirm: NO_CONFIRM, isPending: false };

    // Issue #9863 — an **Auto-answer** applies (being auto-submitted, or just
    // recorded by a toggle that is submitting it): the choice is already
    // answered, so Space must not send a second `submitMayPay` — which names
    // no choice and would answer the seat's NEXT prompt.
    if (
        optionalPromptStatus(
            choice,
            playerId,
            stackItems ?? [],
            seat.optionalAnswers
        ).applicable !== null
    )
        return { canConfirm: false, confirm: NO_CONFIRM, isPending: true };

    let canConfirm: boolean;
    if (isYesNoPay) {
        // CR 118.3 / 702.24 — Pay/Yes is legal only once every leg of the cost
        // union (mana / life / sacrifice) can be paid.
        const chooser = allPlayers.find((p) => p.id === choice.playerId);
        // ADR 0042 / CR 106.6 — a cumulative-upkeep may-pay
        // (`manaRestriction` set) may also be paid with restricted mana
        // carrying that restriction, and (issue #3354) ANY may-pay may be paid
        // with a bare-rider unit, which restricts nothing and only sits in
        // `restrictedMana` because the fungible pool has nowhere to record its
        // tag. Merged in through the SERVER's own predicate
        // (`mayPayUnitIsEligible`), so this button and `canPayMayPayCost`
        // cannot drift — the third mirror of that rule after the bot's
        // (`src/lib/ai/bot-view.ts`).
        const extraMana = chooser?.restrictedMana
            ?.filter((r) => mayPayUnitIsEligible(r, choice.manaRestriction))
            .reduce<Record<string, number>>((acc, r) => {
                acc[r.color] = (acc[r.color] ?? 0) + r.amount;
                return acc;
            }, {});
        // CR 701.21a / 118 — when the choice carries a battlefield sacrifice
        // pick (`zone: "battlefield"`), Pay stays disabled until the buffered
        // victims satisfy the leg: a fixed count, or (threshold mode, Phyrexian
        // Dreadnought) enough summed power to reach `minTotalPower`.
        const sacrificePickSatisfied =
            !pendingChoiceRoutesToBattlefield(choice) ||
            mayPaySacrificePickSatisfied(
                choice.cost,
                bufferCtx.buffer,
                chooser?.battlefield ?? []
            );
        // CR 701.9 / 118.9 (issue #899) — when the choice carries a hand
        // discard pick (`zone: "hand"`), Pay stays disabled until the buffered
        // cards satisfy the leg: the fixed count AND every requirement covered
        // from DISTINCT matching cards. The chooser's own hand is what the
        // per-requirement filters are read against (an opponent's projects to
        // `null`s, which the filter drops).
        const chooserHand = (chooser?.hand ?? []).filter(
            (c): c is NonNullable<typeof c> => c !== null
        );
        const discardPickSatisfied =
            choice.zone !== "hand" ||
            beholdPick ||
            mayPayDiscardPickSatisfied(
                choice.cost,
                bufferCtx.buffer,
                chooserHand
            );
        // CR 701.4a — a behold leg: performable (enough objects with the
        // quality across the chooser's permanents and hand) and, when it
        // asks which card to reveal, the buffer names exactly that many.
        const beholdCtx = chooser
            ? { selfControllerId: chooser.id }
            : undefined;
        const beholdSatisfied =
            mayPayBeholdAffordable(
                choice.cost,
                chooser?.battlefield ?? [],
                chooserHand,
                beholdCtx
            ) &&
            mayPayBeholdPickSatisfied(
                choice.cost,
                bufferCtx.buffer,
                chooser?.battlefield ?? [],
                chooserHand,
                beholdCtx
            );
        // CR 118.3 / 118.12a — a graveyard leg (`zone: "graveyard"`) keeps
        // Pay disabled until the buffer names exactly the cards to return.
        const graveyardPickSatisfied =
            choice.zone !== "graveyard" ||
            mayPayGraveyardPickSatisfied(
                choice.cost,
                bufferCtx.buffer,
                chooser?.graveyard ?? []
            );
        canConfirm =
            !isBusy &&
            sacrificePickSatisfied &&
            discardPickSatisfied &&
            graveyardPickSatisfied &&
            beholdSatisfied &&
            (!choice.cost ||
                (chooser
                    ? mayPayCanAfford(
                          choice.cost,
                          chooser.manaPool,
                          chooser.life,
                          mayPaySacrificeCount(
                              choice.cost,
                              chooser.battlefield,
                              // CR 701.21 — resolves `controllerRelation`
                              // ("sacrifice two Swamps YOU control") against
                              // the CHOOSER, mirroring the server's own
                              // `sacrificeCandidates` (`convex/gre/state.ts`).
                              // Missing this fails the filter CLOSED and
                              // undercounts a legal sacrifice to 0 (issue
                              // #1938 fixup 2 regression).
                              { selfControllerId: chooser.id }
                          ),
                          extraMana,
                          mayPaySacrificePower(
                              choice.cost,
                              chooser.battlefield,
                              { selfControllerId: chooser.id }
                          ),
                          chooserHand,
                          // CR 122.1 (issue #1194) — energy leg affordability;
                          // energy survives the wire projection unchanged
                          // (`PlayerState.energyCounters`).
                          chooser.energyCounters,
                          chooser.graveyard,
                          choice.manaAutoTappable
                      )
                    : false));
    } else if (choice.kind === "miracle-reveal") {
        // CR 702.94a — revealing costs nothing: always answerable.
        canConfirm = !isBusy;
    } else if (choice.kind === "replacement-order") {
        // CR 616.1 — every offered effect is a legal first pick.
        canConfirm = !isBusy && (choice.options?.length ?? 0) > 0;
    } else {
        // Zone picks (incl. Sylvan Library's 0–N topdeck range): Done enables
        // at the minimum allowed selection — 0 when min === 0 (CR 608.2).
        // issue #1945 — a CATEGORIZED pick (`choice.categories`) additionally
        // requires the buffered set to admit a legal per-category assignment,
        // not merely the right COUNT. `choice.categoryRule` (carried verbatim
        // through the wire projection) picks the SAME rule the server
        // validates the submission with — see `isZonePickConfirmEnabled`.
        canConfirm =
            !bufferCtx.isPending &&
            isZonePickConfirmEnabled(
                choice.count,
                bufferCtx.buffer.length,
                choice.categories
                    ? {
                          categories: choice.categories,
                          pickedIds: bufferCtx.buffer,
                          rule: choice.categoryRule ?? "injective",
                      }
                    : undefined
            );
    }

    return { canConfirm, confirm, isPending: isBusy || bufferCtx.isPending };
}

const NO_CONFIRM = () => {};
