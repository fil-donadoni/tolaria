// Which code pays each activation-cost leg — the exhaustive claim table
// (issue #3007, slice of #2998 Gap 2).
//
// A new `ActivatedAbility["cost"]` leg the Move enumerator does not build is a
// card the Bot cannot play, and NO suite reds: legality lives in
// `enumerateMoves` (`gre/moves.ts`), payment is spread across `gre/state.ts`,
// `gre/applyMove.ts` and `gre/activationCostPicks.ts` BY DESIGN, and nothing
// relates the two to the type. "Does `moves.ts` mention this key" is not the
// test — it false-positives on the three legs paid entirely through shared
// helpers.
//
// What this table proves, and it is a completeness property over the TYPE
// rather than over the board: every cost leg has been deliberately adjudicated
// by a human, and a newly added leg cannot land unadjudicated. It is a total
// `Record<keyof ActivatedAbility["cost"], CostLegClaim>`, so `tsc` reds on the
// next key — the `EvalTerms` / `eval-term-labels.ts` idiom
// `.claude/rules/bot-development.md` already mandates for a different table.
// Be precise about what that improves on, because the first draft of this file
// got it wrong and review caught it. The list it replaces
// (`NEVER_AUTO_PAYABLE_COST_LEGS`) was `as const satisfies readonly (keyof …)[]`,
// and `satisfies` alone IS weak — it checks each member is a key and stays green
// when a key is added. But the list was never alone: `constants.ts` carries a
// compile-time witness, `_manaAbilityCostLegsExhaustive`, that `Exclude`s the
// admitted three plus the never-list from the key union and asserts the
// remainder is `never`. That already red on a new leg.
//
// So this table does not ADD the property, it moves it somewhere a human reads:
// the witness proved a leg had been put on one list or the other, and said
// nothing about anyone having thought about it. What matters is that the witness
// stays LIVE, and a runtime array typed `readonly (keyof …)[]` silently kills it
// — `[number]` widens to the whole key union and the `Exclude` becomes
// unconditionally `never`. Hence `NeverAutoPayableCostLeg` below: the never-list
// is derived at the TYPE level as well as at runtime, and `constants.ts`
// consumes the type. Both guards red on a new leg; that is the bar this had to
// clear, and the first draft did not.
//
// What it CANNOT prove: that the enumerator yields a legal, payable Move for
// that leg on a real board. Reachability depends on board state and needs a
// canned position per shape — a behavioural sweep, deliberately out of scope
// here (issue #3007 § Out of scope). A `hole` row is where writing the claim
// found the answer is "it does not".

// SCOPE — one activation surface, not both. Every row below is written against
// `enumerateAbilityMoves` and `applyActivationCostsForSearch`. The OTHER surface,
// `enumerateGrantedAbilityMoves` (`moves.ts`) into `search.ts`'s
// `activate-granted-ability` case, gates only `tap` / `sacrifice` / `mana` and
// pays only `life`: every other leg on a player-scoped GRANT is both ungated and
// free. Vacuous today (Channel is the only such grant, and its cost is `life`),
// but a future leg's row will read "paidBy applyActivationCostsForSearch" and be
// silently false for that path. Widening the table to both surfaces is the right
// follow-up if a second granted ability ever ships.

import type { ActivatedAbility } from "../cards/types";

/** One leg's adjudication. `paidBy` is checked at runtime by
 *  `costLegClaims.bot.test.ts` — a claim naming a function that no longer
 *  exists is a stale row, the same failure `opValuerCoverage.bot.test.ts`
 *  catches for valuers. */
export type CostLegClaim = {
    /** The site that makes this leg reachable and payable FOR THE BOT: the
     *  `moves.ts` branch that gates it, or the shared helper that pays it. */
    paidBy: { file: string; symbol: string };
    /** Why that site is the whole answer for this leg. One line. */
    why: string;
    /** CR 602.1 — may the AUTOMATIC mana-ability planner
     *  (`isAutoPayableManaAbilityCost`) spend this leg on the player's behalf?
     *  True for exactly the three legs that cost the player no decision.
     *  `NEVER_AUTO_PAYABLE_COST_LEGS` is derived from this field, so the two
     *  can no longer drift. */
    autoPayable: boolean;
    /** Set when the adjudication is that the Bot CANNOT reach or pay the leg.
     *  Carries the sibling issue that tracks the fix — a hole is a declared
     *  finding, never a silent one. */
    hole?: `#${number}`;
};

