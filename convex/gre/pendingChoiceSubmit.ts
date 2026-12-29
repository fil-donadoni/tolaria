// Atomic, client-buffered submission of a mid-resolution PendingChoice
// (CR 608.2, 101.4). Replaces the per-click `selectResolutionChoice` server
// accumulation for kinds that have been migrated. See ADR 0007.

import {
    getPendingChoiceMax,
    getPendingChoiceMin,
    assertMayPayBeholdPick,
    canPayMayPayCost,
    payMayPayCost,
    getMayPaySacrificeCandidateIds,
    mayPaySacrificeChoiceRequired,
    mayPaySacrificeThreshold,
    mayPaySacrificeSetPower,
    getMayPayDiscardCandidateIds,
    mayPayGraveyardChoiceRequired,
    mayPayGraveyardSelectionLegal,
    mayPayDiscardChoiceRequired,
    mayPayHandLegCount,
    mayPayHandSelectionLegal,
    normalizeMayPayCost,
    numberChoiceRange,
    findStagedEntry,
    processPendingActionTriggers,
    type GameState,
    type PendingChoice,
    suspendedManaTriggerTapper,
} from "./state";
import { recordAssistAnswer } from "./assist";
import { revealForMiracle } from "./miracle";
import {
    definitionMatchesFilter,
    handCardMatchesFilter,
} from "./alternativeCost";
import { writeSecretNumber, writeTaggedNumber } from "./numberBinding";
import { hasName as isChooseableName } from "../cards/cardNames";
import { meldBackFaceStandIn } from "../cards/modalDfc";
import type { CardDefinition, EffectCardFilter } from "../cards/types";
import { finalizeAsEnters, resumeAwaitingAsEnters } from "./asEnters";
import { checkStateBasedActions, resumeStateBasedActions } from "./sba";
import {
    lookupCardNameInIndex,
    tryGetCardByName,
    tryGetDefinition,
} from "../cards";
import { finalizeLandEntry } from "./playLand";
import {
    commitChoiceAnswer,
    dequeueHead,
    handPriorityOn,
    resumeAfterChoice,
    type ResumeOptions,
} from "./pendingChoiceResume";
import { pendingChoiceHandlerFor } from "./pendingChoiceHandlers";
import { commitReplacementOrderPick } from "./replacementOrder";
import {
    resumeSuspendedCostPayment,
    runChoiceAnswerCostUnit,
} from "./costPaymentUnit";
import type { CostPaymentCommits } from "./costPaymentUnit";
import {
    tryAutoCommitPendingActivation,
    tryAutoCommitPendingCast,
} from "./activation";
import {
    resumeAttackSacrificeTax,
    tryCommitAttackManaTax,
} from "./attackDeclaration";

/** The commits a suspended cost payment re-runs (`resume: "cost"`). */
const COST_PAYMENT_COMMITS: CostPaymentCommits = {
    activation: (state, playerId, order) => {
        tryAutoCommitPendingActivation(state, playerId, order);
        // CR 508.1j / 605.3a (ADR 0190) — a mana ability tapped toward the
        // attack mana tax parked on this activation: the mana it added may
        // now cover the tax, which resumes the declaration. No-op while the
        // tax is short or no tax is parked.
        tryCommitAttackManaTax(state);
    },
    cast: (state, playerId, order) => {
        tryAutoCommitPendingCast(state, playerId, order);
    },
    attackTax: (state) => {
        resumeAttackSacrificeTax(state);
    },
    choiceAnswer: (state, playerId, answer) => {
        switch (answer.kind) {
            case "may-pay":
                applyMayPaySubmit(state, {
                    playerId,
                    accept: answer.accept,
                    ...idsField("sacrificeIds", answer.sacrificeIds),
                    ...idsField("discardIds", answer.discardIds),
                    ...idsField("graveyardIds", answer.graveyardIds),
                    ...idsField("beholdIds", answer.beholdIds),
                });
                return;
            case "land-entry":
                applyLandEntrySubmit(state, {
                    playerId,
                    accept: answer.accept,
                    ...idsField("beholdIds", answer.beholdIds),
                });
                return;
            case "draw-replacement-pay":
                // The `submitDrawReplacementPay` mutation's own tail.
                finalizeDrawReplacementPay(state, answer.accept);
                checkStateBasedActions(state);
                return;
        }
    },
};

/** An optional id list as a spreadable field: absent when undefined, so the
 *  answer a suspension keeps is a plain persisted value, and a copy, so it
 *  never aliases the submitted args. */
function idsField<K extends string>(
    key: K,
    ids: readonly string[] | undefined
): { [P in K]?: string[] } {
    return (ids === undefined ? {} : { [key]: [...ids] }) as {
        [P in K]?: string[];
    };
}
import {
    resumeCleanupDiscard,
    resumeCombatDamageStep,
    finalizeDrawReplacementPay,
    resumeDrawStepDraw,
} from "./phases";

/** The epilogue the dedicated-mutation kinds return into: a resumed
 *  resolution may raise a copy-retarget, and SBAs are swept after it. */
const RESUME_WITH_RETARGET: ResumeOptions = {
    pendingTargetHandoff: true,
    stateBasedActions: true,
};

export type SubmitChoiceArgs = {
    playerId: string;
    stackItemId: string;
    step: number;
    choiceId: string;
    /** The primary ordered selection. For `order-top` this is the KEPT cards in
     *  final top-to-bottom order (topmost first); for every other kind it is the
     *  single picked set. */
    cardInstanceIds: string[];
    /** For `kind: "order-top"` only — the un-kept looked-at cards, ordered, sent
     *  to the choice's `destination` (bottom of library / graveyard). Together
     *  with `cardInstanceIds` these MUST partition the looked-at `candidateIds`.
     *  Omitted (or empty) for `destination: "none"` and every other kind. */
    secondZoneIds?: string[];
    /** For `kind: "graveyard-order"` only (CR 404.3, issue #9554) — "Order
     *  randomly": the server draws the arrangement from the game's seeded PRNG
     *  and ignores `cardInstanceIds`. */
    orderRandomly?: boolean;
};

