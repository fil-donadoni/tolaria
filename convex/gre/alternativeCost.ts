// Alternative casting costs (CR 118.9). An alternative cost is paid INSTEAD of
// a spell's mana cost: the caster opts into one at announcement, its mana cost
// is zeroed for that cast, and the chosen cost legs are paid at cast commit
// (CR 601.2h). See `AlternativeCost` in convex/cards/types.ts.
//
// The cost LEGS come from the shared `CostLegs` vocabulary (ADR 0079, issue
// #1933) — the single authority on what a cost is made of, reused verbatim by
// `MayPayCost`. Any subset may be present:
//   * PERMANENT leg (`permanent: { action, filter, count }`) — return /
//     sacrifice N of the caster's permanents (Gush returns two Islands,
//     Fireblast sacrifices two Mountains, Daze returns an Island, Mine Collapse
//     sacrifices a Mountain). WHICH permanents pay is the player's choice,
//     routed through the unified `sacrificeChoice.ts` layer as a
//     `SacrificeSelection`.
//   * LIFE leg (`life`) — pay N life (CR 119.4). Snuff Out pays 4,
//     Force of Will / Force of Negation pay 1. Deterministic (no picker).
//   * HAND leg (`hand: { action, requirements }`) — exile / discard cards FROM
//     HAND matching a filter (Force of Will exiles a blue card, Foil discards an
//     Island card and another card). WHICH cards pay is the player's choice,
//     routed through the cast's `alternativeCostHandChoice` picker.
//   * MANA leg (`mana`) — a DIFFERENT mana cost paid instead of the printed one
//     (Dash, CR 702.109a).
//
// Only the LEGS are shared. The SELECTION-level helpers below
// (`alternativeCostConditionMet`, `canPayAlternativeCost`, `getAlternativeCost`,
// `affordableAlternativeCosts`) stay alternative-cost-only: an alternative cost
// REPLACES a mana cost (CR 118.9) where a may-pay ADDS to one (CR 601.2f), so
// routing a may-pay through the alt-cost selector would make paying it mutually
// exclusive with paying the card's real cost — precisely backwards.
//   * CONDITION (`condition`) — a cast-availability gate ("if it's not your
//     turn", "if you control a Swamp", "if this is the first spell you've
//     cast this game"): the variant is only affordable when it holds. NOT a
//     leg; it lives on `AlternativeCost`, not `CostLegs`.
//
// Alternative pitch cost is a CR 118.9 RULES concept with no keyword name, so it
// carries no Mechanics Registry row and is NOT an Effect Script Op — it is
// cost-system infra. The on-resolution effect is authored DSL-first and is
// independent of which cost was paid (ADR 0045).
import { permissionAdditionalLife } from "./graveyardPermissionCost";
import type {
    AlternativeCost,
    AlternativeCostCondition,
    CardDefinition,
    Color,
    CastCostLegs,
    CostLegs,
    EffectCardFilter,
    EffectSacrificedValue,
    PermanentFilter,
} from "../cards/types";
import { matchesPermanentFilter } from "../cards/filters";
import { cardHasColor, getCardColors } from "../cards/colors";
import type {
    CardInstanceState,
    GameState,
    PendingCast,
    PlayerState,
} from "./state";
import { getPlayer, manaCostForCardFilter } from "./state";
import { manaCostsEqual } from "./constants";
import { hasLegalBestowHost } from "./bestow";
import {
    canCollectEvidence,
    withCollectEvidenceExile,
} from "./collectEvidence";
import { liveSupertypesOf } from "./snow";
import { STATIC_EFFECT_CTX } from "./layers";
import { getDefinition, tryGetDefinition } from "../cards";
import {
    adventureCastAlternativeCost,
    adventureCastOptionFor,
    isAdventureCastId,
} from "./adventure";
import {
    isSplitCastId,
    splitCastAlternativeCost,
    splitCastOptionsFor,
} from "./splitCast";
import {
    isModalBackCastId,
    modalBackCastAlternativeCost,
    modalBackCastOptionsFor,
} from "./modalBackCast";
import { MORPH_CAST_ALT_COST_ID, morphCastAlternativeCost } from "./morph";
import { modalBackCastLicensed } from "./castCost";
import { resolveZoneCharacteristics } from "./zoneCharacteristics";
import type {
    SacrificeRequirement,
    SacrificeSelection,
} from "./sacrificeChoice";
import {
    autoResolveFungible,
    canAffordSacrifice,
    sacrificeCandidates as permanentsSacrificeCanTake,
    sacrificeSourceSnapshot,
} from "./sacrificeChoice";

/** The payer's own permanents that satisfy a cost's permanent-leg filter (CR
 *  118.9 — "permanents you control"). Derived colours are folded in via
 *  `STATIC_EFFECT_CTX.getColors` so a `colors` filter reads the same colour the
 *  rest of the engine sees. Empty when the cost has no permanent leg. Takes
 *  {@link CostLegs}, not `AlternativeCost` — this is a LEG-level helper and is
 *  therefore the shared payment path for both cost vocabularies (ADR 0079). */
export function matchingPermanentsForAltCost(
    player: PlayerState,
    altCost: CostLegs
): CardInstanceState[] {
    if (!altCost.permanent) return [];
    const filter = altCost.permanent.filter;
    return player.battlefield.filter((c) => {
        const view = { ...c, colors: STATIC_EFFECT_CTX.getColors(c) };
        return matchesPermanentFilter(view, filter, {
            selfControllerId: player.id,
            supertypesOf: liveSupertypesOf,
        });
    });
}

/** Whether the cost has a PERMANENT leg (return / sacrifice permanents). The
 *  nested `CostLegs.permanent` shape makes the leg's presence a single check —
 *  an orphan `count` with no `filter` is unrepresentable (ADR 0079). */
export function altCostHasPermanentLeg(altCost: CostLegs): boolean {
    return altCost.permanent !== undefined;
}

/** Whether paying the cost's MANA leg by tapping can never touch the permanents
 *  its PERMANENT leg takes: the leg accepts only permanents that are ALREADY
 *  tapped (CR 702.188a's "a tapped creature you control"), and a tap plan is
 *  drawn from untapped ones. The search prices the two legs independently for
 *  such a cost; for any other it could tap a land the same cast gives up. */
export function altCostPermanentLegSparesTapPlan(altCost: CostLegs): boolean {
    return altCost.permanent?.filter.tapped === true;
}

/** The FIXED cardinal of a cost's permanent leg (`count: number`), or
 *  `undefined` when the leg has NO fixed cardinal — either there is no
 *  permanent leg at all, or it carries the summed-power THRESHOLD shape
 *  (`{ minTotalPower }`, CR 118). A threshold is a may-pay-only leg (Phyrexian
 *  Dreadnought) paid through `payMayPayCost`'s greedy branch; the
 *  alternative-cost path — whose picker is a fixed-count `SacrificeSelection` —
 *  has no way to express it.
 *
 *  Both cases collapse to `undefined` deliberately: `AlternativeCost` is
 *  `CostLegs & {…}` (ADR 0079), so a threshold is now TYPE-expressible on an
 *  alt cost with no static guard against it, and this helper is reached from
 *  `affordableAlternativeCosts` → `src/lib/card-utils.ts`, a CLIENT RENDER
 *  path. A throw there is a client crash, so the shape fails CLOSED instead:
 *  `canPayAlternativeCost` reads `undefined` as "not payable as an alternative
 *  cost" and the variant is simply never offered. */
