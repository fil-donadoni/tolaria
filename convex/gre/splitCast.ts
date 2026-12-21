// CR 709.3 — casting ONE HALF of a split card (ADR 0121).
//
// "A player chooses which half of a split card they are casting before putting
// it onto the stack." That choice is announced the way every other cast choice
// is (CR 601.2b): as an `alternativeCostId`, the ONE string that says which
// cast option was taken. A board permission's free cast of a half carries the
// half's id inside its own (`castPermissionAltCostId.ts`, CR 118.9a), so the
// readers here see the face through it. `gre/castPermissions.ts` names its five consumers as
// an invariant — the timing gate, the cast-option list, `announceCast`,
// `enumerateCastMoves`, the client picker — and a second channel would
// duplicate exactly that drift surface (the argument `adventure.ts` records
// for CR 715.3, unchanged here).
//
// Where split DIFFERS from every other cast mode, and the only place it does:
//
//   * CR 709.3a — "ONLY the chosen half is evaluated to see if it can be cast.
//     Only that half is considered to be put onto the stack." Same shape as
//     715.3a, same answer: the `subject` member of `CAST_MODE_CENSUS`
//     (`castMode.ts`), so timing, affordability and targeting all judge the
//     TWIN, before any stack item exists.
//   * CR 709.3 puts the choice BEFORE the card reaches the stack, so there is
//     no cast that ever puts the combined object there. A split card offers
//     two half options and NO printed cast — `offersPrintedCast`
//     (`cards/splitCard.ts`) is what every offering surface reads, and the
//     reason it is a predicate on the definition rather than a conditional per
//     surface is that a surface that forgot it would offer a `{G}{W}` cast
//     resolving to neither half.
//   * CR 709.4 — "in every zone except the stack, the characteristics of a
//     split card are those of its two halves combined." So the identity swap
//     is scoped to the stack item and the parent id is retained for the
//     revert, exactly as `adventureOf` retains it for CR 715.4.

import { tryGetDefinition } from "../cards";
import {
    isPermanentSplitCard,
    lockStateDefinitionId,
    offersPrintedCast,
    SPLIT_HALF_SIDES,
    splitHalfDefinitionId,
    splitSideOfDefinitionId,
    unlockedSidesOfPresentedId,
    type SplitCastSide,
    type SplitHalfSide,
} from "../cards/splitCard";
import { fusedSplitDefinitionId, hasFuse } from "../cards/fusedSplit";
import type { AlternativeCost, CardDefinition } from "../cards/types";
import type { CardInstanceState } from "./state/declarations";
import { faceChoiceComponent } from "./castPermissionAltCostId";

export type { SplitCastSide };

/** Every split cast, in menu order: left, right, then the fused spell. */
export const SPLIT_CAST_SIDES: readonly SplitCastSide[] = [
    ...SPLIT_HALF_SIDES,
    "fused",
];

/** Namespace prefix per side for the `alternativeCostId` that announces a split
 *  half's cast. Mirrors `ADVENTURE_CAST_ALT_COST_PREFIX`'s shape so the
 *  namespaced spaces and the card-declared one cannot collide.
 *
 *  `Record<SplitHalfSide, …>` rather than two constants: a side added to the
 *  union cannot compile without its own prefix, and every scan below iterates
 *  the record instead of naming "left" and "right" a second time. */
export const SPLIT_CAST_ALT_COST_PREFIX: Record<SplitCastSide, string> = {
    left: "split-left:",
    right: "split-right:",
    fused: "split-fused:",
};

/** The `alternativeCostId` that announces `def`'s `side` half. Carries the
 *  PARENT's id, because that is what a search `Move` transports and what the
 *  stamp needs to resolve the twin. */
export function splitCastAltCostId(
    def: CardDefinition,
    side: SplitCastSide
): string {
    return `${SPLIT_CAST_ALT_COST_PREFIX[side]}${def.id}`;
}

/** The side `altCostId` announces, or `undefined` when it addresses something
 *  other than a split half's cast. Id-shape only — {@link isSplitCastId} is
 *  the fail-closed form that also proves the card HAS that half.
 *
 *  CR 709.3 / 118.9 — a board permission's free cast of one half carries the
 *  half's id inside its own (`castPermissionAltCostId.ts`), so the half is
 *  read off the face component: the same side whether the half is paid for or
 *  cast free. */
export function splitSideOfAltCostId(
    altCostId: string | undefined
): SplitCastSide | undefined {
    const faceId = faceChoiceComponent(altCostId);
    if (faceId === undefined) return undefined;
    return SPLIT_CAST_SIDES.find((side) =>
        faceId.startsWith(SPLIT_CAST_ALT_COST_PREFIX[side])
    );
}

/** CR 709.3b — the twin `CardDefinition` for `def`'s `side` half, or
 *  `undefined` when the card has no such half. Resolved through the registry,
 *  never rebuilt: the twin was registered at hydration
 *  (`preloadDefinitions`), so this is the same object every other def-derived
 *  reader sees. */
