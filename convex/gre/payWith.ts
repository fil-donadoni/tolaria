// `payWith` — the CR 601.2g cast-cost variant (ADR 0063).
//
// CR 601.2f reduces a cost deterministically before payment (`reduce`, the
// existing `StaticCostModifier.costReduction` seam). CR 601.2g is the other
// half: the caster may satisfy part of the cost with a NON-MANA resource they
// CHOOSE — delve exiles graveyard cards, convoke taps creatures, improvise taps
// artifacts. Each such resource pays for {1} of the spell's GENERIC cost.
//
// 601.2g "...the player determines the total cost of the spell... If the total
//        cost includes a mana payment, the player then has a chance to activate
//        mana abilities... Then the player pays the total cost..."
// 702.66a "Delve is a static ability that functions while the spell with delve
//         is on the stack. 'Delve' means 'For each generic mana in this spell's
//         total cost, you may exile a card from your graveyard rather than pay
//         that mana.'"
// 702.66b "A card exiled this way pays for {1}."
//
// **Model 2 payment** (ADR 0063): a PRE-PAYMENT pending choice. The cast order
// is `reduce` (CR 601.2f) → `payWith` prompt → `solveSmartAutoTap` covers the
// remainder. The solver never auto-picks the resource — exiling your graveyard
// synergy fuel is a genuinely tactical decision, so it stays the caster's
// explicit choice. The solver DOES see the resources as **pseudo-sources for
// the castability PROBE only** (`rules.ts` `coloredCostLeftover`), so a spell
// payable only via delve is still offered as a legal `"cast"` action.
//
// The picker itself is the generalized graveyard-exile picker
// (`PendingCast.exileFromGraveyardChoice`), widened from `fixed | card-type
// threshold` to also carry the **variable-offset** shape delve needs
// (`offsetGeneric: { min, max }`) — primitive reuse, not a delve-shaped
// bespoke picker.
import type {
    CardInstanceState,
    PendingCast,
    PlayerState,
} from "./state/declarations";
import type { Color, PermanentFilter } from "../cards/types";
import { getInstanceManaCost, tryGetDefinition } from "../cards";
import { isExileCostEligible } from "../cards/exileCostEligibility";
import {
    MANA_COLORS,
    COLORED_MANA_COLORS,
    restrictedXPipCount,
    takeGenericPoints,
} from "./manaColors";
import { STATIC_EFFECT_CTX } from "./layers";
import {
    isCreature,
    manaTapSacrificingAbility,
    manaValue,
    mayBeSacrificedForMana,
} from "./constants";
import { permanentsMatching } from "./permanentsMatching";

/** CR 702.66 — true iff the spell being cast declares Delve. Reads the printed
 *  keyword off the card definition (mirrors `spellHasImprovise` in `rules.ts`);
 *  delve is never layer-granted in the current pool, so the definition is
 *  authoritative. */
export function spellHasDelve(card: CardInstanceState): boolean {
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return false;
    return (
        tryGetDefinition(cardId)?.staticAbilities?.includes("delve") ?? false
    );
}

/** CR 702.66a / 601.2f — the `payWith` generic-fuel a cast may give up to pay
 *  down its GENERIC cost: Delve's graveyard cards ({1} each), a
 *  `handExileCostReduction` spell's matching hand cards ({N} each), or a
 *  `sacrificeCostReduction` spell's matching permanents ({N} each, sacrificed).
 *  One shape so every payWith site (picker, castability probe, enumerator,
 *  search leaf) reads the same zone, filter and per-card value. */
export type GenericFuel =
    | {
          zone: "graveyard" | "hand";
          color?: Color;
          perCard: number;
      }
    | { zone: "battlefield"; filter: PermanentFilter; perCard: number };

/** The spell's generic-fuel declaration, or `undefined` when it has none. */
export function genericFuelOf(
    card: CardInstanceState
): GenericFuel | undefined {
    if (spellHasDelve(card)) return { zone: "graveyard", perCard: 1 };
    const cardId = (card.card as { id?: string }).id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    const sacrifice = def?.sacrificeCostReduction;
    if (sacrifice) {
        return {
            zone: "battlefield",
            filter: sacrifice.filter,
            perCard: sacrifice.perPermanent,
        };
    }
    const reduction = def?.handExileCostReduction;
    return reduction
        ? { zone: "hand", color: reduction.color, perCard: reduction.perCard }
        : undefined;
}

/** CR 702.66a — the cards in `player`'s graveyard that may be exiled to pay for
 *  this cast. Every graveyard card qualifies (delve has no colour/type filter),
 *  except the spell itself when it is being cast FROM the graveyard — a card
 *  can't pay for its own cost. */
export function delveEligibleCards(
    player: PlayerState,
    castInstanceId: string
): CardInstanceState[] {
    return player.graveyard.filter((c) => c.id !== castInstanceId);
}