export function altCostPermanentCardinal(
    altCost: CastCostLegs
): number | undefined {
    const leg = altCost.permanent;
    if (!leg || typeof leg.count !== "number") return undefined;
    return leg.count;
}

/** Printed mana value of a registry definition (CR 202.3): the sum of its cost
 *  symbols, 0 for a card with no mana cost. */
function printedManaValue(def: { manaCost?: object }): number {
    return def.manaCost
        ? Object.values(def.manaCost).reduce<number>(
              (acc, v) => acc + (typeof v === "number" ? v : 0),
              0
          )
        : 0;
}

/** Match a HAND card against an `EffectCardFilter` (CR 118.9 hand leg). Reads
 *  the card's registry characteristics (types / subtypes / colours / name /
 *  mana value); every present filter field is ANDed, array fields OR within
 *  themselves. `any` (issue #897) is the one disjunctive clause list this
 *  filter supports — recurses through this same matcher — ANDed with every
 *  other top-level field present alongside it. Fail-closed on an unknown card
 *  id. Mirrors the shared hidden-zone matcher `matchesCardFilter`
 *  (`convex/gre/effects/interpreter.ts`) — kept as a separate copy because it
 *  reads a HAND card's registry `CardDefinition` shape rather than the
 *  library/graveyard runtime-card shape `matchesCardFilter` targets. Exported
 *  (issue #901) so the `discardFilter` activation-cost leg
 *  (`ActivatedAbility.cost.discardFilter` — Survival of the Fittest "Discard
 *  a creature card") reuses the exact same hand-card matcher rather than a
 *  third copy.
 *
 *  Typed on the STRUCTURAL card shape it actually reads (the definition id),
 *  not `CardInstanceState`, so the projected wire card (`SlimCardInstance`, the
 *  client `CardInstance`) matches through the very same matcher — the client
 *  Brain and the UI's Pay gate price a may-pay hand leg exactly as the server
 *  does (ADR 0074, PR #1963 review round 2). */
export function handCardMatchesFilter(
    card: { card: { id?: string } },
    filter: EffectCardFilter,
    /** The zone the card sits in — `"hand"` for every hand leg; a may-pay
     *  GRAVEYARD leg (`CostLegs.graveyard`) reads its cards in `"graveyard"`,
     *  so a CR 113.6c characteristic-defining static applies for THAT zone. */
    zone: "hand" | "graveyard" = "hand"
): boolean {
    const cardId = card.card.id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    if (!def) return false;
    return definitionMatchesFilter(def, filter, zone);
}

/** CR 608.2h — what a `{ sacrificed: { read } }` value would read off each
 *  permanent a spell's sacrifice cost could take, for a caller that knows the
 *  board but holds no resolving stack item. */
export type SacrificeCandidateRead = {
    manaValue: number;
    power?: number;
    toughness?: number;
};

/** The largest value a `{ sacrificed }` read can reach over `candidates`, or
 *  undefined when none can be sacrificed (or none has the read
 *  characteristic) — the cast then has no victim, and no ceiling admits a
 *  card. */
export function sacrificedCeiling(
    value: EffectSacrificedValue,
    candidates: readonly SacrificeCandidateRead[]
): number | undefined {
    let best: number | undefined;
    for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        const read =
            value.sacrificed.read === "manaValue"
                ? c.manaValue
                : value.sacrificed.read === "power"
                  ? c.power
                  : c.toughness;
        if (read !== undefined && (best === undefined || read > best))
            best = read;
    }
    return best === undefined ? undefined : best + (value.sacrificed.plus ?? 0);
}

/** The {@link SacrificeCandidateRead} of every permanent `playerId` could
 *  sacrifice to a "sacrifice a <filter>" cost: the server's own candidate list
 *  (`sacrificeCandidates`), read through the snapshot the cost would stamp. */
export function sacrificeCandidateReads(
    state: GameState,
    playerId: string,
    filter: PermanentFilter
): SacrificeCandidateRead[] {
    return permanentsSacrificeCanTake(state, playerId, filter).map((c) => {
        const snap = sacrificeSourceSnapshot(state, c);
        return {
            manaValue: snap?.mv ?? 0,
            ...(snap?.power !== undefined ? { power: snap.power } : {}),
            ...(snap?.toughness !== undefined
                ? { toughness: snap.toughness }
                : {}),
        };
    });
}

/** {@link handCardMatchesFilter} for a definition already in hand — the door
 *  a name choice uses for a definition no registry id resolves (a meld pair's
 *  combined back face, CR 713.9, issue #7640). */
