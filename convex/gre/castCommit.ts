// The **Cast Commit** kernel (GLOSSARY.md § Flow) — the server's ONE cast commit
// sequence (issue #4445, PRD #4437): pay the mana leg and capture what it
// produced, pay the other cost legs, remove the card from the zone it is cast
// from, build the stack item with its cost record and its Cast Provenance, put
// it on the stack and announce the cast.
//
// Why one module rather than a sequence per site: until issue #4445 the server
// committed a cast at FIVE sites — the deferred `tryAutoCommitPendingCast`
// commit (`convex/gre/activation.ts`), the immediate branch of
// `finalizeTargetSelection` and the two immediate branches of `announceCast`
// (`convex/game.ts`), and the resolution-time `castChosenSpell` primitive of
// the Spell Context (`convex/gre/state.ts`) — each a hand-kept copy of the same
// pay → record → legs → stack steps. Every new cost leg or stack-item stamp was
// written five times, and the copies drifted: the mana-spent capture reached
// two of them (issue #2378), the announced {X} reached three (issue #4439), the
// graveyard play permission and the zone-dependent stack flags never reached
// the alternative-cost branch, and the resolution-time cast paid its mana
// outside the shared payment seam altogether. The search has the same shape in
// `commitCastInSearch` (`convex/gre/applyMove.ts`, issue #4444), and
// `castCommitKernelParity.test.ts` pins that the two produce the same cost
// record.
//
// What the kernel does NOT decide: WHICH payments a cast owes. That stays the
// one owed-payment seam (`nextOwedPayment`, ADR 0091) and the announcement
// paths that build the plan. The kernel takes a `CastCommitPlan` whose legs are
// already answered and applies it; a leg whose pick has vanished since it was
// answered makes the commit STALE (`null`, nothing reaches the stack), which is
// the caller's vanished-card policy to act on.

import { resolveAdditionalCosts } from "./additionalCost";
import { queueForaged } from "./forage";
import { placePriorityAfterStackPush } from "./stackPushPriority";
import { getPermanentManaValueCost } from "../cards";
import type {
    CardDefinition,
    LiveGraveyardPlayPermission,
    TargetSelection,
} from "../cards/types";
import {
    castZoneOwner,
    payAlternativeCostHandChoice,
    payCastManaCost,
    sacrificeSnapshotFromSelection,
} from "./activation";
import { castAsAdventure } from "./adventure";
import { announceChosenX } from "./chosenXAnnouncement";
import { castExileCostPickIds } from "./alternativeCost";
import { applyBestowCharacteristics } from "./bestow";
import {
    EXILE_ANY_TIME_LEAVES_STACK_FLAGS,
    graveyardGrantRiderFlags,
    graveyardCastStackFlags,
    reboundCastStackFlags,
} from "./castCost";
import type { CastFromZone } from "./castCost";
import { spendOutsideGamePlay } from "./outsideGame";
import { manaValue } from "./constants";
import { turnFaceDown } from "./faceDown";
import { foretoldCastStackFlags } from "./foretell";
import { additionalCostPaymentSnapshot } from "./kicker";
import type { KickerPayments } from "./kicker";
import { announcedModeFields } from "./modeSelection";
import { drainAutoPasses } from "./phases";
import {
    markGraveyardPlayPermissionUsed,
    stampGraveyardPermissionRider,
} from "./rules";
import { tapPaymentPickIds, type SacrificeSelection } from "./sacrificeChoice";
import { costVictimTypeFields } from "./sacrificeChoice";
import { castAsSplitHalf } from "./splitCast";
import { castAsModalBack } from "./modalBackCast";
import {
    NO_SPELL_MANA_RIDERS,
    commitLandsForCost,
    costCardSnapshot,
    emitSpellCastEvent,
    exileHandOrGraveyardCard,
    getCastManaSubstitutions,
    getPlayer,
    grantKnowledgeToAll,
    manaRiderStackStamps,
    processPendingActionTriggers,
    restrictedXManaOwedStamp,
    removeFromZone,
    removePermanentTo,
    payLifeCost,
    withCardsExiledBatch,
} from "./state";
import { consumeNextSpellCounterImmunity } from "./spellCounterImmunity";
import type {
    CardInstanceState,
    GameState,
    PendingCast,
    SpellManaRiders,
    StackItem,
} from "./state";