/** True for a permanent the mana model counts a mana for by SACRIFICING it (a
 *  Treasure): it can pay that mana or be given up for the reduction, never both.
 *  An ability that costs a mana itself (Chromatic Star) adds none, and one with
 *  no `{T}` (Blood Pet) is never tapped by the automatic payment, so neither is
 *  counted there and both stay fuel. */
function isSpentAsMana(player: PlayerState, card: CardInstanceState): boolean {
    if (card.isTapped || !mayBeSacrificedForMana(card)) return false;
    const ability = manaTapSacrificingAbility(
        card,
        player.id,
        undefined,
        undefined
    );
    return ability !== null && ability.cost.mana === undefined;
}

/** Mana value of a permanent's definition (CR 202.3), 0 when unknown. */
function fuelManaValue(card: CardInstanceState): number {
    const id = (card.card as { id?: string }).id ?? "";
    return manaValue(tryGetDefinition(id)?.manaCost);
}

/** CR 601.2b / 701.21a — the permanents a `sacrificeCostReduction` may give
 *  up, in the order a payer with no preference gives them up: cheapest first
 *  (the order of `cheapestFirst`, `gre/paymentPicks.ts`), and last of all the
 *  ones that are worth a mana when kept. */
function sacrificeFuel(
    player: PlayerState,
    filter: PermanentFilter
): CardInstanceState[] {
    const defId = (c: CardInstanceState) =>
        (c.card as { id?: string }).id ?? "";
    return permanentsMatching(player, filter).sort(
        (a, b) =>
            Number(isSpentAsMana(player, a)) -
                Number(isSpentAsMana(player, b)) ||
            fuelManaValue(a) - fuelManaValue(b) ||
            defId(a).localeCompare(defId(b)) ||
            a.id.localeCompare(b.id)
    );
}

/** CR 601.2g / 601.2h — the fuel that adds to what the caster's mana already
 *  covers: all of it, minus the permanents that pay a mana only by being
 *  sacrificed, which the mana count has spent. The castability probe and every
 *  FORCED pick count this set; the caster's own pick is free to use the rest. */
export function additionalFuelCards(
    player: PlayerState,
    card: CardInstanceState
): CardInstanceState[] {
    const cards = genericFuelCards(player, card);
    return genericFuelOf(card)?.zone === "battlefield"
        ? cards.filter((c) => !isSpentAsMana(player, c))
        : cards;
}

/** CR 601.2b / 702.66a — the cards `player` may give up as generic fuel for
 *  `card`: its zone's cards that pass the filter (CR 105.2), never the
 *  spell itself. Empty when the spell has no generic fuel. */
export function genericFuelCards(
    player: PlayerState,
    card: CardInstanceState
): CardInstanceState[] {
    const fuel = genericFuelOf(card);
    if (!fuel) return [];
    if (fuel.zone === "battlefield") return sacrificeFuel(player, fuel.filter);
    const pool = fuel.zone === "hand" ? player.hand : player.graveyard;
    return pool.filter((c) => isExileCostEligible(c, card.id, fuel.color));
}

/** The GENERIC portion of a normalized cost: the numeric `X` key plus any
 *  restricted X (CR 107.4b — a spending restriction binds mana, and a resource
 *  paid "rather than pay that mana" spends none). Delve/convoke offset only
 *  this — never a coloured pip (CR 702.66a). */
export function genericPortion(cost: Record<string, number>): number {
    return (cost.X ?? 0) + restrictedXPipCount(cost);
}

/** Apply `n` paid-with resources to a pending cast's remaining cost: each one
 *  pays for {1} of GENERIC mana (CR 702.66b), clamped at zero and never
 *  touching a coloured pip. Mirrors the Improvise clamp in
 *  `tapArtifactIntoImprovisePayment` so `isManaCostCovered` needs no
 *  payWith-specific branch. */
export function applyGenericOffset(
    cost: Record<string, number>,
    n: number
): void {
    takeGenericPoints(cost, n);
    cost.X = cost.X ?? 0;
}

/** CR 601.2g / 702.66 — build the delve picker for a cast that is about to be
 *  announced, or `undefined` when delve offers nothing (Arena-style prompt
 *  policy, ADR 0063). A pure builder — it never decides whether the resulting
 *  choice is forced-resolvable; that is `collapseForcedDelvePick`'s job, run
 *  by the caller at its own commit seam (see that function's doc for why).
 *
 *  - `max` = min(eligible graveyard cards, generic remaining AFTER the CR
 *    601.2f reductions already folded into `manaCost`). `max === 0` means
 *    nothing is eligible or there is no generic left → **skip the prompt**.
 *  - `min` = how many the caster is FORCED to exile because their mana alone
 *    can't cover the cost (`shortfall`, clamped into `0..max`). `0` when lands
 *    could pay the same pips — a purely tactical choice → **prompt**. A partly
 *    forced choice → **prompt with the minimum pre-seeded**.
 *
 *  `count` is a nominal 0: the variable-offset mode ignores it (mirrors the
 *  Nethergoyf `minCardTypes` mode's nominal 1). */