export function definitionMatchesFilter(
    def: CardDefinition,
    filter: EffectCardFilter,
    zone: "hand" | "graveyard" = "hand",
    /** The permanents the spell's sacrifice cost could take, for a filter
     *  whose ceiling reads the sacrificed one (CR 608.2h — Eldritch
     *  Evolution's "mana value X or less, where X is 2 plus the sacrificed
     *  creature's mana value"). Absent, that ceiling imposes none. */
    sacrificeCandidates?: readonly SacrificeCandidateRead[]
): boolean {
    // CR 113.6c — a static ability that functions outside the battlefield
    // overrides the printed type line for a card sitting in hand (Grist, the
    // Hunger Tide is a creature card there, so it pays a "discard a creature
    // card" cost). `null` for every card declaring none, i.e. almost all.
    const zc = resolveZoneCharacteristics(def, zone);
    const defTypes = zc?.types ?? def.types;
    const defSubtypes = zc?.subtypes ?? def.subtypes ?? [];
    const asArray = <T>(v: T | T[] | undefined): T[] | undefined =>
        v === undefined ? undefined : Array.isArray(v) ? v : [v];
    if (filter.name !== undefined && def.name !== filter.name) return false;
    const types = asArray(filter.type);
    if (types !== undefined && !types.some((t) => defTypes.includes(t)))
        return false;
    const excludeTypes = asArray(filter.excludeType);
    if (
        excludeTypes !== undefined &&
        excludeTypes.some((t) => defTypes.includes(t))
    )
        return false;
    // CR 205.3 (issue #4557) — the negative of `subtype`: a card with ANY
    // listed subtype is refused ("non-Aura").
    const excludeSubtypes = asArray(filter.excludeSubtype);
    if (
        excludeSubtypes !== undefined &&
        excludeSubtypes.some((s) => defSubtypes.includes(s))
    )
        return false;
    // CR 205.3 (issue #3721) — `subtype`'s DYNAMIC shape (`{ ref }`) names a
    // `chooseCreatureType` binding that only exists on a RESOLVING stack item,
    // and this matcher takes a registry `CardDefinition`, not a
    // `SpellContext`. Refuse the card rather than skip the field — skipping is
    // this function's documented fail-OPEN shape, and here it would match the
    // whole hand. Same guard, same reason as `color`'s just below; no shipped
    // card reaches a discard COST with the dynamic form.
    if (
        filter.subtype !== undefined &&
        !Array.isArray(filter.subtype) &&
        typeof filter.subtype !== "string"
    ) {
        return false;
    }
    // CR 205.3m (issue #6618) — `sharesCreatureTypeWith` names an object this
    // `SpellContext`-free matcher cannot read: refused, same reason as above.
    if (filter.sharesCreatureTypeWith !== undefined) return false;
    // CR 709.3a / 712.8c / 716.3a — `castFaceType` needs the card's cast faces,
    // which this definition-level matcher does not enumerate: refused rather
    // than skipped (skipping is this matcher's fail-OPEN shape).
    if (filter.castFaceType !== undefined) return false;
    // CR 613.4 (issue #9480) — effective power is battlefield state a hand
    // card has none of: refused, never skipped (fail-OPEN).
    if (filter.powerAtLeast !== undefined) return false;
    // CR 208.1 — this matcher reads no power or toughness: refused, never
    // skipped.
    if (filter.powerAtMost !== undefined) return false;
    if (filter.toughnessAtMost !== undefined) return false;
    const literalSubtypes: string | string[] | undefined = filter.subtype;
    const subtypes = asArray(literalSubtypes);
    if (
        subtypes !== undefined &&
        !subtypes.some((s) => defSubtypes.includes(s))
    )
        return false;
    if (
        filter.supertype !== undefined &&
        !(def.supertypes ?? []).includes(filter.supertype)
    )
        return false;
    // CR 105.2 / 608.2h (issue #3806) — `color`'s DYNAMIC shape
    // (`{ sacrificed: { read: "colors" } }`) names the cost-sacrificed
    // permanent's last-known colours, and this matcher has no resolving stack
    // item to read them off: it takes a registry `CardDefinition`, not a
    // `SpellContext`. Refuse the card rather than skip the field — skipping is
    // this function's documented fail-OPEN shape (every unread field falls
    // through to the final `return true`), and here that would match the whole
    // hand. No shipped card reaches this matcher with the dynamic form; the
    // branch is the guard that keeps it that way.
    if (
        filter.color !== undefined &&
        !Array.isArray(filter.color) &&
        typeof filter.color !== "string"
    ) {
        return false;
    }
    const literalColors: Color | Color[] | undefined = filter.color;
    const colors = asArray(literalColors);
    if (colors !== undefined) {
        // CR 105.2 / 202.2 — match the card's COLOUR (colours of its mana cost),
        // not its deck-builder colour identity: Force of Will's "exile a blue
        // card" must reject a colourless Island even though it taps for blue.
        if (!colors.some((c) => cardHasColor(def, c))) return false;
    }
    // CR 105.2b (issue #3837) — the hand-leg sibling of `matchesCardFilter`'s
    // own colour-COUNT branch (`gre/effects/interpreter.ts`). Reuses
    // `getCardColors`, the derivation `cardHasColor` above already reads, so
    // the two branches cannot disagree about what a card's colours are. Same
    // fail-open shape as `manaCostEquals` before issue #1898 and `any` before
    // issue #897 if omitted: every check here is skipped when its field is
    // absent, so an unread field falls straight through to `return true`.
    if (filter.colorCountAtLeast !== undefined) {
        if (getCardColors(def).length < filter.colorCountAtLeast) return false;
    }
    // issue #898 — `manaValueAtMost` now also accepts a dynamic `{ X: true }`
    // (Green Sun's Zenith). There is no resolving-spell context (no `ctx`, no
    // chosen X) at alternative-cost hand-leg check time, and no alt-cost card
    // uses a dynamic ceiling — only the literal-number shape is meaningful
    // here; a dynamic value imposes no ceiling (fail-open, matching "field
    // absent" rather than mis-comparing against a non-numeric value).
    if (typeof filter.manaValueAtMost === "number") {
        if (printedManaValue(def) > filter.manaValueAtMost) return false;
    } else if (
        sacrificeCandidates !== undefined &&
        filter.manaValueAtMost !== undefined &&
        "sacrificed" in filter.manaValueAtMost
    ) {
        // CR 608.2h — the ceiling is the largest the cost can make it: the
        // caller names every permanent it could sacrifice.
        const ceiling = sacrificedCeiling(
            filter.manaValueAtMost,
            sacrificeCandidates
        );
        if (ceiling === undefined || printedManaValue(def) > ceiling)
            return false;
    }
    // CR 202.3 — exact mana value, on the same printed-cost sum as the ceiling
    // above. A dynamic `{ X: true }` has no resolving spell here to read X
    // from, so it never equals a number and the card is refused rather than
    // skipped (skipping falls through to `return true`, the whole hand).
    if (
        filter.manaValueEquals !== undefined &&
        printedManaValue(def) !== filter.manaValueEquals
    ) {
        return false;
    }
    // CR 205.4 — the negative of `supertype`: a card with ANY listed supertype
    // is refused ("nonbasic").
    const excludeSupertypes = asArray(filter.excludeSupertype);
    if (
        excludeSupertypes !== undefined &&
        excludeSupertypes.some((t) => (def.supertypes ?? []).includes(t))
    )
        return false;
    // CR 105.2 — the negative of `color`; a colourless card (CR 105.2c) has
    // none of the excluded colours and passes.
    const excludeColors = asArray(filter.excludeColor);
    if (
        excludeColors !== undefined &&
        excludeColors.some((c) => cardHasColor(def, c))
    )
        return false;
    // issue #1881 / #1898 finding 2 (PR #1898 second fixup round) — exact
    // structural MANA-COST match (CR 202), the hand-leg sibling of
    // `matchesCardFilter`'s own `manaCostEquals` branch
    // (`gre/effects/interpreter.ts`). Reuses `manaCostForCardFilter` for the
    // identical Land / unprinted-cost fail-closed convention (a Land, or a
    // card with no printed `manaCost`, never matches `manaCostEquals`), then
    // `manaCostsEqual` for the same structural comparison. Before this
    // branch, `discardFilter: { filter: { manaCostEquals: … } }` fell
    // straight through to `return true` below — the identical fail-open
    // shape as `matchesCardFilter` before issue #1898's fix, at this
    // separate hand-card matcher.
    if (filter.manaCostEquals !== undefined) {
        const cost = manaCostForCardFilter(def);
        if (cost === undefined) return false;
        const clauses = Array.isArray(filter.manaCostEquals)
            ? filter.manaCostEquals
            : [filter.manaCostEquals];
        if (!clauses.some((clause) => manaCostsEqual(cost, clause))) {
            return false;
        }
    }
    // CR 109.3 / 702.9a (issue #14332) — "a creature card with flying": a
    // card outside the battlefield has the abilities its definition prints.
    // No layer effect reaches it here, so the printed list is the whole answer.
    const abilities = def.staticAbilities ?? [];
    if (
        filter.hasAbility !== undefined &&
        !abilities.includes(filter.hasAbility)
    )
        return false;
    if (
        filter.excludeAbility !== undefined &&
        abilities.includes(filter.excludeAbility)
    )
        return false;
    // CR 702.34a — "with flashback", the hand-leg sibling of
    // `matchesCardFilter`'s `hasFlashback` branch, read off the printed
    // definition (this matcher holds no instance, so a granted flashback is
    // not seen here).
    if (filter.hasFlashback === true && def.flashback === undefined)
        return false;
    // issue #897 — OR ACROSS filter dimensions. A filter carrying ONLY `any`
    // (no other field set) must not fail open (match every hand card) — every
    // check above is skipped when its field is absent, so without this the
    // function fell straight through to `return true`.
    if (
        filter.any !== undefined &&
        !filter.any.some((clause) =>
            definitionMatchesFilter(def, clause, zone, sacrificeCandidates)
        )
    )
        return false;
    return true;
}

/** Whether a hand-leg filter's mana value is the spell's announced X
 *  (`manaValueEquals: { X: true }`, the Shoal cycle's "a black card with mana
 *  value X"). */
function readsAnnouncedX(filter: EffectCardFilter): boolean {
    const mv = filter.manaValueEquals;
    return typeof mv === "object" && "X" in mv && mv.X === true;
}