/** Cast Provenance (GLOSSARY.md): the zone the spell leaves, and the graveyard
 *  play permission that licensed the cast when one did (ADR 0093). The owner
 *  of that zone is derived at commit (`castZoneOwner`), never carried: a
 *  cross-player exile grant (issue #1156) removes from the ACTUAL exile owner. */
export type CastCommitSource = {
    zone: CastFromZone;
    /** CR 601.3 (ADR 0093) — spent at commit, against its own source. */
    graveyardPermission?: LiveGraveyardPlayPermission;
    /** CR 702.133a — jump-start licensed this cast, so it is exiled any time it
     *  leaves the stack. A jump-start card cast under another permission owes
     *  no exile, so the card's keyword cannot answer this at commit. */
    viaJumpStart?: true;
};

/** The non-mana cost legs the announcement answered, in the shape the
 *  `PendingCast` park carries them (ADR 0091). Every leg is optional; a leg
 *  absent from the plan is a leg the cast does not owe. The kernel applies
 *  them, it never gates on them. */
export type CastCommitLegs = {
    /** CR 601.2b / 118.8 / 107.4f — life paid as a cost: the card's own "pay
     *  N life" additional cost, Phyrexian pips paid with life, a life leg of
     *  a chosen additional-cost option. One total, priced by the caller. */
    payLife?: number;
    /** CR 601.2f / 118.8 / 701.21a — the filtered give-up cost: the
     *  fungible/forced additional sacrifice (Drought, the card's own filter)
     *  or the chosen return/sacrifice alternative cost (Thwart, Fireblast). */
    sacrificeSelection?: SacrificeSelection;
    /** CR 406 (Soul Exchange) — the exile additional cost, already picked. */
    exileAdditionalCost?: { pickedId: string };
    /** CR 702.34a / 702.66b / 702.138 — the graveyard (or hand) cards a
     *  flashback / delve / escape cost exiles, already picked. */
    exileFromGraveyardChoice?: NonNullable<
        PendingCast["exileFromGraveyardChoice"]
    >;
    /** CR 702.51a — the creatures a convoke cast taps, already picked. */
    convokeCreatureChoice?: NonNullable<PendingCast["convokeCreatureChoice"]>;
    /** CR 702.180a/b — the creature a harmonize cast taps, chosen at
     *  announcement; its power already came off `plan.manaCost`. */
    harmonizeTapCreatureId?: string;
    /** CR 118.9 — the alternative-cost HAND leg (Force of Will's blue card,
     *  Foil's Island + card), already picked. */
    alternativeCostHandChoice?: NonNullable<
        PendingCast["alternativeCostHandChoice"]
    >;
    /** CR 118.9 / 701.20a — the alternative cost reveals the caster's hand. */
    revealHand?: true;
    /** CR 702.132a — the generic mana the named player pays; already off
     *  `plan.manaCost`, spent here from THEIR pool. */
    assistPayment?: { playerId: string; amount: number };
};

/** The announcement record stamped onto the stack item: what the caster chose
 *  at CR 601.2b–d, read back at resolution. */
export type CastCommitRecord = {
    /** CR 601.2c — locked at announcement; omitted for a non-targeted spell. */
    targets?: TargetSelection[];
    /** CR 601.2d — divide-as-you-choose split. */
    targetAmounts?: Record<string, number>;
    /** CR 702.33 / 702.27a — the kicker / buyback payment record, partitioned
     *  by keyword at the write (`additionalCostPaymentSnapshot`, ADR 0085). */
    kickerPayments?: KickerPayments;
    buybackPaid?: boolean;
    /** CR 601.2b — the announced `additionalCosts.oneOf` leg: a forage leg
     *  makes this cast a forage (CR 701.61a). */
    additionalCostLegId?: string;
    /** CR 700.2 — the announced modes. */
    chosenModeIds?: readonly string[];
    modeTargetCounts?: readonly number[];
    /** CR 307.1 / 117.1a / 601.3a (issue #2473) — the ANNOUNCEMENT-time timing
     *  snapshot. Never re-derived at commit: a deferred commit may run in a
     *  mutation whose stack holds a suspended triggered mana ability. */
    castOffSorceryTiming?: boolean;
    /** ADR 0037 — the player making the spell's decisions when that is not its
     *  caster (Word of Command's controlled cast). */
    actingPlayerId?: string;
};

