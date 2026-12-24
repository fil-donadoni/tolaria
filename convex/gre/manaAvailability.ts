// Colour-aware mana availability (issue #3531, PRD #3526).
//
// The ONE reader the bot asks "can THESE sources pay THIS cost right now".
// Before it, every such question in the leaf heuristic and the search was
// `manaValue(cost) <= availableManaFor(player)` — a scalar comparison that
// cannot see colour, so a Lightning Bolt held with three Islands counted as a
// live combat trick and a base of five Mountains counted as covering a hand
// that wants {B}{B}.
//
// The question is asked of a SET OF SOURCES, never of a player: that is what
// lets the same primitive answer "what can I pay with right now" (untapped
// sources + pool), "what is my mana BASE for" (every source I control, tap
// state ignored) and — the next slice of PRD #3526 — the same question about
// the sources an OPPONENT visibly controls. Own seat only here: nothing in
// this module reads a hidden zone.
//
// Built over `getManaTapOptionsDetailed` (CR 605.1a / 305.6) and the shared
// pip assignment `coverColoredAndHybridPips` (`payWith.ts`) the real castability gate
// (`coloredCostLeftover`, `rules.ts`) uses, so the bot's model and the gate
// cannot drift: `coloredCostLeftover` calls `boardManaUnits` below for its own
// battlefield census, and `getProducibleManaUnits` MOVED here from `rules.ts`
// rather than being copied.
//
// WHAT IT DELIBERATELY DOES NOT MODEL. Each of these needs the CARD being cast
// and the board's cost modifiers, which `coloredCostLeftover` has in hand and a
// leaf heuristic scoring an ISMCTS node does not always. They do NOT all fail
// the same way, and saying otherwise would be the kind of blanket soundness
// claim that hides the ones that bite:
//
//   * UNDER-approximating (the reader says "can't pay" where the gate would say
//     it can — safe for a term that pays a bonus): the cast-scoped resources
//     (`convoke` / `delve` / `improvise`, CR 601.2g), the CR 609.4b "spend as
//     though it were mana of any colour" substitutions, restricted mana whose
//     restriction permits the spell (CR 106.6), and — when no `cast` is given —
//     a CR 601.2f cost REDUCTION.
//
// The OVER-approximating pair (a CR 601.2f cost INCREASE — Thalia, Sphere of
// Resistance — and `cantSpendManaToCast`, Hogaak) is closed for a caller that
// passes `cast` (`CastProbe`): the cost is then priced through the gate's own
// `getCostModifiers` + `applyCostModifiers` pair and a `cantSpendManaToCast`
// card sees no mana source at all, exactly as `buildManaSourceUnits` zeroes
// them. A caller that omits `cast` still reads the PRINTED cost.
//
// PURE. No async, no state mutation.

import type {
    CardInstanceState,
    GameState,
    PlayerState,
    RestrictionSubject,
} from "./state";
import {
    normalizeManaCost,
    restrictedManaMayPay,
    unrestrictedFloatingMana,
} from "./state";
import type { Color, ManaCost } from "../cards/types";
import { normalizedHybridPips } from "./manaColors";
import {
    MANA_COLORS,
    getManaTapOptionRestriction,
    getManaTapOptionsDetailed,
    isTapLockedBySummoningSickness,
    manaGateBattlefields,
    mayHaveCostedManaTapOption,
    pureGenericManaSubCost,
    scanManaBoard,
} from "./constants";
import type { ManaBoardScan, ManaReplacementView } from "./constants";
import { getEffectiveActivatedAbilities } from "./activatedAbilities";
import { manaConverterColors } from "./manaConverters";
import { declaresTapManaBonus, tapManaBonusUnits } from "./tapManaBonus";
import { coverColoredAndHybridPips } from "./payWith";
import { applyCostModifiers, getCostModifiers } from "./state";
import { tryGetDefinition } from "../cards";

/** One entry per INDIVIDUAL mana a set of sources could produce, each entry the
 *  set of colours that mana could be. The currency every question below is
 *  asked in. */
export type ManaUnits = ReadonlyArray<ReadonlySet<Color>>;

/** A mana unit's colour set as a bitmask over `MANA_COLORS` (bit i = the i-th
 *  colour): five colours and colorless fit in six bits. */
type ColorMask = number;

const COLOR_BIT: Readonly<Record<Color, number>> = Object.fromEntries(
    MANA_COLORS.map((c, i) => [c, 1 << i])
) as Record<Color, number>;

/** One shared, never-mutated `Set` per colour mask. The census hands out these
 *  instead of building a tiny `Set` per unit: a unit is read-only to every
 *  consumer (`ManaUnits`), and JavaScriptCore constructs a `Set` in C++, which
 *  made the per-unit `new Set` a visible share of a WebKit search on boards
 *  with many mana sources (issue #10152). */
const UNIT_BY_MASK: readonly ReadonlySet<Color>[] = Array.from(
    { length: 1 << MANA_COLORS.length },
    (_, mask) =>
        new Set<Color>(MANA_COLORS.filter((c) => (mask & COLOR_BIT[c]) !== 0))
);

function unitOfMask(mask: ColorMask): ReadonlySet<Color> {
    return UNIT_BY_MASK[mask];
}

function maskOfColors(colors: Iterable<Color>): ColorMask {
    let mask = 0;
    // oxlint-disable-next-line tolaria/no-for-of -- an iterable (a Set or an array), not an array (issue #10126)
    for (const c of colors) mask |= COLOR_BIT[c] ?? 0;
    return mask;
}

/** The spell a castability probe is for: what CR 106.6 spend restrictions are
 *  judged against. */