export function splitTwin(
    def: CardDefinition | undefined,
    side: SplitCastSide
): CardDefinition | undefined {
    if (!def?.splitHalves) return undefined;
    // CR 702.102b — the fused split spell is its own registered twin
    // (`cards/fusedSplit.ts`), present only for a card that has fuse.
    if (side === "fused") {
        if (!hasFuse(def)) return undefined;
        return tryGetDefinition(fusedSplitDefinitionId(def.id)) ?? undefined;
    }
    return tryGetDefinition(splitHalfDefinitionId(def.id, side)) ?? undefined;
}

/** CR 709.3 — the synthesized cast option for one half, or `undefined` for a
 *  card that has none.
 *
 *  The cost IS the half's printed mana cost, so this is not a discount: it is
 *  an alternative cost in the CR 118.9 sense only because the engine has one
 *  channel for "this cast announces something other than the printed spell".
 *  Keyed on the twin actually being registered — a card whose twin failed to
 *  hydrate offers no option at all rather than one that cannot resolve. */
export function splitCastAlternativeCost(
    def: CardDefinition | undefined,
    side: SplitCastSide
): AlternativeCost | undefined {
    const twin = splitTwin(def, side);
    if (!twin) return undefined;
    return {
        id: splitCastAltCostId(def!, side),
        // The picker row names the half being cast — the one thing the player
        // is choosing. `alt-cost-picker.tsx` renders `description` verbatim.
        // CR 702.102a — the fused row says it casts BOTH halves.
        description:
            side === "fused"
                ? `Fuse — cast both halves: ${twin.name}`
                : `Cast ${twin.name} — ${twin.oracleText ?? ""}`.trim(),
        ...(twin.manaCost ? { mana: twin.manaCost } : {}),
    };
}

/** BOTH of `card`'s split-half cast options, left then right — the whole cast
 *  menu for a split card, and empty for every other card.
 *
 *  The instance-level entry point every offering surface calls
 *  (`affordableAlternativeCosts`, `getLegalActions`, `enumerateCastMoves`,
 *  `announceCast`), mirroring `adventureCastOptionFor`. Unlike Adventure's
 *  there is no instance-scoped withdrawal to apply: CR 709 has no counterpart
 *  to 715.3d's "it can't be cast as an Adventure this way". */
export function splitCastOptionsFor(
    card: CardInstanceState
): AlternativeCost[] {
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return [];
    const def = tryGetDefinition(cardId) ?? undefined;
    if (!def?.splitHalves) return [];
    const options: AlternativeCost[] = [];
    for (let i = 0; i < SPLIT_CAST_SIDES.length; i++) {
        const side = SPLIT_CAST_SIDES[i];
        // CR 702.102a — fuse "applies while the card with fuse is in a
        // player's hand": "if a player casts a split card with fuse FROM
        // THEIR HAND". Cast from any other zone, only the halves exist.
        if (side === "fused" && !fusedCastZoneAllowed(card.zone)) continue;
        const alt = splitCastAlternativeCost(def, side);
        if (alt) options.push(alt);
    }
    return options;
}

/** CR 702.102a — whether a split card in `zone` may be cast fused: only from
 *  a hand. The one predicate the offering list above and the announcement
 *  (`game.ts`) both read. */
export function fusedCastZoneAllowed(zone: string | undefined): boolean {
    return zone === "hand";
}

/** The side `altCostId` announces for THIS card, fail-closed: `undefined`
 *  unless `def` really is a split card with that half. The same shape
 *  `isAdventureCastId` uses — a card declaring an ordinary `alternativeCosts[]`
 *  entry with a colliding id could not smuggle an identity swap onto a
 *  non-split card. */
export function isSplitCastId(
    def: CardDefinition | undefined,
    altCostId: string | undefined
): SplitCastSide | undefined {
    const side = splitSideOfAltCostId(altCostId);
    if (side === undefined || def?.splitHalves === undefined) return undefined;
    if (side === "fused" && !hasFuse(def)) return undefined;
    return faceChoiceComponent(altCostId) === splitCastAltCostId(def, side)
        ? side
        : undefined;
}

/** CR 709.3b — "while on the stack, only the characteristics of the half being
 *  cast exist. The other half's characteristics are treated as though they
 *  didn't exist."
 *
 *  Swaps the stack item's identity to the twin and records the parent id for
 *  the CR 709.4 revert — the `faceDown.ts` / `adventure.ts` idiom. Idempotent,
 *  like every census stamper: a re-walked commit path cannot double-apply, and
 *  the second call cannot lose the parent id.
 *
 *  Deliberately NOT a layer rebuild: the object has just ARRIVED on the stack
 *  from the hand, carries no overlays, and 709.3b says the other half's
 *  characteristics do not exist — so the live arrays are written outright. */