/** CR 601.2b — the cast mode the caster announced, as the markers the
 *  announcement derived from the chosen alternative cost. The kernel stamps
 *  the flag-shaped ones and applies the characteristic-changing ones
 *  (CR 702.103b bestow, 702.37c morph, 716.3b adventure, 709.3b split, 712.6e
 *  modal back face) on the
 *  built item immediately before it reaches the stack, so no viewer and no
 *  cast trigger ever observes the printed card. */
export type CastModeMarkers = {
    evoked?: boolean;
    dashed?: boolean;
    warped?: boolean;
    impended?: boolean;
    overloaded?: boolean;
    bestowed?: boolean;
    morphed?: boolean;
    castAsAdventure?: boolean;
    castAsSplitHalf?: PendingCast["castAsSplitHalf"];
    castAsModalBack?: boolean;
};

/** Where the built item goes and what happens to priority afterwards. */
export type CastCommitPlacement =
    /** An ANNOUNCED cast: pushed on top, priority handed per CR 117.3c (the
     *  caster keeps it only on request — otherwise a single auto-pass hands
     *  the response window to the opponent), triggers flushed, auto-passes
     *  drained. */
    | { kind: "announce"; keepPriority?: boolean }
    /** A cast made DURING RESOLUTION of `resolvingItemId` (CR 608.2g — Word of
     *  Command, the `castDuringResolution` Op): spliced directly BELOW the
     *  resolving item so it becomes the new top once that item pops and
     *  resolves next, with no priority in between. The resolver owns the
     *  trigger pass and the priority that follows. `exilesOnResolve` is the
     *  resolving effect's own "exile it instead" rider (CR 614.1a);
     *  `hasteUntilControlLost` is Suspend's haste rider (CR 702.62a). */
    | {
          kind: "during-resolution";
          resolvingItemId: string;
          exilesOnResolve?: boolean;
          hasteUntilControlLost?: boolean;
      };

/** Everything a Cast Commit applies. Built by the announcement paths, which
 *  alone decide what the cast owes. */
export type CastCommitPlan = {
    /** CR 601.2a — the spell's controller and `StackItem.castById`. */
    casterId: string;
    cardInstanceId: string;
    /** The definition the payment prices and the stamps read — the
     *  splice-augmented one where a splice was announced (CR 702.47a). */
    cardDef: CardDefinition | null | undefined;
    /** CR 601.2f — the mana leg of the total cost, as announced. Empty for a
     *  zero-cost or free cast. */
    manaCost: Record<string, number>;
    /** CR 107.3 — the announced {X}, priced into `manaCost` already and
     *  threaded to the grant settle so the two agree (issue #4439). */
    chosenX?: number;
    /** CR 601.2g — the caster's resolved generic-mana spend order, when the
     *  payment was ambiguous and parked on it. */
    genericSpendOrder?: readonly string[];
    source: CastCommitSource;
    legs: CastCommitLegs;
    record: CastCommitRecord;
    mode: CastModeMarkers;
    placement: CastCommitPlacement;
};

/** Rewrites `item` into the object its cast mode makes of it (CR 601.2b): the
 *  characteristic-changing markers of {@link CastModeMarkers}, applied to the
 *  spell about to reach the stack. Exported for the reader that asks what a cast
 *  still being paid will become (`buildCastPermanentAbilityDemands`). */
export function stampCastFace(
    state: GameState,
    item: CardInstanceState,
    mode: CastModeMarkers
): void {
    // CR 702.103b (issue #2388) — "as a spell cast bestowed is put onto the
    // stack, it becomes an Aura enchantment and gains enchant creature".
    // Applied on the built item immediately before it reaches the stack, so
    // everything downstream — the CR 608.2b re-check, the wire projection,
    // cast triggers — sees the Aura and never the creature. The flag on the
    // item is written by `applyBestowCharacteristics` itself, alongside the
    // type line it rewrites, so the two can never be set apart.
    if (mode.bestowed) applyBestowCharacteristics(item);
    // CR 702.37c (issue #2705) — a MORPH cast puts a FACE-DOWN 2/2 on the
    // stack, not the printed card. Turned down BEFORE the placement and before
    // `emitSpellCastEvent`, so a "whenever a player casts a spell" trigger
    // sees the face-down 2/2 with no name — which is what the spell IS at that
    // moment — and the projection never observes a face-up morph spell.
    if (mode.morphed) turnFaceDown(state, item, "morph");
    // CR 716.3b (ADR 0120) — "while on the stack as an Adventure, the spell
    // has only its alternative characteristics." Same seam, same reason.
    if (mode.castAsAdventure) castAsAdventure(item);
    // CR 709.3b (ADR 0121) — "while on the stack, only the characteristics of
    // the half being cast exist." Same seam, same reason.
    if (mode.castAsSplitHalf) castAsSplitHalf(item, mode.castAsSplitHalf);
    // CR 712.6e (issue #7200) — "while a modal double-faced spell is on the
    // stack … it has only the characteristics of the face that's up."
    if (mode.castAsModalBack) castAsModalBack(state, item);
}

