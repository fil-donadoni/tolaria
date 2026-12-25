// Additional-cost resolution (CR 118.8 / 601.2b / 601.2f).
//
// An ADDITIONAL cost is paid AT THE SAME TIME as the spell's mana cost (CR
// 118.8) — never instead of it. That is the whole boundary between this file
// and `alternativeCost.ts`: the `CostLegs` vocabulary there models CR 118.9
// costs paid INSTEAD OF the mana cost (Gush, Force of Will, evoke), while
// `CardDefinition.additionalCosts` models costs paid ALONGSIDE it.
//
// The one shape this file adds is the CASTER-CHOSEN DISJUNCTION — "discard a
// card or pay 3 life" (Bitter Triumph, Bone Shards). CR 601.2b puts that choice
// at ANNOUNCEMENT, before targets (CR 601.2c), before the total cost is locked
// in (CR 601.2f) and before anything is paid (CR 601.2h). It is therefore a
// plain `announceCast` argument (`additionalCostLegId`), exactly like the modal
// mode (`chosenModeId`, CR 700.2) and the chosen alternative cost
// (`alternativeCostId`, CR 118.9) — collected by a client-side picker, NOT a
// server-raised `PendingChoice` (no cast-time choice in this engine is one).
//
// Everything downstream then reads ONE FLAT SPEC: `resolveAdditionalCosts`
// merges the chosen leg's fields onto the declared spec, so the cast pipeline
// (`game.ts`), the legality gate (`rules.ts`) and the Bot's enumerator
// (`moves.ts`) need no `oneOf` branch of their own.

import type {
    AdditionalCostLeg,
    AdditionalCostSpec,
    CostLegs,
} from "../cards/types";
import { matchesPermanentFilter } from "../cards/filters";
import type { PlayerState } from "./state/declarations";
import { STATIC_EFFECT_CTX } from "./layers";
import { normalizeManaCost } from "./state";
import { canPayHandCost, matchingHandCardsForAltCost } from "./alternativeCost";
import { FORAGE_ADDITIONAL_COST_LEGS } from "./forage";

/** CR 601.2b — flatten the caster's chosen `oneOf` leg onto the declared spec,
 *  producing the EFFECTIVE additional cost for this cast.
 *
 *  With no `oneOf` this is the identity (minus the absent key), so every
 *  existing card's cost path is byte-identical. With an `oneOf`, the named
 *  leg's own fields win over any same-named base field and `oneOf` itself is
 *  dropped — the result is an ordinary single-leg spec that the rest of the
 *  engine already knows how to pay. An unknown / omitted `chosenLegId` yields
 *  the base spec alone; `announceCast` rejects that case up front (a required
 *  choice was not made), so this fallback is only ever reached by a spec with
 *  no `oneOf` at all. */
export function resolveAdditionalCosts(
    spec: AdditionalCostSpec | undefined,
    chosenLegId: string | undefined
): AdditionalCostSpec | undefined {
    if (!spec) return undefined;
    if (!spec.oneOf || spec.oneOf.length === 0) return spec;
    const flat: AdditionalCostSpec = { ...spec };
    delete flat.oneOf;
    const leg = chosenLegId
        ? spec.oneOf.find((l) => l.id === chosenLegId)
        : undefined;
    if (!leg) return flat;
    // Field-by-field, not a spread of `leg`: `id`/`label` are picker metadata
    // and must never reach the spec, and an explicit projection makes a NEW
    // `AdditionalCostLeg` cost field a compile-visible edit here rather than a
    // silently-dropped cost. `LEG_COST_KEYS` below is the guarded mirror.
    if (leg.discard !== undefined) flat.discard = leg.discard;
    if (leg.payLife !== undefined) flat.payLife = leg.payLife;
    if (leg.sacrificeFilter !== undefined) {
        flat.sacrificeFilter = leg.sacrificeFilter;
        // Issue #3808 — the leg REPLACES the base filter, so it must replace
        // the base COUNT with it. `AdditionalCostLeg` has no counted form, so
        // a leg's sacrifice is exactly one; inheriting a base
        // `sacrificeFilterCount: 5` would demand five of whatever the LEG
        // names. `LEG_COST_KEYS` cannot catch this — it guards the keys a leg
        // declares, and the count lives on the SPEC.
        delete flat.sacrificeFilterCount;
    }
    if (leg.exileFilter !== undefined) flat.exileFilter = leg.exileFilter;
    if (leg.exileFromGraveyard !== undefined)
        flat.exileFromGraveyard = leg.exileFromGraveyard;
    if (leg.forage !== undefined) flat.forage = leg.forage;
    if (leg.mana !== undefined) flat.mana = leg.mana;
    return flat;
}