export function buildDelveExileChoice(
    player: PlayerState,
    card: CardInstanceState,
    manaCost: Record<string, number>,
    castInstanceId: string,
    /** Generic pips the caster's available mana CANNOT cover (delve excluded) —
     *  computed by `genericManaShortfall` in `rules.ts`, the same greedy model
     *  the castability gate uses. */
    shortfall: number
): NonNullable<PendingCast["exileFromGraveyardChoice"]> | undefined {
    const fuel = genericFuelOf(card);
    if (!fuel) return undefined;
    // CR 601.2f — a card pays `perCard` generic points (1 for Delve, N for a
    // `handExileCostReduction`), so the count bounds divide the points by it.
    const eligible = genericFuelCards(player, card);
    if (fuel.zone === "battlefield") {
        // CR 118.8b / 601.2b — an optional additional cost, not a payment of
        // the generic: "any number" is bounded only by what the caster
        // controls, whatever is left to reduce.
        if (eligible.length === 0) return undefined;
        return {
            count: 0,
            excludeInstanceId: castInstanceId,
            zone: "battlefield",
            candidateIds: eligible.map((c) => c.id),
            offsetGeneric: {
                min: Math.max(
                    0,
                    Math.min(
                        Math.ceil(shortfall / fuel.perCard),
                        eligible.length
                    )
                ),
                max: eligible.length,
                ...(fuel.perCard !== 1 ? { perCard: fuel.perCard } : {}),
            },
        };
    }
    const max = Math.min(
        eligible.length,
        Math.ceil(genericPortion(manaCost) / fuel.perCard)
    );
    if (max <= 0) return undefined;
    const min = Math.max(0, Math.min(Math.ceil(shortfall / fuel.perCard), max));
    return {
        count: 0,
        excludeInstanceId: castInstanceId,
        ...(fuel.zone === "hand" ? { zone: "hand" as const } : {}),
        ...(fuel.color !== undefined ? { color: fuel.color } : {}),
        offsetGeneric: {
            min,
            max,
            ...(fuel.perCard !== 1 ? { perCard: fuel.perCard } : {}),
        },
    };
}

/** The cards a variable-offset picker may still give up: its zone's cards that
 *  pass its filter, minus the spell itself. Reads the CHOICE, so the
 *  collapse and the record step need no card definition. */
export function offsetChoiceEligibleCards(
    player: PlayerState,
    choice: NonNullable<PendingCast["exileFromGraveyardChoice"]>
): CardInstanceState[] {
    if (choice.zone === "battlefield")
        return presentInOrder(player.battlefield, choice.candidateIds);
    const pool = choice.zone === "hand" ? player.hand : player.graveyard;
    return pool.filter((c) =>
        isExileCostEligible(c, choice.excludeInstanceId, choice.color)
    );
}

/** The cards of `pool` named by `ids`, in the order of `ids`; a card that has
 *  left is dropped. Shared by every reader of a `"battlefield"` pick (server,
 *  picker dialog, bot view), whose pools carry different card shapes. */
export function presentInOrder<T extends { id: string }>(
    pool: readonly (T | null)[],
    ids: readonly string[] | undefined
): T[] {
    const present: T[] = [];
    const wanted = ids ?? [];
    for (let i = 0; i < wanted.length; i++) {
        const found = pool.find((c) => c?.id === wanted[i]);
        if (found) present.push(found);
    }
    return present;
}