/** Every leg of `ActivatedAbility["cost"]`, and what answers for it.
 *  TOTAL BY CONSTRUCTION — adding a key to the type without a row here is a
 *  `tsc` error, which is the entire point of the table. */
export const COST_LEG_CLAIMS = {
    // ── Gated in the enumerator itself ───────────────────────────────────
    tap: {
        paidBy: {
            file: "convex/gre/moves.ts",
            symbol: "enumerateAbilityMoves",
        },
        why: "CR 118.3 / 302.6 — the branch skips a permanent that is already tapped (nothing left to pay with) or summoning-sick, before emitting the move; `enumerateGrantedAbilityMoves` excludes a granted ability carrying it.",
        autoPayable: true,
    },
    mana: {
        paidBy: { file: "convex/gre/moves.ts", symbol: "planManaPayment" },
        why: "CR 602.1 — normalized through `normalizeManaCost`, then funded by the planner, which emits the `tapPlan` the move carries.",
        autoPayable: true,
    },
    tapOtherFilter: {
        paidBy: {
            file: "convex/gre/tapOtherCost.ts",
            symbol: "canPayTapOtherCost",
        },
        why: "CR 602.1 — the enumerator collects the untapped candidates and asks this predicate before emitting; the picks ride on the move.",
        autoPayable: true,
    },
    life: {
        paidBy: { file: "convex/gre/state.ts", symbol: "canPayLifeCost" },
        why: "CR 119.4 / 602.1 — a life payment is legal only down to zero, and the enumerator gates on that directly.",
        autoPayable: false,
    },
    loyalty: {
        paidBy: {
            file: "convex/gre/loyalty.ts",
            symbol: "loyaltyActivationViolation",
        },
        why: "CR 606.3/606.4 — the activation-allowance, sorcery-speed and enough-counters restrictions are one pure-engine predicate the enumerator calls, so the Bot never emits a loyalty move the server would reject. The allowance is one per permanent per turn unless the permanent's own `loyalty-activation-allowance` static effect raises it (issue #3339), and the predicate is where that is read — never at a call site.",
        autoPayable: false,
    },
    removeCounter: {
        paidBy: {
            file: "convex/gre/constants.ts",
            symbol: "canPayRemoveCounterCost",
        },
        why: "CR 118.3 / 122.1 — checks the permanent carries enough counters of that type to pay in full. `autoPayable: false` is about the leg ALONE: `isAutoPayableManaAbilityCost` short-circuits on `if (cost.tap) return true`, so a {T}+removeCounter mana ability (the MMQ depletion lands, issue #2712) IS auto-committed by the planner — spending a counter, and sacrificing the land when it was the last one — exactly as a {T}+sacrifice ability already was. That is the right behaviour, because {T} is the only way to tap the source at all; what this flag withholds is a leg the planner would have to pay on its OWN, with no tap to hang it on.",
        autoPayable: false,
    },
    addCounter: {
        paidBy: {
            file: "convex/gre/applyMove.ts",
            symbol: "applyActivationCostsForSearch",
        },
        why: "CR 122.1 / 118.1 — always payable (CR 118.3 imposes no precondition on placing a counter), so `enumerateAbilityMoves` gates nothing and the search-side application places it through the shared `addCounterToCard`, exactly as the mutation does (CR 614 replacements, CR 704.5q annihilation). A `{T}` carrier is paid on the tap paths by `applyManaAbilityRemoveCounterCost` (`game.ts`), and — `cost.tap` short-circuiting `isAutoPayableManaAbilityCost` — is auto-committed. `autoPayable: false`: the counter is a resource the Bot should choose to spend, so the mana planner never commits a tap-less carrier (Wall of Roots' mana ability) on its own.",
        autoPayable: false,
    },
    discardLastDrawn: {
        paidBy: {
            file: "convex/gre/state.ts",
            symbol: "canPayDiscardLastDrawn",
        },
        why: "CR 701.9 — gated on the player having a last-drawn card still in hand.",
        autoPayable: false,
    },
    discardAtRandom: {
        paidBy: {
            file: "convex/gre/state.ts",
            symbol: "canPayDiscardAtRandom",
        },
        why: "CR 701.9 — gated on a non-empty hand; the victim is the seeded stream's, not a pick.",
        autoPayable: false,
    },
    discardFilter: {
        paidBy: {
            file: "convex/gre/activationCostPicks.ts",
            symbol: "activationDiscardCandidates",
        },
        why: "CR 701.9 — the enumerator counts matching hand cards, and this helper enumerates which ones the move names.",
        autoPayable: false,
    },
    exileFromGraveyard: {
        paidBy: {
            file: "convex/gre/activationCostPicks.ts",
            symbol: "enumerateActivationCostPicks",
        },
        why: "CR 406.2 / 602.1 — the enumerator counts matching graveyard cards, and the picks enumerator produces the named victims.",
        autoPayable: false,
    },
    exileTopOfLibrary: {
        paidBy: {
            file: "convex/gre/state.ts",
            symbol: "canPayExileTopOfLibrary",
        },
        why: "CR 118.3 / 701.13a — the enumerator gates on a non-empty library through this predicate, and `applyActivationCostsForSearch` pays the leg through `payExileTopOfLibraryCost`, the helper every mutation commit site calls, stamping the same CR 608.2h snapshot onto the pushed item. No pick: the card is fixed by the library's order. Paid on the battlefield-source branch only, like every leg but `exileThis`/`discardThis`; no hand- or graveyard-source ability carries it.",
        autoPayable: false,
    },
    manaEqualToEnchantedCreatureCost: {
        paidBy: {
            file: "convex/gre/moves.ts",
            symbol: "enumerateAbilityMoves",
        },
        why: "CR 602.1 — a cost-SHAPING field: the branch folds the enchanted creature's mana value into the generic total before `planManaPayment` funds it.",
        autoPayable: false,
    },
    manaEqualToCounterCount: {
        paidBy: {
            file: "convex/gre/moves.ts",
            symbol: "enumerateAbilityMoves",
        },
        why: "CR 602.1 — the same shaping, off the permanent's counter count.",
        autoPayable: false,
    },
    selfReduction: {
        paidBy: { file: "convex/gre/state.ts", symbol: "getCostModifiers" },
        why: "CR 601.2f (ADR 0096) — a cost REDUCTION, not a payment: folded into the shared cost-modifier read that both the enumerator and the mutation call, so the Bot funds the reduced price the server charges.",
        autoPayable: false,
    },

    // ── Paid through a shared helper; no enumerator branch, by design ─────
    sacrifice: {
        paidBy: {
            file: "convex/gre/applyMove.ts",
            symbol: "applyActivationCostsForSearch",
        },
        why: "CR 701.21 — for a BATTLEFIELD-source ability, always payable (the permanent is there by definition), so there is nothing for the enumerator to gate; the search-side application sacrifices it exactly as the mutation does. A hand- or graveyard-source ability declaring this leg would be neither gated nor paid — unreachable today, and the shape to check if one ever ships.",
        autoPayable: false,
    },
    forage: {
        paidBy: {
            file: "convex/gre/forage.ts",
            symbol: "flattenForageCost",
        },
        why: "CR 701.61a — flattened onto `exileFromGraveyard` or `sacrificeFilter` for the chosen half before any gate or payer reads it; the Bot enumerates one move per open half.",
        autoPayable: false,
    },
    sacrificeFilter: {
        paidBy: {
            file: "convex/gre/activationCostPicks.ts",
            symbol: "buildActivationSacrificeSelection",
        },
        why: "CR 701.21 — the enumerator gates on enough matching permanents existing; WHICH ones is a pick this helper enumerates and `applySacrificeSelection` applies.",
        autoPayable: false,
    },
    sacrificeFilterCount: {
        paidBy: {
            file: "convex/gre/activationCostPicks.ts",
            symbol: "buildActivationSacrificeSelection",
        },
        why: "CR 701.21 — the count modifier on `sacrificeFilter`; the same gate and the same pick builder read it, never separately.",
        autoPayable: false,
    },
    returnToHandFilter: {
        paidBy: {
            file: "convex/gre/activationCostPicks.ts",
            symbol: "buildActivationSacrificeSelection",
        },
        why: 'CR 602.1a / 118.3 — the bounce twin of `sacrificeFilter`: the enumerator gates on a matching permanent existing through the shared `canPayPermanentGiveUpCostLegs`, and this helper turns the leg into an `action: "return"` requirement on the same selection, so the picks ride `sacrificeIds` and `applySacrificeSelection` bounces the named permanent exactly as the mutation does.',
        autoPayable: false,
    },
    exileFilter: {
        paidBy: {
            file: "convex/gre/activationCostPicks.ts",
            symbol: "buildActivationSacrificeSelection",
        },
        why: 'CR 602.1a / 701.13a — the exile twin of `sacrificeFilter`: the enumerator gates on a matching permanent existing through the shared `canPayPermanentGiveUpCostLegs`, and this helper turns the leg into an `action: "exile"` requirement on the same selection, so the picks ride `sacrificeIds` and `applySacrificeSelection` exiles the named permanent exactly as the mutation does.',
        autoPayable: false,
    },
    returnUnblockedAttacker: {
        paidBy: {
            file: "convex/gre/applyMove.ts",
            symbol: "applyActivationCostsForSearch",
        },
        why: "CR 702.49a ninjutsu — a HAND-source ability, reached through the `activateFromHand` branch, and its return leg is paid by the same `activationSacrificePayment`/`applySacrificeSelection` pair the battlefield branch uses.",
        autoPayable: false,
    },
    discardThis: {
        paidBy: {
            file: "convex/gre/applyMove.ts",
            symbol: "applyActivationCostsForSearch",
        },
        why: "CR 118.1 / 601.2h — a hand-source ability discards itself as the cost. Cycling is the common carrier but not the only one (Harvester of Misery), so this is the generic leg, not CR 702.29a. For a HAND-source ability it is always payable — the card is in hand by definition — so the enumerator gates nothing and the search-side application discards it.",
        autoPayable: false,
    },
    exileThis: {
        paidBy: {
            file: "convex/gre/applyMove.ts",
            symbol: "applyActivationCostsForSearch",
        },
        why: "CR 118.1 / 601.2h / 113.6m — always payable from the zone the ability declares (`exileThisSourceZone`), so nothing to gate. Named here rather than at `payExileThisCost` (`gre/state.ts`) because that authority answers only PART of the Bot path: the graveyard and hand legs delegate to it, while the battlefield leg exiles the permanent directly. Same outcome today, two code paths — the drift seam a claim must not paper over. The hand leg on a MANA ability (Elvish Spirit Guide) is outside this surface: `isAutoPayableManaAbilityCost` refuses `exileThis`, so the planner never spends the card for mana.",
        autoPayable: false,
    },
    exertThis: {
        paidBy: {
            file: "convex/gre/applyMove.ts",
            symbol: "applyActivationCostsForSearch",
        },
        why: "CR 701.43a/b / 602.1a — always payable, so `enumerateAbilityMoves` gates nothing: CR 701.43b lets a permanent be exerted while untapped and lets it be exerted again before its next untap step, which leaves no board state that could refuse the leg. BOTH Bot surfaces pay it through the one `payExertActivationCost` authority (`gre/exert.ts`), so the Bot prices the missed untap instead of getting the ability for free: an `activate-ability` move here, and — since issue #3359 — a MANA ability's tap plan in the search's one `applyTapPlanInSearch` (`searchTapPlan.ts`, issue #4444), which resolves the exerting option per `manaChoiceIndex` through `manaTapExertsSource` exactly as `tapSourceIntoPayment` does. The mana ability is the shape the only shipped carrier (Arena of Glory) uses.",
        autoPayable: false,
    },
    returnThisToHand: {
        paidBy: {
            file: "convex/gre/applyMove.ts",
            symbol: "applyActivationCostsForSearch",
        },
        why: "CR 602.1a / 601.2h — always payable for a battlefield source, so `enumerateAbilityMoves` gates nothing and the search-side application bounces the permanent through the same `removePermanentTo` funnel the mutation uses. Unlike `exileThis` there is no second source zone, so this row covers the WHOLE Bot path rather than half of it; the `!src` graveyard/hand branch above is unreachable for this leg by construction.",
        autoPayable: false,
    },
    xFromTargetSpellMv: {
        paidBy: {
            file: "convex/gre/moves.ts",
            symbol: "enumerateAbilityMoves",
        },
        why: "CR 107.3 — X is derived from the targeted spell's mana value via `deriveXFromTargetSpellMv` (`gre/activation.ts`), the ONE site computing the `multiplier * spellMv` arithmetic; the mutation's `finalizeTargetSelection` and the enumerator both call it. Because the price depends on the CHOSEN spell target, `enumerateAbilityMoves` computes it per target tuple (through `resolveAbilityManaCost`) rather than once per ability, so a cheaper spell target can be affordable while a pricier one in the same tuple set is not (issue #3117).",
        autoPayable: false,
    },
    cyclingCost: {
        paidBy: {
            file: "convex/gre/applyMove.ts",
            symbol: "applyActivationCostsForSearch",
        },
        why: 'CR 702.29c — not a payable leg at all: it is a MARKER qualifying the `discardThis` payment so the discard carries `cause: "cycling"`. Issue #3118 recorded this as a HOLE: only the mutation passed the cause, so a "when you cycle this card" trigger fired on the real board and not inside the Bot\'s tree. Closed by issue #3206, which shipped `cycledTrigger`\'s first consumer (Decree of Silence) and made the hole live: the search-side discard now reads the same flag and passes the same cause, so both surfaces emit ONE CARD_DISCARDED with identical provenance (702.29d — never two events).',
        autoPayable: false,
    },
} as const satisfies Record<keyof ActivatedAbility["cost"], CostLegClaim>;