/** Whether `legs`' hand leg reads the spell's announced X (CR 107.3a). */
export function handLegReadsAnnouncedX(legs: CostLegs): boolean {
    return (legs.hand?.requirements ?? []).some((r) =>
        readsAnnouncedX(r.filter)
    );
}

/** CR 107.3a — "any X in [a spell's] alternative cost … equals the announced
 *  value": the hand leg with each `manaValueEquals: { X: true }` replaced by
 *  `chosenX`, so every matcher downstream compares a number. With no X
 *  announced yet (an affordability gate asking "could this be paid at all"),
 *  the field is dropped: any card the rest of the filter admits fixes an X
 *  equal to its own mana value. `legs` itself when nothing reads X. */
export function withAnnouncedX<T extends CostLegs>(
    legs: T,
    chosenX: number | undefined
): T {
    if (!legs.hand || !handLegReadsAnnouncedX(legs)) return legs;
    return {
        ...legs,
        hand: {
            ...legs.hand,
            requirements: legs.hand.requirements.map((r) => {
                if (!readsAnnouncedX(r.filter)) return r;
                const { manaValueEquals: _x, ...rest } = r.filter;
                return {
                    ...r,
                    filter:
                        chosenX === undefined
                            ? rest
                            : { ...rest, manaValueEquals: chosenX },
                };
            }),
        },
    };
}

/** The X values a caster can announce for a cast paying `legs`, when its
 *  hand leg reads the announced X: each distinct mana value among the hand
 *  cards the rest of the filter admits (CR 107.3a / 202.3e — a card in hand
 *  prices its own {X} as 0), ascending. `undefined` when no leg reads X. */
export function announceableXForHandLeg(
    player: PlayerState,
    legs: CostLegs,
    castInstanceId: string
): number[] | undefined {
    if (!handLegReadsAnnouncedX(legs)) return undefined;
    const values = new Set<number>();
    const open = withAnnouncedX(legs, undefined);
    const requirements = open.hand?.requirements ?? [];
    for (let i = 0; i < requirements.length; i++) {
        const cards = matchingHandCardsForAltCost(
            player,
            requirements[i].filter,
            castInstanceId
        );
        for (let j = 0; j < cards.length; j++) {
            const def = definitionOfHandCard(cards[j]);
            if (def) values.add(printedManaValue(def));
        }
    }
    const payable: number[] = [];
    values.forEach((x) => {
        if (canPayHandCost(player, withAnnouncedX(legs, x), castInstanceId))
            payable.push(x);
    });
    return payable.sort((a, b) => a - b);
}

/** The caster's hand cards matching an alt-cost hand requirement, excluding the
 *  cast card itself (it is on the stack, not in hand — CR 118.9) and any
 *  already-reserved card. */
export function matchingHandCardsForAltCost(
    player: PlayerState,
    filter: EffectCardFilter,
    excludeInstanceId: string,
    reserved: ReadonlySet<string> = new Set()
): CardInstanceState[] {
    return player.hand.filter(
        (c) =>
            c.id !== excludeInstanceId &&
            !reserved.has(c.id) &&
            handCardMatchesFilter(c, filter)
    );
}

/** Greedy affordability of the whole hand leg: can every requirement be covered
 *  from DISTINCT hand cards (CR 118.9)? Reserves cards in requirement order. */
export function canPayHandCost(
    player: PlayerState,
    altCost: CostLegs,
    excludeInstanceId: string
): boolean {
    if (!altCost.hand) return true;
    const reserved = new Set<string>();
    const reqList = altCost.hand.requirements;
    for (let j = 0; j < reqList.length; j++) {
        const req = reqList[j];
        const cands = matchingHandCardsForAltCost(
            player,
            req.filter,
            excludeInstanceId,
            reserved
        );
        if (cands.length < req.count) return false;
        for (let i = 0; i < req.count; i++) reserved.add(cands[i].id);
    }
    return true;
}

/** Whether `player` controls a permanent matching `filter`, read with live
 *  colours and supertypes. `casterId` anchors any `controller` clause in the
 *  filter to the caster, whichever side is being scanned. */
function controlsMatching(
    player: PlayerState,
    casterId: string,
    filter: PermanentFilter
): boolean {
    return player.battlefield.some((c) => {
        const view = { ...c, colors: STATIC_EFFECT_CTX.getColors(c) };
        return matchesPermanentFilter(view, filter, {
            selfControllerId: casterId,
            supertypesOf: liveSupertypesOf,
        });
    });
}

/** Whether an alt cost's cast-availability CONDITION holds (CR 118.9). No
 *  condition means always available. */
export function alternativeCostConditionMet(
    state: GameState,
    playerId: string,
    condition: AlternativeCostCondition | undefined
): boolean {
    if (!condition) return true;
    switch (condition.kind) {
        case "your-turn":
            return state.activePlayerId === playerId;
        case "not-your-turn":
            return state.activePlayerId !== playerId;
        case "control":
            return controlsMatching(
                getPlayer(state, playerId),
                playerId,
                condition.filter
            );
        // CR 118.9 — "If an opponent controls an Island …" (the Legate
        // cycle): the same board predicate read on each opponent's side.
        case "opponent-control":
            return state.players.some(
                (p) =>
                    p.id !== playerId &&
                    controlsMatching(p, playerId, condition.filter)
            );
        // CR 118.9 — two predicates joined by a printed "and" both hold. An
        // empty conjunction fails closed rather than holding vacuously.
        case "all":
            return (
                condition.of.length > 0 &&
                condition.of.every((c) =>
                    alternativeCostConditionMet(state, playerId, c)
                )
            );
        // Issue #790 (Once Upon a Time) — "If this spell is the first spell
        // you've cast this game, you may cast it without paying its mana
        // cost." Reads the lifetime per-player tally (never reset, unlike
        // `spellsCastThisTurn`), pre-increment like every other variant here.
        case "first-spell-this-game": {
            const player = getPlayer(state, playerId);
            return (player.spellsCastThisGame ?? 0) === 0;
        }
        // CR 118.9 — "If you have no land cards in hand": no hand card
        // matches the filter. No cast-card exclusion: this predicate has no
        // spell id, and a condition the spell itself satisfies is a misread.
        case "no-hand-cards":
            return (
                matchingHandCardsForAltCost(
                    getPlayer(state, playerId),
                    condition.filter,
                    ""
                ).length === 0
            );
        // CR 702.137a — Spectacle: "if an opponent lost life this turn", off
        // the CR 119.3 per-turn tally `recordLifeLost` keeps. A loss of zero
        // never reaches the tally, so any positive entry is a real loss.
        case "opponent-lost-life-this-turn":
            return state.players.some(
                (p) =>
                    p.id !== playerId &&
                    (state.lifeLostThisTurn?.[p.id] ?? 0) > 0
            );
        // CR 118.9 — "If an opponent cast N or more spells this turn": one
        // opponent's own cast tally reaches N. Only a cast advances it, so a
        // copy (CR 707.10) never counts and a countered spell still does.
        case "opponent-cast-spells-this-turn":
            return state.players.some(
                (p) =>
                    p.id !== playerId &&
                    (p.spellsCastThisTurn ?? 0) >= condition.min
            );
        // CR 118.9 — "If an opponent had N or more cards put into their
        // graveyard from anywhere this turn": one opponent's own arrival tally
        // reaches N, whether or not the cards are still there.
        case "opponent-cards-put-into-graveyard-this-turn":
            return state.players.some(
                (p) =>
                    p.id !== playerId &&
                    (p.cardsPutIntoGraveyardThisTurn ?? 0) >= condition.min
            );
    }
}