/** CR 601.2b / 119.4 — the LIFE a cast owes for the card's OWN additional cost:
 *  the `payXLife` variable leg priced at the announced X (Toxic Deluge, Fire
 *  Covenant), plus any FIXED `payLife` (Fumarole, or the chosen `oneOf` life
 *  leg — Bitter Triumph's "pay 3 life"). Takes the ALREADY-FLATTENED spec, so
 *  it prices the leg the caster announced and never re-derives one.
 *
 *  This is the shared seam BOTH cast-commit paths fold into their single life
 *  payment, and it exists because they did not: `finalizeTargetSelection` (the
 *  targeted commit) had the term inline and `announceCast`'s NO-TARGET commit
 *  had none at all, so a non-targeting spell with a life additional cost was
 *  validated as affordable at announcement and then never charged — Toxic
 *  Deluge's "pay X life" was free. Two hand-written copies of a cost cannot be
 *  kept in step by review; one named function called from both can, and
 *  `castCommitLifeSeam.test.ts` fails when a commit path stops calling it.
 *
 *  Deliberately NOT included: the Phyrexian pips (CR 107.4f), the Kicker life
 *  leg (CR 702.33a) and the alternative cost's life leg (CR 118.9) — those are
 *  different costs with their own seams, and only the TARGETED path can carry
 *  an alternative cost at all. */
export function additionalCostLifePayment(
    spec: AdditionalCostSpec | undefined,
    chosenX: number | undefined
): number {
    if (!spec) return 0;
    return (spec.payXLife === true ? (chosenX ?? 0) : 0) + (spec.payLife ?? 0);
}

/** CR 601.2f — the MANA an additional-cost leg adds to the total ("forage or
 *  pay {B}"), folded in place. Takes the ALREADY-FLATTENED spec; the one seam
 *  every pricing path (announcement, commit, the Bot's enumerator) calls, so
 *  the tap plan and the charged total cannot disagree. */
export function foldAdditionalCostMana(
    cost: Record<string, number>,
    spec: AdditionalCostSpec | undefined
): void {
    if (!spec?.mana) return;
    const entries = Object.entries(normalizeManaCost(spec.mana));
    for (let i = 0; i < entries.length; i++) {
        const [sym, amount] = entries[i];
        cost[sym] = (cost[sym] ?? 0) + amount;
    }
}

/** CR 601.2f — `spec` with `life` more to pay, whichever `oneOf` leg is chosen:
 *  a leg's own life replaces the base when flattened
 *  ({@link resolveAdditionalCosts}), so such a leg carries the extra itself. */
export function withAdditionalLife(
    spec: AdditionalCostSpec | undefined,
    life: number
): AdditionalCostSpec {
    const owed = (spec?.payLife ?? 0) + life;
    return {
        ...spec,
        payLife: owed,
        ...(spec?.oneOf
            ? {
                  oneOf: spec.oneOf.map((leg) =>
                      leg.payLife === undefined
                          ? leg
                          : { ...leg, payLife: leg.payLife + life }
                  ),
              }
            : {}),
    };
}

/** CR 118.8a / 601.2b — `spec` with a forage owed beside it: the two forage
 *  halves as `oneOf` legs, each carrying the card's own cost along, so the
 *  caster pays both (a graveyard play permission that charges a forage, laid
 *  over the card by `withPermissionCosts`). A card with its own `oneOf` gets
 *  one leg per pair of choices.
 *
 *  Two graveyard exiles add up into one pick: the cards are disjoint and never
 *  the spell itself (CR 601.2a), so "exile six" beside the graveyard half
 *  needs nine other cards (CR 118.3). Two life payments add up too. Any other
 *  key both sides charge has no single flat form, so that pair is no leg.
 *  `undefined` when no pair composes: the cast cannot be made that way. */