/** CR 602.1 — the legs whose claim says the automatic mana-ability planner may
 *  NOT spend them, as a TYPE. `as const` on the table keeps each `autoPayable` a
 *  literal, so this is a real projection rather than a union of every key.
 *
 *  It exists because the runtime array below cannot carry the property.
 *  `constants.ts`' `_manaAbilityCostLegsExhaustive` witness `Exclude`s the
 *  never-list from the key union and asserts the remainder is `never`; fed
 *  `(typeof ARRAY)[number]` where the array is typed `readonly (keyof …)[]`,
 *  that `Exclude` is unconditionally `never` and the witness is vacuous — a
 *  silent fail-open where a new leg marked `autoPayable: true` is admitted by
 *  `isAutoPayableManaAbilityCost` and never paid. The witness consumes THIS type
 *  instead. */
export type NeverAutoPayableCostLeg = {
    [K in keyof typeof COST_LEG_CLAIMS]: (typeof COST_LEG_CLAIMS)[K]["autoPayable"] extends true
        ? never
        : K;
}[keyof typeof COST_LEG_CLAIMS];

/** The runtime twin of {@link NeverAutoPayableCostLeg}, derived from the same
 *  field so the two cannot disagree. */
export const NEVER_AUTO_PAYABLE_COST_LEGS: readonly NeverAutoPayableCostLeg[] =
    (
        Object.entries(COST_LEG_CLAIMS) as [
            keyof ActivatedAbility["cost"],
            CostLegClaim,
        ][]
    )
        .filter(([, claim]) => !claim.autoPayable)
        .map(([leg]) => leg as NeverAutoPayableCostLeg);