/** Whether the caster can currently pay this alternative cost in full (CR
 *  118.9): the cast condition holds, the caster controls enough matching
 *  permanents (permanent leg), has enough life (life leg), and has enough
 *  matching hand cards (hand leg). `castInstanceId` is the spell being cast (it
 *  can't pay for its own hand cost). */
export function canPayAlternativeCost(
    state: GameState,
    playerId: string,
    altCost: AlternativeCost,
    castInstanceId?: string,
    /** The X announced for the cast, read by a hand leg naming it (CR
     *  107.3a); absent, any X the hand can meet will do. */
    chosenX?: number
): boolean {
    if (!alternativeCostConditionMet(state, playerId, altCost.condition)) {
        return false;
    }
    const player = getPlayer(state, playerId);
    // CR 118.9 / 118.3 — the GRAVEYARD leg. Its `"return"` action is a
    // may-pay-only shape (the cast pipeline has no picker for it), so it fails
    // CLOSED (never offered) rather than casting for free; the `"exile"`
    // action is affordable while enough matching cards sit in the graveyard.
    if (
        altCost.graveyard &&
        !altCostGraveyardExileCards(player, altCost, castInstanceId ?? "")
    ) {
        return false;
    }
    // CR 701.59b — a player unable to exile cards with total mana value N or
    // greater "can't choose to collect evidence", so the variant is never
    // offered. The cast card itself never counts (CR 601.2a).
    if (
        altCost.collectEvidence !== undefined &&
        !canCollectEvidence(
            player.graveyard,
            altCost.collectEvidence,
            castInstanceId ?? ""
        )
    ) {
        return false;
    }
    if (altCostHasPermanentLeg(altCost)) {
        const need = altCostPermanentCardinal(altCost);
        // CR 118 — a summed-power THRESHOLD leg has no fixed cardinal and the
        // alt-cost picker cannot express one, so such a cost is not payable
        // here. Fail CLOSED (never offered) rather than throw: this predicate
        // runs on a client render path via `affordableAlternativeCosts`.
        if (need === undefined) return false;
        if (matchingPermanentsForAltCost(player, altCost).length < need) {
            return false;
        }
    }
    // CR 119.4 — a life payment is legal only if the life total is at least the
    // amount paid.
    // A graveyard permission's own life is owed on top of it (CR 118.9d).
    if (altCost.life !== undefined) {
        const card = player.graveyard.find((c) => c.id === castInstanceId);
        const owed =
            altCost.life +
            (card
                ? permissionAdditionalLife(state, playerId, card, {
                      alternativeCostId: altCost.id,
                  })
                : 0);
        if (player.life < owed) return false;
    }
    if (
        altCost.hand &&
        !canPayHandCost(
            player,
            withAnnouncedX(altCost, chosenX),
            castInstanceId ?? ""
        )
    ) {
        return false;
    }
    return true;
}

/** The graveyard cards an alternative cost's GRAVEYARD exile leg takes (CR
 *  118.9 / 701.13): the `count` TOPMOST cards of the payer's graveyard matching
 *  the leg's filter, read with their graveyard characteristics (CR 113.6c),
 *  top first. CR 404.2 — the graveyard is an ordered pile whose top is the
 *  LAST array element, so the scan runs from the end; a non-matching card
 *  above a matching one is passed over ("the top three black cards" are the
 *  three topmost black cards). Deterministic — the payer picks nothing.
 *
 *  `undefined` when the leg cannot be paid: fewer than `count` matching
 *  cards, or a `"return"` leg (may-pay-only). `[]` when the cost has no
 *  graveyard leg. The cast card (`castInstanceId`) is never one of them: CR
 *  601.2a moves it to the stack before costs are paid (CR 601.2h). Typed on
 *  the structural card shape the shared matcher reads, so the client's
 *  projected graveyard (a public zone, CR 400.2) prices the leg through this
 *  same function (ADR 0074). */
export function altCostGraveyardExileCards<
    T extends { id: string; card: { id?: string } },
>(
    player: { graveyard: readonly T[] },
    altCost: CostLegs,
    castInstanceId: string
): T[] | undefined {
    const leg = altCost.graveyard;
    if (!leg) return [];
    if (leg.action !== "exile") return undefined;
    return topMatchingGraveyardCards(
        player.graveyard,
        leg.filter,
        leg.count,
        castInstanceId
    );
}

/** The `count` TOPMOST cards of `graveyard` matching `filter`, top first,
 *  skipping `excludeInstanceId`; `undefined` when fewer match. CR 404.2 — the
 *  last array element is the top of the pile. The one positional scan both
 *  the affordability gate and the payment (`castExileCostPickIds`) read. */
function topMatchingGraveyardCards<
    T extends { id: string; card: { id?: string } },
>(
    graveyard: readonly T[],
    filter: EffectCardFilter,
    count: number,
    excludeInstanceId: string
): T[] | undefined {
    const picked: T[] = [];
    for (let i = graveyard.length - 1; i >= 0; i--) {
        if (picked.length === count) break;
        const card = graveyard[i];
        if (card.id === excludeInstanceId) continue;
        if (handCardMatchesFilter(card, filter, "graveyard")) {
            picked.push(card);
        }
    }
    return picked.length === count ? picked : undefined;
}

/** CR 601.2h — the card ids a cast's answered graveyard-exile picker pays
 *  with, read at PAYMENT: the player's picks, or for a POSITIONAL cost
 *  (`topMatching`, an alternative cost's graveyard exile leg) the topmost
 *  matching cards of the pile AS IT IS NOW — re-derived, because a mana
 *  ability activated while the cast was parked can have changed it.
 *  `undefined` when the positional cost can no longer be paid (the commit is
 *  stale) or the picker is unanswered. */
export function castExileCostPickIds(
    player: PlayerState,
    choice: NonNullable<PendingCast["exileFromGraveyardChoice"]>
): string[] | undefined {
    if (!choice.pickedCardIds) return undefined;
    if (!choice.topMatching) return choice.pickedCardIds;
    return topMatchingGraveyardCards(
        player.graveyard,
        choice.topMatching,
        choice.count,
        choice.excludeInstanceId
    )?.map((c) => c.id);
}

/** Fold an alternative cost's GRAVEYARD exile leg (CR 118.9 / 601.2h) into the
 *  cast's graveyard-exile picker, PRE-FILLED with the deterministic top-N
 *  selection (`altCostGraveyardExileCards`) and marked POSITIONAL
 *  (`topMatching`). It rides the `exileFromGraveyardChoice` slot the
 *  flashback / escape / delve exile costs use, so every commit path pays it
 *  through `commitCast`, which re-derives the top-N at payment
 *  (`castExileCostPickIds`) and goes stale when it can no longer be paid. Returns
 *  `existing` untouched when the cost has no graveyard leg. Throws when the
 *  leg cannot be paid (affordability is gated upstream by
 *  `canPayAlternativeCost`; this is defence in depth) or when the slot is
 *  already taken — CR 118.9a forbids a second alternative cost on a
 *  flashback / escape cast, and no shipped card pairs delve with this leg. */
export function withAlternativeCostGraveyardExile(
    player: PlayerState,
    altCost: (CostLegs & Pick<AlternativeCost, "collectEvidence">) | undefined,
    castInstanceId: string,
    existing: PendingCast["exileFromGraveyardChoice"]
): PendingCast["exileFromGraveyardChoice"] {
    // CR 701.59a — the COLLECT EVIDENCE leg rides the same picker slot, in its
    // unpicked `minTotalManaValue` mode (`gre/collectEvidence.ts`).
    return withCollectEvidenceExile(
        player.graveyard,
        altCost,
        castInstanceId,
        withPositionalGraveyardExile(player, altCost, castInstanceId, existing)
    );
}