export function withForageCost(
    spec: AdditionalCostSpec | undefined
): AdditionalCostSpec | undefined {
    const base: AdditionalCostSpec = { ...spec };
    delete base.oneOf;
    const ownLegs: readonly (AdditionalCostLeg | undefined)[] =
        spec?.oneOf && spec.oneOf.length > 0 ? spec.oneOf : [undefined];
    const legs = ownLegs.flatMap((own) =>
        FORAGE_ADDITIONAL_COST_LEGS.flatMap((forage) => {
            const leg = composeLegs(base, own, forage);
            return leg ? [leg] : [];
        })
    );
    return legs.length > 0 ? { ...base, oneOf: legs } : undefined;
}

/** One forage half paid beside `own` (a chosen leg of the card's own, else
 *  its flat spec `base`), as one leg; `undefined` when the two cannot both be
 *  carried by a flat spec. */
function composeLegs(
    base: AdditionalCostSpec,
    own: AdditionalCostLeg | undefined,
    forage: AdditionalCostLeg
): AdditionalCostLeg | undefined {
    const ownCost = resolveAdditionalCosts(
        own ? { ...base, oneOf: [own] } : base,
        own?.id
    );
    const leg: AdditionalCostLeg = {
        id: own ? `${own.id}+${forage.id}` : forage.id,
        label: own ? `${own.label}, and ${forage.label}` : forage.label,
    };
    for (let i = 0; i < LEG_COST_KEYS.length; i++) {
        const key = LEG_COST_KEYS[i];
        if (own?.[key] !== undefined) setLegKey(leg, key, own[key]);
    }
    if (
        (forage.sacrificeFilter !== undefined ||
            forage.exileFilter !== undefined) &&
        (ownCost?.sacrificeFilter !== undefined ||
            ownCost?.exileFilter !== undefined)
    )
        return undefined;
    for (let i = 0; i < LEG_COST_KEYS.length; i++) {
        const key = LEG_COST_KEYS[i];
        const theirs = forage[key];
        if (theirs === undefined) continue;
        const mine = ownCost?.[key];
        if (mine === undefined || key === "forage") {
            setLegKey(leg, key, theirs);
        } else if (key === "exileFromGraveyard") {
            leg.exileFromGraveyard = {
                count:
                    (mine as { count: number }).count +
                    (theirs as { count: number }).count,
            };
        } else if (key === "payLife") {
            leg.payLife = (mine as number) + (theirs as number);
        } else {
            return undefined;
        }
    }
    return leg;
}

function setLegKey<K extends (typeof LEG_COST_KEYS)[number]>(
    leg: AdditionalCostLeg,
    key: K,
    value: AdditionalCostLeg[K]
): void {
    leg[key] = value;
}

/** Every COST-bearing key {@link resolveAdditionalCosts} projects off a leg
 *  (i.e. `AdditionalCostLeg` minus its `id`/`label` metadata). Exported purely
 *  so a catalogue guard can fail when the type grows a leg the projection
 *  forgets — the fail-open shape that would otherwise let a declared cost go
 *  unpaid with every test still green. */
export const LEG_COST_KEYS = [
    "discard",
    "payLife",
    "sacrificeFilter",
    "exileFilter",
    "exileFromGraveyard",
    "forage",
    "mana",
] as const;

/** The declared `oneOf` legs, or `[]` for a card with no caster-chosen
 *  disjunction. The single read site for "is this a choice at all". */
export function additionalCostLegs(
    spec: AdditionalCostSpec | undefined
): readonly AdditionalCostLeg[] {
    return spec?.oneOf ?? [];
}