export type ManaSpellContext = {
    types: readonly string[];
    supertypes: readonly string[];
    /** Colour + subtypes, for restrictions keyed on them (`colorless-eldrazi`). */
    subject?: RestrictionSubject;
    /** `handDiscardCostsNothing` for this cast: the census then counts a "Discard
     *  your hand" mana ability, as `planManaPayment` does. */
    handDiscardFree?: boolean;
};

/** A both-players battlefield view, as `getManaTapOptionsDetailed` wants it. */
type BattlefieldsView = ReadonlyArray<{
    playerId: string;
    battlefield: readonly CardInstanceState[];
}>;

/** Returns one entry per INDIVIDUAL mana a permanent could produce from a
 *  single tap, each entry being the set of colors that mana could be. A source
 *  that taps for multiple mana (Sol Ring → {C}{C}) yields multiple entries, so
 *  affordability counts the real quantity, not one-per-source.
 *
 *  A tap is a single shared cost, so only ONE mana ability can be used per
 *  activation (CR 605.1a) — but when a permanent declares MULTIPLE tap
 *  abilities (Starting Town: "{T}: Add {C}" and "{T}, Pay 1 life: Add one mana
 *  of any color", issue #1695) they are ALTERNATIVES for that same tap, not
 *  competitors where only the "best" one counts.
 *
 *  Single-authority form (issue #1695 finding 1, review-blocking): the unit
 *  list is derived from `getManaTapOptionsDetailed(…, { requireTap: true })`
 *  — the SAME list `getProducibleManaOptions` (the real auto-tap payment
 *  planner) and the tap mutations read — instead of re-deriving a parallel
 *  ability filter here. A prior version of this fix unioned every
 *  `activatedAbilities` entry with `!ability.cost.tap` as the only exclusion,
 *  which missed that `getManaTapOptionsDetailed` ALSO drops every
 *  sacrifice-cost option whenever a non-sacrifice tap option exists on the
 *  same source (`combined = nonSacrifice.length > 0 ? nonSacrifice :
 *  sacrifice` — "prefer non-destructive options; fall back to sacrifice only
 *  when there is no other way to tap this source for mana", constants.ts).
 *  Archaeological Dig ("{T}: Add {C}" / "{T}, Sacrifice: Add one mana of any
 *  color") is the case: only {C} is ever payable, but the old per-ability
 *  union offered the gate all five colors — a false-positive Cast button the
 *  payment step then refused. Routing through the shared helper makes the
 *  gate and the payment planner agree by construction; a life-cost ability
 *  (Starting Town) is NOT bucketed as a sacrifice option (only `cost
 *  .sacrifice` is), so the already-verified "errs toward affordable" bias for
 *  life costs is unchanged.
 *
 *  Every entry in the shared list (`ManaTapOption`) is one whole tap
 *  alternative — one ability's output, or one basic-land-subtype's intrinsic
 *  `{T}: Add C` (CR 305.6, folded in by `getManaTapOptionsDetailed` itself) —
 *  and only ONE alternative is ever used per tap. Each alternative is expanded
 *  into its own ordered per-mana colour-set list (one entry per unit of mana
 *  it produces), then every alternative is unioned position-by-position: the
 *  unit COUNT is the largest quantity any single alternative can produce
 *  (matches the existing "real quantity, not one-per-source" rule — only one
 *  alternative fires per tap, so quantity can't be summed across them), and
 *  each position's COLOR SET is the union of every alternative's colour at
 *  that position. An alternative shorter than the max simply has nothing to
 *  contribute past its own length, so it never inflates the quantity another
 *  alternative alone wouldn't already claim. This keeps the result
 *  declaration-order-independent (issue #1695 AC) and preserves the Sol
 *  Ring-style two-mana case (only one ability, no regression). A choice
 *  ability (dual land / Talisman) contributes one option per choice, so its
 *  colours land in the union exactly like the old "one unit, colors = union
 *  of choices" special case did.
 *
 *  CR 106.6 — a SPELL-SPECIFIC probe (`spell` given, the castability gate's
 *  `buildManaSourceUnits`) drops every option whose own ability's
 *  `manaRestriction` forbids that spell (`getManaTapOptionRestriction` +
 *  `restrictedManaMayPay`, shared with Auto-Tap's source builder) BEFORE the colours are unioned, so Delighted
 *  Halfling's any-colour "legendary spell" mana counts for a legendary spell
 *  and for nothing else, and an `Adarkar Unicorn` contributes nothing to any
 *  cast. Resolved per OPTION, not per card: the same permanent's unrestricted
 *  `{C}` stays. Without `spell` (the bot's leaf heuristic, which asks about no
 *  particular spell) the list is the spell-blind raw yield. */