/** The positional half of {@link withAlternativeCostGraveyardExile}: the
 *  `CostLegs.graveyard` exile leg's deterministic top-N pick. */
function withPositionalGraveyardExile(
    player: PlayerState,
    altCost: CostLegs | undefined,
    castInstanceId: string,
    existing: PendingCast["exileFromGraveyardChoice"]
): PendingCast["exileFromGraveyardChoice"] {
    const leg = altCost?.graveyard;
    if (!leg) return existing;
    const cards = altCostGraveyardExileCards(
        player,
        { graveyard: leg },
        castInstanceId
    );
    if (!cards) {
        throw new Error(
            "Not enough matching cards in your graveyard to pay the alternative cost"
        );
    }
    if (existing) throw new Error("These costs cannot be paid together");
    return {
        count: cards.length,
        excludeInstanceId: castInstanceId,
        pickedCardIds: cards.map((c) => c.id),
        topMatching: leg.filter,
    };
}

/** Look up a card's alternative cost by id, or `undefined` if the card has no
 *  such variant. CR 702.74 — also resolves `def.evoke` (the Evoke cost lives
 *  in its own dedicated field, not `alternativeCosts[]`, so the caster's
 *  chosen alt cost can be IDENTIFIED as "the evoke one" by reference equality
 *  at cast commit — see the doc on `CardDefinition.evoke`), matched by its own
 *  `id` exactly like any array entry. CR 702.109 — same treatment for
 *  `def.dash` (see `CardDefinition.dash`), and CR 702.185 for `def.warp`. */
export function getAlternativeCost(
    def: CardDefinition | undefined,
    altCostId: string
): AlternativeCost | undefined {
    if (def?.evoke?.id === altCostId) return def.evoke;
    if (def?.dash?.id === altCostId) return def.dash;
    // CR 702.185a — same treatment for `def.warp` ("casting a spell for its
    // warp cost follows the rules for paying alternative costs in rules 601.2b
    // and 601.2f-h"). See `CardDefinition.warp`.
    if (def?.warp?.id === altCostId) return def.warp;
    // CR 702.176a — same treatment for `def.impending` ("casting a spell for
    // its impending cost follows the rules for paying alternative costs in
    // rules 601.2b and 601.2f–h"). See `CardDefinition.impending`.
    if (def?.impending?.id === altCostId) return def.impending;
    // CR 702.103a — same treatment for `def.bestow` ("casting a spell using
    // its bestow ability follows the rules for paying alternative costs").
    if (def?.bestow?.id === altCostId) return def.bestow;
    // CR 702.96a — same treatment for `def.overload` ("casting a spell using
    // its overload ability follows the rules for paying alternative costs in
    // rules 601.2b and 601.2f–h").
    if (def?.overload?.id === altCostId) return def.overload;
    // CR 702.119a — same treatment for `def.emerge` ("casting a spell using
    // its emerge ability follows the rules for paying alternative costs in
    // rules 601.2b and 601.2f–h").
    if (def?.emerge?.id === altCostId) return def.emerge;
    // CR 702.37a — the morph face-down cast ("pay {3} rather than pay its mana
    // cost … This follows the rules for paying alternative costs"). Unlike
    // every branch above it is SYNTHESIZED, not a field the card declares: the
    // {3} belongs to the rule, so no card can state it differently. See
    // `morphCastAlternativeCost` (convex/gre/morph.ts).
    if (def?.morph && altCostId === MORPH_CAST_ALT_COST_ID) {
        return morphCastAlternativeCost(def);
    }
    // CR 716.3 — the Adventure cast option, likewise SYNTHESIZED rather than
    // declared: the cost is the inset half's own printed cost, read off the
    // registered twin (`gre/adventure.ts`), so no card can state it apart from
    // the half it casts.
    if (isAdventureCastId(def, altCostId)) {
        return adventureCastAlternativeCost(def);
    }
    // CR 709.3 — a split half's cast option, SYNTHESIZED in the same way: the
    // cost is the half's own printed cost, read off the registered twin
    // (`gre/splitCast.ts`), so no card can state it apart from the half it
    // casts.
    const splitSide = isSplitCastId(def, altCostId);
    if (splitSide) {
        return splitCastAlternativeCost(def, splitSide);
    }
    // CR 712.8b — a modal back face's cast option, SYNTHESIZED in the same
    // way off the registered twin (`gre/modalBackCast.ts`).
    if (isModalBackCastId(def, altCostId)) {
        return modalBackCastAlternativeCost(def);
    }
    return def?.alternativeCosts?.find((a) => a.id === altCostId);
}

/** The alternative costs of a hand card the caster can currently AFFORD
 *  (CR 118.9). Used to keep "cast" legal when the mana cost can't be paid but an
 *  alternative can. CR 702.74 — also offers `def.evoke` (Evoke IS an
 *  alternative cost, CR 702.74a: "casting a spell for its evoke cost follows
 *  the rules for paying alternative costs in rules 601.2b and 601.2f–h"),
 *  gated by the SAME `canPayAlternativeCost` affordability check as every
 *  other alt cost. CR 702.109 — also offers `def.dash` (Dash's cast permission
 *  is likewise CR 118.9 infra, 702.109a).
 *  CR 702.185 — Warp's is the same, `def.warp`, on the same terms.
 *  NOTE: `canPayAlternativeCost` checks
 *  only the condition/permanent/life/hand legs — Dash's `mana` leg is NOT
 *  checked here (a dash cost is always "offered"; its mana affordability is
 *  checked separately by `convex/gre/rules.ts`'s "cast" legality gate, the
 *  same way the printed mana cost's affordability is checked independently of
 *  which cast options the UI offers). */