/** CR 701.9 / 601.2f — the additional cost's DISCARD leg expressed in the
 *  shared {@link CostLegs} hand vocabulary, so it flows through the SAME cast
 *  hand-cost picker (`buildCostLegsHandChoice` → `PendingCast
 *  .alternativeCostHandChoice`), the SAME greedy affordability
 *  (`canPayHandCost`), the SAME submit boundary
 *  (`selectCastAlternativeHandCost`), the SAME bot pick realisation
 *  (`paymentPicks.ts`) and the SAME board UI as every CR 118.9 hand leg.
 *  Reusing the vocabulary rather than adding a parallel one is the whole
 *  reason the discard leg needs no new PendingCast field, mutation or
 *  component. `undefined` when the spec pays no cards from hand. */
export function additionalCostHandLeg(
    spec: AdditionalCostSpec | undefined,
    chosenX?: number
): CostLegs | undefined {
    const d = spec?.discard;
    if (!d) return undefined;
    // CR 601.2b / 118.4 — `count: "X"` is the caster-announced X (Sickening
    // Dreams, issue #2714), read off the SAME `chosenX` the mana-cost X and
    // `payXLife` ride. A caller with no X in hand yet (the affordability gate,
    // which asks "could this EVER be paid") sees X = 0, which is a cost of no
    // cards and therefore always payable — the `payXLife` treatment exactly.
    const count = d.count === "X" ? (chosenX ?? 0) : d.count;
    if (count <= 0) return undefined;
    return {
        hand: {
            action: "discard",
            requirements: [{ filter: d.filter ?? {}, count }],
        },
    };
}

/** CR 601.2b / 118.4 (issue #2714) — the largest X a caster could announce for
 *  a `discard: { count: "X" }` additional cost: every matching card in hand
 *  EXCEPT the one being cast (CR 601.2a — it is on the stack by the time costs
 *  are paid). `undefined` for a spec with no announced-X discard leg, which is
 *  how a caller tells "no X owed here" from "X owed, ceiling 0".
 *
 *  The single authority the Bot's enumerator (`gre/moves.ts`) and any future
 *  client X-picker read, so an X one of them offers is exactly an X
 *  `announceCast` accepts — the `payableAdditionalCostLegs` arrangement one
 *  field over. It prices the CARDS, never the mana: `maxAffordableX` would
 *  answer whatever untapped mana allows, which is the wrong resource entirely
 *  (the `flashbackExileEligibleCount` argument, issue #2980). */
export function additionalCostDiscardXCeiling(
    player: PlayerState,
    spec: AdditionalCostSpec | undefined,
    castInstanceId: string
): number | undefined {
    const d = spec?.discard;
    if (!d || d.count !== "X") return undefined;
    return matchingHandCardsForAltCost(player, d.filter ?? {}, castInstanceId)
        .length;
}

/** How many life-X values the Bot weighs (issue #8271). A whole life total of
 *  casts would thin the search's visits over payments no sweep needs, so the
 *  enumeration stops here; a human's X dialog still offers the rest. */
export const PAY_X_LIFE_ENUMERATION_CAP = 8;

/** CR 601.2b / 119.4 (issue #8271) — the fourth shape a cast can owe an X for:
 *  an additional cost paying X LIFE (Toxic Deluge, Fire Covenant), on a card
 *  whose printed cost has no `{X}` pip. A player can pay only the life they
 *  have, and may pay all of it, so X = life stays offered: refusing that is the
 *  search's job, not legality's. `undefined` when the spec has no such leg. */
export function additionalCostPayXLifeCeiling(
    player: PlayerState,
    spec: AdditionalCostSpec | undefined
): number | undefined {
    if (spec?.payXLife !== true) return undefined;
    return Math.min(Math.max(player.life, 0), PAY_X_LIFE_ENUMERATION_CAP);
}