export type SubmitMayPayArgs = {
    playerId: string;
    accept: boolean;
    /** CR 701.21a — the payer's chosen sacrifice victim id(s) for a may-pay
     *  whose sacrifice leg admits a real choice (more matching permanents than
     *  the leg sacrifices). Required (exactly `count` ids) in that case; ignored
     *  when the pick auto-resolves (single candidate / `count` covers all) or the
     *  accepted cost has no sacrifice leg. */
    sacrificeIds?: string[];
    /** CR 701.9 / 118.3 (issue #899) — the payer's chosen hand card id(s) for a
     *  may-pay whose discard leg admits a real choice (more hand cards than
     *  the leg discards). Required (exactly `count` ids) in that case; ignored
     *  when the pick auto-resolves (hand size ≤ `count`) or the accepted cost
     *  has no discard leg. Mirrors `sacrificeIds`. */
    discardIds?: string[];
    /** CR 118.3 / 118.12a — the payer's chosen graveyard card id(s) for a
     *  may-pay whose GRAVEYARD leg is being paid. Required (exactly `count`
     *  legal ids) whenever the accepted cost has that leg — it never
     *  auto-picks; ignored otherwise. */
    graveyardIds?: string[];
    /** CR 701.4a — the hand card id(s) the payer reveals for a may-pay whose
     *  BEHOLD leg asks a pick (`mayPayBeholdPickCandidateIds` non-empty).
     *  Required (exactly the owed count) in that case; ignored otherwise —
     *  the dominant pick applies. */
    beholdIds?: string[];
};

/** Validates and applies a yes/no `may-pay` submission (CR 117.3a / 118.4)
 *  against the current head pending choice. Mutates `state` in place. On accept
 *  with a cost, the cost is paid from the player's mana pool: the sources that
 *  make it are tapped BEFORE this runs (by hand, by the Bot's tap plan, or by
 *  the `submitMayPay` mutation's Auto-Tap leg); throws if the pool can't cover
 *  it.
 *  Throws on identity mismatch or a non-`may-pay` head. Extracted from the
 *  `submitMayPay` mutation so the mutation and the bot's resolution path
 *  (ADR 0016) drive the SAME primitive. */
export function applyMayPaySubmit(
    state: GameState,
    args: SubmitMayPayArgs
): void {
    // CR 118.12 / 616.1 (ADR 0190) — an accepted answer pays the cost, so the
    // answer, its payment and the resolution it resumes are one unit: a
    // sacrifice, discard or life payment whose replacements owe the payer a
    // choice suspends the answer before anything is paid.
    if (!args.accept) {
        submitMayPayNow(state, args);
        return;
    }
    runChoiceAnswerCostUnit(
        state,
        args.playerId,
        {
            kind: "may-pay",
            accept: true,
            ...idsField("sacrificeIds", args.sacrificeIds),
            ...idsField("discardIds", args.discardIds),
            ...idsField("graveyardIds", args.graveyardIds),
            ...idsField("beholdIds", args.beholdIds),
        },
        (s) => submitMayPayNow(s, args)
    );
}

/** The may-pay answer itself: {@link applyMayPaySubmit} runs an accepted one
 *  as a cost-payment unit. */