function producibleManaUnitsWithDebt(
    card: CardInstanceState,
    /** CR 602.5b / 605.1a (issue #1695 re-review, regression fix) — the
     *  controller's id + a REAL, BOTH-PLAYERS `battlefields` view (built by
     *  `coloredCostLeftover` from `opts.state` when a caller has one).
     *  Board-dependent `canActivate` (Mox Opal's Metalcraft, Fanatic of
     *  Rhonas's Ferocious — both scan only the controller's own battlefield,
     *  `hasMetalcraft` in `types.ts` / the Ferocious closure in `mh3/green.cards.ts`)
     *  AND board-dependent `getManaChoices` (Fellwar Stone scans every OTHER
     *  player's battlefield) both need it. Omitting these args (as this
     *  function did before this fix) makes `minimalManaGateView` fall back to
     *  `{ players: [] }`, so `canActivate` is permanently false and the mana
     *  ability is dropped from the gate even though the real board — the one
     *  `convex/game.ts`'s payment planner passes — satisfies it. A view
     *  containing only the controller's OWN entry is NOT a safe substitute:
     *  Fellwar Stone's chooser explicitly skips any entry matching
     *  `controllerId`, so an own-only view makes it see zero opponents and
     *  return `[]` — which the caller treats as "no options" rather than
     *  falling back to the static list, trading the current safe
     *  over-approximation for an under-approximating hidden-cast bug of this
     *  same shape. See `coloredCostLeftover`'s `opts.state` doc for why this
     *  is only ever populated from a full `GameState`, never from `player`
     *  alone. */
    controllerId?: string,
    battlefields?: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>,
    spell?: ManaSpellContext,
    /** CR 106.7 / 614 — the per-turn mana replacements, so the unit colours
     *  are the mana a tap WOULD add (`getManaTapOptionsDetailed`). */
    replacements?: ManaReplacementView,
    /** The census's one walk over `battlefields`, see `ManaBoardScan`. */
    boardScan?: ManaBoardScan,
    /** Issue #14529 — read ONE costed option (its {@link costedManaOptionKey})
     *  instead of the free side, see {@link costedManaUpgradeCandidates}. */
    costedKey?: string
): {
    units: ReadonlySet<Color>[];
    debt: number;
    /** The {@link costedManaOptionKey}s of the `{T}` + generic options. */
    costedKeys: string[];
} {
    // requireTap: only a genuine {T} ability counts as an auto-payable "unit"
    // — the SAME `requireTap: true` invariant `getProducibleManaOptions` (the
    // real auto-tap planner) uses. Board view is identical between the two
    // WHEN THE CALLER HAS PASSED A `state` (issue #1751 finding 4, closed
    // fully by issue #1754): this function is fed the FULL, both-players
    // `battlefields` view built from `opts.state` (via `coloredCostLeftover`,
    // only when a caller has one — see that param's own doc), and
    // `getProducibleManaOptions`'s one caller (`planManaPayment`, moves.ts)
    // always builds and passes the same FULL, both-players view from its own
    // (mandatory) `state` param — so a self-referential ability (Mox Opal's
    // Metalcraft, Fanatic of Rhonas's Ferocious) AND an opponent-scanning
    // chooser (Fellwar Stone) are both visible to the two callers identically
    // ON THAT PATH. Issue #1757 closed the last board-blind `coloredCostLeftover`
    // callers that used to pass no `state` at all: `maxAffordableX`'s
    // bot-enumeration call site in moves.ts, every `genericManaShortfall`
    // caller, AND — a fifth holdout the reviewer's escalation surfaced in the
    // same round — the Phyrexian split solver's two remaining state-less call
    // sites (`solvePhyrexianSplit` in `enumerateCastMoves`, moves.ts, and
    // `resolvePhyrexianCastPayment` on the real server cast path, game.ts,
    // finding 1 / finding 2), plus `phyrexianLifePipOptions`'s
    // `projectPublicState` call site (gameProjections.ts, found while
    // verifying this very comment). Every caller now has a `state` in scope
    // and passes it, so this function only falls back to `undefined,
    // undefined` (board-blind) for a caller that genuinely has no `GameState`
    // on hand (there is none today); the "identical" guarantee is no longer
    // scoped to a subset of callers.
    const allOptions = getManaTapOptionsDetailed(
        card,
        controllerId,
        battlefields,
        {
            requireTap: true,
            boardScan,
            admitHandDiscard: spell?.handDiscardFree,
        },
        undefined,
        replacements
    );
    const detailed = spell
        ? allOptions.filter((opt) => {
              const restriction = getManaTapOptionRestriction(card, opt.source);
              return (
                  restriction === null ||
                  restrictedManaMayPay(restriction, card, {
                      kind: "spell",
                      ...spell,
                  })
              );
          })
        : allOptions;

    // Issue #2420 review finding 2 — the widened `requireTap` gate now also
    // returns a PURE-GENERIC `cost.mana` option (Farrelite Priest's
    // repeatable "{1}: Add {W}"), which is NET ZERO: activating it spends as
    // much generic mana as it returns, unlike a genuine {T} source. Counting
    // its produced colour as a free +1 unit (the pre-fix behaviour) let
    // `canPotentiallyPayCost` (below) offer "Cast" on a spell that was NOT
    // actually payable — measured on [Farrelite Priest, Plains] casting
    // Island Sanctuary {1}{W}. Net the ability's own funding requirement out
    // of its produced units so this affordance census matches what
    // `planManaPayment` (moves.ts) can ACTUALLY realise (it funds the same
    // sub-cost from an OTHER plain source, `fundGenericFromPlain`) —
    // deliberately still an OVER-approximation elsewhere (this function's own
    // header), never an under-approximation: a net-negative shape
    // (Nomadic Elf's `{X:1,G:1}`) is excluded upstream by
    // `isAutoPayableManaAbilityCost` (constants.ts) and never reaches
    // `detailed` at all, so it needs no clamp here.
    // CR 605.1a (issue #5444) — a COSTED TAP option (a filter land's "{1}, {T}:
    // Add {W}{U}") yields its FULL output and consumes its `{N}` from ANOTHER
    // source, so it is NOT trimmed here: `debt` carries the `N`, and
    // `netFundingDebts` settles it against the rest of the board. The option
    // that carries the least debt wins (a free alternative has none).
    const optionDebts: number[] = [];
    /** Parallel to the options: its key when the cost is `{T}` plus generic
     *  mana, nothing else — the only costed shape swapped in for a free one. */
    const manaOnlyKeys: (string | undefined)[] = [];
    const perOptionUnits: ColorMask[][] = detailed.map((opt) => {
        const units: ColorMask[] = [];
        const cList = MANA_COLORS;
        for (let j = 0; j < cList.length; j++) {
            const c = cList[j];
            const amount = opt.mana[c] ?? 0;
            for (let i = 0; i < amount; i++) units.push(COLOR_BIT[c]);
        }
        let optionDebt = 0;
        if (opt.source.kind === "activated") {
            const abilityId = opt.source.abilityId;
            const ability = getEffectiveActivatedAbilities(card).find(
                (r) => r.ability.id === abilityId
            )?.ability;
            // Issue #2420 review round 2 finding 2 — a `tapOtherFilter`
            // ability (Urza, Lord High Artificer's "Tap an untapped
            // artifact you control: Add {U}.") taps a DIFFERENT permanent
            // than `card`, so its produced mana is never CARD's own unit —
            // counting it here double-counted the fodder artifact against
            // that SAME artifact's own row, elsewhere in this same census
            // (measured: [Urza, Mox Sapphire] casting Lord of Atlantis
            // {U}{U} — offered "cast" although `planManaPayment` returns
            // null). This function contributes 0 for a `tapOtherFilter`
            // ability's OWNER; `coloredCostLeftover` (below) models the
            // real capacity instead, by widening each matching untapped
            // FODDER candidate's own row with the ability's produced
            // colours — capacity bounded at one unit per physical
            // permanent, never per ability.
            if (ability?.cost.tapOtherFilter) {
                units.length = 0;
            }
            const generic = ability?.cost.mana
                ? pureGenericManaSubCost(ability.cost.mana)
                : null;
            if (generic !== null && generic > 0) {
                if (ability?.cost.tap && units.length >= generic) {
                    optionDebt = generic;
                } else {
                    units.splice(Math.max(0, units.length - generic));
                }
            }
        }
        optionDebts.push(units.length > 0 ? optionDebt : -1);
        manaOnlyKeys.push(
            optionDebt > 0 &&
                opt.source.kind === "activated" &&
                isTapAndGenericManaOnly(card, opt.source.abilityId)
                ? costedManaOptionKey(opt.source)
                : undefined
        );
        return units;
    });
    // A free option beside a costed one (Shimmering Grotto's "{T}: Add {C}" and
    // "{1},{T}: Add one mana of any color"): the costed colours must not merge
    // into the free option's slot, or they would be spent without the funder.
    // Both are mana abilities (CR 605.1a) on one {T}, so a census reads one side:
    // the free one, or — `costedKey` — one costed option. One, never the
    // merge of several: a tap adds one chosen colour, not a mix of them.
    const hasFree = optionDebts.some((d) => d === 0);
    if (costedKey !== undefined) {
        optionDebts.forEach((_d, i) => {
            if (manaOnlyKeys[i] !== costedKey) {
                optionDebts[i] = -1;
                perOptionUnits[i] = [];
            }
        });
    } else if (hasFree) {
        optionDebts.forEach((d, i) => {
            if (d > 0) perOptionUnits[i] = [];
        });
    }
    const debt =
        hasFree && costedKey === undefined
            ? 0
            : optionDebts.reduce(
                  (m, d) => (d > 0 ? Math.min(m, d) : m),
                  Infinity
              );

    const maxLen = perOptionUnits.reduce((m, u) => Math.max(m, u.length), 0);
    const best: ReadonlySet<Color>[] = [];
    for (let i = 0; i < maxLen; i++) {
        let mask = 0;
        for (let j = 0; j < perOptionUnits.length; j++) {
            const units = perOptionUnits[j];
            mask |= units[i] ?? 0;
        }
        best.push(unitOfMask(mask));
    }
    return {
        units: best,
        debt: Number.isFinite(debt) ? debt : 0,
        costedKeys: manaOnlyKeys.filter((k) => k !== undefined),
    };
}