/** CR 601.2g / 702.66 — collapse a delve pick that has NO real branch left,
 *  at the caller's COMMIT seam rather than inside the builder (issue #1660,
 *  third round). Precedent: `autoResolveFungible` (`gre/sacrificeChoice.ts`)
 *  is a separate collapse step the caller invokes after building/receiving a
 *  choice, never a boolean baked into the builder itself — "composition over
 *  flags" (`.claude/rules/gre-development.md` § Primitive reuse); a
 *  `buildDelveExileChoice(..., { autoResolve })` opt was tried and reverted
 *  for exactly this reason, on top of causing a correctness bug (below).
 *
 *  When `min === max === eligible.length` there is no real branch left AT
 *  ALL — not "how many" (the count is forced to `max`) and not "which ones"
 *  (`max` already consumes the whole eligible graveyard, nothing to choose
 *  FROM) — so the pick collapses: `pickedCardIds` is pre-filled with every
 *  eligible card and the generic offset is paid down on `manaCost`
 *  immediately (mirrors `buildAlternativeCostHandChoice`'s forced-pick path
 *  in `alternativeCost.ts`). A forced COUNT with graveyard cards left over
 *  (`max < eligible.length`) still leaves a real "which ones" decision — a
 *  genuinely tactical choice about what to keep in the yard — so that case is
 *  left untouched (still prompts, with the minimum pre-seeded).
 *
 *  No-op when `choice` is undefined, already resolved (`pickedCardIds` set),
 *  or genuinely not forced — safe for every caller to invoke unconditionally
 *  right after it has a `castExileChoice` in hand.
 *
 *  **Why this must NOT live inside `buildDelveExileChoice` (or a flag on
 *  it):** the CR 601.2g payWith order is convoke → delve → mana (ADR 0063).
 *  On a convoke+delve card (Hogaak), the delve picker is built by
 *  `recordConvokeCreaturePick` — a pure RECORD step, exercised directly by
 *  tests and any future direct caller, not only through the
 *  `selectConvokeCreatures` mutation that immediately follows it with a
 *  commit attempt. If the builder collapsed the pick itself, that record
 *  step would silently pre-fill `pickedCardIds` and pay down `manaCost`
 *  before its own caller gets a chance to attempt
 *  `tryAutoCommitPendingCast` — leaving the delve leg looking "already paid"
 *  to a caller that hasn't run the follow-up commit, so a subsequent
 *  explicit `recordCastExileCostPick` would reject it ("Exile cost already
 *  paid"). Keeping the collapse OUT of the record step and calling it
 *  instead from the COMMIT seam (`selectConvokeCreatures`, right after
 *  `recordConvokeCreaturePick`, same as the two single-leg announce sites)
 *  keeps `recordConvokeCreaturePick` a clean, composable record step — the
 *  same discipline `recordCastExileCostPick` and the sacrifice/hand-choice
 *  pickers already follow: never resolve yourself behind your caller's
 *  back. */
export function collapseForcedDelvePick(
    player: PlayerState,
    _castInstanceId: string,
    choice: NonNullable<PendingCast["exileFromGraveyardChoice"]> | undefined,
    manaCost: Record<string, number>
): void {
    if (!choice || choice.pickedCardIds) return;
    const offset = choice.offsetGeneric;
    if (!offset) return;
    // CR 701.21a — a sacrifice is never made behind the payer's back, not even
    // a forced one (the doctrine of ADR 0079's `permanent` leg).
    if (choice.zone === "battlefield") return;
    const { min, max } = offset;
    if (max <= 0 || min !== max) return;
    const eligible = offsetChoiceEligibleCards(player, choice);
    if (max !== eligible.length) return;
    const pickedCardIds = eligible.map((c) => c.id);
    applyGenericOffset(manaCost, pickedCardIds.length * (offset.perCard ?? 1));
    choice.pickedCardIds = pickedCardIds;
}

// ─── Convoke (CR 702.51 — the coloured `payWith`, issue #1338) ───────────────
//
// 702.51a "Convoke ... means 'For each coloured mana in this spell's total cost,
//         you may tap an untapped creature you control of that colour rather than
//         pay that mana. For each generic mana in this spell's total cost, you may
//         tap an untapped creature you control rather than pay that mana.'"
//
// Unlike Delve (generic-only) Convoke can pay a COLOURED pip — including a
// guild-hybrid pip (`{B/G}`), which a creature of EITHER colour satisfies. A
// creature tapped for convoke is NOT paying a `{T}` mana-ability cost, so
// summoning sickness does NOT prevent convoking (CR 602.5a). Each creature taps
// for at most one pip. Modeled as the same Model-2 pre-payment pending choice as
// Delve (a creature PICKER, `PendingCast.convokeCreatureChoice`), never
// auto-picked by the solver — tapping your best blocker is a tactical decision.

/** CR 702.51 — true iff the spell being cast declares Convoke (read off the card
 *  definition, mirroring `spellHasDelve`). */
export function spellHasConvoke(card: CardInstanceState): boolean {
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return false;
    return (
        tryGetDefinition(cardId)?.staticAbilities?.includes("convoke") ?? false
    );
}

/** CR 702.51a — the untapped creatures `player` controls that may be tapped for
 *  convoke. Summoning-sick creatures ARE eligible (convoke is not a `{T}`
 *  ability, CR 602.5a); the casting spell is on the stack, not the battlefield,
 *  so nothing else is excluded. */
export function convokeEligibleCreatures(
    player: PlayerState
): CardInstanceState[] {
    return player.battlefield.filter((c) => isCreature(c) && !c.isTapped);
}

/** The colours a creature can supply for convoke (CR 702.51a) — its live
 *  CR 613.1d layer-5 colours. A colourless creature returns an empty set: it
 *  pays only a GENERIC pip, never a coloured/hybrid one. */
export function creatureConvokeColors(card: CardInstanceState): Set<Color> {
    return new Set<Color>(STATIC_EFFECT_CTX.getColors(card));
}