export function castAsSplitHalf(
    item: CardInstanceState,
    side: SplitCastSide
): void {
    if (item.splitHalfOf !== undefined) return;
    const parentId = (item.card as { id?: string }).id;
    const def = parentId ? tryGetDefinition(parentId) : null;
    const twin = splitTwin(def ?? undefined, side);
    if (!parentId || !twin) return;
    item.splitHalfOf = parentId;
    item.card = { id: twin.id };
    // Every array is COPIED, never aliased — handing the registry definition's
    // own array to an instance would let any later in-place writer corrupt the
    // catalogue globally (`turnFaceUp`'s note).
    item.types = twin.types.slice();
    item.subtypes = (twin.subtypes ?? []).slice();
    item.staticAbilities = (twin.staticAbilities ?? []).slice();
    delete item.power;
    delete item.toughness;
}

/** Where an object whose split identity is being reverted is going: the
 *  battlefield (CR 709.5d's entry), or any other zone (CR 709.4). */
export type SplitIdentityDestination = "battlefield" | "elsewhere";

/** The split identity an object takes as it changes zones — the single
 *  function every zone funnel calls, so no funnel decides the rule itself.
 *
 *  `"elsewhere"` (CR 709.4) — "in every zone except the stack, the
 *  characteristics of a split card are those of its two halves combined." A
 *  half cast from the stack (`splitHalfOf`) or a permanent presenting a
 *  CR 709.5 lock state reverts to the parent id. Called where the resolved or
 *  countered spell LEAVES the stack for a non-battlefield zone, and where a
 *  permanent leaves the battlefield (`state.ts`) — never on the stack itself:
 *  while it is there, 709.3b keeps the twin.
 *
 *  `"battlefield"` (CR 709.5d) — "a permanent with a shared type line is given
 *  the 'left half unlocked' designation as it enters the battlefield if its
 *  left half was cast as a spell … if it's entering the battlefield and
 *  neither half was cast as a spell, it enters with neither unlocked
 *  designation." A cast half presents the lock-state id naming that door; a
 *  permanent split card arriving any other way presents `#room:` (ADR 0123
 *  §3). A copy of a Room SPELL carries the cast half's `splitHalfOf` (the
 *  stack item is cloned whole), so the token it becomes enters with that door
 *  unlocked — the published Duskmourn ruling. A split card WITHOUT a shared
 *  type line never reaches the battlefield, so the branch is the CR 709.4
 *  revert for it.
 *
 *  A no-op for every object that is neither. */
export function revertSplitIdentity(
    item: CardInstanceState,
    destination: SplitIdentityDestination = "elsewhere"
): void {
    const presentedId = (item.card as { id?: string }).id;
    const parentId =
        item.splitHalfOf ??
        (presentedId
            ? unlockedSidesOfPresentedId(
                  presentedId,
                  tryGetDefinition(presentedId) ?? undefined
              )?.parentId
            : undefined);
    if (parentId === undefined) return;
    const castSide =
        item.splitHalfOf !== undefined && presentedId
            ? splitSideOfDefinitionId(presentedId)
            : undefined;
    delete item.splitHalfOf;
    const parent = tryGetDefinition(parentId);
    if (!parent) return;
    const unlocked: SplitHalfSide[] = castSide ? [castSide] : [];
    const targetId =
        destination === "battlefield" && isPermanentSplitCard(parent)
            ? lockStateDefinitionId(parentId, unlocked)
            : parentId;
    if (targetId === presentedId) return;
    presentIdentity(item, targetId);
}

/** Overwrites `item`'s identity and the mutable characteristic fields it
 *  carries from `cardId`'s definition — the `faceDown.ts` / `adventure.ts`
 *  idiom. Every array is COPIED, never aliased, so no instance can write into
 *  a registry definition (`turnFaceUp`'s note).
 *
 *  CR 613.1a — this is layer 1, so the layer BASES a battlefield instance
 *  keeps (`baseStaticAbilities`, `baseTypes`, `baseSubtypes`) are re-seated
 *  with it: the zone funnels reset layers 4 and 6 to those bases after this
 *  call, and a stale base would hand a Room the keywords of a door it no
 *  longer presents. No overlay survives either call site — the entry runs
 *  before the entry path's grants, the departure is a new object (CR 400.7). */
function presentIdentity(item: CardInstanceState, cardId: string): void {
    const def = tryGetDefinition(cardId);
    if (!def) return;
    item.card = { id: def.id };
    item.types = def.types.slice();
    item.subtypes = (def.subtypes ?? []).slice();
    item.staticAbilities = (def.staticAbilities ?? []).slice();
    if (item.baseStaticAbilities !== undefined) {
        item.baseStaticAbilities = item.staticAbilities.slice();
    }
    if (item.baseTypes !== undefined) item.baseTypes = item.types.slice();
    if (item.baseSubtypes !== undefined) {
        item.baseSubtypes = item.subtypes.slice();
    }
    if (def.power !== undefined) item.power = def.power;
    else delete item.power;
    if (def.toughness !== undefined) item.toughness = def.toughness;
    else delete item.toughness;
}

export { offersPrintedCast };