/** One activated mana tap option of a permanent: its ability and, for a choice
 *  ability, the choice. */
export function costedManaOptionKey(source: {
    abilityId: string;
    choiceIndex?: number;
}): string {
    return `${source.abilityId}:${source.choiceIndex ?? ""}`;
}

/** True when activated ability `abilityId` of `card` costs `{T}` and generic
 *  mana and nothing else. */
export function isTapAndGenericManaOnly(
    card: CardInstanceState,
    abilityId: string
): boolean {
    const cost = getEffectiveActivatedAbilities(card).find(
        (r) => r.ability.id === abilityId
    )?.ability.cost;
    if (!cost?.tap || !cost.mana) return false;
    if ((pureGenericManaSubCost(cost.mana) ?? 0) <= 0) return false;
    return Object.entries(cost).every(
        ([leg, value]) => leg === "tap" || leg === "mana" || !value
    );
}

/** The choices multiply: past this many the census under-reads, which never
 *  offers an unpayable cast. */
const MAX_COSTED_UPGRADE_SETS = 64;

/** A permanent and the costed options worth reading instead of its free one. */
export type CostedManaCandidate = { id: string; keys: string[] };

/** One choice: which permanents use a costed option, and which one. */
export type CostedManaUpgrades = ReadonlyMap<string, string>;

/** The untapped permanents with a costed mana option worth reading INSTEAD of
 *  their free one (issue #14529: Three Tree City, Cabal Stronghold's
 *  "{T}: Add {C}" beside "{N}, {T}: Add …"): it nets strictly more mana, or as
 *  much in a colour the free one lacks. A filter that nets less (Shimmering
 *  Grotto) is never one.
 *
 *  "More" does not make the costed option the only reading: its `{N}` comes out
 *  of other sources, so a spell may be payable only with the free one. Every
 *  caller asks "payable with EITHER" — the free census first, then each of
 *  {@link costedManaUpgradeSets}. */