/** Anything that can answer "can you supply this colour?" — a `Set<Color>` of
 *  a land's colours, or a planner source's `Map<Color, option>` (issue
 *  #10325). Read-only: the matching below never mutates a source. */
export type PipSource = { has(color: Color): boolean };

function pipPayableBy(pip: readonly Color[], source: PipSource): boolean {
    for (let k = 0; k < pip.length; k++) if (source.has(pip[k])) return true;
    return false;
}

/** Kuhn's augmenting path from pip `p`: find it a source, re-homing the pips
 *  already holding one when that frees a source (`owner[i]` = the pip source
 *  `i` pays, or -1). `skip` is a source treated as absent. */
function augmentPip(
    p: number,
    pips: ReadonlyArray<readonly Color[]>,
    sources: ReadonlyArray<PipSource>,
    skip: number,
    owner: number[],
    seen: boolean[]
): boolean {
    for (let i = 0; i < sources.length; i++) {
        if (i === skip || seen[i] || !pipPayableBy(pips[p], sources[i])) {
            continue;
        }
        seen[i] = true;
        if (
            owner[i] === -1 ||
            augmentPip(owner[i], pips, sources, skip, owner, seen)
        ) {
            owner[i] = p;
            return true;
        }
    }
    return false;
}

/** Issue #10325 — an EXACT pip assignment: can every pip of `pips` from index
 *  `from` on get its OWN source out of `sources` (source `skip` excluded)?
 *  A pip is the colour list it accepts: `[c]` for a single-colour pip, the
 *  two halves for a guild-hybrid one (CR 107.4e). A bipartite matching by
 *  augmenting paths, so the answer never depends on the order the sources
 *  come in — the defect of the least-flexible greedy it backs, which spent a
 *  `{U}` on the `{U}{B}` dual and then found no `{B}` when that dual came
 *  first on the battlefield. Pip and source counts are a handful, so the
 *  O(pips² · sources) cost is negligible. */
export function pipsCoverable(
    sources: ReadonlyArray<PipSource>,
    pips: ReadonlyArray<readonly Color[]>,
    from = 0,
    skip = -1
): boolean {
    const owner: number[] = new Array(sources.length).fill(-1);
    for (let p = from; p < pips.length; p++) {
        const seen: boolean[] = new Array(sources.length).fill(false);
        if (!augmentPip(p, pips, sources, skip, owner, seen)) return false;
    }
    return true;
}

/** The pips of a cost in the order every payer walks them (issue #10325):
 *  the single-colour pips in `MANA_COLORS` order, then the guild-hybrid pips.
 *  Shared by the castability probe below and the auto-tap planner
 *  (`planManaPaymentPass`, `gre/moves.ts`), so both look ahead over the same
 *  sequence. */
export function costPipSequence(
    coloredNeed: Readonly<Record<string, number>>,
    hybridPips: ReadonlyArray<readonly [Color, Color]>
): (readonly Color[])[] {
    const pips: (readonly Color[])[] = [];
    const cList = MANA_COLORS;
    for (let j = 0; j < cList.length; j++) {
        const c = cList[j];
        const need = coloredNeed[c] ?? 0;
        for (let n = 0; n < need; n++) pips.push([c]);
    }
    for (let j = 0; j < hybridPips.length; j++) pips.push(hybridPips[j]);
    return pips;
}

/** Shared pip-coverage primitive (CR 601.2g / 702.51 / 202.1a). Given a bag
 *  of `sources` (each the colour set it can supply — a land, a Mox, or a
 *  convoke creature), assign the single-colour pips (`coloredNeed`) then the
 *  guild-hybrid pips (`hybridPips`), each its own source, and return how many
 *  sources are LEFT OVER for the generic portion — or `null` when no
 *  assignment covers every coloured/hybrid pip. This is the one primitive both
 *  the castability probe (`coloredCostLeftover`, `rules.ts`) and the convoke
 *  coverage computation (`recordConvokeCreaturePick`, `game.ts`) call, so they
 *  can never diverge (primitive-reuse rule). A hybrid pip `[c1, c2]` is
 *  payable by any source holding EITHER colour. Exact since issue #10325: see
 *  {@link consumeColoredAndHybridPips}. */
export function coverColoredAndHybridPips(
    sources: ReadonlyArray<ReadonlySet<Color>>,
    coloredNeed: Record<string, number>,
    hybridPips: ReadonlyArray<readonly [Color, Color]>
): number | null {
    const remaining = consumeColoredAndHybridPips(
        sources,
        coloredNeed,
        hybridPips
    );
    return remaining === null ? null : remaining.length;
}