function submitMayPayNow(state: GameState, args: SubmitMayPayArgs): void {
    const queue = state.pendingChoices ?? [];
    if (queue.length === 0) throw new Error("No pending choice");
    const head = queue[0];
    if (head.kind !== "may-pay") {
        throw new Error("Pending choice is not a may-pay");
    }
    if (head.playerId !== args.playerId) {
        throw new Error("Not your pending choice");
    }

    if (args.accept && head.cost) {
        // CR 117.3a / 118.4 / 702.24 — pay the whole cost union (mana, life,
        // sacrifice) all-or-nothing. `canPayMayPayCost` gates affordability for
        // every leg; the mana leg still requires the pool to already be tapped.
        if (
            !canPayMayPayCost(
                state,
                args.playerId,
                head.cost,
                head.manaRestriction
            )
        ) {
            throw new Error("Cannot pay the cost");
        }
        // CR 701.21a / 400.7 — validate the payer's permanent pick when the
        // leg admits a real choice. The candidate set is recomputed live (the board may have
        // shifted since the choice was enqueued). Two shapes:
        //   - fixed cardinal (`count: number`): the pick must name exactly
        //     `count` distinct, currently-legal candidates.
        //   - threshold (`count: { minTotalPower }`, CR 118, Phyrexian
        //     Dreadnought): the pick may be any number of distinct, currently
        //     legal candidates whose summed EFFECTIVE power ≥ the threshold.
        //     Over-payment is allowed; no upper bound, no minimality.
        // When no choice is required the ids are ignored and the pay auto-selects.
        let sacrificeIds = args.sacrificeIds;
        if (mayPaySacrificeChoiceRequired(state, args.playerId, head.cost)) {
            const norm = normalizeMayPayCost(head.cost);
            const ids = args.sacrificeIds ?? [];
            if (new Set(ids).size !== ids.length) {
                throw new Error("Duplicate sacrifice choice");
            }
            const legal = new Set(
                getMayPaySacrificeCandidateIds(state, args.playerId, head.cost)
            );
            for (let i = 0; i < ids.length; i++) {
                const id = ids[i];
                if (!legal.has(id)) {
                    throw new Error("Illegal sacrifice choice");
                }
            }
            const threshold = mayPaySacrificeThreshold(head.cost);
            if (threshold !== undefined) {
                if (ids.length === 0) {
                    throw new Error("Must choose permanents to sacrifice");
                }
                const total = mayPaySacrificeSetPower(
                    state,
                    args.playerId,
                    ids
                );
                if (total < threshold) {
                    throw new Error(
                        `Chosen permanents' total power (${total}) is below the required ${threshold}`
                    );
                }
            } else {
                const need = norm.permanent!.count as number;
                if (ids.length !== need) {
                    throw new Error(
                        norm.permanent!.action === "return"
                            ? `Must choose ${need} permanent(s) to return`
                            : `Must choose ${need} permanent(s) to sacrifice`
                    );
                }
            }
        } else {
            sacrificeIds = undefined;
        }
        // CR 701.9 / 118.3 (issue #899) — validate the payer's discard pick
        // when the leg admits a real choice. Mirrors the sacrifice validation
        // above: fixed cardinal only (no threshold shape for discard), the
        // candidate set (the payer's current hand) is recomputed live. When no
        // choice is required the ids are ignored and the pay auto-selects.
        let discardIds = args.discardIds;
        if (mayPayDiscardChoiceRequired(state, args.playerId, head.cost)) {
            const ids = args.discardIds ?? [];
            if (new Set(ids).size !== ids.length) {
                throw new Error("Duplicate discard choice");
            }
            const legal = new Set(
                getMayPayDiscardCandidateIds(state, args.playerId, head.cost)
            );
            for (let i = 0; i < ids.length; i++) {
                const id = ids[i];
                if (!legal.has(id)) {
                    throw new Error("Illegal discard choice");
                }
            }
            const need = mayPayHandLegCount(head.cost);
            if (ids.length !== need) {
                throw new Error(`Must choose ${need} card(s) to discard`);
            }
            // CR 118.9 — the candidate check above is per-CARD (does SOME
            // requirement admit it); this is per-LEG: the picked cards together
            // must cover EVERY requirement from distinct cards. Without it a
            // filtered / multi-requirement leg accepts a count-correct pick the
            // pay path would then quietly reassign.
            if (
                !mayPayHandSelectionLegal(state, args.playerId, head.cost, ids)
            ) {
                throw new Error("Illegal discard choice");
            }
        } else {
            discardIds = undefined;
        }
        // CR 118.3 / 118.12a — the graveyard leg is ALWAYS the payer's pick
        // (`canPayMayPayCost` above already proved a candidate exists, so the
        // choice is required): exactly `count` distinct, currently-legal
        // graveyard cards, recomputed live.
        let graveyardIds = args.graveyardIds;
        if (mayPayGraveyardChoiceRequired(state, args.playerId, head.cost)) {
            if (
                !mayPayGraveyardSelectionLegal(
                    state,
                    args.playerId,
                    head.cost,
                    graveyardIds ?? []
                )
            ) {
                throw new Error("Illegal graveyard choice");
            }
        } else {
            graveyardIds = undefined;
        }
        // CR 701.4a — the behold leg's hand pick, when one is owed.
        assertMayPayBeholdPick(state, args.playerId, head.cost, args.beholdIds);
        payMayPayCost(
            state,
            args.playerId,
            head.cost,
            head.manaRestriction,
            sacrificeIds,
            discardIds,
            graveyardIds,
            args.beholdIds
        );
    }

    const answer = [args.accept ? "yes" : "no"];

    // Commit into the stack item's collectedChoices so the resolve step
    // re-invocation reads the answer back via requestMayPay.
    commitChoiceAnswer(state, head, answer);
    dequeueHead(state, queue);
    resumeAfterChoice(state, RESUME_WITH_RETARGET);
}

export type SubmitMiracleRevealArgs = {
    playerId: string;
    reveal: boolean;
};

/** Validates and applies a `miracle-reveal` answer (CR 702.94a) against the
 *  head pending choice. Two shapes, one answer:
 *  - stack-coupled (raised by the DSL `draw` Op mid-resolution): the answer
 *    is committed into the resolving item's `collectedChoices` and the
 *    resolution resumes — the Op reveals the card and draws the next one;
 *  - STACKLESS (`stackItemId: ""` — the turn-based draw or a synchronous
 *    draw): the reveal is applied here, then the triggers the draw and the
 *    reveal produced are flushed as ONE batch (CR 603.3b) and priority is
 *    handed on.
 *  Throws on identity mismatch or a non-`miracle-reveal` head. Extracted from
 *  the `submitMiracleReveal` mutation so the mutation and the bot's search
 *  drive the SAME primitive. */
export function applyMiracleRevealSubmit(
    state: GameState,
    args: SubmitMiracleRevealArgs
): void {
    const queue = state.pendingChoices ?? [];
    if (queue.length === 0) throw new Error("No pending choice");
    const head = queue[0];
    if (head.kind !== "miracle-reveal") {
        throw new Error("Pending choice is not a miracle-reveal");
    }
    if (head.playerId !== args.playerId) {
        throw new Error("Not your pending choice");
    }
    if (!head.cardInstanceId) throw new Error("Malformed miracle-reveal");

    if (head.stackItemId !== "") {
        commitChoiceAnswer(state, head, [args.reveal ? "yes" : "no"]);
        dequeueHead(state, queue);
        resumeAfterChoice(state, RESUME_WITH_RETARGET);
        return;
    }

    dequeueHead(state, queue);
    // The drawing player chooses about their own hand.
    if (args.reveal)
        revealForMiracle(state, head.playerId, head.cardInstanceId);
    processPendingActionTriggers(state);
    handPriorityOn(state, false);
    checkStateBasedActions(state);
}

export type SubmitReplacementOrderArgs = {
    playerId: string;
    /** The id of the offered effect to apply first. */
    optionId: string;
};