/** The **Cast Commit** kernel. Applies `plan` to `state` in place and returns
 *  the stack item it put on the stack, or `null` when a leg the plan carries
 *  can no longer be paid — a picked card that vanished between the answer and
 *  the commit — in which case the spell stays where it was and nothing
 *  reaches the stack. Order: mana (CR 601.2h; the one-shot substitution grant
 *  is settled inside the payment seam, before the pool drains), the hand leg,
 *  the graveyard exile picks, convoke, the filtered sacrifice / exile
 *  additional cost, then life (after every leg whose pick can have vanished),
 *  the graveyard permission, the card's move out of its zone, the stack item,
 *  its cast-mode characteristics, the placement and the SPELL_CAST
 *  announcement (CR 601.2i). Every leg is paid before the card moves, but what
 *  keeps the cast card out of its own hand or graveyard cost is the PICK,
 *  built at announcement around it (`excludeInstanceId`), not the order. */
export function commitCast(
    state: GameState,
    plan: CastCommitPlan
): StackItem | null {
    const caster = getPlayer(state, plan.casterId);
    const { legs, record, mode, placement } = plan;

    // CR 601.2h / 106.4 — the mana leg, through the ONE cast-payment
    // seam: it settles the CR 609.4b one-shot grant, drains the pool and
    // captures the CR 106.6 riders plus the per-colour record a `noteManaSpent`
    // card asked for (Soul Burn, Sunburst).
    let riders: SpellManaRiders = { ...NO_SPELL_MANA_RIDERS };
    let notedManaSpent: Record<string, number> | undefined;
    // CR 601.2h — the colours of the mana spent, carried on SPELL_CAST for "if
    // no colored mana was spent to cast it" (CR 603.4).
    let manaSpentByColor: Record<string, number> = {};
    if (Object.keys(plan.manaCost).length > 0) {
        const payment = payCastManaCost(
            state,
            caster,
            plan.manaCost,
            plan.cardDef,
            getCastManaSubstitutions(
                state,
                caster,
                plan.cardInstanceId,
                plan.cardDef,
                plan.manaCost,
                plan.chosenX
            ),
            plan.cardInstanceId,
            plan.genericSpendOrder,
            plan.chosenX
        );
        riders = payment.riders;
        notedManaSpent = payment.notedManaSpent;
        manaSpentByColor = payment.manaSpentByColor;
        commitLandsForCost(caster, plan.manaCost);
    }
    // CR 702.132a / 601.2h — the assistant's share of the total cost. It is mana
    // spent to cast the spell like any other, so its riders (CR 106.6) and its
    // per-colour `notedManaSpent` record join the caster's.
    if (legs.assistPayment) {
        const assistant = getPlayer(state, legs.assistPayment.playerId);
        const assistCost = { X: legs.assistPayment.amount };
        const payment = payCastManaCost(
            state,
            assistant,
            assistCost,
            plan.cardDef,
            [],
            plan.cardInstanceId
        );
        riders = {
            cantBeCountered:
                riders.cantBeCountered || payment.riders.cantBeCountered,
            haste: riders.haste || payment.riders.haste,
        };
        if (payment.notedManaSpent) {
            notedManaSpent = addManaSpent(
                notedManaSpent,
                payment.notedManaSpent
            );
        }
        manaSpentByColor = addManaSpent(
            manaSpentByColor,
            payment.manaSpentByColor
        );
        commitLandsForCost(assistant, assistCost);
    }
    // CR 601.2h — the mana spent on the total cost: the mana leg as priced
    // (reductions, delve, convoke and life-paid pips already took their share
    // at announcement, and none of them is mana) plus the assistant's share.
    // Carried on SPELL_CAST for "if no mana was spent to cast it" (CR 603.4).
    const manaSpentToCast =
        manaUnitsIn(plan.manaCost) + (legs.assistPayment?.amount ?? 0);
    // CR 118.9 — the alternative-cost HAND leg: move each picked card from
    // hand to exile / graveyard. Vanished-card policy: a pick no longer in
    // hand makes the commit stale.
    // CR 118.8 / 608.2h — snapshot the single card this leg gives up BEFORE it
    // leaves the hand ("X is the discarded card's mana value", a Kicker's
    // discard leg — Dralnu's Pet). Single-card legs only: "the discarded
    // card" has no referent above one. A sacrifice / exile leg below wins the
    // slot, as it does on the activation path.
    const handLegPicks = legs.alternativeCostHandChoice?.pickedCardIds;
    const handLegCard =
        handLegPicks?.length === 1
            ? caster.hand.find((c) => c.id === handLegPicks[0])
            : undefined;
    const handLegSnapshot = handLegCard
        ? costCardSnapshot(handLegCard)
        : undefined;
    if (legs.alternativeCostHandChoice?.pickedCardIds) {
        if (
            !payAlternativeCostHandChoice(
                state,
                plan.casterId,
                legs.alternativeCostHandChoice
            )
        ) {
            return null;
        }
    }
    // CR 118.9 / 701.20a — a cost that reveals the hand (Land Grant): every
    // hand card becomes known to all players. Spends nothing, so it needs no
    // vanished-card check and can run beside the other hand leg.
    if (legs.revealHand) {
        grantKnowledgeToAll(
            state,
            plan.casterId,
            caster.hand.map((c) => c.id)
        );
    }
    // CR 702.34a / 702.66b / 702.138 — the flashback / delve / escape exile cost (Flash
    // of Insight): each picked card leaves the caster's own graveyard
    // (default) or hand (`zone: "hand"`, the exile-from-hand flashback cost)
    // for exile. The picks never include the cast card itself (CR 601.2a).
    // CR 118.9 / 601.2h — a POSITIONAL alternative-cost exile ("the top three
    // black cards of your graveyard") is re-derived here, at payment.
    // CR 607.2q — every card this commit exiles to pay the spell's cost, so
    // the permanent the spell becomes can count the cards "exiled with it"
    // (Delve — Murktide Regent). Stamped on the stack item below.
    const castExiledCardIds: string[] = [];
    if (legs.alternativeCostHandChoice?.action === "exile") {
        castExiledCardIds.push(
            ...(legs.alternativeCostHandChoice.pickedCardIds ?? [])
        );
    }
    // CR 701.21a — a `"battlefield"` pick is a SACRIFICE, already recorded in
    // `sacrificeSelection` and paid with it.
    const exilePicks =
        legs.exileFromGraveyardChoice?.zone === "battlefield"
            ? undefined
            : legs.exileFromGraveyardChoice;
    const exilePickIds = exilePicks
        ? castExileCostPickIds(caster, exilePicks)
        : undefined;
    if (exilePicks?.pickedCardIds && !exilePickIds) return null;
    // CR 701.59a — an UNANSWERED collect-evidence picker is an unpaid cost,
    // never a free one: the kernel refuses rather than commit without it,
    // whichever caller reached it (defence in depth beside the commit gate).
    if (
        exilePicks?.minTotalManaValue !== undefined &&
        !exilePicks.pickedCardIds
    ) {
        return null;
    }
    if (exilePicks && exilePickIds) {
        const exileSourceZone =
            exilePicks.zone === "hand" ? "hand" : "graveyard";
        const exileSource =
            exileSourceZone === "hand" ? caster.hand : caster.graveyard;
        const stillThere = exilePickIds.every((id) =>
            exileSource.some((c) => c.id === id)
        );
        if (!stillThere) return null;
        // CR 406.2 / 603.2c — exiling cards to pay the cost is ONE exile
        // occurrence: one CARDS_EXILED naming every pick.
        withCardsExiledBatch(state, () => {
            for (let j = 0; j < exilePickIds.length; j++) {
                const id = exilePickIds[j];
                exileHandOrGraveyardCard(state, caster, id, exileSourceZone);
            }
        });
        castExiledCardIds.push(...exilePickIds);
    }
    // CR 701.61a — a forage additional cost was just paid.
    if (
        resolveAdditionalCosts(
            plan.cardDef?.additionalCosts,
            record.additionalCostLegId
        )?.forage
    ) {
        queueForaged(state, plan.casterId);
    }
    // CR 702.51a (issue #1338) — pay Convoke: TAP each chosen creature as the
    // spell moves to the stack. Deferred to commit so a cancelled cast leaves
    // the creatures untapped; a chosen creature no longer untapped makes the
    // commit stale.
    const convoke = legs.convokeCreatureChoice;
    if (convoke?.pickedCreatureIds) {
        const stillThere = convoke.pickedCreatureIds.every((id) =>
            caster.battlefield.some((c) => c.id === id && !c.isTapped)
        );
        if (!stillThere) return null;
        const idList = convoke.pickedCreatureIds;
        for (let j = 0; j < idList.length; j++) {
            const id = idList[j];
            const creature = caster.battlefield.find((c) => c.id === id);
            if (creature) creature.isTapped = true;
        }
    }
    // CR 702.180b — pay Harmonize: TAP the creature chosen at announcement as
    // the total cost is paid. Its reduction is already priced in, so a creature
    // no longer untapped (tapped for mana while the cast was parked) makes the
    // commit stale (CR 601.2h).
    if (legs.harmonizeTapCreatureId !== undefined) {
        const creature = caster.battlefield.find(
            (c) => c.id === legs.harmonizeTapCreatureId && !c.isTapped
        );
        if (!creature) return null;
        creature.isTapped = true;
    }
    // CR 118.8 / 701.21a — execute the player-chosen filtered sacrifice(s) or
    // returns through the unified layer. The own-cost requirement is
    // snapshot-flagged: its mana value + subtypes ride on the stack item,
    // read at resolve via `SpellContext.getAdditionalSacrificeMv` /
    // `getAdditionalCostSubtypes`.
    // CR 601.2h — "unpayable costs can't be paid": a permanent picked to pay
    // the cost that has since left the battlefield (sacrificed to a mana
    // ability while the cast was parked) makes the commit stale, exactly as a
    // vanished exile or convoke pick does. Without this an emerge cast kept the
    // reduction its victim bought (CR 702.119a) and sacrificed nothing.
    if (
        legs.sacrificeSelection &&
        !legs.sacrificeSelection.picked.every((id) =>
            state.players.some((p) => p.battlefield.some((c) => c.id === id))
        )
    ) {
        return null;
    }
    // CR 702.78a — likewise a permanent picked to pay by tapping that is no
    // longer untapped: the cost can no longer be paid.
    if (
        legs.sacrificeSelection &&
        tapPaymentPickIds(legs.sacrificeSelection).some(
            (id) => !caster.battlefield.some((c) => c.id === id && !c.isTapped)
        )
    ) {
        return null;
    }
    let additionalSacrificeSnapshot =
        sacrificeSnapshotFromSelection(legs.sacrificeSelection, state) ??
        handLegSnapshot;
    // CR 406 — the exile additional cost (Soul Exchange). Snapshot the exiled
    // permanent's mv/subtypes ("+2/+2 if the exiled creature was a Thrull"),
    // then exile it (no sacrifice cause to leave-the-battlefield triggers).
    // A picked permanent that has since left makes the commit stale.
    const exileCost = legs.exileAdditionalCost;
    if (exileCost) {
        const exiled = caster.battlefield.find(
            (c) => c.id === exileCost.pickedId
        );
        if (!exiled) return null;
        additionalSacrificeSnapshot = {
            cardInstanceId: exiled.id,
            mv: manaValue(getPermanentManaValueCost(exiled)),
            ...(exiled.subtypes && exiled.subtypes.length > 0
                ? { subtypes: exiled.subtypes.slice() }
                : {}),
            ...costVictimTypeFields(exiled),
        };
        removePermanentTo(state, exiled.id, "exile");
        castExiledCardIds.push(exiled.id);
    }
    // CR 601.2b / 119.4 — pay the life leg as the spell moves to the stack
    // (Fire Covenant, a Phyrexian pip paid with life). Affordability was
    // validated at announcement; SBA handles a fatal payment. Paid AFTER every
    // leg whose pick can have vanished, so a stale commit costs no life.
    if (legs.payLife && legs.payLife > 0) {
        payLifeCost(state, caster, legs.payLife);
    }
    // CR 601.3 (ADR 0093) — this cast is enabled by a graveyard play
    // permission: spend the selected permission's once-per-turn use now, at
    // commit, against its own source.
    if (plan.source.graveyardPermission) {
        markGraveyardPlayPermissionUsed(
            state,
            plan.casterId,
            plan.source.graveyardPermission
        );
    }
    // CR 400.11b — an ANNOUNCED cast from outside the game is licensed by the
    // outside-game play permission and consumes one of its plays. A cast made
    // during resolution rides the resolving effect's own permission instead.
    if (
        plan.source.zone === "outsideGame" &&
        plan.placement.kind === "announce"
    ) {
        spendOutsideGamePlay(state, plan.casterId);
    }
    // CR 601.3 / 702.34 — remove from the zone the card is actually cast from
    // (hand, exile for Ice Cauldron's noted card, graveyard for Flashback, the
    // library top). issue #1156 — a cross-player exile grant removes from the
    // ACTUAL exile owner, not the caster.
    const castFromZone = plan.source.zone;
    const zoneOwner = castZoneOwner(
        state,
        caster,
        plan.cardInstanceId,
        castFromZone
    );
    // CR 702.143c — read before the removal clears the designation.
    const foretoldFlags = foretoldCastStackFlags(
        zoneOwner,
        plan.cardInstanceId,
        castFromZone
    );
    // CR 614.1a — likewise: the removal clears the graveyard grant.
    const graveyardRiderFlags = graveyardGrantRiderFlags(
        zoneOwner,
        plan.cardInstanceId,
        castFromZone
    );
    const spellCard = removeFromZone(
        state,
        zoneOwner,
        plan.cardInstanceId,
        castFromZone,
        plan.casterId
    );
    const stackItem: StackItem = {
        ...spellCard,
        castById: plan.casterId,
        ...(record.actingPlayerId
            ? { actingPlayerId: record.actingPlayerId }
            : {}),
        ...(record.targets ? { targets: record.targets } : {}),
        ...(plan.chosenX !== undefined ? { chosenX: plan.chosenX } : {}),
        // CR 702.33d / 702.175a (ADR 0085) — ONE partition at the write: the
        // kicked-counting entries land on `kickerPayments`, the rest on
        // `unkickedCostPayments`, so every "was this kicked" reader (including
        // the CLIENT's, which sees a slim item with no definition) stays
        // correct with no edit of its own.
        ...additionalCostPaymentSnapshot(plan.cardDef, record.kickerPayments),
        ...(record.buybackPaid ? { buybackPaid: true } : {}),
        ...(record.targetAmounts
            ? { targetAmounts: record.targetAmounts }
            : {}),
        ...announcedModeFields(record),
        ...(additionalSacrificeSnapshot ? { additionalSacrificeSnapshot } : {}),
        ...(castExiledCardIds.length > 0 ? { castExiledCardIds } : {}),
        ...(notedManaSpent ? { notedManaSpent } : {}),
        ...restrictedXManaOwedStamp(plan.cardDef, plan.manaCost),
        // CR 106.6 riders (issues #1559 / #3354) — mana spent on this cast
        // carried `cantBeCounteredRider` (Delighted Halfling, read by
        // `counter()` alongside the static `CardDefinition.cantBeCountered`)
        // and/or `hasteRider` (Arena of Glory, handed off to the permanent at
        // resolution). One helper stamps both, so no commit path can disagree.
        ...manaRiderStackStamps(riders, { bestowed: mode.bestowed }),
        ...(mode.evoked ? { evoked: true } : {}),
        ...(mode.dashed ? { dashed: true } : {}),
        ...(mode.warped ? { warped: true } : {}),
        ...(mode.impended ? { impended: true } : {}),
        // CR 702.96a (issue #3215) — unlike `bestowed` the overload marker is
        // not consumed below: it stays on the stack item, because the text
        // change functions until the spell has finished resolving.
        ...(mode.overloaded ? { overloaded: true } : {}),
        ...(record.castOffSorceryTiming ? { castOffSorceryTiming: true } : {}),
        // CR 601.2a — Cast Provenance: the zone the card moved to the stack
        // from, stamped for EVERY zone under either placement, so a resolving
        // "if this spell was cast from …" clause reads one fact.
        castFromZone,
        // CR 702.143c — the spell was a foretold card, whatever it paid.
        ...foretoldFlags,
        // CR 702.34 / 702.138 / 702.81a — the mechanism flags of an ANNOUNCED
        // graveyard cast, read from the SAME helper the search kernel spreads
        // (`gre/castCost.ts`): Flashback's `exileOnResolve`, escape. The helper
        // derives the mechanism from the card's keywords, which is right for an
        // announcement (`locateCastSource` routed a flashback card through its
        // flashback cost) and WRONG for a cast made during resolution under the
        // resolving effect's own permission (Malcolm's free cast of a discarded
        // Think Twice paid no flashback cost, so CR 702.34a exiles nothing):
        // that cast carries only an exile rider (CR 614.1a), below: a graveyard
        // grant's or the resolving effect's own.
        ...(placement.kind === "announce"
            ? graveyardCastStackFlags(state, spellCard, castFromZone)
            : placement.exilesOnResolve
              ? { exileOnResolve: true as const }
              : {}),
        ...graveyardRiderFlags,
        ...(plan.source.viaJumpStart ? EXILE_ANY_TIME_LEAVES_STACK_FLAGS : {}),
        // CR 702.88a — rebound applies to a cast from the caster's hand under
        // either placement (Word of Command's controlled cast leaves a hand).
        ...reboundCastStackFlags(spellCard, castFromZone),
    };
    // Issue #1239 — the rider of the graveyard play permission
    // this cast spent (Serra Paragon) rides the stack item to its resolution:
    // the grant itself, never a pointer back to a permission that ends when
    // its source leaves.
    stampGraveyardPermissionRider(stackItem, plan.source.graveyardPermission);
    stampCastFace(state, stackItem, mode);
    // CR 611.2a — "The next spell you cast this turn can't be countered".
    consumeNextSpellCounterImmunity(state, stackItem);
    // CR 702.62a — "If you cast a creature spell this way, it gains haste
    // until you lose control of the spell or the permanent it becomes."
    // Read off the built item, so the spell's own stack characteristics (a
    // face, an Adventure half) decide whether it is a creature spell.
    if (
        placement.kind === "during-resolution" &&
        placement.hasteUntilControlLost === true &&
        stackItem.types.includes("Creature")
    ) {
        stackItem.hasteWhileControlledBy = plan.casterId;
    }

    if (placement.kind === "during-resolution") {
        // The resolving item is on top of the stack and is popped by
        // `resolveTopOfStack` once its resolve returns. Insert the new spell
        // directly BELOW it so it becomes the new top after the pop — it
        // resolves next, with no priority in between. Mirrors
        // `copyStackItem`'s insert-below-the-resolver discipline.
        const idx = state.stack.findIndex(
            (s) => s.id === placement.resolvingItemId
        );
        if (idx === -1) state.stack.push(stackItem);
        else state.stack.splice(idx, 0, stackItem);
        announceChosenX(state, stackItem);
        // CR 601.2i — the spell is cast: make it a public object and let
        // cast triggers fire. The resolver runs the trigger pass once its own
        // resolution completes.
        emitSpellCastEvent(state, stackItem, manaSpentToCast, manaSpentByColor);
        return stackItem;
    }

    state.stack.push(stackItem);
    announceChosenX(state, stackItem);
    // CR 117.3c — the caster receives priority after casting
    // (`placePriorityAfterStackPush`).
    placePriorityAfterStackPush(state, plan.casterId, placement.keepPriority);
    // CR 601.2i / 603.3 — the spell is now on the stack. Emit SPELL_CAST and
    // run the trigger pass BEFORE draining auto-passes: cast triggers
    // (Verduran Enchantress, the sphere cycle, Ledger Shredder's connive) must
    // be on the stack ABOVE the spell before any player receives priority. The
    // drain can reach two consecutive passes and call `resolveTopOfStack`, so
    // draining first would resolve — or suspend mid-resolution on a choice —
    // the very spell whose trigger has not been placed yet, then bury the
    // half-resolved spell under its own trigger.
    emitSpellCastEvent(state, stackItem, manaSpentToCast, manaSpentByColor);
    processPendingActionTriggers(state);
    drainAutoPasses(state);
    return stackItem;
}

/** Two per-colour records of mana spent, summed into a new one. */
function addManaSpent(
    a: Record<string, number> | undefined,
    b: Record<string, number>
): Record<string, number> {
    const sum: Record<string, number> = { ...a };
    const entries = Object.entries(b);
    for (let i = 0; i < entries.length; i++) {
        const [color, n] = entries[i];
        sum[color] = (sum[color] ?? 0) + n;
    }
    return sum;
}

/** CR 601.2h — the units of mana a priced mana leg owes: every pip counts
 *  one, whatever colour or generic key it sits under. */
function manaUnitsIn(cost: Record<string, number>): number {
    let units = 0;
    const nList = Object.values(cost);
    for (let i = 0; i < nList.length; i++) {
        const n = nList[i];
        if (n > 0) units += n;
    }
    return units;
}