export function costedManaUpgradeCandidates(
    battlefield: readonly CardInstanceState[],
    controllerId: string,
    battlefields: BattlefieldsView,
    replacements?: ManaReplacementView
): CostedManaCandidate[] {
    const out: CostedManaCandidate[] = [];
    for (let j = 0; j < battlefield.length; j++) {
        const perm = battlefield[j];
        if (perm.isTapped || isTapLockedBySummoningSickness(perm)) continue;
        if (!mayHaveCostedManaTapOption(perm)) continue;
        const read = (costedKey?: string) =>
            producibleManaUnitsWithDebt(
                perm,
                controllerId,
                battlefields,
                undefined,
                replacements,
                undefined,
                costedKey
            );
        const free = read();
        if (free.debt !== 0 || free.units.length === 0) continue;
        const freeColors = free.units.reduce((m, u) => m | maskOfColors(u), 0);
        const keys = free.costedKeys.filter((key) => {
            const costed = read(key);
            if (costed.units.length === 0) return false;
            const gain = costed.units.length - costed.debt - free.units.length;
            return (
                gain > 0 ||
                (gain === 0 &&
                    costed.units.some(
                        (u) => (maskOfColors(u) & ~freeColors) !== 0
                    ))
            );
        });
        if (keys.length > 0) out.push({ id: perm.id, keys });
    }
    return out;
}

/** Every non-empty choice of one costed option per chosen candidate. */
export function costedManaUpgradeSets(
    candidates: readonly CostedManaCandidate[]
): CostedManaUpgrades[] {
    let sets: CostedManaUpgrades[] = [new Map()];
    for (let j = 0; j < candidates.length; j++) {
        const { id, keys } = candidates[j];
        sets = sets.concat(
            sets.flatMap((set) => keys.map((key) => new Map(set).set(id, key)))
        );
        sets.length = Math.min(sets.length, MAX_COSTED_UPGRADE_SETS + 1);
    }
    return sets.slice(1);
}

/** True when the permanent makes mana with no funding leg of its own — the
 *  Improvise gate: a costed tap (Mana Cylix) is netted by the census, so it
 *  does not count as the artifact's own mana unit. */
export function producesUncostedMana(
    card: CardInstanceState,
    controllerId?: string,
    battlefields?: BattlefieldsView
): boolean {
    const { units, debt } = producibleManaUnitsWithDebt(
        card,
        controllerId,
        battlefields
    );
    return units.length > 0 && debt === 0;
}

/** The unit census of one permanent's mana abilities (CR 605.1a), with a costed
 *  tap's `{N}` NOT yet netted out — see {@link producibleManaUnitsWithDebt}.
 *  Callers that fold a whole board go through {@link boardManaCensus}. */
export function getProducibleManaUnits(
    card: CardInstanceState,
    controllerId?: string,
    battlefields?: BattlefieldsView
): ReadonlySet<Color>[] {
    return producibleManaUnitsWithDebt(card, controllerId, battlefields).units;
}

/** One permanent's contribution to a census: its unit rows and the `{N}` it
 *  consumes from other sources (a costed tap's generic leg, issue #5444). */
type ManaSegment = { rows: ReadonlySet<Color>[]; debt: number };

/** CR 605.1a / 601.2g (issue #5444) — settle every costed tap's `{N}` against
 *  the OTHER permanents' units and flatten the segments into the unit list.
 *
 *  A filter land ("{1}, {T}: Add {W}{U}") keeps its full yield and takes `N`
 *  units out of the plain sources, the LEAST flexible first — the unit a player
 *  would spend on the `{1}`, which leaves the board as much colour as the real
 *  payment does. Only a plain source funds (a costed permanent's units are its
 *  own output, not a spare), and a debt no plain source can cover removes that
 *  land's yield entirely: it cannot fund itself. */
function netFundingDebts(
    segments: readonly ManaSegment[]
): ReadonlySet<Color>[] {
    const funders = segments
        .filter((seg) => seg.debt === 0)
        .flatMap((seg) => seg.rows.map((row) => ({ row, spent: false })));
    const out: ReadonlySet<Color>[] = [];
    for (let j = 0; j < segments.length; j++) {
        const seg = segments[j];
        if (seg.debt === 0) continue;
        const free = funders
            .filter((f) => !f.spent)
            .sort((x, y) => x.row.size - y.row.size);
        if (free.length < seg.debt) continue;
        for (let i = 0; i < seg.debt; i++) free[i].spent = true;
        const rowList = seg.rows;
        for (let k = 0; k < rowList.length; k++) {
            const row = rowList[k];
            out.push(row);
        }
    }
    for (let j = 0; j < funders.length; j++) {
        const f = funders[j];
        if (!f.spent) out.push(f.row);
    }
    return out;
}