/** Validates and applies a `replacement-order` answer (CR 616.1, ADR 0190):
 *  the affected player's pick of which replacement or prevention effect
 *  applies first to the damage or draw event the head choice names. The pick is
 *  committed into the ledger under the event's key and round; the head is
 *  dropped; while another choice of the unit is queued (APNAP, CR 101.4) the
 *  unit stays suspended on it, else the unit resumes — the top stack item's
 *  resolution, the combat damage step or the draw step's draw — re-running from where it stood and
 *  reading every pick back, or suspending again on a CR 616.1f round the pick
 *  opened. Shared by the `submitReplacementOrder` mutation and the Bot's
 *  search applier, so both drive the same primitive. */
export function applyReplacementOrderSubmit(
    state: GameState,
    args: SubmitReplacementOrderArgs
): void {
    const queue = state.pendingChoices ?? [];
    const head = queue[0];
    if (
        head === undefined ||
        head.kind !== "replacement-order" ||
        head.replacementOrder === undefined
    )
        throw new Error("No replacement-order choice to answer");
    if (head.playerId !== args.playerId)
        throw new Error("Not your pending choice");
    if (!(head.options ?? []).some((o) => o.id === args.optionId))
        throw new Error("That effect is not one of the offered options");
    const { eventKey, round, resume } = head.replacementOrder;
    commitReplacementOrderPick(state, eventKey, round, args.optionId);
    dequeueHead(state, queue);
    if ((state.pendingChoices?.length ?? 0) > 0) {
        state.priorityPlayerId = state.pendingChoices![0].playerId;
        return;
    }
    if (resume === "combat-damage") {
        resumeCombatDamageStep(state);
        return;
    }
    if (resume === "draw-step") {
        resumeDrawStepDraw(state);
        return;
    }
    // CR 704.3 / 514.1 (issue #11884) — a state-based-action check and the
    // cleanup step's hand-size discard are units of their own.
    if (resume === "sba") {
        resumeStateBasedActions(state);
        return;
    }
    if (resume === "cleanup-discard") {
        resumeCleanupDiscard(state);
        return;
    }
    if (resume === "as-enters") {
        resumeAwaitingAsEnters(state);
        return;
    }
    // CR 616.1 / 601.2h / 602.2b (ADR 0190) — a cost payment re-runs its
    // commit from the state it kept.
    if (resume === "cost") {
        resumeSuspendedCostPayment(state, COST_PAYMENT_COMMITS);
        return;
    }
    const heldPayment = suspendedManaTriggerTapper(state) !== null;
    resumeAfterChoice(state, RESUME_WITH_RETARGET);
    if (heldPayment) commitHeldPayment(state);
}

export type SubmitLandEntryArgs = {
    playerId: string;
    accept: boolean;
    /** CR 701.4a — the hand card id(s) revealed for a land whose entry
     *  clause is a BEHOLD ("As this land enters, you may behold a Jace"),
     *  when the choice asks a pick. Ignored otherwise. */
    beholdIds?: string[];
};

/** Validates and applies a `land-entry-tapped` submission (CR 614.12, ADR 0051)
 *  against the current head pending choice — the shock-land pay-choice. On
 *  accept the cost is paid (gated by `canPayMayPayCost`; throws if unaffordable)
 *  to skip the land's own tapped clause; either way `finalizeLandEntry`
 *  completes the suspended entry (moving the land from whichever zone the
 *  choice's `landSourceZone` names onto the battlefield, tapped iff declined
 *  OR forced by another source). Unlike `applyMayPaySubmit`
 *  there is NO stack item: a land is played, not cast, so resolution resumes to
 *  the active player's priority window rather than `resolveTopOfStack`. Throws
 *  on identity mismatch or a non-`land-entry-tapped` head. Extracted from the
 *  `submitLandEntryChoice` mutation so the mutation and the bot's resolution
 *  path (ADR 0016) drive the SAME primitive. */
export function applyLandEntrySubmit(
    state: GameState,
    args: SubmitLandEntryArgs
): void {
    // CR 614.12 / 616.1 (ADR 0190) — an accepted answer pays the cost (a
    // shock land's life), so the answer, its payment and the entry it
    // completes are one unit.
    if (!args.accept) {
        submitLandEntryNow(state, args);
        return;
    }
    runChoiceAnswerCostUnit(
        state,
        args.playerId,
        {
            kind: "land-entry",
            accept: true,
            ...idsField("beholdIds", args.beholdIds),
        },
        (s) => submitLandEntryNow(s, args)
    );
}

/** The land-entry answer itself: {@link applyLandEntrySubmit} runs an
 *  accepted one as a cost-payment unit. */
function submitLandEntryNow(state: GameState, args: SubmitLandEntryArgs): void {
    const queue = state.pendingChoices ?? [];
    if (queue.length === 0) throw new Error("No pending choice");
    const head = queue[0];
    if (head.kind !== "land-entry-tapped") {
        throw new Error("Pending choice is not a land-entry-tapped");
    }
    if (head.playerId !== args.playerId) {
        throw new Error("Not your pending choice");
    }
    if (!head.landInstanceId || !head.cost) {
        throw new Error("Malformed land-entry choice");
    }

    if (args.accept && !canPayMayPayCost(state, args.playerId, head.cost)) {
        throw new Error("Cannot pay the cost");
    }
    if (args.accept) {
        // CR 701.4a — the behold leg's hand pick, when one is owed.
        assertMayPayBeholdPick(state, args.playerId, head.cost, args.beholdIds);
    }

    dequeueHead(state, queue);

    finalizeLandEntry(
        state,
        args.playerId,
        head.landInstanceId,
        head.cost,
        args.accept,
        // issue #1980 — the choice's own source-zone discriminator, read off
        // `head` before the shift above; without it the finalizer cannot find
        // a land suspended in exile or a graveyard.
        head.landSourceZone,
        // CR 712.9 — the face the play chose, read off the same choice for
        // the same reason: the entry has to finish on the face the player
        // named, and a `land // land` pathway has two legal answers.
        head.landEntryFace,
        // CR 614.1c (issue #2672) — the land's as-enters answers, made before
        // this pay-choice; the settlement re-applies them past its reset.
        head.landEntryAnswers,
        args.beholdIds
    );

    // CR 614.12 — a played land is not a stack resolution; resume priority to
    // the active player (any ETB triggers `settleEnteredLand` pushed sit on the
    // stack for that window), then settle SBAs. If somehow another choice was
    // enqueued during finalize, hand priority to its chooser.
    handPriorityOn(state, false);
    checkStateBasedActions(state);
}