/** CR 601.2h — "unpayable costs can't be paid": whether this FLAT (already
 *  `oneOf`-resolved) additional cost can be paid in full right now.
 *
 *  Reads every leg the spec can carry:
 *   - `sacrificeFilter` / `exileFilter` — at least one matching permanent, seen
 *     through the layer system's effective colours (CR 613), so a `colors`
 *     clause reads what the rest of the engine reads and never fails closed;
 *   - `payLife` — CR 119.4, you can't pay more life than you have;
 *   - `exileFromGraveyard` — enough OTHER cards in the caster's graveyard;
 *   - `discard` — CR 701.9, enough DISTINCT matching cards in hand, excluding
 *     the cast card itself (CR 601.2a — it is on the stack by then). A
 *     `count: "X"` discard leg is passed no X here and so prices at zero: a
 *     caster-chosen X is always payable at X = 0 (CR 118.3), the `payXLife`
 *     treatment, and the real count is enforced at the picker instead.
 *
 *  `payXLife` and `xFromOpponentGraveyard` are deliberately absent: the first
 *  is a caster-chosen X that is always payable at X = 0, the second is computed
 *  by the engine and paid by nobody. `flashbackExileFromGraveyard` has its own
 *  gate (`hasPayableFlashbackCost`), scoped to a graveyard cast. */
export function canPayAdditionalCostSpec(
    player: PlayerState,
    spec: AdditionalCostSpec | undefined,
    castInstanceId: string
): boolean {
    if (!spec) return true;
    const filter = spec.sacrificeFilter ?? spec.exileFilter;
    if (filter) {
        // CR 601.2h (issue #3808) — "unpayable costs can't be paid", and a
        // COUNTED sacrifice leg ("sacrifice five lands", Gaea's Balance) is
        // unpayable below its count, not merely below one. `sacrificeFilterCount`
        // defaults to 1, which is the `.some()` this replaced; the exile leg
        // has no counted form and prices at 1 the same way.
        const owed =
            spec.sacrificeFilter !== undefined
                ? (spec.sacrificeFilterCount ?? 1)
                : 1;
        const matching = player.battlefield.filter((c) =>
            matchesPermanentFilter(
                { ...c, colors: STATIC_EFFECT_CTX.getColors(c) },
                filter,
                { selfControllerId: player.id }
            )
        ).length;
        if (matching < owed) return false;
    }
    if ((spec.payLife ?? 0) > player.life) return false;
    // CR 601.2h / 118.8 (issue #2072) — "exile six cards from your graveyard":
    // enough OTHER cards (CR 601.2a — the cast card has left the zone it is
    // cast from by the time costs are paid).
    if (
        spec.exileFromGraveyard &&
        player.graveyard.filter((c) => c.id !== castInstanceId).length <
            spec.exileFromGraveyard.count
    ) {
        return false;
    }
    const handLeg = additionalCostHandLeg(spec);
    if (handLeg && !canPayHandCost(player, handLeg, castInstanceId)) {
        return false;
    }
    return true;
}

/** CR 601.2b — the subset of a card's `oneOf` legs the caster can actually pay
 *  right now. `[]` for a card with no disjunction (callers treat that as "no
 *  choice to make", NOT as "unpayable" — see {@link canPayAnyAdditionalCost}).
 *
 *  THE single authority the picker (client), the legality gate (`rules.ts`) and
 *  the Bot's enumerator (`moves.ts`) all read, so a leg one of them offers is
 *  exactly a leg `announceCast` accepts. */
export function payableAdditionalCostLegs(
    player: PlayerState,
    spec: AdditionalCostSpec | undefined,
    castInstanceId: string
): AdditionalCostLeg[] {
    return additionalCostLegs(spec).filter((leg) =>
        canPayAdditionalCostSpec(
            player,
            resolveAdditionalCosts(spec, leg.id),
            castInstanceId
        )
    );
}

/** CR 601.2h / 118.8 — whether the caster can pay this card's additional cost
 *  AT ALL: for a disjunction, at least one leg is payable; otherwise the single
 *  declared spec is payable. `getLegalActions` (`gre/rules.ts`) suppresses
 *  "cast" on a false, which is what stops the Bot enumerating — and
 *  `assertLegalAction` stops a client announcing — a cast that could never be
 *  paid for. */
export function canPayAnyAdditionalCost(
    player: PlayerState,
    spec: AdditionalCostSpec | undefined,
    castInstanceId: string
): boolean {
    if (!spec) return true;
    if (spec.oneOf && spec.oneOf.length > 0) {
        return (
            payableAdditionalCostLegs(player, spec, castInstanceId).length > 0
        );
    }
    return canPayAdditionalCostSpec(player, spec, castInstanceId);
}