/** Both mana censuses of one battlefield, from ONE walk (issue #3531).
 *
 *  - `now` — what its controller can actually spend this instant: untapped,
 *    not summoning-locked (CR 302.1).
 *  - `base` — every mana source they control, tap state ignored: what the mana
 *    BASE is made of, which is the quantity mana DEVELOPMENT is about (a tapped
 *    Swamp and a summoning-sick Llanowar Elves are both part of the base and
 *    neither can pay for anything right now).
 *
 *  ONE walk because `getManaTapOptionsDetailed` is the expensive part and both
 *  questions want the same per-permanent answer. MEASURED on the ISMCTS leaf
 *  path (10 permanents a side, 5 instants in hand, 20k `evaluate` calls, three
 *  interleaved runs): the scalar proxy this reader replaces ran 49.8 / 58.1 /
 *  54.5 µs per call and the shared census runs 72.2 / 67.2 / 68.0 — about +28%,
 *  which is the price of the colour information itself. Two independent walks
 *  cost roughly half as much again, and bought nothing: the tap-state gates are
 *  the only difference between the two lists.
 *
 *  A cheap `hasManaAbility` pre-filter would skip the expensive call for the
 *  creatures that make up most of a battlefield — and is deliberately NOT here:
 *  `coloredCostLeftover` (the real castability gate, `rules.ts`) shares this
 *  census and has never had one, so adding it would move the CAST AFFORDANCE
 *  for any source the two probes disagree about. A perf tweak must not change
 *  which spells the client offers.
 *
 *  Both lists are folded exactly as the castability gate folds them (CR 605.1a
 *  / 605.4 / 302.1):
 *
 *  - one entry per mana a source taps for, so a {C}{C} source (Sol Ring) is two
 *    units and not one (issue #132);
 *  - a `tapOtherFilter` converter (Urza's "Tap an untapped artifact you
 *    control: Add {U}") WIDENS each matching fodder permanent's own row rather
 *    than adding an independent unit, which would double-count the fodder
 *    (issue #2420) — `manaConverterColors` is the same authority
 *    `planManaPayment` plans against;
 *  - a Wild-Growth-style triggered mana ability (CR 605.4) on another permanent
 *    adds its bonus units, gated on the land actually producing base mana,
 *    because the trigger only fires on a for-mana tap. */
export function boardManaCensus(
    battlefield: readonly CardInstanceState[],
    opts: {
        converters?: ReadonlyMap<string, ReadonlySet<Color>>;
        controllerId?: string;
        battlefields?: BattlefieldsView;
        /** Skip the `base` list when no caller wants it — the leaf heuristic
         *  asks for both, `coloredCostLeftover` only for `now`. */
        wantBase?: boolean;
        /** CR 106.6 — judge each option's spend restriction against this
         *  spell; omitted = spell-blind. */
        spell?: ManaSpellContext;
        /** CR 106.7 / 614 — see `producibleManaUnitsWithDebt`. */
        replacements?: ManaReplacementView;
        /** Issue #14529 — permanents read through a costed option. */
        upgraded?: CostedManaUpgrades;
    } = {}
): { now: ReadonlySet<Color>[]; base: ReadonlySet<Color>[] } {
    const converters = opts.converters;
    const wantBase = opts.wantBase ?? true;
    const now: ManaSegment[] = [];
    const base: ManaSegment[] = [];
    // The whole-board questions every source would otherwise ask in turn. The
    // census only reads, so one walk answers them for the whole loop.
    const boardScan = opts.battlefields
        ? scanManaBoard(opts.battlefields)
        : undefined;
    const tapBonuses = declaresTapManaBonus(battlefield);
    for (let j = 0; j < battlefield.length; j++) {
        const perm = battlefield[j];
        const widen = converters?.get(perm.id);
        const widenMask = widen ? maskOfColors(widen) : 0;
        // CR 302.1 — a summoning-sick permanent can't pay {T}. It CAN still be
        // tapped to pay another permanent's `tapOtherFilter` cost (CR 302.6
        // gates a {T}/{Q} cost and nothing else), so it still contributes the
        // converter's colours as its one unit RIGHT NOW.
        const spendableNow =
            !perm.isTapped && !isTapLockedBySummoningSickness(perm);
        if (!spendableNow && !wantBase) {
            if (!perm.isTapped && widenMask !== 0) {
                now.push({ rows: [unitOfMask(widenMask)], debt: 0 });
            }
            continue;
        }
        const { units, debt } = producibleManaUnitsWithDebt(
            perm,
            opts.controllerId,
            opts.battlefields,
            opts.spell,
            opts.replacements,
            boardScan,
            opts.upgraded?.get(perm.id)
        );
        const row: ReadonlySet<Color>[] = [];
        if (widenMask !== 0) {
            // Fold the converter's colours into ONE unit — the FIRST slot of
            // this permanent's own row when it has one (a second, independent
            // unit would re-introduce the double-count), or a single new row
            // when `perm` has no mana ability of its own.
            if (units.length > 0) {
                row.push(unitOfMask(maskOfColors(units[0]) | widenMask));
                for (let i = 1; i < units.length; i++) row.push(units[i]);
            } else {
                row.push(unitOfMask(widenMask));
            }
        } else {
            const unitList = units;
            for (let k = 0; k < unitList.length; k++) {
                const unit = unitList[k];
                row.push(unit);
            }
        }
        if (tapBonuses && units.length > 0) {
            const unitList2 = tapManaBonusUnits(battlefield, perm);
            for (let k = 0; k < unitList2.length; k++) {
                const unit = unitList2[k];
                row.push(unit);
            }
        }
        // Units are read-only (`ManaUnits`), so both lists share the rows.
        if (wantBase) base.push({ rows: row, debt });
        if (spendableNow) {
            now.push({ rows: row, debt });
        } else if (!perm.isTapped && widenMask !== 0) {
            now.push({ rows: [unitOfMask(widenMask)], debt: 0 });
        }
    }
    return { now: netFundingDebts(now), base: netFundingDebts(base) };
}

/** The `now` half of {@link boardManaCensus} — what this battlefield can pay
 *  with this instant. `coloredCostLeftover` (`rules.ts`) asks for exactly this,
 *  so the gate and the bot share one census. */
export function boardManaUnits(
    battlefield: readonly CardInstanceState[],
    opts: {
        converters?: ReadonlyMap<string, ReadonlySet<Color>>;
        controllerId?: string;
        battlefields?: BattlefieldsView;
        spell?: ManaSpellContext;
        replacements?: ManaReplacementView;
        upgraded?: CostedManaUpgrades;
    } = {}
): ReadonlySet<Color>[] {
    return boardManaCensus(battlefield, { ...opts, wantBase: false }).now;
}