export type SubmitNameCardArgs = {
    playerId: string;
    cardName: string;
};

/** CR 201.4a — the printed name restrictions. `"no-basic-land"` is
 *  Desperate Research's "choose a card name other than a basic land card name"
 *  (issue #1085): a basic land CARD, not merely a land with a basic land TYPE
 *  — checked against the printed characteristics, mirroring every other
 *  registry-backed name restriction in this pipeline. `"no-land"` (issue
 *  #2713) is Cabal Therapy's stronger "a nonland card name": EVERY land is
 *  rejected, so it subsumes the basic-land case. `"land-only"` is the inverse,
 *  "choose a land card name": every NONland card is rejected.
 *
 *  The single authority both doors read: the `submitNameCard` mutation and the
 *  bot's `isLegalNamedCard`, so a bot answer is legal by construction rather
 *  than by luck (issue #2497 — a rejected name is a frozen game, not a retry). */
function violatesNameRestriction(
    head: PendingChoice,
    def: CardDefinition
): boolean {
    const isLand = def.types.includes("Land");
    if (head.nameRestriction === "land-only") return !isLand;
    if (!isLand) return false;
    if (head.nameRestriction === "no-land") return true;
    return (
        head.nameRestriction === "no-basic-land" &&
        (def.supertypes?.includes("Basic") ?? false)
    );
}

function nameRestrictionError(head: PendingChoice): string {
    switch (head.nameRestriction) {
        case "no-land":
            return "Choose a nonland card name";
        case "land-only":
            return "Choose a land card name";
        default:
            return "Choose a card name other than a basic land card name";
    }
}

/** CR 713.1b — the stand-in for the combined back face of the meld pair whose
 *  front card is `frontId`. */
function meldBackStandInOf(frontId: string): CardDefinition | null {
    const front = tryGetDefinition(frontId);
    return (front && meldBackFaceStandIn(front)) ?? null;
}

/** CR 614.1c — the filter an as-enters `{ kind: "name", filter }` head declares
 *  (Meddling Mage's "choose a nonland card name"), or `undefined` when the head
 *  is unfiltered or is an ordinary mid-resolution `name-card`.
 *
 *  Read off the STAGED entry's own owed head, so the card definition stays the
 *  single source and no copy of the filter has to ride the prompt (PR #2496).
 *  Typed on the structural slice it reads rather than the whole `GameState`, so
 *  the client-side Brain resolves the identical filter from its projected
 *  `PublicGameState` (ADR 0074, issue #2497). */
export function asEntersNameFilter(
    state: Pick<GameState, "stagedEntries">,
    head: PendingChoice
): EffectCardFilter | undefined {
    if (head.stackItemId !== "" || head.asEntersCardId === undefined) {
        return undefined;
    }
    const owed = findStagedEntry(state, head.asEntersCardId)?.owed[0];
    return owed?.kind === "name" ? owed.filter : undefined;
}

/** CR 709.4a / 712.16 — `true` when `name` is ONE name of `def`, never a
 *  combined spelling. `tryGetCardByName` resolves two lookup-only keys a player
 *  may not choose: a split card's `left // right` (to the parent, whose own
 *  name is that combination) and a modal double-faced card's `front // back`
 *  (to the front face, issue #4767) — "either face … but not both". The
 *  second key would pass `hasName(def, def.name)` alone, so the SUBMITTED
 *  string is compared too. */
function namesOneFace(def: CardDefinition, name: string): boolean {
    return (
        name.toLowerCase() === def.name.toLowerCase() &&
        isChooseableName(def, def.name)
    );
}

/** CR 201.3 / 614.1c — is `name` a LEGAL answer to this `name-card` head?
 *
 *  THE single authority on that question: {@link applyNameCardSubmit} rejects
 *  exactly what this returns `false` for, and the bot's default picker
 *  (`nameCardDefaultFor`, `src/lib/ai/bot-view.ts`) and the search's forced
 *  answer (`nameCardAnswer`, `gre/ai/choiceCandidates.ts`) only ever offer a name
 *  this returns `true` for. Sharing the predicate is what makes the bot's
 *  rung-2 submission legal BY CONSTRUCTION rather than by luck — and that
 *  matters more here than at any other window, because `ESCALATION_POLICY`
 *  gives the `choice` Expected Input kind no rung BELOW the minimal-legal
 *  submission (CR 608.2 provides no decline for a mid-resolution choice). A
 *  second, parallel copy of these rules would let picker and check drift, and
 *  a drift there is a frozen game, not a bad play (ADR 0047, #2283/#2497).
 *
 *  Bounded by what {@link handCardMatchesFilter} enforces: a field that
 *  shared matcher does not read is inert on BOTH sides — picker and check stay
 *  in agreement precisely because they fail open together. */
export function isLegalNamedCard(
    state: Pick<GameState, "stagedEntries">,
    head: PendingChoice,
    name: string
): boolean {
    return !("error" in resolveNameChoice(state, head, name.trim()));
}

/** CR 201.4a / 614.1c — the ONE resolution of a submitted name against
 *  a `name-card` head: the canonical name to commit, or the user-facing reason
 *  it is illegal. Both doors ({@link isLegalNamedCard}, {@link
 *  applyNameCardSubmit}) read it, so picker and check cannot drift.
 *
 *  Resolved through the Definition Index (`lookupCardNameInIndex`), which
 *  builds no definition and opens no packed block (issue #4166). The
 *  definition is read only when the answer genuinely depends on it: a twin
 *  name, a `nameRestriction` (land-ness / supertype) or an as-enters filter. */