/** The same assignment as {@link coverColoredAndHybridPips}, returning the
 *  LEFTOVER source sets themselves rather than just their count (issue #4506)
 *  — what `maxAffordableDistinctColorX` (`gre/rules.ts`) needs to then match
 *  DISTINCT colours out of whatever mana survives paying the rest of a cost.
 *
 *  Issue #10325 — a FEASIBILITY-PRESERVING greedy, exact by construction.
 *  Each pip, in {@link costPipSequence} order, takes the least-flexible source
 *  able to pay it (fewest colours, first index on a tie) — the pre-#10325
 *  choice — PROVIDED the pips after it can still all be covered without that
 *  source ({@link pipsCoverable}). When they cannot, it takes the
 *  least-flexible source whose removal keeps them coverable; when no source
 *  does, no assignment exists and the answer is `null`. So:
 *
 *  - the answer never depends on battlefield order (each step keeps "the rest
 *    is coverable" true, and the matching is exact);
 *  - WHICH sources are left over is the old greedy's, byte for byte, whenever
 *    the old greedy succeeded — its own completion proves every one of its
 *    picks left the rest coverable, so the lookahead never overrides it. The
 *    leftover the distinct-colour X ceiling and the Bot's colour pick read is
 *    therefore exactly as flexible as before on every board that was payable
 *    before, and on a board only the matching can pay it is the one that
 *    spends the least-flexible sources still able to pay, keeping the widest
 *    colours for what comes after. */
export function consumeColoredAndHybridPips(
    sources: ReadonlyArray<ReadonlySet<Color>>,
    coloredNeed: Record<string, number>,
    hybridPips: ReadonlyArray<readonly [Color, Color]>
): Set<Color>[] | null {
    const remaining = sources.map((s) => new Set(s));
    const pips = costPipSequence(coloredNeed, hybridPips);
    for (let p = 0; p < pips.length; p++) {
        const idx = pickFeasibleSource(remaining, pips, p);
        if (idx === -1) return null;
        remaining.splice(idx, 1);
    }
    return remaining;
}

/** The least-flexible source in `remaining` able to pay `pips[p]` (first index
 *  on a tie), restricted — only when the unrestricted pick would strand a
 *  later pip — to the sources whose removal leaves `pips[p+1..]` coverable.
 *  -1 when no such source exists. */
function pickFeasibleSource(
    remaining: ReadonlyArray<ReadonlySet<Color>>,
    pips: ReadonlyArray<readonly Color[]>,
    p: number
): number {
    const leastFlexible = (admit?: (i: number) => boolean): number => {
        let bestIdx = -1;
        let bestSize = Infinity;
        for (let i = 0; i < remaining.length; i++) {
            const s = remaining[i];
            if (s.size >= bestSize || !pipPayableBy(pips[p], s)) continue;
            if (admit && !admit(i)) continue;
            bestIdx = i;
            bestSize = s.size;
        }
        return bestIdx;
    };
    const best = leastFlexible();
    if (best === -1 || p === pips.length - 1) return best;
    if (pipsCoverable(remaining, pips, p + 1, best)) return best;
    return leastFlexible((i) => pipsCoverable(remaining, pips, p + 1, i));
}

/** CR 107.3a / 601.2h (issue #4506) — match as many DISTINCT colours (up to
 *  `maxColors`, default all five — CR 105.1) as `sources` can simultaneously
 *  supply, one source per colour. First the pre-#10325 greedy:
 *  least-flexible-colour-first (the colour with the fewest eligible sources
 *  is matched before a more common one can be greedily spent on it), each to
 *  its least-flexible source. That greedy can under-count a board of
 *  heavily-shared dual lands (issue #10325), so its count is checked against
 *  the EXACT maximum matching ({@link augmentPip}, colours in the same
 *  scarcity order, capped at `maxColors`): when the greedy reached the
 *  maximum its colours are returned unchanged (so the Bot's colour pick is
 *  byte-identical wherever it was already right), otherwise the matching's
 *  colours are. Shared by the castability CEILING
 *  (`maxAffordableDistinctColorX`, `gre/rules.ts`, which only reads the
 *  returned length) and the Bot's own colour PICK (`gre/moves.ts`), so
 *  ceiling and pick can never disagree about which colours are reachable. */
export function greedyDistinctColorMatch(
    sources: ReadonlyArray<ReadonlySet<Color>>,
    maxColors: number = COLORED_MANA_COLORS.length
): Color[] {
    const remaining = sources.map((s) => new Set(s));
    const order = COLORED_MANA_COLORS.slice().sort((a, b) => {
        const countFor = (c: Color) => remaining.filter((s) => s.has(c)).length;
        return countFor(a) - countFor(b);
    });
    const matched: Color[] = [];
    for (let j = 0; j < order.length; j++) {
        const c = order[j];
        if (matched.length >= maxColors) break;
        let bestIdx = -1;
        let bestSize = Infinity;
        for (let i = 0; i < remaining.length; i++) {
            const s = remaining[i];
            if (s.has(c) && s.size < bestSize) {
                bestIdx = i;
                bestSize = s.size;
            }
        }
        if (bestIdx === -1) continue;
        remaining.splice(bestIdx, 1);
        matched.push(c);
    }
    const exact = maximumDistinctColorMatch(sources, order, maxColors);
    return exact.length > matched.length ? exact : matched;
}