/** The floating pool as units (CR 106.4) — one entry per mana, each a fixed
 *  single colour. */
function poolUnits(player: PlayerState): ReadonlySet<Color>[] {
    const units: ReadonlySet<Color>[] = [];
    const cList = MANA_COLORS;
    for (let j = 0; j < cList.length; j++) {
        const c = cList[j];
        const n = player.manaPool[c] ?? 0;
        for (let i = 0; i < n; i++) units.push(unitOfMask(COLOR_BIT[c]));
    }
    // CR 106.6 (issue #3235) — floating mana that is tagged but not RESTRICTED
    // (a rider, or firebending's end-of-combat lifetime) is spendable on
    // anything, so it is pool mana as far as this census is concerned. Without
    // it a bot that just attacked with a firebender reads its own four red as
    // zero. Genuinely restricted units stay out: their eligibility depends on
    // the cost being paid, which this census does not know.
    const unitList = unrestrictedFloatingMana(player);
    for (let j = 0; j < unitList.length; j++) {
        const unit = unitList[j];
        if (!(MANA_COLORS as readonly string[]).includes(unit.color)) continue;
        for (let i = 0; i < unit.amount; i++) {
            units.push(unitOfMask(COLOR_BIT[unit.color as Color]));
        }
    }
    return units;
}

/** `player`'s BATTLEFIELD censuses — the pool deliberately NOT included, which
 *  is the half {@link manaCensusFor} wraps and the half a CR 608.2g mana
 *  window needs on its own (issue #3569): "how much could this seat still MAKE
 *  by tapping?" is a different question from "how much can it spend?", and
 *  adding the two is only sound while neither already contains the other.
 *
 *  `now` is every untapped source's units, `base` the whole base ignoring tap
 *  state. See {@link manaCensusFor} for why `state` is threaded. */
export function boardCensusFor(
    state: GameState | undefined,
    player: PlayerState
): { now: ReadonlySet<Color>[]; base: ReadonlySet<Color>[] } {
    const battlefields = state ? manaGateBattlefields(state) : undefined;
    return boardManaCensus(player.battlefield, {
        converters: state ? manaConverterColors(state, player) : undefined,
        controllerId: battlefields ? player.id : undefined,
        battlefields,
        replacements: state,
    });
}

/** Both of `player`'s mana censuses, pool included, from one battlefield walk
 *  (issue #3531): `now` is what they can pay with this instant — the
 *  colour-aware replacement for the scalar `availableManaFor` proxy — and
 *  `base` is what their mana base is made of.
 *
 *  `state` is threaded so a board-dependent mana ability is judged against the
 *  REAL, BOTH-PLAYERS board, exactly as the castability gate judges it: Mox
 *  Opal's Metalcraft and Fanatic of Rhonas's Ferocious scan the controller's
 *  own battlefield, Fellwar Stone scans every OTHER player's. A view built
 *  from `player` alone is NOT a safe substitute — Fellwar Stone's chooser
 *  skips the entry matching `controllerId`, sees zero opponents and returns
 *  `[]`, which reads as "no options" instead of falling back to its static
 *  list. Omitted entirely, `minimalManaGateView(undefined)` makes every
 *  board-dependent `canActivate` false, so such a source drops out of the
 *  census — the safe, under-approximating direction, and the fallback for a
 *  caller with no `GameState` on hand.
 *
 *  The floating pool joins BOTH halves: mana already in the pool is spendable
 *  now (CR 106.4) and is evidence the base produced it. */
export function manaCensusFor(
    state: GameState | undefined,
    player: PlayerState
): { now: ReadonlySet<Color>[]; base: ReadonlySet<Color>[] } {
    const census = boardCensusFor(state, player);
    const unitList = poolUnits(player);
    for (let i = 0; i < unitList.length; i++) {
        const unit = unitList[i];
        census.now.push(unit);
        census.base.push(unit);
    }
    return census;
}

/** One half of {@link manaCensusFor}, for a caller that wants only one. */
export function manaUnitsFor(
    state: GameState | undefined,
    player: PlayerState,
    opts: { ignoreTapState?: boolean } = {}
): ReadonlySet<Color>[] {
    const census = manaCensusFor(state, player);
    return opts.ignoreTapState ? census.base : census.now;
}

/** The cast a probe is FOR: lets the reader price the post-modifier cost the
 *  gate prices (CR 601.2f) instead of the printed one. `caster` is the
 *  ANNOUNCING player (CR 601.2a) — the seat whose units are being asked. */
export type CastProbe = {
    state: GameState;
    caster: PlayerState;
    card: CardInstanceState;
};

/** The probe for `player` casting `card`, or undefined when the caller holds
 *  no `GameState` (the printed-cost fallback). */
export function castProbeFor(
    state: GameState | undefined,
    player: PlayerState,
    card: CardInstanceState
): CastProbe | undefined {
    return state ? { state, caster: player, card } : undefined;
}

/** CR 601.2f — "You can't spend mana to cast this spell" (Hogaak): the gate
 *  (`buildManaSourceUnits`, `rules.ts`) drops every mana source for it. */
function cantSpendManaOn(cast: CastProbe | undefined): boolean {
    if (!cast) return false;
    const id = (cast.card.card as { id?: string }).id ?? "";
    return tryGetDefinition(id)?.cantSpendManaToCast ?? false;
}