function resolveNameChoice(
    state: Pick<GameState, "stagedEntries">,
    head: PendingChoice,
    name: string
): { canonical: string } | { error: string } {
    const indexed = lookupCardNameInIndex(name);
    if (indexed.kind === "unknown") {
        return { error: "Not a recognized card name" };
    }
    const filter = asEntersNameFilter(state, head);
    let def: CardDefinition | null = null;
    if (indexed.kind === "meld-back") {
        // CR 713.9 — choosable, though it names no card (CR 713.1b): the
        // restriction and filter read the combined face's own types.
        def = meldBackStandInOf(indexed.id);
        if (!def) return { error: "Not a recognized card name" };
        if (violatesNameRestriction(head, def)) {
            return { error: nameRestrictionError(head) };
        }
        if (filter !== undefined && !definitionMatchesFilter(def, filter)) {
            return { error: "Not a legal card name for this choice" };
        }
        return { canonical: indexed.name };
    }
    if (
        indexed.kind === "twin" ||
        head.nameRestriction !== undefined ||
        filter !== undefined
    ) {
        def = tryGetCardByName(name);
        if (!def) return { error: "Not a recognized card name" };
    }
    // CR 709.4a (ADR 0121) — "if an effect instructs a player to choose a card
    // name and the player wants to choose a split card's name, the player must
    // choose one of those names and NOT BOTH." `tryGetCardByName` resolves the
    // combined string to the parent definition — it is a lookup key, and deck
    // lists, cubes and banlists need it — but it is not a name anyone may
    // CHOOSE. Rejected here so the gate and the client's candidate list
    // (`getChooseableCardNames`) agree; a server that accepted a name the
    // button never offered is the asymmetry PR #3302 review finding 4 closed
    // for Adventure, in the other direction.
    const chooseable =
        def !== null
            ? namesOneFace(def, name)
            : indexed.kind === "printed" && indexed.chooseable;
    if (!chooseable) {
        return {
            error: "Choose one of the card's two names, not both (CR 709.4a / 712.16)",
        };
    }
    // CR 201.4a (issue #1085 / #2713) — "a card name with certain
    // characteristics". Routed through the shared predicate so the bot's
    // default picker cannot disagree with this check (#2497); the message
    // is derived from the head's own restriction, so Cabal Therapy does not
    // tell the player the basic-land rule it is not enforcing.
    if (def !== null && violatesNameRestriction(head, def)) {
        return { error: nameRestrictionError(head) };
    }
    // CR 614.1c — the as-enters `name` kind may DECLARE a filter narrowing the
    // legal name space (Meddling Mage's "choose a nonland card name"); a name
    // it rejects is refused before anything is committed. The shared matcher
    // reads 10 of `EffectCardFilter`'s fields and fails open on the rest, so
    // picker and check agree by failing open together.
    if (
        filter !== undefined &&
        def !== null &&
        !handCardMatchesFilter({ card: { id: def.id } }, filter)
    ) {
        return { error: "Not a legal card name for this choice" };
    }
    // The registry's canonical casing, so the resolve step's name comparison
    // is exact.
    return {
        canonical: def !== null ? def.name : (indexed as { name: string }).name,
    };
}

/** Validates and applies a `name-card` submission (CR 202.3 / 701.x "chooses a
 *  card name") against the current head pending choice. The submitted name must
 *  resolve (case-insensitively) to a card in the registry — naming a card that
 *  isn't implemented is rejected (a user-facing throw). On success the chosen
 *  name is committed into the stack item's `collectedChoices` so the resolve
 *  step reads it back via `requestNameCard`, then the head is dropped and
 *  resolution resumes. Mutates `state` in place. Throws on identity mismatch,
 *  a non-`name-card` head, or an unregistered name. Mirrors `applyMayPaySubmit`
 *  so the mutation and the bot's headless resolution path drive the SAME
 *  primitive. */
export function applyNameCardSubmit(
    state: GameState,
    args: SubmitNameCardArgs
): void {
    const queue = state.pendingChoices ?? [];
    if (queue.length === 0) throw new Error("No pending choice");
    const head = queue[0];
    if (head.kind !== "name-card") {
        throw new Error("Pending choice is not a name-card");
    }
    if (head.playerId !== args.playerId) {
        throw new Error("Not your pending choice");
    }

    const name = args.cardName.trim();
    if (name.length === 0) throw new Error("Name a card");
    // The named card must exist; the catalogue is the canonical card name
    // set. Every rule on the name lives in `resolveNameChoice`.
    const resolved = resolveNameChoice(state, head, name);
    if ("error" in resolved) throw new Error(resolved.error);
    const canonical = resolved.canonical;

    // Issue #8956 — a chosen name is announced to every seat.
    const announceSeq = (state.lastChoiceAnnouncement?.seq ?? 0) + 1;
    state.lastChoiceAnnouncement = {
        key: `${announceSeq}:${head.stackItemId}:${head.step}:${head.choiceId}`,
        seq: announceSeq,
        chooserId: head.playerId,
        kind: "named-card",
        cardName: canonical,
    };

    // CR 614.1c (ADR 0100 D3/D5) — the as-enters `name` kind REUSES this same
    // `name-card` shape, but its prompt is STACKLESS (`stackItemId: ""`): there
    // is no stack item to commit the answer into, and the finalize writes the
    // name onto the staged permanent itself (`applyAsEntersAnswer`). Routed
    // here, not only in `applyPendingChoiceSubmit`, because EVERY client and
    // bot path for a `name-card` head lands in this function — the
    // `submitNameCard` mutation, and `legalActions`' `submit-name-card` →
    // `brain.decideBotAction` → the same mutation. A branch that existed only
    // over there would leave both throwing `Stack item not found` on a choice
    // nobody can answer: the ADR 0047 / #2283 freeze shape.
    if (head.stackItemId === "" && head.asEntersCardId !== undefined) {
        finalizeAsEnters(state, [canonical]);
        return;
    }

    head.chosenName = canonical;
    commitChoiceAnswer(state, head, [canonical]);

    dequeueHead(state, queue);
    resumeAfterChoice(state, RESUME_WITH_RETARGET);
}