export function affordableAlternativeCosts(
    state: GameState,
    player: PlayerState,
    card: CardInstanceState
): AlternativeCost[] {
    const cardId = (card.card as { id?: string }).id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    if (!def) return [];
    const morphCast = morphCastAlternativeCost(def);
    // CR 716.3 / 716.3d — instance-aware: the option is withdrawn on a card
    // exiled by its OWN Adventure (`adventureCastOptionFor`).
    const adventureCast = adventureCastOptionFor(card, {
        state,
        casterId: player.id,
    });
    // CR 709.3 — BOTH half options, and they are the card's WHOLE cast menu:
    // "a player chooses which half of a split card they are casting before
    // putting it onto the stack", so there is no printed cast beside them
    // (`offersPrintedCast`, read by every other offering surface).
    const splitCasts = splitCastOptionsFor(card);
    const variants = [
        ...splitCasts,
        // CR 712.8b — the back face of a modal double-faced card, BESIDE the
        // printed (front-face) cast rather than instead of it — outside the
        // hand only where the licence reaches that face (CR 712.8c).
        ...modalBackCastOptionsFor(
            card,
            modalBackCastLicensed(state, player, card, card.zone, player.id)
        ),
        ...(def.alternativeCosts ?? []),
        ...(def.evoke ? [def.evoke] : []),
        ...(def.dash ? [def.dash] : []),
        // CR 702.185a — Warp IS an alternative cost, on Dash's terms in every
        // respect but ONE: "you may cast this card FROM YOUR HAND by paying
        // [cost] rather than its mana cost". Dash (702.109a) and Evoke
        // (702.74a) name no zone and are deliberately zone-blind here; Warp
        // names one, and the omission is not cosmetic — a warp-exiled card
        // re-cast for its WARP cost would re-stamp `warped`, re-schedule the
        // end-step exile and re-open the recast window, i.e. a permanent
        // rented for {R} a turn, forever. The same gate is applied at the two
        // commit sites (`isWarpCost`, `convex/game.ts`) and in the Bot's
        // enumerator (`gre/moves.ts`), because each of them decides the cast
        // independently of this list.
        ...(def.warp && card.zone === "hand" ? [def.warp] : []),
        // CR 702.176a — Impending names no zone, so it is offered on Dash's
        // zone-blind terms.
        ...(def.impending ? [def.impending] : []),
        // CR 702.103a — Bestow IS an alternative cost, offered on the same
        // terms. CR 601.2c / 702.103b adds one gate the other variants don't
        // need: a bestowed cast is an AURA spell and so requires a legal
        // target, and a mode with no legal target must not be offered (the
        // click would hard-reject at `announceCast`). `hasLegalBestowHost`
        // (`convex/gre/bestow.ts`) is that gate.
        ...(def.bestow && hasLegalBestowHost(state) ? [def.bestow] : []),
        // CR 702.96a — Overload IS an alternative cost, offered on the same
        // terms. It needs no legal-target gate of the kind Bestow's entry above
        // has, because CR 702.96b says an overloaded spell
        // "won't require any targets": the mode is
        // castable with an empty board — it simply affects nothing (CR 608.2 —
        // the spell does as much as it can), exactly as a Wrath resolving into
        // no creatures does. Its mana leg's affordability is the "cast"
        // legality gate's job, like Dash's and morph's.
        ...(def.overload ? [def.overload] : []),
        // CR 702.119a — Emerge IS an alternative cost, offered on the same
        // terms: `canPayAlternativeCost` requires a permanent its sacrifice
        // leg can take. Its mana leg is not checked here for the reason
        // Dash's isn't — the "cast" legality gate (`gre/rules.ts`) prices it,
        // with the largest reduction a victim could buy (`gre/emerge.ts`).
        ...(def.emerge ? [def.emerge] : []),
        // CR 702.37a — the morph face-down cast, offered on the same terms.
        // Its {3} mana leg is not checked here for exactly the reason Dash's
        // isn't (see the doc above): affordability of a MANA leg is the "cast"
        // legality gate's job (`convex/gre/rules.ts`), not the cast-option
        // picker's. Offered from ANY zone the card could be cast from, per CR
        // 702.37a ("functions in any zone from which you could play the card").
        ...(morphCast ? [morphCast] : []),
        // CR 716.3 — "as a player plays an adventurer card, the player chooses
        // whether they play the card normally or as an Adventure." That choice
        // is announced on the CR 601.2b channel every other row here uses, so
        // it is one more cast option rather than a second casting path
        // (ADR 0120 §3). Its mana leg is the twin's printed cost and is not
        // checked here for the same reason Dash's and morph's are not:
        // affordability of a MANA leg is the "cast" legality gate's job
        // (`gre/rules.ts`).
        //
        // CR 723.3 is why this reads the KIND rather than the field's presence
        // — a preparation card "can never be cast" with its inset
        // characteristics, and `adventureCastAlternativeCost` answers only for
        // `kind: "adventure"`.
        ...(adventureCast ? [adventureCast] : []),
    ];
    if (variants.length === 0) return [];
    return variants.filter((a) =>
        canPayAlternativeCost(state, player.id, a, card.id)
    );
}

/** Build the player-chosen PERMANENT-cost selection for an alternative cost's
 *  permanent leg at cast commit (CR 601.2h / 118.9). Returns `undefined` when
 *  the alt cost has no permanent leg (a pure life / hand cost). The requirement
 *  is the alt cost's filter × count, tagged with its terminal `action`
 *  (return → hand / sacrifice → graveyard). `autoResolveFungible` pre-fills the
 *  picks when the choice isn't real; otherwise the selection is incomplete and
 *  the caller parks the cast until the player picks (via `selectSacrifice`). */
export function buildAlternativeCostChoice(
    state: GameState,
    playerId: string,
    altCost: CostLegs,
    reason: string
): SacrificeSelection | undefined {
    return buildCostLegsPermanentChoice(
        state,
        playerId,
        [{ legs: altCost }],
        reason
    );
}

/** Build the ONE player-chosen PERMANENT-cost selection covering SEVERAL cost
 *  legs paid by the same payment (CR 601.2f / 601.2h): the chosen alternative
 *  cost's permanent leg (CR 118.9) plus every paid Kicker's permanent legs
 *  (CR 702.33a, ADR 0079). The generalized form `buildAlternativeCostChoice`
 *  delegates to — a Kicker is ADDITIVE, so its legs join the same selection
 *  instead of replacing it.
 *
 *  Every contributing leg must agree on the terminal `action` (the action rides
 *  on the SELECTION, not the requirement), and a disagreeing merged set THROWS
 *  here. `resolveKickerPayments` reconciles kicker-vs-kicker only, so it cannot
 *  see an alternative cost's `return` leg meeting a Kicker's `sacrifice` one;
 *  letting the first leg's action win would silently bounce a permanent that
 *  should have been sacrificed. The reconciliation belongs where the legs are
 *  MERGED — unreachable from any printed card today, fail-closed regardless.
 *  `explicit` entries are never auto-resolved and MUST be declared last —
 *  `autoResolveFungible` stops at the first one, since picks are allocated to
 *  requirements greedily in order. */
export function buildCostLegsPermanentChoice(
    state: GameState,
    playerId: string,
    entries: { legs: CastCostLegs; explicit?: boolean }[],
    reason: string
): SacrificeSelection | undefined {
    const requirements: SacrificeRequirement[] = [];
    let action: "return" | "sacrifice" | undefined;
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const leg = entry.legs.permanent;
        if (!leg) continue;
        // CR 118 — no picker for a threshold leg; `canPayAlternativeCost` already
        // refuses one, so this is the same fail-closed answer as "no permanent
        // leg" rather than a throw on a path the client also walks.
        const count = altCostPermanentCardinal(entry.legs);
        if (count === undefined) continue;
        // CR 702.78a / 701.68a — a tap or blight leg's action rides on its
        // REQUIREMENT: its pick stays on the battlefield, so it never
        // disagrees with a leg that gives its permanents up.
        if (leg.action !== "tap" && leg.action !== "blight") {
            if (action !== undefined && action !== leg.action) {
                throw new Error("These costs cannot be paid together");
            }
            action = leg.action;
        }
        requirements.push({
            filter: leg.filter,
            count,
            ...(entry.explicit ? { explicit: true } : {}),
            ...(leg.action === "tap" ? { action: "tap" as const } : {}),
            ...(leg.action === "blight"
                ? { action: "blight" as const, counters: leg.counters }
                : {}),
        });
    }
    if (requirements.length === 0) return undefined;
    const selection: SacrificeSelection = {
        playerId,
        reason,
        requirements,
        picked: [],
        action: action ?? "sacrifice",
    };
    autoResolveFungible(state, selection);
    return selection;
}

/** CR 601.2f / 118.5 affordability of SEVERAL cost legs' permanent legs paid
 *  together: can the payer cover every leg's requirement from DISTINCT
 *  permanents? Threshold legs (`{ minTotalPower }`) have no alternative/kicker
 *  picker and read as unpayable, matching `altCostPermanentCardinal`'s
 *  fail-closed answer. `alongside` is what the same payment already owes ahead
 *  of these legs (the cast's own additional-cost sacrifices) and `leading` the
 *  alternative cost owed ahead of that, reserved in the order the selection
 *  allocates its picks. */