/** Issue #10325 — the exact maximum distinct-colour matching behind
 *  {@link greedyDistinctColorMatch}: each colour of `order` in turn is given
 *  a source by an augmenting path, until `maxColors` are matched. A matched
 *  colour stays matched (only its source may change), so the colours kept are
 *  a maximum set (transversal-matroid greedy), returned in `order`. */
function maximumDistinctColorMatch(
    sources: ReadonlyArray<ReadonlySet<Color>>,
    order: ReadonlyArray<Color>,
    maxColors: number
): Color[] {
    const pips = order.map((c) => [c] as const);
    const owner: number[] = new Array(sources.length).fill(-1);
    const matched: Color[] = [];
    for (let p = 0; p < pips.length && matched.length < maxColors; p++) {
        const seen: boolean[] = new Array(sources.length).fill(false);
        if (augmentPip(p, pips, sources, -1, owner, seen)) {
            matched.push(order[p]);
        }
    }
    return matched;
}

/** The pips a convoke pick may pay (CR 702.51a), as the convoke picker carries
 *  them: the single-colour and guild-hybrid pips, the generic count, and
 *  whether every coloured/hybrid pip MUST be convoked (`coloredPipsForced`,
 *  set under can't-spend-mana, CR 601.2f). */
export type ConvokePips = {
    coloredPips?: Readonly<Partial<Record<Color, number>>>;
    hybridPips: ReadonlyArray<readonly [Color, Color]>;
    generic: number;
    coloredPipsForced?: true;
};

/** The pips a legal convoke pick pays, as {@link matchConvokePips} assigned
 *  them: `sourcePip[i]` is the coloured/hybrid pip source `i` pays (an index
 *  into `costPipSequence(coloredPips, hybridPips)`), or -1 for a generic pip. */
export type ConvokePayment = {
    colored: Partial<Record<Color, number>>;
    hybrid: [Color, Color][];
    generic: number;
    sourcePip: number[];
};

/** CR 702.51a — the ONE convoke legality matcher, read by the server's record
 *  step, the client picker and the Bot's pick. Each tapped creature pays a
 *  DISTINCT pip: a single-colour pip of one of its colours, a hybrid pip
 *  holding one of its colours, or a generic pip; coloured/hybrid pips left
 *  unpaid fall to mana — unless `coloredPipsForced`, when every one of them
 *  must be paid here. A maximum matching of creatures onto the coloured/hybrid
 *  pips ({@link augmentPip}) is taken first, since a leftover generic pip is
 *  payable by any mana and a leftover coloured one is not; the unmatched
 *  creatures then pay generic. `null` when the creatures outnumber the pips
 *  they can pay, or a forced pip stays unpaid. Pure; sources are only read. */
export function matchConvokePips(
    sources: ReadonlyArray<PipSource>,
    pips: ConvokePips
): ConvokePayment | null {
    const seq = costPipSequence(pips.coloredPips ?? {}, pips.hybridPips);
    const owner: number[] = new Array(sources.length).fill(-1);
    let matched = 0;
    for (let p = 0; p < seq.length; p++) {
        const seen: boolean[] = new Array(sources.length).fill(false);
        if (augmentPip(p, seq, sources, -1, owner, seen)) matched++;
    }
    if (pips.coloredPipsForced && matched < seq.length) return null;
    const generic = sources.length - matched;
    if (generic > pips.generic) return null;
    const colored: Partial<Record<Color, number>> = {};
    const hybrid: [Color, Color][] = [];
    for (let i = 0; i < owner.length; i++) {
        const pip = owner[i] === -1 ? undefined : seq[owner[i]];
        if (!pip) continue;
        if (pip.length === 1) colored[pip[0]] = (colored[pip[0]] ?? 0) + 1;
        else hybrid.push([pip[0], pip[1]]);
    }
    return { colored, hybrid, generic, sourcePip: owner };
}

/** CR 702.51a — a legal default convoke selection (indices into `sources`):
 *  the creatures a maximum matching sets on the coloured/hybrid pips, with
 *  the least-flexible creatures (fewest colours, then index) offered first,
 *  topped up to `min` with the remaining creatures and capped at `max`. Legal
 *  by construction against {@link matchConvokePips} whenever any selection of
 *  that size is; the client picker's pre-seed and the Bot's pick. */