export type SubmitNumberChoiceArgs = {
    playerId: string;
    /** The nominated amount (CR 107.1b / 107.3f). Non-negative integer,
     *  re-validated here against the choice's LIVE range — never trusted. */
    amount: number;
};

/** Validates and applies a `number-pick` submission (CR 107.1b / 107.3f, issue
 *  #1701) against the current head pending choice. The amount must be a
 *  non-negative integer inside {@link numberChoiceRange} — for a `paysMana`
 *  nomination that ceiling is the payer's LIVE spendable pool, recomputed here
 *  rather than read off the entry, because the chooser may have activated mana
 *  abilities while the prompt was open (CR 605.3a).
 *
 *  When the choice pays, the amount is spent as a GENERIC mana leg through the
 *  same `canPayMayPayCost` / `payMayPayCost` path every other may-pay leg uses
 *  (same `ManaRestriction` handling, same "lands must already be tapped" rule)
 *  — one payment authority, not a second one for this family. Amount 0 pays
 *  nothing and IS the decline (CR 107.3f — paying {X} with X = 0 and declining
 *  are game-observably identical), so it is always legal and needs no separate
 *  flag.
 *
 *  On success the amount is committed into the stack item's `collectedChoices`
 *  as a TAGGED numeric binding so the resolve step reads it back via
 *  `requestNumberChoice` and a later Op reads it as an `EffectValue` `ref`.
 *  Mutates `state` in place. Throws on identity mismatch, a non-`number-pick`
 *  head, or an out-of-range / unpayable amount. Mirrors `applyMayPaySubmit` so
 *  the mutation and the bot's headless resolution path drive the SAME
 *  primitive.
 *
 *  Unlike an accepted may-pay answer it is not run as a cost-payment unit
 *  (`runChoiceAnswerCostUnit`): it pays only mana, and spending mana raises
 *  no event a replacement could modify, so it cannot owe a CR 616.1 choice. */
export function applyNumberChoiceSubmit(
    state: GameState,
    args: SubmitNumberChoiceArgs
): void {
    const queue = state.pendingChoices ?? [];
    if (queue.length === 0) throw new Error("No pending choice");
    const head = queue[0];
    if (head.kind !== "number-pick") {
        throw new Error("Pending choice is not a number pick");
    }
    if (head.playerId !== args.playerId) {
        throw new Error("Not your pending choice");
    }
    if (!Number.isInteger(args.amount) || args.amount < 0) {
        throw new Error("Choose a non-negative whole number");
    }
    const payer = state.players.find((p) => p.id === args.playerId);
    const range = numberChoiceRange(head, payer);
    // A below-floor answer is reported as a FLOOR violation (issue #1421): an
    // open-ended nomination's ceiling is the engine cap `MAX_CHOSEN_NUMBER`,
    // and naming it in a message about a minimum would send the author looking
    // at the wrong end of a range CR 107.1c does not really have.
    if (args.amount < range.min) {
        throw new Error(`Choose a number of at least ${range.min}`);
    }
    if (args.amount > range.max) {
        throw new Error(
            `Choose a number between ${range.min} and ${range.max}`
        );
    }
    // CR 702.132a — Assist's steps answer into the cast being announced: nothing
    // is on the stack to resume, and the amount is spent at the cast's commit.
    if (head.assistPayment) {
        const { stage } = head.assistPayment;
        dequeueHead(state, queue);
        recordAssistAnswer(state, stage, args.amount);
        return;
    }
    if (head.paysMana && args.amount > 0) {
        // CR 107.3f / 118.4 — the nomination is paid as GENERIC mana through
        // the shared may-pay payment path. The range check above already
        // bounds it by the spendable pool; this is the same all-or-nothing
        // gate every may-pay leg passes, so the two can never disagree about
        // what "affordable" means (substitutions, CR 106.6 restricted mana).
        const cost = { mana: { generic: args.amount } };
        if (
            !canPayMayPayCost(state, args.playerId, cost, head.manaRestriction)
        ) {
            throw new Error("Cannot pay the mana cost from your mana pool");
        }
        payMayPayCost(state, args.playerId, cost, head.manaRestriction);
    }

    commitChoiceAnswer(
        state,
        head,
        head.secretAnswer
            ? writeSecretNumber(args.amount, head.playerId)
            : writeTaggedNumber(args.amount)
    );

    dequeueHead(state, queue);
    resumeAfterChoice(state, RESUME_WITH_RETARGET);
}

export type RandomRevealAckArgs = {
    playerId: string;
    stackItemId: string;
    choiceId: string;
};

/** Resumes a suspended `random-reveal` flip (CR 705.2, ADR 0023). The outcome
 *  was already drawn ONCE and persisted into the stack item's
 *  `collectedChoices` by `requestFlipSequence`; this carries NO choice data — it
 *  only means "the animation finished, resume". Validates the queue head is a
 *  `random-reveal` for this player/stack item, removes it, and re-enters
 *  resolution; the replayed step reads the persisted faces back (no re-roll) and
 *  applies the consequence. The same generic mutation serves coins and future
 *  dice. Mutates `state` in place; throws on a mismatched/missing head. */