/** The normalized cost this module prices, with Phyrexian pips folded (CR
 *  107.4f / 202.3f).
 *
 *  `normalizeManaCost` drops the `phyrexian` record entirely — its value is an
 *  object, not a number — so a Phyrexian pip would read as FREE here, which
 *  over-approximates castability in the one direction this reader must not.
 *  Each pip is charged as one GENERIC mana while the caster can still afford
 *  the 2-life alternative, and as its own COLOUR once they cannot. Charging
 *  the life-payable pip as generic rather than as nothing is deliberate: it is
 *  exactly what the `manaValue` proxy this reader replaces already charged, so
 *  a Phyrexian cost never becomes MORE castable than it was, and the full
 *  mana-vs-life split space stays where it belongs — `solvePhyrexianSplit`, on
 *  the real cast path. */
function pricedCost(
    cost: ManaCost,
    life: number,
    cast?: CastProbe
): {
    normalized: Record<string, number>;
    hybrid: ReadonlyArray<readonly [Color, Color]>;
} {
    const normalized = normalizeManaCost(cost);
    if (cost.phyrexian) {
        let lifeLeft = life;
        const entries2 = Object.entries(cost.phyrexian);
        for (let j = 0; j < entries2.length; j++) {
            const [color, count] = entries2[j];
            for (let i = 0; i < (count ?? 0); i++) {
                if (lifeLeft >= 2) {
                    lifeLeft -= 2;
                    normalized.X = (normalized.X ?? 0) + 1;
                } else {
                    normalized[color] = (normalized[color] ?? 0) + 1;
                }
            }
        }
    }
    // CR 601.2f — increases, then reductions, through the pair the gate and
    // the real payment path share; never a second copy of the arithmetic.
    if (cast) {
        applyCostModifiers(
            normalized,
            getCostModifiers(
                cast.state,
                cast.card,
                "spell",
                undefined,
                cast.caster.id
            )
        );
    }
    return { normalized, hybrid: normalizedHybridPips(normalized) };
}

/** CR 601.2f — the TOTAL mana `cast` costs its caster on `cast.state`: the
 *  post-modifier cost this reader prices (`pricedCost`), every pip counted
 *  once. Issue #5363 reads a cost modifier's standing worth as the difference
 *  of this number with and without its source, so the Bot's mana-economy
 *  reading and its castability reading price one cost, never two copies of
 *  the arithmetic. Zero for a card with no mana cost. */
export function castCostTotal(
    cost: ManaCost | undefined,
    cast: CastProbe
): number {
    if (!cost) return 0;
    const { normalized } = pricedCost(cost, cast.caster.life, cast);
    let total = 0;
    const amountList = Object.values(normalized);
    for (let i = 0; i < amountList.length; i++) {
        const amount = amountList[i];
        total += amount;
    }
    return total;
}

/** Whether `units` can pay `cost` outright — every coloured and hybrid pip
 *  matched to its OWN source, and enough sources left over for the generic
 *  portion. The colour-aware replacement for
 *  `manaValue(cost) <= availableManaFor(player)`, and the exact assignment
 *  (`coverColoredAndHybridPips`) the real castability gate runs from
 *  `coloredCostLeftover` (`rules.ts`), so the bot's model and the gate cannot
 *  disagree about what a board can cast. */
export function canPayCost(
    units: ManaUnits,
    cost: ManaCost | undefined,
    opts: { life?: number; cast?: CastProbe } = {}
): boolean {
    if (!cost) return true;
    const { normalized, hybrid } = pricedCost(cost, opts.life ?? 0, opts.cast);
    const leftover = coverColoredAndHybridPips(
        cantSpendManaOn(opts.cast) ? [] : units,
        normalized,
        hybrid
    );
    return leftover !== null && leftover >= (normalized.X ?? 0);
}

/** Whether `units` contain a source for every COLOUR `cost` demands — a
 *  membership question, not a matching one, and deliberately blind to HOW MANY
 *  sources each pip would need.
 *
 *  This is the question a mana BASE answers, and it is a different question
 *  from {@link canPayCost}. Being on curve is about a base a hand is developing
 *  TOWARD: one Island and a held Counterspell ({U}{U}) is the canonical
 *  "behind on lands" position, and `manaDevelopmentTerm` exists to price
 *  exactly it. Running the pip-matching greedy here would answer `null` for
 *  that hand — it consumes one distinct source per pip — so demand could never
 *  exceed the source count, `min(lands, curveTop)` would collapse to
 *  `curveTop`, and the whole "you are behind" half of the term would be
 *  deleted in the commonest shape there is. Five Mountains still develop
 *  nothing toward {B}{B}, which is the blindness this separates out; one Island
 *  develops plenty toward {U}{U}.
 *
 *  A hybrid pip (CR 202.1a) is covered when EITHER of its colours is present —
 *  the same "any source holding either" rule the greedy uses.
 *
 *  Generic and {X} pips demand no colour at all, so they are ignored here;
 *  colourless {C} is a real requirement and is matched like any other. */
export function coversCostColors(
    units: ManaUnits,
    cost: ManaCost | undefined,
    opts: { life?: number; cast?: CastProbe } = {}
): boolean {
    if (!cost) return true;
    const { normalized, hybrid } = pricedCost(cost, opts.life ?? 0, opts.cast);
    if (cantSpendManaOn(opts.cast)) units = [];
    const cList = MANA_COLORS;
    for (let i = 0; i < cList.length; i++) {
        const c = cList[i];
        if ((normalized[c] ?? 0) === 0) continue;
        if (!units.some((u) => u.has(c))) return false;
    }
    const entries = hybrid;
    for (let i = 0; i < entries.length; i++) {
        const [c1, c2] = entries[i];
        if (!units.some((u) => u.has(c1) || u.has(c2))) return false;
    }
    return true;
}