export function seedConvokeSelection(
    sources: ReadonlyArray<ReadonlySet<string>>,
    pips: ConvokePips,
    min: number,
    max: number
): number[] {
    const order = sources
        .map((s, i) => ({ s, i }))
        .sort((a, b) => a.s.size - b.s.size || a.i - b.i);
    const payment = matchConvokePips(
        order.map((o) => o.s),
        {
            coloredPips: pips.coloredPips,
            hybridPips: pips.hybridPips,
            generic: Infinity,
        }
    );
    const picked: number[] = [];
    const sourcePip = payment?.sourcePip ?? [];
    for (let k = 0; k < order.length; k++) {
        if (sourcePip[k] !== -1) picked.push(order[k].i);
    }
    for (let k = 0; k < order.length && picked.length < min; k++) {
        if (sourcePip[k] === -1) picked.push(order[k].i);
    }
    return picked.slice(0, Math.max(0, max));
}

/** The single-colour pips of a normalized cost (every `MANA_COLORS` key except
 *  the generic `X` slot), as a plain record — the `coloredNeed` argument to
 *  {@link coverColoredAndHybridPips}. */
export function coloredPipsOf(
    cost: Record<string, number>
): Partial<Record<Color, number>> {
    const out: Partial<Record<Color, number>> = {};
    const cList = MANA_COLORS;
    for (let i = 0; i < cList.length; i++) {
        const c = cList[i];
        if (c === "C") continue;
        const n = cost[c] ?? 0;
        if (n > 0) out[c] = n;
    }
    return out;
}

/** CR 702.51 / 601.2g — build the convoke creature picker for a cast about to be
 *  announced, or `undefined` when convoke offers nothing (no eligible creatures,
 *  or no pip a creature could pay). Arena-style prompt policy (ADR 0063):
 *
 *  - The pips convoke MAY pay = the single-colour pips + the guild-hybrid pips +
 *    the generic pips of the (already CR-601.2f-reduced) `manaCost`. `max` is
 *    that total, capped by the number of eligible creatures.
 *  - `min` = the pips ONLY convoke can pay: under `cantSpendManaToCast` (Hogaak)
 *    that is EVERY coloured + hybrid pip (mana can't pay them) PLUS the generic
 *    pips delve cannot cover (`max(0, generic − delve fuel)`, since delve pays
 *    only generic), so the caster is FORCED to convoke them; otherwise 0
 *    (convoke is optional and the caster may tap zero creatures). Any generic
 *    left after the convoke pick is then handed to the delve picker / mana
 *    solver — its own forced-minimum catches whatever those can't cover.
 *    Omitting the generic term stranded a natural Hogaak board forever: the
 *    delve picker forced to N but capped below N fuel, generic never reaching 0
 *    (#1338 review).
 *
 *  The hybrid + single-colour pips, the generic count and `coloredPipsForced`
 *  (under can't-spend-mana) ride on the choice, so the server's record step,
 *  the client picker and the Bot all judge a pick with {@link matchConvokePips}. */
export function buildConvokeCreatureChoice(
    player: PlayerState,
    card: CardInstanceState,
    manaCost: Record<string, number>
): NonNullable<PendingCast["convokeCreatureChoice"]> | undefined {
    if (!spellHasConvoke(card)) return undefined;
    const def = tryGetDefinition((card.card as { id?: string }).id ?? "");
    const printed = getInstanceManaCost(card);
    const hybridPips: [Color, Color][] = (printed?.hybrid ?? []).map(
        ([a, b]) => [a, b]
    );
    const coloredPips = coloredPipsOf(manaCost);
    const coloredCount = Object.values(coloredPips).reduce(
        (s, n) => s + (n ?? 0),
        0
    );
    const generic = genericPortion(manaCost);
    const eligible = convokeEligibleCreatures(player).length;
    const payablePips = coloredCount + hybridPips.length + generic;
    const max = Math.min(eligible, payablePips);
    if (max <= 0) return undefined;
    // CR 601.2f — under can't-spend-mana every coloured + hybrid pip MUST be
    // convoked (mana can't pay it), AND the generic pips that delve cannot
    // cover MUST be convoked too. Delve pays only generic (CR 702.66a), so the
    // caster is forced to convoke `max(0, generic − delve fuel)` extra
    // creatures on top of the coloured/hybrid pips — otherwise the cast strands
    // forever (delve capped below its fuel while generic never reaches 0). The
    // delve-eligible fuel is the caster's graveyard minus the spell itself, and
    // only when the spell actually has delve (else no card pays generic).
    // Otherwise convoke is wholly optional (the caster may tap zero creatures).
    const delveFuel = spellHasDelve(card)
        ? delveEligibleCards(player, card.id).length
        : 0;
    const forced = def?.cantSpendManaToCast
        ? coloredCount + hybridPips.length + Math.max(0, generic - delveFuel)
        : 0;
    const min = Math.min(forced, max);
    return {
        min,
        max,
        hybridPips,
        ...(coloredCount > 0 ? { coloredPips } : {}),
        generic,
        ...(def?.cantSpendManaToCast
            ? { coloredPipsForced: true as const }
            : {}),
    };
}