export function applyRandomRevealAck(
    state: GameState,
    args: RandomRevealAckArgs
): void {
    const queue = state.pendingChoices ?? [];
    if (queue.length === 0) throw new Error("No pending choice");
    const head = queue[0];
    if (head.kind !== "random-reveal") {
        throw new Error("Pending choice is not a random reveal");
    }
    if (head.stackItemId !== args.stackItemId) {
        throw new Error("Stack item mismatch");
    }
    if (head.choiceId !== args.choiceId) {
        throw new Error("Choice id mismatch");
    }
    // The realized faces already live in `collectedChoices` (written by
    // requestFlipSequence). The ack only drops the head and resumes — replay-safe
    // regardless of which client acks (the chooser auto-acks; the gate avoids
    // a double submit, but a duplicate is harmless because the choice is gone).
    dequeueHead(state, queue);
    resumeAfterChoice(state, RESUME_WITH_RETARGET);
}

/** Validates and applies a client-buffered submission against the current
 *  head pending choice. Mutates `state` in place. Throws on validation
 *  failure (identity mismatch, may-pay kind, duplicate ids, count outside
 *  `[min, max]`, ids not in the chooser's zone). Each thrown message is
 *  user-facing — the client surfaces it via a transient toast (ADR 0007).
 *  Handles all zone-pick kinds; the kinds with their own mutation (`may-pay`,
 *  `name-card`, `land-entry-tapped`, `number-pick`, `random-reveal`,
 *  `madness-cast`, `rebound-cast`, `draw-replacement`) are rejected here. */
export function applyPendingChoiceSubmit(
    state: GameState,
    args: SubmitChoiceArgs
): void {
    const queue = state.pendingChoices ?? [];
    if (queue.length === 0) throw new Error("No pending choice");
    const head = queue[0];

    if (
        head.stackItemId !== args.stackItemId ||
        head.step !== args.step ||
        head.choiceId !== args.choiceId ||
        head.playerId !== args.playerId
    ) {
        throw new Error("Stale pending choice — try again");
    }

    // --- As-enters choice (CR 614.1c / 614.12a, ADR 0100 D5) — the FIFTH
    // early-return finalize. Discriminated on the explicit `asEntersCardId`
    // rather than on `kind`: every as-enters prompt REUSES an existing
    // `PendingChoiceKind` shape (`option-pick`, `choose-permanents`,
    // `choose-aura-host`, `name-card`), so `kind` alone cannot tell one from an
    // ordinary mid-resolution choice, and an implicit "it's stackless, so it
    // must be as-enters" invariant would fail open the moment another stackless
    // family reuses the same shape. Placed ABOVE the generic validation because
    // the staged permanent is in NO zone: a zone-membership check has nothing to
    // check against, and `name-card` would be bounced to its own mutation. This
    // branch therefore does its own validation, then hands off to the shared
    // finalize, which reproduces (never reaches) the generic tail. ---
    if (head.asEntersCardId !== undefined && head.stackItemId === "") {
        // `name-card` has its own mutation (`submitNameCard`) — reject here
        // too. This branch sits ABOVE the generic `name-card` rejection below,
        // so without this line it is a SECOND door into the same write: an
        // as-enters `name` head has `count: 1`, no `candidateIds` and no
        // `options`, so the validation that follows admits ANY string and
        // `finalizeAsEnters` writes it straight to `chosenName` — bypassing
        // `applyNameCardSubmit`'s CR 201.2 registry lookup, its
        // `nameRestriction` check and the `filter` check. Same shape and
        // message as the rejection below so the two doors read as one rule.
        if (head.kind === "name-card") {
            throw new Error("Use submitNameCard for name-card choices");
        }
        const min = getPendingChoiceMin(head.count);
        const max = getPendingChoiceMax(head.count);
        if (
            new Set(args.cardInstanceIds).size !== args.cardInstanceIds.length
        ) {
            throw new Error("Duplicate ids in submission");
        }
        if (args.cardInstanceIds.length < min) {
            throw new Error(
                min === 1 ? "Select at least 1 card" : `Select at least ${min}`
            );
        }
        if (args.cardInstanceIds.length > max) {
            throw new Error(
                max === 1 ? "Select at most 1 card" : `Select at most ${max}`
            );
        }
        // `candidateIds` / `options` are the authoritative allow-lists — the
        // staged permanent's choice is offered against a set computed at prompt
        // time (legal Aura hosts, copiable permanents, payable life amounts),
        // and `name-card` is free text with no allow-list at all.
        // A kind whose candidates are permanent-OR-player (`choose-aura-host`,
        // CR 303.4) lists the players in `candidatePlayerIds`; an id is legal
        // when it is in either list.
        const idList = args.cardInstanceIds;
        for (let i = 0; i < idList.length; i++) {
            const id = idList[i];
            if (
                (head.candidateIds || head.candidatePlayerIds) &&
                !(head.candidateIds?.includes(id) ?? false) &&
                !(head.candidatePlayerIds?.includes(id) ?? false)
            ) {
                throw new Error("Card is not an eligible choice");
            }
            if (head.options && !head.options.some((o) => o.id === id)) {
                throw new Error("Not a legal choice");
            }
        }
        finalizeAsEnters(state, args.cardInstanceIds);
        return;
    }

    const heldPayment = suspendedManaTriggerTapper(state) !== null;
    pendingChoiceHandlerFor(head.kind).submit(state, head, queue, args);
    if (heldPayment) commitHeldPayment(state);
}

/** CR 601.2g / 602.2b — the choice of a triggered mana ability held back the
 *  payment it was fired by. Once no choice is left the mana is in the pool, so
 *  the payment commits; each commit is a no-op while its cost is short. */
function commitHeldPayment(state: GameState): void {
    if ((state.pendingChoices?.length ?? 0) > 0) return;
    if (state.pendingActivation)
        tryAutoCommitPendingActivation(state, state.pendingActivation.playerId);
    if (state.pendingCast)
        tryAutoCommitPendingCast(state, state.pendingCast.playerId);
    tryCommitAttackManaTax(state);
}