export function canAffordCostLegsPermanents(
    state: GameState,
    playerId: string,
    legs: CastCostLegs[],
    alongside: readonly SacrificeRequirement[] = [],
    leading?: CastCostLegs
): boolean {
    const requirements: SacrificeRequirement[] = [];
    const reserve = (leg: CastCostLegs): boolean => {
        if (!leg.permanent) return true;
        const count = altCostPermanentCardinal(leg);
        if (count === undefined) return false;
        requirements.push({ filter: leg.permanent.filter, count });
        return true;
    };
    if (leading && !reserve(leading)) return false;
    requirements.push(...alongside);
    if (!legs.every(reserve)) return false;
    if (requirements.length === 0) return true;
    return canAffordSacrifice(state, playerId, requirements);
}

/** Build the HAND-cost picker for an alternative cost's hand leg at cast commit
 *  (CR 601.2h / 118.9). Returns `undefined` when there is no hand leg. The
 *  picks are pre-filled (`pickedCardIds`) when the choice is forced (each
 *  requirement's matching hand cards exactly meet the count); otherwise
 *  `pickedCardIds` is left undefined and the caller parks the cast until the
 *  player picks (via `selectCastAlternativeHandCost`). */
export function buildAlternativeCostHandChoice(
    player: PlayerState,
    altCost: CostLegs,
    castInstanceId: string
): CastHandCostChoice | undefined {
    return buildCostLegsHandChoice(player, [altCost], castInstanceId);
}

/** The cast's in-progress hand-cost picker (`PendingCast.alternativeCostHandChoice`). */
export type CastHandCostChoice = {
    action: "exile" | "discard";
    requirements: { filter: EffectCardFilter; count: number }[];
    excludeInstanceId: string;
    pickedCardIds?: string[];
};

/** Build the ONE HAND-cost picker covering SEVERAL cost legs paid by the same
 *  payment (CR 601.2f / 601.2h): the chosen alternative cost's hand leg
 *  (CR 118.9 — Force of Will's "exile a blue card") plus every paid Kicker's
 *  hand legs (CR 702.33a — the mana-plus-discard Kicker, ADR 0079). The
 *  generalized form `buildAlternativeCostHandChoice` delegates to.
 *
 *  Every contributing leg must agree on the terminal `action` (exile vs discard
 *  rides on the PICKER, not the requirement), and a disagreeing merged set
 *  THROWS — the hand-leg twin of the permanent-leg reconciliation above: an
 *  alternative cost's `exile` leg meeting a Kicker's `discard` one would
 *  otherwise silently send a card to the wrong zone. Not reachable from any
 *  printed card. Requirements concatenate in leg order, so the AUTHORING
 *  CONSTRAINT on
 *  `CostLegs.hand` (most restrictive requirement first) extends across legs. */
export function buildCostLegsHandChoice(
    player: PlayerState,
    legs: Pick<CostLegs, "hand">[],
    castInstanceId: string
): CastHandCostChoice | undefined {
    const requirements: { filter: EffectCardFilter; count: number }[] = [];
    let action: "exile" | "discard" | undefined;
    for (let i = 0; i < legs.length; i++) {
        const leg = legs[i];
        if (!leg.hand) continue;
        if (action !== undefined && action !== leg.hand.action) {
            throw new Error("These costs cannot be paid together");
        }
        action = leg.hand.action;
        const rList = leg.hand.requirements;
        for (let j = 0; j < rList.length; j++) {
            const r = rList[j];
            // Issue #2267 — requirements with the SAME filter merge into one
            // (counts summed): a cost paid N times (escalate per extra mode,
            // a Multikicker hand leg) is one "discard N cards", so the forced
            // check below sees N candidates for a count of N and auto-resolves
            // instead of parking a picker with nothing to choose.
            const key = JSON.stringify(r.filter);
            const same = requirements.find(
                (q) => JSON.stringify(q.filter) === key
            );
            if (same) same.count += r.count;
            else requirements.push({ filter: r.filter, count: r.count });
        }
    }
    if (requirements.length === 0 || action === undefined) return undefined;
    const choice = {
        action,
        requirements,
        excludeInstanceId: castInstanceId,
    };
    // Auto-resolve when the whole hand cost is forced (each requirement's
    // matching cards, allocated greedily, exactly meet its count — no real
    // choice, Arena-UX auto-resolve).
    const reserved = new Set<string>();
    const forcedPicks: string[] = [];
    let forced = true;
    for (let i = 0; i < requirements.length; i++) {
        const req = requirements[i];
        const cands = matchingHandCardsForAltCost(
            player,
            req.filter,
            castInstanceId,
            reserved
        );
        if (cands.length === req.count) {
            for (let j = 0; j < cands.length; j++) {
                const c = cands[j];
                reserved.add(c.id);
                forcedPicks.push(c.id);
            }
        } else {
            forced = false;
            break;
        }
    }
    if (forced) {
        return { ...choice, pickedCardIds: forcedPicks };
    }
    return choice;
}

/** Validate a player's hand-cost picks against the alt cost's requirements
 *  (CR 118.9): exactly the required total, all distinct, in the caster's hand,
 *  not the cast card, and collectively coverable by the requirement filters
 *  (greedy distinct allocation). Throws on any violation; returns silently when
 *  legal. Pure (no ctx) so it is unit-tested directly. */
export function validateAlternativeHandCostPicks(
    player: PlayerState,
    choice: {
        requirements: { filter: EffectCardFilter; count: number }[];
        excludeInstanceId: string;
    },
    cardInstanceIds: string[]
): void {
    const total = choice.requirements.reduce((a, r) => a + r.count, 0);
    if (cardInstanceIds.length !== total) {
        throw new Error(`Must give up exactly ${total} card(s) from your hand`);
    }
    if (new Set(cardInstanceIds).size !== cardInstanceIds.length) {
        throw new Error("Duplicate card selected for the alternative cost");
    }
    for (let i = 0; i < cardInstanceIds.length; i++) {
        const id = cardInstanceIds[i];
        if (id === choice.excludeInstanceId) {
            throw new Error("Can't use the spell itself to pay its own cost");
        }
        if (!player.hand.some((c) => c.id === id)) {
            throw new Error("Selected card is not in your hand");
        }
    }
    // Greedy match: assign each requirement `count` cards from the remaining
    // picks that match its filter.
    const remaining = new Set(cardInstanceIds);
    const reqList = choice.requirements;
    for (let i = 0; i < reqList.length; i++) {
        const req = reqList[i];
        let need = req.count;
        const idList = [...remaining];
        for (let j = 0; j < idList.length; j++) {
            const id = idList[j];
            if (need <= 0) break;
            const card = player.hand.find((c) => c.id === id);
            if (card && handCardMatchesFilter(card, req.filter)) {
                remaining.delete(id);
                need -= 1;
            }
        }
        if (need > 0) {
            throw new Error(
                "Selected cards do not match the alternative cost filter"
            );
        }
    }
}

/** Look up the definition of a hand card (for a resolved characteristic read).
 *  Small re-export so callers needn't import `../cards` directly. */
export function definitionOfHandCard(
    card: CardInstanceState
): CardDefinition | undefined {
    const cardId = (card.card as { id?: string }).id;
    return cardId ? getDefinition(cardId) : undefined;
}
