import type {
    ActivatedAbility,
    BoardManaAmountSource,
    BoardManaColorSource,
    CardDefinition,
    ExpandedCardDefinition,
    CardSupertype,
    Color,
    ManaCost,
    PermanentView,
    TriggerStateView,
} from "../cards/types";
// CR 605.1a — the DECLARATIVE board-derived mana-colour descriptor
// (`ActivatedAbility.manaColorSource`) is evaluated with the engine's SINGLE
// permanent-filter matcher, not a mana-local copy of one. Both modules are
// cycle-free leaves (`cards/filters` imports only `cards/types`;
// `cards/snowReads` is the dependency-free supertype leaf `gre/snow`
// re-exports), so this adds no import cycle.
import { matchesPermanentFilter } from "../cards/filters";
import type { MatchablePermanent, PermanentFilter } from "../cards/filters";
import { liveDefinitionOf } from "../cards/liveStatics";
import { liveSupertypesOf } from "../cards/snowReads";
import { chosenColorOf, LANDWALK_KEYWORD_BY_BASIC_TYPE } from "../cards/types";
import type { CardType } from "../cards/types";
import type { ManaPaymentSubject, ManaRestriction } from "./types";
import {
    ARTIFACT_SUBTYPES,
    CREATURE_SUBTYPES,
    ENCHANTMENT_SUBTYPES,
    LAND_SUBTYPES,
    PLANESWALKER_TYPES,
    SPELL_SUBTYPES,
} from "../oracle/grammar/shared/subtypes";

/** CR 205.3j — the planeswalker types, re-exported from the grammar's subtype
 *  tables (`oracle/grammar/shared/subtypes.ts`, checked against the vendored
 *  CR by `scripts/__tests__/oracle-subtypes.test.ts`). */
export { PLANESWALKER_TYPES };
import {
    NEVER_AUTO_PAYABLE_COST_LEGS as DERIVED_NEVER_AUTO_PAYABLE_COST_LEGS,
    type NeverAutoPayableCostLeg,
} from "./costLegClaims";
import { tryGetDefinition } from "../cards";
// CR 611.2a / 613.1f (issue #1880) — the POST-LAYER activated-ability set
// (native + granted, minus a "loses all abilities" suppression). Every mana
// probe below reads it instead of `cardDef.activatedAbilities` so a GRANTED
// `{T}: Add …` (Urza's Saga chapter I) is visible to the auto-tap solver and
// the castability probe exactly like a printed one.
import { getEffectiveActivatedAbilities } from "./activatedAbilities";
import { exhaustGateOpen } from "./exhaust";
import {
    hasOwnActivationGate,
    instantSpeedGateOpen,
    ownActivationGateOpen,
} from "./activationCondition";
import { sectionAbilityGateOpen } from "../cards/abilities/activatedSectionGate";
import { maxSpeedGateOpen } from "./speed";
import {
    activationRestrictionViolation,
    boardDeclaresActivationRestriction,
} from "./activationRestrictions";
import type {
    CardInstanceState,
    GameState,
    ManaSubstitution,
    PendingTarget,
} from "./state/declarations";
import type { ContinuousEffect } from "./continuousEffects";
import { applySubstitution } from "./textChanges";
import { STATIC_EFFECT_CTX, beginLayer7Pass, getEffectivePT } from "./layers";
import type { LayerStateView } from "./layers";
import {
    triggerViewGraveyardCard,
    triggerViewPermanent,
} from "./triggerStateViewRows";
import {
    MANA_COLORS,
    COLORED_MANA_COLORS,
    LAND_SUBTYPE_MANA,
    hybridCostKey,
    restrictedXCostKey,
    parseRestrictedXCostKey,
    restrictedXPipCount,
    takeGenericPoints,
    parseHybridCostKey,
    normalizedHybridPips,
    assignHybridPips,
    substitutionsForBreadth,
} from "./manaColors";

/** Sentinel card id for opaque library placeholders the vs-AI Bot's search
 *  world is rehydrated with (issue #136). The wire projects a library as a
 *  count only; the adapter rebuilds it with placeholder instances carrying this
 *  id so simulated draws have cards to take without tripping the deck-out SBA.
 *  The id resolves to no `CardDefinition` and `getLegalActions` suppresses all
 *  actions on it, so a drawn placeholder never surfaces as a legal move. */
export const PLACEHOLDER_CARD_ID = "placeholder:hidden-library";

/** Intrinsic mana abilities for basic land subtypes (CR 305.6). Canonical
 *  definition lives in the dependency-free `gre/manaColors.ts` leaf (issue
 *  #927 — breaks the `constants → layers → cards/colors → constants` cycle
 *  `getEffectivePower`/`getEffectiveToughness` would otherwise create);
 *  re-exported here so every existing `from "../gre/constants"` import site
 *  is unaffected. */
export { LAND_SUBTYPE_MANA };

// Landwalk keywords mapped to the land subtype they reference (CR 702.14c-g).
// The five-basic-type leg is DERIVED from `LANDWALK_KEYWORD_BY_BASIC_TYPE`
// (`cards/types.ts` — inverted here), not a hand-authored parallel table, so
// the two can't drift; only the non-basic `desertwalk` entry is added on top.
// `LANDWALK_KEYWORD_BY_BASIC_TYPE` itself lives in `cards/types.ts` rather
// than here because this module imports the card registry (`../cards`,
// below) — a `cards/sets/**` card file importing FROM this module re-opens
// the set↔registry eval-time cycle documented at `arn/white.cards.ts` /
// `inv/red.cards.ts` (confirmed by trial: `LANDWALK_KEYWORD_BY_BASIC_TYPE` read as
// `undefined` mid-evaluation when defined here and imported by two set
// files loaded together through the registry). `cards/types.ts` is a
// dependency-free leaf, so cross-set card files (Magnigoth Treefolk
// `pls/green.cards.ts`, Traveler's Cloak `inv/blue.cards.ts`) import the basic-type table
// from there instead.
export const LANDWALK_KEYWORDS: Record<string, string> = {
    ...Object.fromEntries(
        Object.entries(LANDWALK_KEYWORD_BY_BASIC_TYPE).map(
            ([subtype, keyword]) => [keyword, subtype]
        )
    ),
    desertwalk: "Desert",
};

/** Landwalk keywords keyed on a land *supertype* (CR 205.4 / 702.14) rather
 *  than a subtype. "Legendary landwalk" (Livonya Silone, LEG) is the only
 *  printed instance — the attacker can't be blocked while the defending player
 *  controls a land with the named supertype. Kept separate from
 *  `LANDWALK_KEYWORDS` because the match reads `supertypes`, which lives on the
 *  card definition (CR 205.4 — not a text-changeable, instance-mutable field),
 *  whereas subtype landwalk reads the instance's substitution-rewritten
 *  `subtypes`. */
export const LANDWALK_SUPERTYPE_KEYWORDS: Record<string, CardSupertype> = {
    "legendary landwalk": "Legendary",
};

/** Snow landwalk keywords (CR 702.14 / 205.4a) keyed on the basic land
 *  *subtype* the snow land must also have — the attacker can't be blocked
 *  while the defending player controls a SNOW land of that subtype (Legions
 *  of Lim-Dûl's "snow swampwalk", Rime Dryad's "snow forestwalk"). Kept
 *  separate from `LANDWALK_KEYWORDS` because the match additionally requires
 *  the live Snow supertype (`hasSnowSupertype`), not just the subtype.
 *  Barbarian Guides grants a chosen-subtype snow landwalk at runtime via the
 *  same keyword strings. */
export const LANDWALK_SNOW_SUBTYPE_KEYWORDS: Record<string, string> = {
    "snow plainswalk": "Plains",
    "snow islandwalk": "Island",
    "snow swampwalk": "Swamp",
    "snow mountainwalk": "Mountain",
    "snow forestwalk": "Forest",
};

/** Card types a resolving STACK ITEM can become on resolution — defined in the
 *  leaf `cards/types` module so card sets can reference it without a registry
 *  import cycle; re-exported here for back-compat. For the full CR 300.1
 *  permanent-type set (incl. Land) use the canonical `PERMANENT_TYPES`
 *  re-exported just below. */
export { CASTABLE_PERMANENT_TYPES } from "../cards/types";

/** The complete CR 300.1 permanent card types (incl. Land). Canonical
 *  definition in the leaf `cards/types` module (avoids a registry import
 *  cycle); re-exported here for engine-side consumers. */
export { PERMANENT_TYPES } from "../cards/types";

/**
 * Permanent types that can be dealt damage (CR 120.3). Damage to any other
 * permanent (artifact, enchantment, land) is a no-op. This is also the set
 * of permanent types matched by a `"any target"` spell (CR 115.4).
 *
 * The canonical definition lives in the leaf `cards/types` module (so card
 * sets can import it without a registry import cycle); re-exported here for
 * the engine-side consumers that already import it from `gre/constants`.
 */
export { DAMAGEABLE_PERMANENT_TYPES } from "../cards/types";
import { DAMAGEABLE_PERMANENT_TYPES } from "../cards/types";

export function isDamageablePermanent(card: CardInstanceState): boolean {
    return DAMAGEABLE_PERMANENT_TYPES.some((t) => card.types.includes(t));
}

/** CR 306 — true iff this permanent is a planeswalker. Damage to a planeswalker
 *  removes loyalty counters instead of being marked (CR 120.3 / 704.5i), and
 *  the 0-loyalty SBA (CR 704.5i) scans on it. */
export function isPlaneswalker(card: CardInstanceState): boolean {
    return card.types.includes("Planeswalker");
}

/** All six mana colors in canonical order. Canonical definition lives in the
 *  dependency-free `gre/manaColors.ts` leaf (see the re-export note above);
 *  re-exported here so every existing `from "../gre/constants"` import site
 *  is unaffected. */
export { MANA_COLORS, COLORED_MANA_COLORS };

/** Guild-hybrid pip helpers for a NORMALIZED cost (CR 202.1a, issue #1738).
 *  Canonical definitions live in the same dependency-free leaf; re-exported
 *  here so call sites keep importing mana helpers from one module. */
export {
    hybridCostKey,
    restrictedXCostKey,
    parseRestrictedXCostKey,
    restrictedXPipCount,
    takeGenericPoints,
    parseHybridCostKey,
    normalizedHybridPips,
    assignHybridPips,
};

/** Every `{from,to}` mana-substitution pair a "you may spend mana as though it
 *  were mana of any color/type" permission authorises (CR 609.4b). Canonical
 *  definition lives in the same dependency-free leaf; re-exported here so call
 *  sites keep importing mana helpers from one module. */
export { substitutionsForBreadth };

/** Default number of lands a player may play per turn (CR 305.2). Extra
 *  drops (Exploration, Explore) are added by `getLandDropLimit` (`rules.ts`). */
export const LAND_DROPS_PER_TURN = 1;

/** The extra land drops that stand for "any number of lands" (Fastbond's
 *  `extraLandDrops`): a limit this far above one is no limit a player meets. */
export const ANY_NUMBER_OF_EXTRA_LAND_DROPS = 999;

/** CR 305.2 + CR 113.1 — the ability string a resolving effect GRANTS to one
 *  permanent for "You may play an additional land on each of your turns"
 *  (`grantAbility`'s keyword leg). Each occurrence in the recipient's live
 *  ability multiset is one more land drop for its controller
 *  (`getExtraLandDrops`, `rules.ts`). A printed card declares
 *  `extraLandDrops` instead. */
export const ADDITIONAL_LAND_DROP_ABILITY = "additional-land-drop";

/** CR 305.1 + CR 113.1 — the ability string a resolving effect GRANTS to one
 *  permanent for "You may play lands from your graveyard": while the
 *  recipient has it, its controller holds an unlimited `play-land` graveyard
 *  permission sourced at the recipient (`getGraveyardPlayPermissions`,
 *  `rules.ts`). A printed card declares `graveyardPlayPermission` instead. */
export const GRAVEYARD_LAND_PLAY_ABILITY = "play-lands-from-graveyard";

/** Default maximum hand size (CR 402.2). Enforced by the cleanup-step discard
 *  (CR 514.1) — the active player discards down to this number unless their
 *  `PlayerState.maxHandSizeOverride` says otherwise (Library of Leng sets it
 *  to "unlimited"). */
export const MAX_HAND_SIZE = 7;

/** Poison counters at which a player loses the game (CR 704.5c, the SBA in
 *  `sba.ts`). The Bot's poison term and its poison-aware lethality read the
 *  same number, so the evaluator's loss horizon is the engine's. */
export const POISON_LOSS_COUNTERS = 10;

/** Engine ceiling on a number a player NOMINATES mid-resolution (issue #1421).
 *
 *  CR 107.1c — "If a rule or ability instructs a player to choose 'any
 *  number,' that player may choose any positive number or zero" — so the
 *  rules-legal range is unbounded above, and this constant is a DELIBERATE
 *  deviation, declared rather than hidden. The nominated value is committed
 *  into a binding that later Ops consume as a COUNT (`createToken`'s `count`,
 *  `draw`, `addCounters`), and those iterate: an uncapped nomination is an
 *  unbounded loop inside a Convex mutation, reachable by any player at any
 *  numeric prompt.
 *
 *  Game-irrelevant at this height: the highest mana value in the catalogue is
 *  in the teens, and every printed "choose a number" compares the answer
 *  against a mana value or a similar small count, so no reachable line of play
 *  distinguishes 999 from infinity. It lives in `numberChoiceRange` alone, so
 *  the offered range and the accepted range stay the same rule. */
export const MAX_CHOSEN_NUMBER = 999;

/** Mana value of a cost (CR 202.3). Numeric `X` counts as its value; string `X` counts as 0 (unpaid). */
export function manaValue(cost?: ManaCost): number {
    if (!cost) return 0;
    let total = 0;
    const keyList = ["X", "W", "U", "B", "R", "G", "C", "generic"] as const;
    for (let j = 0; j < keyList.length; j++) {
        const key = keyList[j];
        const v = cost[key];
        if (typeof v === "number") total += v;
    }
    // CR 202.3f — each Phyrexian pip `{C/P}` is valued as its colour without the
    // `/P` (i.e. 1), so Dismember `{1}{B/P}{B/P}` has mana value 3.
    if (cost.phyrexian) {
        const nList = Object.values(cost.phyrexian);
        for (let j = 0; j < nList.length; j++) {
            const n = nList[j];
            if (typeof n === "number") total += n;
        }
    }
    // CR 202.3f — each guild-hybrid pip `{B/G}` is valued as 1 (issue #1338),
    // so Hogaak `{5}{B/G}{B/G}` has mana value 7.
    if (cost.hybrid) total += cost.hybrid.length;
    // CR 202.3f — a monocolour hybrid pip `{2/W}` is valued at the LARGER of its
    // halves (2), unlike a guild-hybrid pip; `{W/U}`-style pips above stay 1.
    const pipList = cost.hybridGeneric ?? [];
    for (let j = 0; j < pipList.length; j++) {
        const pip = pipList[j];
        total += Math.max(pip.generic, 1);
    }
    return total;
}

/** CR 202.3e — the mana value of a SPELL on the stack: its mana cost with
 *  each `{X}` IN THAT COST valued at the announced X (`{X}{X}` twice). Only
 *  the mana cost counts (CR 202.3): an X announced for an additional cost
 *  alone — a "Kicker {X}" on a card with no `{X}` pip (Verdeloth the
 *  Ancient, issue #2141) — adds nothing. */
export function stackManaValue(
    cost: ManaCost | undefined,
    chosenX: number | undefined
): number {
    const xPips =
        typeof cost?.X === "string"
            ? typeof cost.xFactor === "number" && cost.xFactor > 0
                ? cost.xFactor
                : 1
            : 0;
    return manaValue(cost) + xPips * (chosenX ?? 0);
}

/** Exact STRUCTURAL comparison of two printed mana costs (CR 202, issue
 *  #1881, ADR 0078 decision 8) — `EffectCardFilter.manaCostEquals`'s reader.
 *  Distinct from `manaValue` right above, which collapses a cost to one
 *  number and therefore can't tell `{X}` (mana value 0) from `{0}`, or `{W}`
 *  (mana value 1) from `{1}`.
 *
 *  A VARIABLE `{X}` cost (`X: "X"`) never equals a FIXED one (CR 202.3b):
 *  Chalice of the Void's `{X}` and Engineered Explosives' `{X}{X}` both have
 *  mana value 0 but match neither `{0}` (`{}`) nor `{1}` (`{X: 1}` /
 *  `{generic: 1}`); `{X}` != `{X}{X}` either (different `xFactor`).
 *
 *  A numeric `X` and `generic` are the SAME characteristic — the fixed
 *  portion of the cost, split only to coexist with a variable `{X}` in the
 *  same cost (Soul Burn's `{X}{2}{B}`, see `ManaCost.generic`'s own doc
 *  comment) — so they're folded into one total before comparing: `{X: 1}`
 *  and `{generic: 1}` both mean the printed cost `{1}` and compare equal.
 *
 *  `phyrexian`/`hybrid` pips (CR 107.4f / 202.1a) are compared as per-colour
 *  / per-pair-shape MULTISETS — pip order never matters (CR 202.2) — reusing
 *  `hybridCostKey` so `{B/G}{B/G}` and `{G/B}{B/G}` (two spellings of the
 *  same pair) compare equal. */
export function manaCostsEqual(a: ManaCost, b: ManaCost): boolean {
    const colorList = MANA_COLORS;
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        if ((a[color] ?? 0) !== (b[color] ?? 0)) return false;
    }
    const aVariable = a.X === "X";
    const bVariable = b.X === "X";
    if (aVariable !== bVariable) return false;
    // A numeric `X` doubles as the generic slot (see doc comment above) — fold
    // both fields into one fixed-generic total before comparing. This runs on
    // BOTH branches (issue #1881 review finding 1): `generic` can coexist with
    // a variable `{X}` marker too (Soul Burn `{X}{2}{B}` = `{X:"X", generic:2,
    // B:1}`), so folding it only in the `else` let `{X}{R}` wrongly equal
    // `{X}{2}{R}` (a fixed `generic` was compared against nothing on the
    // variable path).
    const aGeneric = (typeof a.X === "number" ? a.X : 0) + (a.generic ?? 0);
    const bGeneric = (typeof b.X === "number" ? b.X : 0) + (b.generic ?? 0);
    if (aGeneric !== bGeneric) return false;
    if (aVariable) {
        // CR 107.3 — {X}{X}-style multiplier; defaults to 1 ({X} alone).
        if ((a.xFactor ?? 1) !== (b.xFactor ?? 1)) return false;
    }
    const colorList2 = MANA_COLORS;
    for (let i = 0; i < colorList2.length; i++) {
        const color = colorList2[i];
        if ((a.phyrexian?.[color] ?? 0) !== (b.phyrexian?.[color] ?? 0)) {
            return false;
        }
    }
    if (!hybridPipsEqual(a.hybrid, b.hybrid)) return false;
    return true;
}

/** Per-pair-shape multiset equality of two `ManaCost.hybrid` pip arrays
 *  (issue #1881) — reuses `hybridCostKey` (`gre/manaColors.ts`) so pip order
 *  within a pair, and pip ORDER within the array, never matter, only how
 *  many of EACH pair shape are present (Hogaak's two `{B/G}` pips). */
function hybridPipsEqual(
    a: Array<[Color, Color]> | undefined,
    b: Array<[Color, Color]> | undefined
): boolean {
    const countsOf = (pips: Array<[Color, Color]> | undefined) => {
        const counts = new Map<string, number>();
        const entries = pips ?? [];
        for (let i = 0; i < entries.length; i++) {
            const [x, y] = entries[i];
            const key = hybridCostKey(x, y);
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        return counts;
    };
    const aCounts = countsOf(a);
    const bCounts = countsOf(b);
    if (aCounts.size !== bCounts.size) return false;
    // oxlint-disable-next-line tolaria/no-for-of -- a Map/Set with an early exit, which forEach cannot take (issue #10126)
    for (const [key, count] of aCounts) {
        if (bCounts.get(key) !== count) return false;
    }
    return true;
}

/** CR 305.6 — the basic land types whose intrinsic "{T}: Add [mana symbol]"
 *  this permanent has now. None while an effect takes all its abilities
 *  (CR 613.1f, Imprisoned in the Moon on a Forest), unless every such effect is
 *  the one that SET its land type: that land has the new type's mana ability
 *  (CR 305.7, Blood Moon). */
function intrinsicManaSubtypes(card: CardInstanceState): string[] {
    if (card.abilitiesSuppressedBy?.some((loss) => !loss.setsLandType)) {
        return [];
    }
    const { subtypes } = applySubstitution(card);
    return (subtypes ?? []).filter((subtype) => subtype in LAND_SUBTYPE_MANA);
}

/** CR 305.6 — every colour a land's INTRINSIC "{T}: Add [mana symbol]"
 *  abilities produce: one per basic land type, distinct, in subtype order.
 *  Reads the text-change-rewritten subtypes (CR 612) so a land whose type was
 *  changed (Magical Hack) or added to (Urborg, Kudzu-style "in addition")
 *  reports every type it has now. Empty for a land with no basic land type.
 *  `?? []` tolerates a slim client `CardInstance` with no `subtypes`. */
export function getBasicLandManaColors(card: CardInstanceState): Color[] {
    const colors: Color[] = [];
    const subtypeList = intrinsicManaSubtypes(card);
    for (let i = 0; i < subtypeList.length; i++) {
        const color = LAND_SUBTYPE_MANA[subtypeList[i]];
        if (!colors.includes(color)) colors.push(color);
    }
    return colors;
}

/** CR 305.6 — does this permanent have at least one intrinsic basic-land mana
 *  ability? The existence probe (summoning sickness, sacrifice-only payment,
 *  "is a mana source") — never which colour. */
export function hasBasicLandMana(card: CardInstanceState): boolean {
    return getBasicLandManaColors(card).length > 0;
}

/** The ONE colour a land's intrinsic mana abilities produce, or null — the
 *  FIXED-tap read (issue #5623). Null both when the land has no basic land
 *  type and when it has two or more of different colours (Badlands, a
 *  Mountain under Urborg): CR 305.6 gives such a land one "{T}: Add" per type,
 *  so tapping it is a choice (`manaTapNeedsChoice`), never a fixed output, and
 *  answering with the first type would silently drop the others. "Every
 *  colour it could produce" is {@link getBasicLandManaColors}; "has one at
 *  all" is {@link hasBasicLandMana}. */
export function getBasicLandMana(card: CardInstanceState): Color | null {
    const colors = getBasicLandManaColors(card);
    return colors.length === 1 ? colors[0] : null;
}

export function isCreature(card: CardInstanceState): boolean {
    return card.types.includes("Creature");
}

/** Whether `card` is a creature only through an animation that expires THIS
 *  turn (issue #7705): an until-end-of-turn effect ends at cleanup (CR 514.2),
 *  an until-end-of-combat one at the end of the combat phase (CR 500.5a). Read off
 *  the animation record's own duration — the layer system's, never a card
 *  name — so an indefinite animation (CR 611.2a, Earthbend) or one lasting
 *  into a later turn is lasting material and stays outside this reading. */
export function isExpiringAnimatedBody(card: CardInstanceState): boolean {
    const duration = card.animation?.duration;
    return (
        card.animation?.addedCreatureType === true &&
        !!duration &&
        !duration.skip &&
        // A player-scoped boundary ("until end of YOUR next turn") may not
        // fire this turn — read as lasting, fail closed.
        duration.playerId === undefined &&
        (duration.phase === "end-of-turn" || duration.phase === "end-of-combat")
    );
}

/** Whether `card` is a creature now only because an effect made it one
 *  (CR 613.1d, layer 4): its live `types` include Creature and its printed
 *  type line (CR 205.2a) does not — an animated manland, a land under a
 *  type-adding aura. A card whose definition cannot be read is not counted. */
export function isAnimatedCreature(card: CardInstanceState): boolean {
    if (!isCreature(card)) return false;
    const cardId = (card.card as { id?: string }).id;
    const printed = cardId ? tryGetDefinition(cardId)?.types : undefined;
    return printed !== undefined && !printed.includes("Creature");
}

/** CR 302.1 — a creature's activated ability with the tap or untap symbol in
 *  its activation cost can't be activated unless the creature has been under
 *  its controller's control continuously since the start of that controller's
 *  most recent turn. Applies to mana abilities and stack abilities alike
 *  (Birds of Paradise, Llanowar Elves, Prodigal Sorcerer). Non-creature
 *  permanents (Mox, Sol Ring, lands) ignore summoning sickness.
 *
 *  CR 702.10b — haste lifts the restriction entirely: a hasty creature may pay
 *  {T}/{Q} the turn it arrives. Reads `staticAbilities` directly so
 *  `grantAbility`-granted haste counts too, mirroring the attacker check in
 *  `combat.ts`. */
export function isTapLockedBySummoningSickness(
    card: CardInstanceState
): boolean {
    if (!card.isSummoningSick || !isCreature(card)) return false;
    return !card.staticAbilities.includes("haste");
}

export function isLand(card: CardInstanceState): boolean {
    return card.types.includes("Land");
}

/** Definition-level sibling of {@link isLand} (CR 305.1) — for callers that
 *  only hold a `CardDefinition` (deckbuilder surfaces: the Column Layout
 *  engine, pool columns, deck grouping) and never an in-game instance. Lives
 *  here so those surfaces stop keeping private copies of
 *  `def.types.includes("Land")`. */
export function isLandDefinition(def: CardDefinition): boolean {
    return def.types.includes("Land");
}

/** CR 205.3i — the complete land type list: the five basic land types plus
 *  the twelve nonbasic ones (Cave, Desert, Gate, Lair, Locus, Mine, Planet,
 *  Power-Plant, Sphere, Tower, Town, Urza's). It IS the grammar's
 *  `LAND_SUBTYPES`, gate-verified against the vendored CR by
 *  `scripts/__tests__/oracle-subtypes.test.ts`, so the table a land-type
 *  choice offers and the one a land-type change replaces are one. An effect that sets a land's
 *  subtype to one or more of these ("Nonbasic lands are Mountains" — Blood
 *  Moon; "target land becomes a Swamp" — Orcish Farmer) is a CR 305.7
 *  land-type change: it replaces only the land's OLD LAND TYPES, never a
 *  subtype belonging to a different card type (Saga, CR 205.3h; Aura, CR
 *  205.3g) that happens to ride along on a multi-type land
 *  (`Enchantment Land — Urza's Saga`). See {@link applyLandTypeReplacement},
 *  the shared narrowing every "becomes a land type" effect site routes
 *  through (issue #1883).
 *
 *  Every member here is a SINGLE Scryfall/CR subtype token — a card whose
 *  printed subtype is itself a two-word land type ("Urza's Mine", "Urza's
 *  Power-Plant", "Urza's Tower") stores it as TWO tokens
 *  (`["Urza's", "Mine"]`, CR 205.3i lists "Urza's" and "Mine"/"Power-Plant"/
 *  "Tower" as separate types), never one compound string — a compound string
 *  can never match a member of this set and silently escapes CR 305.7
 *  narrowing (issue #1883 regression: the ATQ Urza-land trio and, before it
 *  was even a CardDefinition, Urza's Saga). Enforced catalogue-wide by
 *  `convex/cards/__tests__/landTypeCoverage.test.ts`. */
export const LAND_TYPES: ReadonlySet<string> = LAND_SUBTYPES;

/** CR 305.7 — composes the subtypes a LAND keeps after an effect sets its
 *  land type(s) to `newLandTypes`: every subtype outside {@link LAND_TYPES}
 *  (Saga, Aura, …) survives from `currentSubtypes`; every subtype IN
 *  `LAND_TYPES` is dropped and replaced by `newLandTypes`.
 *
 *  Callers gate the narrowing itself — CR 305.7 governs LANDS only. A
 *  `subtype-set`-shaped effect on a non-land permanent (Figure of Destiny's
 *  "becomes a Kithkin Spirit", a creature-type change with no CR 305.7
 *  analogue) must keep full wholesale replacement and must NOT call this
 *  helper; check `types.includes("Land")` first. */
export function applyLandTypeReplacement(
    currentSubtypes: readonly string[],
    newLandTypes: readonly string[]
): string[] {
    return currentSubtypes
        .filter((s) => !LAND_TYPES.has(s))
        .concat(newLandTypes);
}

/** CR 205.1a (issue #3809) — "when an effect sets one or more of an object's
 *  subtypes, the new subtype(s) replaces any existing subtypes FROM THE
 *  APPROPRIATE SET". The creature-type twin of {@link applyLandTypeReplacement}:
 *  every subtype that is a creature type (CR 205.3m's table) is dropped and
 *  replaced by `newCreatureTypes`; every other subtype — a land type on a land
 *  creature (Dryad Arbor's Forest), an artifact type (Equipment) — survives.
 *
 *  Callers gate on the set's DECLARED family (`family: "creature"`, Unnatural
 *  Selection's "becomes that type") — never on what the set contains. */
export function applyCreatureTypeReplacement(
    currentSubtypes: readonly string[],
    newCreatureTypes: readonly string[]
): string[] {
    return currentSubtypes
        .filter((s) => !CREATURE_SUBTYPES.has(s))
        .concat(newCreatureTypes);
}

/** CR 205.1a — the artifact-type twin of {@link applyCreatureTypeReplacement}:
 *  every artifact type (CR 205.3g) is replaced by `newArtifactTypes`; every other
 *  subtype survives, for {@link withoutSubtypesOfRemovedTypes} to judge.
 *
 *  Callers gate on the set's DECLARED family (`family: "artifact"`, "is a Vehicle
 *  artifact"). */
export function applyArtifactTypeReplacement(
    currentSubtypes: readonly string[],
    newArtifactTypes: readonly string[]
): string[] {
    return currentSubtypes
        .filter((s) => !ARTIFACT_SUBTYPES.has(s))
        .concat(newArtifactTypes);
}

/** CR 205.3c — the subtypes correlated with each card type. Creature and Kindred
 *  share theirs (CR 205.3m), as Instant and Sorcery do (CR 205.3k); the battle
 *  types are CR 205.3q's. */
const SUBTYPES_OF_CARD_TYPE: Record<CardType, ReadonlySet<string>> = {
    Artifact: ARTIFACT_SUBTYPES,
    Battle: new Set(["Siege"]),
    Creature: CREATURE_SUBTYPES,
    Enchantment: ENCHANTMENT_SUBTYPES,
    Instant: SPELL_SUBTYPES,
    Kindred: CREATURE_SUBTYPES,
    Land: LAND_SUBTYPES,
    Planeswalker: PLANESWALKER_TYPES,
    Sorcery: SPELL_SUBTYPES,
};

/** CR 205.3c — is `subtype` correlated with the card type `type`? */
export function isSubtypeOfCardType(type: CardType, subtype: string): boolean {
    return SUBTYPES_OF_CARD_TYPE[type].has(subtype);
}

/** CR 205.1a — "If an object's card type is removed, the subtypes correlated
 *  with that card type will remain if they are also the subtypes of a card type
 *  the object currently has; otherwise, they are also removed for the entire time
 *  the object's card type is removed."
 *
 *  A removed type that has come back is in `currentTypes`, so its subtypes stay.
 *  A subtype no removed type claims stays too: nothing here judges a line no
 *  effect took a card type from. */
export function withoutSubtypesOfRemovedTypes(
    subtypes: readonly string[],
    removedTypes: readonly CardType[],
    currentTypes: readonly CardType[]
): string[] {
    return subtypes.filter(
        (subtype) =>
            currentTypes.some((type) => isSubtypeOfCardType(type, subtype)) ||
            !removedTypes.some((type) => isSubtypeOfCardType(type, subtype))
    );
}

/** Whether a card can be cast at **instant speed** (CR 601.3a / 702.8) — an
 *  Instant, or any card with the Flash keyword. Sorcery-speed-only cards
 *  (creatures, sorceries, and non-flash permanents) return false: they may be
 *  cast only when the player could cast a sorcery (CR 307.1, 601.3a). Canonical
 *  predicate reused by the auto-tap timing filter (issue #475) and the search
 *  heuristics (`evaluate`, `heldInteraction`, `search`'s reactive-timing sites,
 *  issue #2248) — the single authority so a fourth site cannot regress to a raw
 *  `types.includes("Instant")`.
 *
 *  Structural (`types`/`staticAbilities` only), not `CardInstanceState`-typed,
 *  so a `CardDefinition` (whose `staticAbilities` is optional) can call it too
 *  after normalizing the optional field to `[]` at the call site — the shape
 *  `isReactiveInstantCast` needs when it reads a hand card's zone-agnostic
 *  `CardDefinition` rather than its battlefield instance. */
export function hasInstantSpeed(card: {
    types: CardInstanceState["types"];
    staticAbilities: CardInstanceState["staticAbilities"];
}): boolean {
    return (
        card.types.includes("Instant") || card.staticAbilities.includes("flash")
    );
}

/** CR 614.12a — true when the card declares its modal pick as an AS-ENTERS
 *  choice (`entersWith.asEnters` carrying `{ kind: "mode" }`, ADR 0100 D3).
 *
 *  THE boundary between the two things `chosenModeId` means. The field has
 *  several writers and only one of them is an entry choice:
 *   - a CR 700.2c modal SPELL locks its mode at announcement (`castSpell`,
 *     `convex/game.ts`) and the mode drives targeting and resolution;
 *   - a modal ACTIVATED ability (`resolveActivationMode`) and a modal
 *     TRIGGERED ability (CR 603.3c, `raiseTriggerModeAnnouncement`) each carry
 *     their own, on their own stack item;
 *   - `SpellContext.setChosenMode` REWRITES it on a permanent already on the
 *     battlefield (Chromatic Armor, the Prismatic Ward shield) — a re-choice,
 *     not an entry choice;
 *   - and this one: "As this permanent enters, choose a colour" (CR 614.1c),
 *     which is a REPLACEMENT effect and must therefore be answered on EVERY
 *     entry path — cast, reanimation, put-onto-battlefield, blink from exile,
 *     token copy (CR 614.12's own worked example is a token copy of Voice of
 *     All) — not only when the permanent happens to have been cast.
 *
 *  Only the last one returns true here, and only the last one is retired from
 *  the announcement-time pick: every cast-announcement producer of
 *  `chosenModeId` gates on this predicate so the choice is raised exactly once,
 *  at the CR 614 chokepoint (issue #2019). */
export function declaresAsEntersMode(
    def: Pick<CardDefinition, "entersWith"> | undefined
): boolean {
    return def?.entersWith?.asEnters?.some((c) => c.kind === "mode") === true;
}

/** True if the card has the "Aura" subtype (CR 303.4). Auras ETB attached
 *  to an object via `attachedTo` and are subject to SBA 704.5m. */
export function isAura(card: {
    types: readonly string[];
    subtypes: readonly string[];
}): boolean {
    return card.types.includes("Enchantment") && card.subtypes.includes("Aura");
}

/** CR 112.1 / 113.3 — true when a STACK OBJECT is a spell (a card or copy put
 *  onto the stack), false when it is an activated or triggered ability.
 *
 *  THE single discriminator for that distinction — every site that asks it
 *  now calls this. An ability's stack item is cloned from its source permanent,
 *  so it is indistinguishable from a permanent (and from a permanent spell) by
 *  types/colours alone; the only reliable tell is which ability-id the engine
 *  stamped on it when it went on the stack. The three-field test used to be
 *  open-coded at seven sites — `resolveTopOfStack`, the CR 702.16e damage gate
 *  in `dealDamage` (the site this was extracted for), the three `targetFilters`
 *  spell-filter descriptors, and the client's `getStackModeLines`
 *  (`src/lib/card-utils.ts`) — an eighth guessing a fourth field, or forgetting
 *  `delayedTriggerId`, would call a delayed trigger a spell.
 *
 *  Two nearby predicates deliberately stay open-coded because they are NOT
 *  this test: `gre/state.ts`'s and `gre/triggers.ts`'s are supersets that
 *  additionally exclude other stack shapes.
 *
 *  Structurally typed so the CLIENT's `StackItem` (`src/types/game.ts`, which
 *  carries the same three optional ids) satisfies it too. */
export function isSpellStackItem(item: {
    abilityId?: string;
    triggeredAbilityId?: string;
    delayedTriggerId?: string;
}): boolean {
    return (
        !item.abilityId && !item.triggeredAbilityId && !item.delayedTriggerId
    );
}

/** The kind of target selection in progress, with the ABSENT case resolved.
 *  `PendingTarget.kind` is optional and the spell-cast builder (`announceCast`,
 *  `game.ts`) omits it, so `undefined` means `"cast"` — the engine-wide default
 *  already applied by `finalizeTargetSelection`, `targetActions`,
 *  `pendingTargetOrigin` and the Move enumerator.
 *
 *  THE single place that default lives. It used to be a hand-written
 *  `pt.kind ?? "cast"` at every server site while the CLIENT's gate mapped
 *  `undefined` to "not a spell" — so for the dominant production shape (any
 *  ordinary cast, whose `kind` is absent) the client offered a target the
 *  server then rejected. That is the ADR 0068 offered-vs-accepted divergence,
 *  and a shared default is what makes it unreachable (issue #2296 review). */
export function resolvePendingTargetKind(
    kind: PendingTarget["kind"]
): NonNullable<PendingTarget["kind"]> {
    return kind ?? "cast";
}

/** CR 112.1 / 113.3 — is the source of a pending target selection a SPELL?
 *  A cast or a (copy-)retargeted spell is; an activated OR triggered ability
 *  is not, even though its stack item is a clone of its coloured source
 *  permanent (so no card object can answer this — only the `kind` can).
 *
 *  THE single derivation, read by the server (`pendingTargetingSource`,
 *  `gre/rules.ts` — hence `getLegalTargets` and `selectTarget`) and by the
 *  client's two targeting gates (`src/lib/targeting.ts`: the CR 611
 *  `cantBeTargeted` guard and the CR 702.16a spell-restricted protection
 *  quality). Two independent derivations of the same fact is how the client's
 *  offered set drifts from the server's accepted set one gate at a time. */
export function pendingSourceIsSpell(kind: PendingTarget["kind"]): boolean {
    const resolved = resolvePendingTargetKind(kind);
    return resolved !== "ability" && resolved !== "trigger";
}

/** Is the source of a pending target selection an item ALREADY ON THE STACK?
 *  A triggered ability chooses its targets after it is put on the stack (CR
 *  603.3d), and a (copy-)retarget changes the targets of a spell already
 *  there; a cast (CR 601.2c) or an activation (CR 602.2b) chooses them while
 *  its source is still in hand / on the battlefield. */
export function pendingSourceIsOnStack(kind: PendingTarget["kind"]): boolean {
    const resolved = resolvePendingTargetKind(kind);
    return (
        resolved === "trigger" ||
        resolved === "copy-retarget" ||
        resolved === "retarget"
    );
}

/** CR 115.5 — "A spell or ability on the stack is an illegal target for
 *  itself." The id of the stack item whose targets are being chosen, when it
 *  is on the stack (`pendingSourceIsOnStack`), else `undefined`. THE single
 *  derivation the offered set (`pendingTargetingSource` → `getLegalTargets`),
 *  the accepted set (`selectTarget`) and the client's stack highlighting
 *  (`matchesSpellPendingTarget`) hand to `checkSpellTargetFilters`. */
export function pendingTargetSelfStackItemId(pt: {
    kind?: PendingTarget["kind"];
    cardInstanceId: string;
}): string | undefined {
    return pendingSourceIsOnStack(pt.kind) ? pt.cardInstanceId : undefined;
}

/** CR 613.1f — true while the permanent has lost all abilities (Titania's
 *  Song, Blood Moon). For readers of the PRINTED text only. An activated
 *  ability is read off `getEffectiveActivatedAbilities`, which also keeps the
 *  ones granted after the loss (CR 613.7: Imprisoned in the Moon's own
 *  "{T}: Add {C}"), and a basic land type's mana off `intrinsicManaSubtypes`. */
export function abilitiesSuppressed(card: CardInstanceState): boolean {
    return (card.abilitiesSuppressedBy?.length ?? 0) > 0;
}

/** CR 604.1 / 611.3a — the definition whose battlefield STATIC-ability fields
 *  are in force for `perm` right now, or `undefined` when its abilities are
 *  suppressed (CR 613.1f layer 6: Humility, Titania's Song, Oko's Elk). The
 *  single authority for every reader that scans a battlefield for a
 *  definition-declared static ability (a graveyard/library-top permission, a
 *  reveal, a replacement, a granted escape/retrace): a static ability's
 *  effect applies only while the ability exists, so a permanent that lost it
 *  grants nothing.
 *
 *  Read characteristics (types, mana cost, P/T) through `tryGetDefinition`,
 *  never through this: they are not abilities, and a suppressed permanent
 *  still has them (CR 305.6 intrinsic basic-land mana is the same case). */
export function liveStaticDefinition(
    perm: CardInstanceState
): ExpandedCardDefinition | undefined {
    return liveDefinitionOf(perm);
}

/** Returns the mana color produced by a tap mana ability (e.g. Mox), or null.
 *
 *  CR 113.1 / 611.2a (issue #1880) — reads the POST-LAYER effective set, so a
 *  GRANTED `{T}: Add …` (Urza's Saga chapter I on a land with no printed mana
 *  ability) actually PRODUCES mana. This is the production half of the seam:
 *  the discovery probes (`hasManaAbility`, `getManaTapOptionsDetailed`) already
 *  read the effective set, so leaving this on the printed list let the planner
 *  commit to a source `tapSourceIntoPayment` then rejected with "Card does not
 *  produce mana" — and made `tapUntap` tap the permanent for ZERO mana. */
export function getActivatedManaColor(card: CardInstanceState): Color | null {
    // ADR 0039 / CR 605.1a — tap and/or sacrifice (`fixedOutputManaAbility`):
    // requiring `cost.tap` here made `tapSourceIntoPayment` reject Eldrazi
    // Spawn's sacrifice-only ability with "Card does not produce mana" even
    // though `getManaTapOptionsDetailed` had offered it.
    const ability = fixedOutputManaAbility(card);
    if (!ability?.manaProduced) return null;
    const colors = Object.entries(ability.manaProduced)
        .filter(([k, v]) => k !== "X" && typeof v === "number" && v > 0)
        .map(([k]) => k as Color);
    return colors.length === 1 ? colors[0] : null;
}

/** Returns the mana produced by a tap mana ability, or null. Supports
 *  multi-color (e.g. Signet). CR 113.1 / 611.2a (issue #1880) — POST-LAYER
 *  effective set, so a GRANTED tap mana ability's output is real. */
export function getActivatedManaProduced(
    card: CardInstanceState
): ManaCost | null {
    // ADR 0039 — tap and/or sacrifice, same as `getActivatedManaColor` above:
    // the sacrifice-ONLY fixed-output shape must resolve its amount here or
    // `getFixedManaAmount` falls back to a bare 1.
    return fixedOutputManaAbility(card)?.manaProduced ?? null;
}

/** The card's FIXED-output mana ability whose cost is "Sacrifice this" with NO
 *  {T} component (CR 605.1a, issue #2021), or null.
 *
 *  Deliberately a SEPARATE probe from {@link getActivatedManaColor} /
 *  {@link getActivatedManaProduced} above rather than a loosening of their
 *  `a.cost.tap &&` filter: those two answer "what does TAPPING this source
 *  produce", and every one of their callers (the board's tap-for-mana colour
 *  cue, the tap/untap refund arithmetic, the auto-tap planner's fixed branch)
 *  is built around a tap that can be reversed. A sacrifice-only activation has
 *  no tap to reverse and no untap branch — widening those probes would have
 *  made every one of those callers answer for a source they cannot model.
 *
 *  Tinder Wall ("Sacrifice this creature: Add {R}{R}."), Gaea's Touch, Coal
 *  Golem and the five Invasion Attendants ("{1}, Sacrifice this creature: Add
 *  {U}{B}{R}.") are this shape, as is the Eldrazi Spawn token. A `manaChoices`
 *  sacrifice ability (Lion's Eye Diamond) is NOT: it resolves through the
 *  unified choice branch, which already handles a tap-less cost.
 *
 *  CR 113.1 / 611.2a — POST-LAYER effective set, like every other mana probe.
 *
 *  `state` gates an `instantSpeedOnly` ability (CR 602.5e), the convention
 *  {@link getActivatedManaAbility} follows: every site that ACTIVATES what this
 *  returns passes one. */
export function getFixedSacrificeManaAbility(
    card: CardInstanceState,
    state?: Pick<TriggerStateView, "paymentInProgress">
): ActivatedAbility | null {
    return (
        getEffectiveActivatedAbilities(card).find(
            ({ ability: a }) =>
                !a.useStack &&
                a.cost.sacrifice === true &&
                a.cost.tap !== true &&
                !!a.manaProduced &&
                !a.manaChoices &&
                !a.getManaChoices &&
                !a.manaColorSource &&
                (state === undefined || instantSpeedGateOpen(a, state))
        )?.ability ?? null
    );
}

/** The card's FIXED-output mana ability whose cost includes {T} and whose
 *  `manaProduced` spans 2+ DISTINCT colours in ONE activation (CR 605.1a,
 *  issue #3263), or null — "{T}, Sacrifice this land: Add {W}{B}." with no
 *  other mana ability to fall back on, and every granted `{T}: Add {U}{R}`.
 *
 *  The third sibling of {@link getActivatedManaColor} /
 *  {@link getFixedSacrificeManaAbility}, and a SEPARATE probe for the same
 *  reason the sacrifice one is: `getActivatedManaColor` answers "which single
 *  `Color` does tapping this source add", and a two-colour output has no such
 *  answer — it returned null, so every tap site read the source as producing
 *  NOTHING (`tapSourceIntoPayment` threw "Card does not produce mana" on a
 *  source `getManaTapOptionsDetailed` had just offered, and the priority path
 *  tapped it for zero mana). Unlike the sacrifice shape this one IS tap-shaped,
 *  so its callers keep the whole untap/refund apparatus — they deposit the
 *  ability's full `ManaCost` and snapshot it onto `chosenMana`, which is what
 *  the existing restriction-aware refund (`refundChosenManaOutput`) reverses.
 *
 *  Deliberately NOT consulted before `getBasicLandMana ?? getActivatedManaColor`
 *  at any call site: a source that HAS a single-colour answer (Ancient Spring's
 *  "{T}: Add {U}" alongside its "{T}, Sacrifice this land: Add {W}{B}") keeps
 *  the exact path it had, and a source exposing both shapes as two options is
 *  routed to the choice branch by `manaTapNeedsChoice` before either probe runs.
 *
 *  NON-DESTRUCTIVE FIRST, exactly like `getManaTapOptionsDetailed`'s
 *  `nonSacrifice.length > 0 ? nonSacrifice : sacrifice` preference: a
 *  `cost.sacrifice` ability is returned only when the source has no
 *  non-sacrifice mana ability at all. Without that, a card printing its
 *  "{T}, Sacrifice this: Add {W}{B}" leg BEFORE its single-colour "{T}: Add
 *  {U}" would make `getActivatedManaColor` answer null (it reads the first
 *  matching ability) while the option list still offered only the {U} — and the
 *  fixed branch would have sacrificed the land for the player. No catalogue
 *  card is printed in that order today; the guarantee should not depend on
 *  print order (issue #3263 review).
 *
 *  "2+ distinct" is over MANA TYPES (CR 106.1b — the five colours plus
 *  colourless), so "{T}: Add {C}{R}" is this shape too: `getActivatedManaColor`
 *  has no single `Color` for it either.
 *
 *  CR 113.1 / 611.2a — POST-LAYER effective set, like every other mana probe. */
export function getFixedMultiColorTapManaAbility(
    card: CardInstanceState
): ActivatedAbility | null {
    const effective = getEffectiveActivatedAbilities(card);
    const isFixedTapMana = (a: ActivatedAbility): boolean =>
        !a.useStack &&
        a.cost.tap === true &&
        !!a.manaProduced &&
        !a.manaChoices &&
        !a.getManaChoices &&
        !a.manaColorSource;
    const multiColor = effective
        .map(({ ability }) => ability)
        .filter(
            (a) =>
                isFixedTapMana(a) &&
                MANA_COLORS.filter((c) => (a.manaProduced?.[c] ?? 0) > 0)
                    .length >= 2
        );
    if (multiColor.length === 0) return null;
    const nonSacrifice = multiColor.find((a) => a.cost.sacrifice !== true);
    if (nonSacrifice) return nonSacrifice;
    const hasNonSacrificeManaAbility = effective.some(
        ({ ability: a }) =>
            !a.useStack &&
            a.cost.sacrifice !== true &&
            (a.manaProduced ||
                a.manaChoices ||
                a.getManaChoices ||
                a.manaColorSource)
    );
    return hasNonSacrificeManaAbility ? null : multiColor[0];
}

/** Amount of a single color produced by a card's fixed (non-choice) tap mana
 *  ability. Basic lands and abilities without an explicit count default to 1;
 *  abilities like Sol Ring ({T}: Add {C}{C}) return 2.
 *
 *  CR 106.1 / 605.1a — when the ability declares a board-conditional
 *  `manaAmount` (the Urza land trio) and `controllerBattlefield` is supplied,
 *  the output is recomputed from the current board; otherwise the static
 *  `manaProduced` is used as the representative / fallback amount. */
export function getFixedManaAmount(
    card: CardInstanceState,
    color: Color,
    controllerBattlefield?: readonly CardInstanceState[],
    continuousEffects?: readonly ContinuousEffect[],
    /** Every player's battlefield — see `getDynamicManaProduced`. */
    battlefields?: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>
): number {
    // CR 305.6 (issue #5195) — when a basic land type names the colour, the
    // fixed tap is the INTRINSIC "{T}: Add [symbol]", one mana; a scaled
    // activated ability beside it (Gaea's Cradle under Urborg) is a different
    // ability and never sets this amount.
    if (
        controllerBattlefield &&
        !getBasicLandManaColors(card).includes(color)
    ) {
        const dynamic = getDynamicManaProduced(
            card,
            controllerBattlefield,
            continuousEffects,
            battlefields
        );
        if (dynamic) return dynamic[color] ?? 0;
    }
    const produced = getActivatedManaProduced(card);
    return produced?.[color] ?? 1;
}

/** One player's slice of the board a mana read is evaluated against. Only
 *  `playerId` and `battlefield` are required, so a site holding one player's
 *  permanents can still ask a question; `manaGateBattlefields` fills the rest,
 *  which is what lets every planner path along the way forward the whole board
 *  without naming it. */
export type ManaBattlefield = {
    playerId: string;
    battlefield: readonly CardInstanceState[];
    life?: number;
    hand?: { readonly length: number };
    graveyard?: readonly CardInstanceState[];
    drawnThisTurn?: ReadonlyArray<string>;
    leftGraveyardThisTurn?: number;
    /** CR 702.179b — the player's speed, read by a mana ability behind "Max
     *  speed —" (CR 702.178a, `maxSpeedGateOpen`). Absent reads as no speed:
     *  the gated ability is no tap option. */
    speed?: number;
    /** {@link isPaymentInProgress}, the same on every row. */
    paymentInProgress?: true;
    /** The board's real layer input: the `GameState` itself on the server, the
     *  client's `toLayerState` on the wire. A layer read through it is literally
     *  `getEffectivePT`'s, emblems and until-boundary entries included. */
    layers?: LayerStateView;
};

/** The CR 611/613 `LayerStateView` a mana read goes through, so a gate or a
 *  `manaAmount` / `getManaChoices` hook reads CURRENT effective power/toughness
 *  (CR 613.4) rather than base printed stats (issue #927 — Vivi Ornitier's mana
 *  ability scales with her own +1/+1 counters). The rows' own `layers` when they
 *  carry one; otherwise hand-built from the rows, which sees counters and static
 *  effects on those battlefields, and no emblem: a site with a single player's
 *  permanents has nothing better to read. */
function manaLayerView(
    battlefields: ReadonlyArray<ManaBattlefield>,
    /** CR 613 (ADR 0082, PRD #2064 S6) — the Continuous Effects Registry, for
     *  the hand-built view only. Layer 7's until-boundary modifications are
     *  ENTRIES since S6, and a hand-built view is the one place `tsc` cannot
     *  force the threading. Omitted, a Viridian Joiner under a Giant Growth
     *  reports its BASE power and taps for one mana instead of four. */
    continuousEffects?: readonly ContinuousEffect[]
): LayerStateView {
    const carried = battlefields[0]?.layers;
    if (carried) return carried;
    return {
        continuousEffects,
        players: battlefields.map((b) => ({
            id: b.playerId,
            battlefield: b.battlefield as unknown as readonly PermanentView[],
            graveyard: b.graveyard ?? [],
            // `hand` is OPTIONAL on `StaticEffectStateView` precisely for a row
            // with no hand data. Fabricating `{ length: 0 }` is NOT inert like
            // an empty graveyard — 0 is the TRUE answer to "≤ N cards in hand"
            // for any N ≥ 0, so a hand-size `condition` would read as silently
            // SATISFIED. Omitted, every `condition` closure sees `undefined`
            // and resolves conservatively (false).
            ...(b.hand ? { hand: b.hand } : {}),
        })),
    };
}

/** Returns `card`'s `PermanentView` with `power`/`toughness` overridden to
 *  their CURRENT effective values (CR 613.4 layer pipeline) computed against
 *  `layerView`, instead of the raw base stats. A `manaAmount` / `getManaChoices`
 *  hook that reads `source.power` / `source.toughness` therefore sees the
 *  layered value (+1/+1 counters, anthems, CDAs visible on `layerView`)
 *  automatically — no signature change needed on either hook (issue #927). */
function withEffectivePT(
    card: CardInstanceState,
    layerView: LayerStateView
): PermanentView {
    const view = card as unknown as PermanentView;
    const pt = getEffectivePT(layerView, view);
    return { ...view, power: pt.power, toughness: pt.toughness };
}

/** CR 608.2h — `unit` added `count` times: "Add {G} for each creature you
 *  control" over three creatures is {G}{G}{G}. Every key of the unit is kept,
 *  at zero when nothing is counted, so a single-colour consumer reading
 *  `mana[color]` sees 0 rather than a missing key. */
function scaleManaUnit(unit: ManaCost, count: number): ManaCost {
    const scaled: ManaCost = {};
    const cList = MANA_COLORS;
    for (let i = 0; i < cList.length; i++) {
        const c = cList[i];
        const per = unit[c];
        if (per !== undefined) scaled[c] = per * count;
    }
    return scaled;
}

/** Board-conditional mana output for a card's fixed tap mana ability (CR 106.1),
 *  computed against the controller's battlefield, or null when the ability has
 *  no `manaAmount` hook. The Urza land trio uses this to scale colorless output
 *  with the assembled set. The raw `CardInstanceState`s are structurally valid
 *  `PermanentView`s (the engine passes instances as views everywhere).
 *
 *  CR 613.4 / 605.1a (issue #927) — the `source` passed to `manaAmount` carries
 *  the source's CURRENT effective power/toughness (post-layers), computed from
 *  the controller's own battlefield (the only board data this hook receives —
 *  see `manaLayerView`), not its raw base stats.
 *
 *  CR 113.1 / 611.2a (issue #1880) — POST-LAYER effective set, so a GRANTED
 *  board-conditional tap mana ability scales like a printed one.
 *
 *  CR 608.2h (issue #5195) — a `manaAmountSource` DESCRIPTOR (Gaea's Cradle,
 *  Priest of Titania) is resolved here too, as `manaProduced` × the number of
 *  permanents its filter matches (`boardDerivedManaCount`).
 *
 *  CR 605.1a (issue #5195) — the ability answered is the one the FIXED tap
 *  path acts on: the first fixed-output mana ability, the same one
 *  `getActivatedManaColor` / `getActivatedManaProduced` name. On a source
 *  printing a plain "{T}: Add {C}" BEFORE a scaled "{3}, {T}: Add {B} for each
 *  basic Swamp you control" (Cabal Stronghold) the {C} tap is not dynamic, so
 *  this answers null rather than scaling the {C} by the Swamp count. A caller
 *  holding a SPECIFIC ability reads {@link getAbilityDynamicManaProduced}. */
export function getDynamicManaProduced(
    card: CardInstanceState,
    controllerBattlefield: readonly CardInstanceState[],
    continuousEffects?: readonly ContinuousEffect[],
    /** EVERY player's battlefield (`manaGateBattlefields`). A
     *  `manaAmountSource` whose scope reaches past the controller ("for each
     *  Elf on the battlefield", CR 109.2) is answered only from this; without
     *  it such a descriptor resolves to null — "no board, no answer" — never
     *  to a count of the controller's half of the board. */
    battlefields?: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>
): ManaCost | null {
    const ability = fixedOutputManaAbility(card);
    if (!ability) return null;
    return getAbilityDynamicManaProduced(
        card,
        ability,
        controllerBattlefield,
        continuousEffects,
        battlefields
    );
}

/** The first fixed-output (`manaProduced`) mana ability paid by tapping and/or
 *  sacrificing its source — the ability the fixed tap branches act on when no
 *  basic land type supplies the colour. ONE probe behind
 *  `getActivatedManaColor`, `getActivatedManaProduced` and
 *  `getDynamicManaProduced`, so those three never name different abilities.
 *  When `getBasicLandMana` DOES name the colour, the tap is the intrinsic
 *  ability (CR 305.6) and `getFixedManaAmount` ignores this one's count.
 *
 *  An `instantSpeedOnly` ability is named only when it is the sole one: with
 *  priority two options route a tap through the choice branch, and during a
 *  payment (CR 602.5e) the other ability is the only one left. */
export function fixedOutputManaAbility(
    card: CardInstanceState
): ActivatedAbility | null {
    const fixed = getEffectiveActivatedAbilities(card).filter(
        // ADR 0039 / CR 605.1a — a one-shot mana ability is paid by
        // TAPPING and/or SACRIFICING its source, and the sacrifice-ONLY
        // shape (Eldrazi Spawn's "Sacrifice this token: Add {C}.") is a
        // fixed-output mana ability exactly like a {T} one.
        ({ ability: a }) =>
            (a.cost.tap || a.cost.sacrifice) && !a.useStack && !!a.manaProduced
    );
    const named =
        fixed.find(({ ability: a }) => !a.instantSpeedOnly) ?? fixed[0];
    return named?.ability ?? null;
}

/** CR 608.2h — the count behind `ability.manaAmountSource` right now, or null
 *  when the boards supplied cannot answer it ("on the battlefield" with only
 *  the controller's half in hand). */
function abilityManaCount(
    card: CardInstanceState,
    source: BoardManaAmountSource,
    controllerBattlefield: readonly CardInstanceState[],
    continuousEffects?: readonly ContinuousEffect[],
    battlefields?: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>
): number | null {
    const board =
        battlefields ??
        (amountSourceReadsOnlyController(source)
            ? [
                  {
                      playerId: card.controllerId,
                      battlefield: controllerBattlefield,
                  },
              ]
            : null);
    if (board === null) return null;
    return boardDerivedManaCount(
        source,
        card,
        card.controllerId,
        board,
        continuousEffects
    );
}

/** Board-conditional output of ONE named mana ability (CR 106.1 / 608.2h /
 *  605.1a), or null when that ability's amount is printed rather than derived
 *  (no `manaAmountSource`, no `manaAmount`). The per-ability core of
 *  {@link getDynamicManaProduced}, read directly by the unified option list
 *  (`getManaTapOptionsDetailed`), which walks every mana ability of the source
 *  and must scale each by its OWN count. */
export function getAbilityDynamicManaProduced(
    card: CardInstanceState,
    ability: ActivatedAbility,
    controllerBattlefield: readonly CardInstanceState[],
    continuousEffects?: readonly ContinuousEffect[],
    battlefields?: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>
): ManaCost | null {
    // The DECLARATIVE count (CR 608.2h — read as the ability resolves) wins
    // over a closure when a card carries both (`ActivatedAbility
    // .manaAmountSource`).
    if (ability.manaAmountSource && ability.manaProduced) {
        const count = abilityManaCount(
            card,
            ability.manaAmountSource,
            controllerBattlefield,
            continuousEffects,
            battlefields
        );
        return count === null
            ? null
            : scaleManaUnit(ability.manaProduced, count);
    }
    if (!ability.manaAmount) return null;
    const layerView = manaLayerView(
        [{ playerId: card.controllerId, battlefield: controllerBattlefield }],
        continuousEffects
    );
    return ability.manaAmount(
        withEffectivePT(card, layerView),
        controllerBattlefield as unknown as readonly PermanentView[]
    );
}

/** Resolves a {@link BoardManaColorSource} descriptor to the colours it
 *  currently offers. Supplied only by callers that HAVE a board snapshot;
 *  omitting it is the honest "no board, no answer" case (issue #1941). */
type ManaColorSourceResolver = (
    source: BoardManaColorSource
) => Iterable<Color>;

/** Resolves a fixed-output ability's CURRENT board-derived output (CR 106.7 /
 *  608.2h), or null when its amount is printed. Supplied, like
 *  {@link ManaColorSourceResolver}, only by callers holding a board. */
type DynamicManaAmountResolver = (ability: ActivatedAbility) => ManaCost | null;

/** Colours a set of activated abilities COULD produce (CR 106.4 — "could
 *  produce"), unioning every non-stack ability's fixed `manaProduced` and
 *  `manaChoices` chooser options. Colourless ({C}) is excluded — {C} is not a
 *  colour (CR 202.2, 106.1b). Shared leaf between the definition-level and
 *  instance-level "could produce" functions below so the two can't drift
 *  apart (issue #1619): this is the part of CR 106.4 that reads only
 *  `CardDefinition.activatedAbilities`, with no instance-only concern
 *  (ability suppression, text-changed subtypes) folded in. */
function producibleColorsFromAbilities(
    abilities: readonly ActivatedAbility[] | undefined,
    resolveManaColorSource?: ManaColorSourceResolver,
    /** CR 106.7 / 106.1b — keep {C} (a TYPE read, not a colour read). */
    includeColorless = false,
    resolveDynamicAmount?: DynamicManaAmountResolver,
    /** The CURRENT options of a chooser whose amount is counted
     *  (`manaAmountSource` beside `manaChoices`); null for any other. */
    resolveScaledChoices?: (ability: ActivatedAbility) => ManaCost[] | null
): Set<Color> {
    const colors = new Set<Color>();
    const counts = (c: Color) => includeColorless || c !== "C";
    const abilityList = abilities ?? [];
    for (let i = 0; i < abilityList.length; i++) {
        const ability = abilityList[i];
        if (ability.useStack) continue;
        if (ability.manaProduced) {
            // CR 106.7 — "could produce" is what the ability WOULD add if it
            // resolved now: a scaled ability counting nothing (an empty Gaea's
            // Cradle) adds no mana, so it contributes no type. Without a board
            // the printed unit stands in.
            const output =
                resolveDynamicAmount?.(ability) ?? ability.manaProduced;
            const cList = MANA_COLORS;
            for (let j = 0; j < cList.length; j++) {
                const c = cList[j];
                if (counts(c) && (output[c] ?? 0) > 0) colors.add(c);
            }
        }
        // CR 605.1a / 106.4 (issue #1941) — a DESCRIPTOR ability's colour set
        // is BOARD-derived, so its static `manaChoices` is a no-board fallback
        // list ("any single colour"), NOT a claim about what the source could
        // produce. Unioning that fallback made every `manaColorSource`
        // permanent read as a WUBRG source to every CR 106.4 consumer — the
        // castability gate, the auto-tap solver, Fellwar Stone / Quirion
        // Explorer reading it as a contributing land, the drafter's Fixing
        // Value term, `evaluate`'s colour-breadth term — even when the
        // descriptor currently resolves to NOTHING. The honest answer needs
        // the board: with a resolver the descriptor is evaluated against it,
        // without one (definition-level analysis, no battlefield) the ability
        // contributes nothing rather than five phantom colours.
        //
        // A `"chosen-color"` read with no board is the exception: the list IS
        // what the card could produce off the battlefield (CR 106.7 — it may
        // enter choosing any of the five), so it falls through to the list.
        if (
            ability.manaColorSource &&
            (resolveManaColorSource ||
                ability.manaColorSource.colors !== "chosen-color")
        ) {
            if (resolveManaColorSource) {
                // CR 106.7 — a nested `"producesType"` descriptor (a
                // Reflecting Pool read by a Fellwar Stone) can yield {C};
                // a colour read still drops it (CR 106.1a).
                // oxlint-disable-next-line tolaria/no-for-of -- an iterable or generator, not an array (issue #10126)
                for (const c of resolveManaColorSource(ability.manaColorSource))
                    if (counts(c)) colors.add(c);
            }
            continue;
        }
        if (ability.manaChoices) {
            // CR 106.7 — a counted chooser counting nothing adds no mana, so it
            // contributes no colour, as a scaled fixed output does above.
            const choiceList =
                resolveScaledChoices?.(ability) ?? ability.manaChoices;
            for (let j = 0; j < choiceList.length; j++) {
                const choice = choiceList[j];
                const cList2 = MANA_COLORS;
                for (let k = 0; k < cList2.length; k++) {
                    const c = cList2[k];
                    if (counts(c) && (choice[c] ?? 0) > 0) colors.add(c);
                }
            }
        }
    }
    return colors;
}

/** Definition-level twin of `getProducibleColors` (CR 106.4 — "could
 *  produce"), for a `CardDefinition` that is NOT on a battlefield — deck/pool
 *  analysis and mana-source classification with no game in progress (issue
 *  #1619, PRD #1617). Unions the same two sources as the instance-level
 *  function, minus the instance-only concerns that don't apply off a
 *  battlefield: basic-land subtypes straight off `CardDefinition.subtypes`
 *  (CR 305.6 — no text-change substitution to apply, there is no instance to
 *  rewrite) and `activatedAbilities` via the shared
 *  `producibleColorsFromAbilities` leaf (no suppression effect can be in
 *  play off a battlefield either). Colourless ({C}) excluded (CR 202.2,
 *  106.1b). `getProducibleColors` is expressed in terms of this function —
 *  keep them in sync by construction, not by convention. Used by
 *  `convex/limited/botDrafter.ts`'s Castability / Fixing Value colour terms
 *  (ADR 0073, issue #1610): today `CardEvalMeta`'s `colors` (CR 202.2,
 *  mana-cost-derived) reads `[]` for a dual land, a Mox, a Signet — this is
 *  the fix, read from what the card PRODUCES instead of what it costs. */
export function getDefinitionProducibleColors(
    cardDef: CardDefinition
): Set<Color> {
    const colors = new Set<Color>();
    // CR 305.6 — intrinsic basic-land subtype abilities, definition subtypes
    // (no text-change substitution — that's an instance-only rewrite).
    const subtypeList = cardDef.subtypes ?? [];
    for (let i = 0; i < subtypeList.length; i++) {
        const subtype = subtypeList[i];
        const color = LAND_SUBTYPE_MANA[subtype];
        if (color && color !== "C") colors.add(color);
    }
    producibleColorsFromAbilities(cardDef.activatedAbilities).forEach((c) => {
        colors.add(c);
    });
    return colors;
}

/** Colors of mana a single permanent COULD produce when tapped (CR 106.4 —
 *  "could produce"). Unions every source of mana the card knows about:
 *  basic-land subtypes (CR 305.6), fixed `manaProduced` abilities, and
 *  `manaChoices` abilities (dual lands / Talisman-style choosers). Colorless
 *  ({C}) is excluded — "a land an opponent controls could produce" (Fellwar
 *  Stone) cares only about coloured mana, and {C} is not a colour (CR 202.2,
 *  106.1b). Abilities lost to a suppression effect (Titania's Song) don't
 *  function, so they contribute nothing. Used by Fellwar Stone's
 *  `getManaChoices` to read opponents' mana bases. Expressed in terms of
 *  `getDefinitionProducibleColors` for the ability-list union, with the two
 *  instance-only concerns layered on top: ability suppression (short-circuits
 *  to empty) and text-change-aware basic-land mana (`getBasicLandMana`,
 *  which reads the substitution-rewritten `subtypes`, not the definition's
 *  printed ones) — issue #1619.
 *
 *  CR 113.1 / 611.2a (issue #1880) — the ability union is the POST-LAYER
 *  effective set, the third instance-only concern: a GRANTED mana ability
 *  (Urza's Saga chapter I) is a real "could produce" source, so a land holding
 *  only a granted `{T}: Add {G}` reads as a green source to Fellwar Stone and
 *  to mana-source classification, exactly as every sibling probe already sees
 *  it. `getDefinitionProducibleColors` (definition-level, no instance, no
 *  battlefield) necessarily stays printed-only — a grant lives on an instance. */
export function getProducibleColors(
    card: CardInstanceState,
    resolveManaColorSource?: ManaColorSourceResolver,
    /** CR 106.7 / 106.1b — keep colourless {C}: the TYPES of mana the card
     *  could produce rather than its colours (see `getProducibleColorsOnBoard`). */
    includeColorless = false,
    resolveDynamicAmount?: DynamicManaAmountResolver,
    /** The CURRENT options of a chooser whose amount is counted
     *  (`manaAmountSource` beside `manaChoices`); null for any other. */
    resolveScaledChoices?: (ability: ActivatedAbility) => ManaCost[] | null
): Set<Color> {
    const colors = new Set<Color>();
    // CR 305.6 — intrinsic basic-land subtype abilities, one per basic land
    // type (text-change aware). Every type, never the first only (issue
    // #5623): a Badlands could produce {B} AND {R} (CR 106.7).
    const intrinsicList = getBasicLandManaColors(card);
    for (let i = 0; i < intrinsicList.length; i++) {
        const intrinsic = intrinsicList[i];
        if (includeColorless || intrinsic !== "C") colors.add(intrinsic);
    }
    producibleColorsFromAbilities(
        // CR 113.6m — a hand-source mana ability is not one the permanent has.
        getEffectiveActivatedAbilities(card)
            .map(({ ability }) => ability)
            .filter(functionsOnBattlefield),
        resolveManaColorSource,
        includeColorless,
        resolveDynamicAmount,
        resolveScaledChoices
    ).forEach((c) => {
        colors.add(c);
    });
    return colors;
}

/** How many levels of `manaColorSource` descriptor nesting the CR 106.4
 *  "could produce" read follows before it stops (issue #1941).
 *
 *  A descriptor read against the board can meet ANOTHER descriptor permanent
 *  — Quirion Explorer reads an opponent's Meteor Crater, whose own descriptor
 *  reads that opponent's permanents, one of which may be a Fellwar Stone that
 *  reads back… The relation is not acyclic (two Meteor Craters facing each
 *  other cycle in one step), so the termination argument cannot come from the
 *  data: it is this hard depth bound. `1` = the activating ability's own
 *  descriptor (depth 0) is evaluated against the board, and each contributing
 *  permanent's descriptor is evaluated once more (depth 1); at that level
 *  nested descriptors contribute nothing. That covers every real board — the
 *  CR-correct "Meteor Crater could produce {G} because its controller has a
 *  green creature, therefore Quirion Explorer could produce {G}" chain — while
 *  making non-termination structurally impossible rather than merely unlikely.
 *  The divergence past depth 1 is conservative: a deeper chain UNDER-reports
 *  (offers no colour) instead of inflating, so it can never authorize illegal
 *  mana (CR 605.1a). */
const MAX_NESTED_MANA_COLOR_SOURCE_DEPTH = 1;

/** Board-aware twin of {@link getProducibleColors} (CR 106.4): identical in
 *  every respect except that a `manaColorSource` DESCRIPTOR ability is
 *  evaluated against the supplied board instead of contributing nothing.
 *  Every consumer that has a board snapshot should read this one — a lone
 *  Meteor Crater produces no colour, the same Crater beside a green creature
 *  produces {G} (issue #1941). */
export function getProducibleColorsOnBoard(
    card: CardInstanceState,
    battlefields: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>,
    depth = 0,
    /** CR 106.7 / 106.1b — read every TYPE of mana, colourless {C} included
     *  ("any type that a land you control could produce"), instead of the
     *  colours alone. */
    includeColorless = false,
    /** CR 106.7 — the per-turn replacements (Deep Water, False Dawn, Chaos
     *  Moon); the battlefield-borne ones are read off `battlefields`. */
    replacements?: ManaReplacementView
): Set<Color> {
    const printed = getProducibleColors(
        card,
        depth < MAX_NESTED_MANA_COLOR_SOURCE_DEPTH
            ? (source) =>
                  boardDerivedManaColors(
                      source,
                      card,
                      card.controllerId,
                      battlefields,
                      depth + 1
                  )
            : // Past the bound a board read contributes nothing, but the
              // stored colour is no board read: without a resolver the five-
              // colour no-board list would make this a phantom WUBRG source.
              (source) =>
                  source.colors === "chosen-color" ? chosenColorOf(card) : [],
        // Read every TYPE, {C} included: a Wastes under Infernal Darkness
        // could produce {B}. Filtered back to colours below.
        true,
        // CR 106.7 — a scaled ability is read at its count on THIS board.
        (ability) =>
            getAbilityDynamicManaProduced(
                card,
                ability,
                battlefields.find((b) => b.playerId === card.controllerId)
                    ?.battlefield ?? [],
                undefined,
                battlefields
            ),
        (ability) => scaledManaChoices(card, ability, battlefields)
    );
    // CR 106.7 — "could produce" takes applicable replacement effects into
    // account: each type the card could add is run through the same rewrite
    // the tap applies (Forest under Infernal Darkness → {B}).
    const out = new Set<Color>();
    // CR 106.7 / 616.1 — a land whose mana is its controller's pick could
    // produce every colour (the chosen colour applied last), and each fixed
    // result the other orderings reach, read below with `fixedOnly`.
    const chosen =
        printed.size > 0 && landManaColorIsChosen(battlefields, card);
    if (chosen) {
        const cList = COLORED_MANA_COLORS;
        for (let i = 0; i < cList.length; i++) {
            const c = cList[i];
            out.add(c);
        }
    }
    printed.forEach((color) => {
        const replaced = replaceLandManaType(
            replacements,
            battlefields,
            card.controllerId,
            card,
            { [color]: 1 },
            chosen
        );
        const cList = MANA_COLORS;
        for (let i = 0; i < cList.length; i++) {
            const c = cList[i];
            if ((replaced[c] ?? 0) > 0 && (includeColorless || c !== "C"))
                out.add(c);
        }
    });
    return out;
}

/** Board-conditional mana CHOICES for a card's tap mana ability (CR 106.1 /
 *  605.1a) — the choice analog of `getDynamicManaProduced`. Returns the list of
 *  mana options the activator may pick from, computed from every player's
 *  battlefield, or null when the ability has no `getManaChoices` hook. The
 *  raw `CardInstanceState`s are structurally valid `PermanentView`s. Used by
 *  Fellwar Stone (colours derived from opponents' lands). The same resolver is
 *  re-exported to the client (`src/lib/card-utils`) so the picker the player
 *  sees and the index the server validates reference one list.
 *
 *  CR 613.4 / 605.1a (issue #927) — the `source` passed to `getManaChoices`
 *  carries the source's CURRENT effective power/toughness (post-layers),
 *  computed from every player's battlefield (this hook already receives the
 *  full board — see `manaLayerView`), not its raw base stats. Vivi Ornitier's
 *  "{U}/{R} split totalling X, where X is this creature's power" reads it. */
/** Evaluates a {@link BoardManaColorSource} against the live board and returns
 *  the mana options it offers: ONE mana of each colour the described permanents
 *  contribute, in canonical WUBRG order (CR 605.1a).
 *
 *  Both derivations are honest reads of the CURRENT board, recomputed at every
 *  activation — a land entering or leaving, a Blood Moon rewriting a dual, a
 *  colour-changing effect all move the offered set immediately:
 *  - `"produces"` unions `getProducibleColors` (CR 106.4 "could produce" —
 *    basic-land subtypes, fixed and choice mana abilities, post-layer granted
 *    ones, minus suppressed ones). {C} is excluded there already (CR 202.2).
 *  - `"producesType"` is the same read keeping {C} (CR 106.7 / 106.1b — the
 *    six TYPES of mana), offered after the colours.
 *  - `"isColor"` unions the permanent's own post-layer-5 colours (CR 105.2).
 *
 *  An EMPTY result is a real answer, not "unknown": it means the scope
 *  currently contributes no colour, so the ability offers nothing and every
 *  consumer of `getDynamicManaChoices` — the castability probe, the auto-tap
 *  solver, the tap-option enumerator, the client picker — correctly drops the
 *  source instead of showing a false affordance. That is why this returns
 *  `[]` rather than `null`: `null` would fall through to the ability's static
 *  `manaChoices` fallback and re-inflate the offer.
 *
 *  The permanents are matched against a LAYER-AWARE view: live colours
 *  (`STATIC_EFFECT_CTX.getColors`), live supertypes (`liveSupertypesOf`, so
 *  `supertypes: "Basic"` sees a Blood-Moon'd / snow-mutated board correctly)
 *  and live effective P/T, through the engine's single
 *  `matchesPermanentFilter` authority — no second matcher. */
export function boardDerivedManaChoices(
    source: BoardManaColorSource,
    self: CardInstanceState,
    controllerId: string,
    battlefields: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>
): ManaCost[] {
    const colors = boardDerivedManaColors(
        source,
        self,
        controllerId,
        battlefields,
        0
    );
    // CR 106.1b / 106.7 — {C} is offered only by a TYPE read; a colour read
    // never yields it (CR 106.1a), so the guard is belt and braces there.
    const offersColorless = source.colors === "producesType";
    return MANA_COLORS.filter(
        (c) => (offersColorless || c !== "C") && colors.has(c)
    ).map((c) => ({ [c]: 1 }) as ManaCost);
}

/** Colour-set core of {@link boardDerivedManaChoices}. `depth` is the descriptor
 *  nesting level, bounded by {@link MAX_NESTED_MANA_COLOR_SOURCE_DEPTH}. */
function boardDerivedManaColors(
    source: BoardManaColorSource,
    self: CardInstanceState,
    controllerId: string,
    battlefields: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>,
    depth: number
): Set<Color> {
    // CR 614.12a / 106.5 — the source's own stored colour; none stored, none
    // offered.
    if (source.colors === "chosen-color") return new Set(chosenColorOf(self));
    const colors = new Set<Color>();
    const permanentList = boardPermanentsMatching(
        source.filter,
        self,
        controllerId,
        battlefields
    );
    for (let i = 0; i < permanentList.length; i++) {
        const permanent = permanentList[i];
        if (source.colors === "isColor") {
            // CR 105.3 / 613.1e — the permanent's LIVE colours, the same read
            // a `colors` clause of the filter matched against.
            const cList = STATIC_EFFECT_CTX.getColors(permanent);
            for (let j = 0; j < cList.length; j++) {
                const c = cList[j];
                colors.add(c);
            }
            continue;
        }
        // CR 106.4 (issue #1941) — DESCRIPTOR-aware: a contributing
        // permanent whose own colour set is board-derived is evaluated
        // against THIS same board (bounded by
        // `MAX_NESTED_MANA_COLOR_SOURCE_DEPTH`), never off its static
        // no-board `manaChoices` fallback, which would make every such
        // permanent a phantom WUBRG source. CR 106.7 — `"producesType"`
        // reads every TYPE the permanent could produce, {C} included.
        getProducibleColorsOnBoard(
            permanent,
            battlefields,
            depth,
            source.colors === "producesType"
        ).forEach((c) => {
            colors.add(c);
        });
    }
    return colors;
}

/** The permanents a board-mana descriptor's `filter` names right now — the ONE
 *  matcher behind both {@link BoardManaColorSource} (which colours) and
 *  {@link BoardManaAmountSource} (how many), so "creature you control" can
 *  never name different permanents for the two.
 *
 *  Each permanent is matched against a LAYER-AWARE view: live colours
 *  (`STATIC_EFFECT_CTX.getColors`, CR 105.3 / 613.1e), live supertypes
 *  (`liveSupertypesOf`, CR 613.1d) and live effective P/T, through the single
 *  `matchesPermanentFilter` authority. Colours and P/T are LAZY: a layer walk
 *  per permanent is paid only by a filter that reads them, so "for each
 *  creature you control" (Gaea's Cradle, read inside the Bot's mana census)
 *  stays a type check per permanent. */
function boardPermanentsMatching(
    filter: PermanentFilter,
    self: CardInstanceState,
    controllerId: string,
    battlefields: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>,
    continuousEffects?: readonly ContinuousEffect[]
): CardInstanceState[] {
    const layerView = manaLayerView(battlefields, continuousEffects);
    const ctx = {
        selfInstanceId: self.id,
        // CR 109.5 — "you" on an ability is its CONTROLLER, which is what
        // `controllerRelation: "you" | "opponents"` resolves against.
        selfControllerId: controllerId,
        supertypesOf: liveSupertypesOf,
        // CR 607.2d — "of the chosen type" is the source's as-enters choice.
        selfChosenSubtypes: self.chosenSubtypes,
    };
    // The filter's type and controller conjuncts read fields the layer-aware
    // view below copies unchanged off the permanent, and every field of a
    // `PermanentFilter` is ANDed: a permanent either one refuses is refused by
    // the whole filter, and is passed over before its view is built (issue
    // #10755 — the view is a copy of the permanent, and "for each artifact
    // you control" built thirty of them to count six). Asked of the same
    // matcher, so the two readings cannot drift.
    const narrowing: PermanentFilter = {
        ...(filter.types !== undefined ? { types: filter.types } : {}),
        ...(filter.controllerRelation !== undefined
            ? { controllerRelation: filter.controllerRelation }
            : {}),
    };
    const narrows =
        narrowing.types !== undefined ||
        narrowing.controllerRelation !== undefined;
    const matched: CardInstanceState[] = [];
    for (let i = 0; i < battlefields.length; i++) {
        const { battlefield } = battlefields[i];
        const permanentList = battlefield;
        for (let j = 0; j < permanentList.length; j++) {
            const permanent = permanentList[j];
            if (
                narrows &&
                !matchesPermanentFilter(
                    permanent as unknown as MatchablePermanent,
                    narrowing,
                    ctx
                )
            ) {
                continue;
            }
            let liveColors: readonly Color[] | undefined;
            let pt: PermanentView | undefined;
            const view: MatchablePermanent = {
                ...permanent,
                staticAbilities: permanent.staticAbilities ?? [],
                get colors() {
                    return (liveColors ??=
                        STATIC_EFFECT_CTX.getColors(permanent)) as Color[];
                },
                get power() {
                    return (pt ??= withEffectivePT(permanent, layerView)).power;
                },
                get toughness() {
                    return (pt ??= withEffectivePT(permanent, layerView))
                        .toughness;
                },
            };
            if (matchesPermanentFilter(view, filter, ctx))
                matched.push(permanent);
        }
    }
    return matched;
}

/** CR 608.2h / 605.1a — what a {@link BoardManaAmountSource} counts on the
 *  CURRENT board: the multiplier "Add {G} for each creature you control"
 *  applies to its unit, or the source's own effective power (CR 613.4), 0 when
 *  negative (CR 107.1b). Zero is a real answer (an empty Gaea's Cradle adds
 *  nothing), never "unknown". */
export function boardDerivedManaCount(
    source: BoardManaAmountSource,
    self: CardInstanceState,
    controllerId: string,
    battlefields: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>,
    continuousEffects?: readonly ContinuousEffect[]
): number {
    if ("characteristic" in source) {
        const { power } = withEffectivePT(
            self,
            manaLayerView(battlefields, continuousEffects)
        );
        return Math.max(0, power ?? 0);
    }
    return boardPermanentsMatching(
        source.filter,
        self,
        controllerId,
        battlefields,
        continuousEffects
    ).length;
}

/** True when a {@link BoardManaAmountSource} counts only the controller's own
 *  permanents (CR 109.5 "you control") or reads the source itself, so the
 *  controller's battlefield alone answers it, as it does a `manaAmount`. Any
 *  wider scope ("on the battlefield", "an opponent controls") needs every
 *  player's battlefield. */
function amountSourceReadsOnlyController(
    source: BoardManaAmountSource
): boolean {
    return (
        "characteristic" in source || source.filter.controllerRelation === "you"
    );
}

/** CR 608.2h / 608.2d — the options of a chooser whose amount is counted
 *  ("Choose a color. Add an amount of mana of that color equal to …"): each
 *  `manaChoices` unit times the count. Null for an ability of any other shape.
 *
 *  Counting nothing offers NOTHING (`[]`), like an empty
 *  {@link boardDerivedManaChoices}: five empty options would be a source that
 *  pays for nothing. */
function scaledManaChoices(
    card: CardInstanceState,
    ability: ActivatedAbility,
    battlefields: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>,
    continuousEffects?: readonly ContinuousEffect[]
): ManaCost[] | null {
    if (!ability.manaAmountSource || !ability.manaChoices) return null;
    const count = boardDerivedManaCount(
        ability.manaAmountSource,
        card,
        card.controllerId,
        battlefields,
        continuousEffects
    );
    return count === 0
        ? []
        : ability.manaChoices.map((unit) => scaleManaUnit(unit, count));
}

export function getDynamicManaChoices(
    card: CardInstanceState,
    controllerId: string,
    battlefields: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>,
    continuousEffects?: readonly ContinuousEffect[]
): ManaCost[] | null {
    const ability = getEffectiveActivatedAbilities(card).find(
        ({ ability: a }) =>
            !a.useStack &&
            (a.manaColorSource ||
                a.getManaChoices ||
                (a.manaAmountSource && a.manaChoices))
    )?.ability;
    if (!ability) return null;
    const scaled = scaledManaChoices(
        card,
        ability,
        battlefields,
        continuousEffects
    );
    if (scaled) return scaled;
    // CR 605.1a — the DECLARATIVE board-derived colour set wins over a closure
    // when a card carries both (see `ActivatedAbility.manaColorSource`).
    if (ability.manaColorSource) {
        return boardDerivedManaChoices(
            ability.manaColorSource,
            card,
            controllerId,
            battlefields
        );
    }
    if (!ability.getManaChoices) return null;
    const layerView = manaLayerView(battlefields, continuousEffects);
    // Precompute each permanent's producible colours via the shared helper so
    // the card definition (Fellwar Stone) reads board mana without importing the
    // engine's mana machinery (CR 106.4).
    return ability.getManaChoices(
        withEffectivePT(card, layerView),
        controllerId,
        battlefields.map((b) => ({
            playerId: b.playerId,
            permanents: b.battlefield.map((p) => ({
                permanent: p as unknown as PermanentView,
                // CR 106.4 (issue #1941) — board-aware, so a contributing
                // permanent with its own board-derived colour set reports what
                // it CURRENTLY could produce, not its five-colour fallback.
                producibleColors: [
                    ...getProducibleColorsOnBoard(p, battlefields),
                ],
            })),
        }))
    );
}

/** Resolves the effective mana-choices list for a card's tap mana ability:
 *  the board-conditional `getManaChoices` result when present, else the static
 *  `manaChoices`, else null. Single source of truth for every server consumer
 *  (rules affordability, autoTap planner, the three tap mutations) so a
 *  dynamic chooser never desyncs the index across sites. */
export function getEffectiveManaChoices(
    card: CardInstanceState,
    controllerId: string,
    battlefields: ReadonlyArray<ManaBattlefield>,
    continuousEffects?: readonly ContinuousEffect[]
): ManaCost[] | null {
    const dynamic = getDynamicManaChoices(
        card,
        controllerId,
        battlefields,
        continuousEffects
    );
    if (dynamic) return dynamic;
    // CR 602.1b (issue #947) — gate on the ability's own `canActivate` using
    // the battlefields already available here.
    const ability = getActivatedManaAbility(
        card,
        minimalManaGateView(battlefields, continuousEffects)
    );
    return ability?.manaChoices ?? null;
}

/** Provenance of a single mana-tap option (CR 605.1a): which mana ability it
 *  comes from. `"activated"` carries the source ability's id (and, for a
 *  `manaChoices` ability, the index into THAT ability's own choice list — the
 *  Mana Battery counter-removal count reads this local index, not the unified
 *  index); `"basic"` is an intrinsic basic-land-subtype ability (CR 305.6),
 *  which has no riders (self-damage, depletion, life/discard cost). */
export type ManaTapOptionSource =
    | { kind: "activated"; abilityId: string; choiceIndex?: number }
    | { kind: "basic"; subtype: string };

/** One selectable mana-tap option: the `ManaCost` produced by activating one of
 *  a permanent's mana abilities once, plus its provenance. `sacrificesSource`
 *  marks an option whose ability's cost sacrifices the source itself
 *  (`cost.sacrifice`): a destructive alternative the automatic planner never
 *  commits while a non-destructive option exists, and which the manual list
 *  offers only BEHIND every non-destructive one (CR 605.3a, issue #3630). */
export type ManaTapOption = {
    mana: ManaCost;
    source: ManaTapOptionSource;
    sacrificesSource?: true;
};

/** Canonical dedup key for a `ManaCost` (sorted colour:amount pairs). */
function manaCostKey(mana: ManaCost): string {
    return MANA_COLORS.map((c) => `${c}:${mana[c] ?? 0}`).join("|");
}

/** CR 605.1a / 305.6 — the full set of mana-tap options a permanent exposes:
 *  every printed/granted activated tap mana ability (its fixed `manaProduced`,
 *  its static/board-conditional choices) AND one intrinsic option per DISTINCT
 *  basic land subtype it currently has. A single {T} activates exactly ONE of
 *  these, so the player chooses when 2+ survive. This is the single authority
 *  the tap mutations, the affordability planner and the client picker all read,
 *  so the index they submit references one list (CR 106.1).
 *
 *  Ordering is stable: activated-ability options first (preserving the indices
 *  existing `manaChoices` cards already use — including a storage land's
 *  "remove N counters" list where the index IS the counter count, so the
 *  zero-output "remove 0" entry is kept), then basic-subtype options in subtype
 *  order. Duplicate outputs (a dual land whose basic subtypes reproduce its own
 *  choice colours) are dropped, keeping the first occurrence's provenance — so
 *  `getManaTapOptions` for a plain dual land is byte-identical to its old
 *  `manaChoices`.
 *
 *  CR 605.1a (issue #1889) — a FIXED-output ability whose CURRENT output totals
 *  zero (a `manaAmount` hook resolving to 0: Everflowing Chalice with no charge
 *  counters, an empty Gaea's Cradle, the Urza trio one piece short) is omitted:
 *  it cannot pay for anything, and offering it made the auto-tap solver tap it,
 *  gain nothing and abandon the cast. That drop is scoped to the fixed branch
 *  ONLY. A CHOICE list keeps every entry, zero-output included, precisely
 *  because its index is load-bearing (see the storage-land note above) and
 *  because `getEffectiveManaChoices` — the other authority on that same list —
 *  keeps it too: the two must stay index-identical or one tap has two index
 *  spaces.
 *
 *  A SACRIFICE-cost mana ability (ADR 0039 — the FEM sac-land "Sacrifice this:
 *  Add {X}{X}", Basal Thrull, Lotus Petal) is a deliberate destructive
 *  activation, NOT folded into the routine tap-for-mana picker: it is offered
 *  only when the source has no non-destructive tap option, so a land with both
 *  a plain tap and a sacrifice ability taps plainly while a sacrifice-only
 *  source (Lotus Petal) still surfaces its colours.
 *
 *  Suppression (Blood Moon / Titania's Song, CR 613.1f) removes only PRINTED
 *  activated abilities; the intrinsic basic-subtype options survive (CR 305.6),
 *  matching `getBasicLandMana`. `battlefields` is required only to resolve
 *  board-conditional outputs (Fellwar Stone's `getManaChoices`, the Urza land
 *  trio's `manaAmount`); omit it (static resolution) where the board isn't
 *  available — the planner's one-source model, as before, does not resolve
 *  dynamic choosers. */
/** CR 602.5b / 605.1a — the single, shared "both-players battlefield" view a
 *  board-dependent mana ability's `canActivate` (Mox Opal's Metalcraft,
 *  Fanatic of Rhonas's Ferocious) or `getManaChoices` (Fellwar Stone scanning
 *  every OTHER player's battlefield) is evaluated against. Issue #1754 made
 *  this exact shape — `state.players.map((p) => ({ playerId: p.id,
 *  battlefield: p.battlefield }))` — the thing that must stay identical
 *  across every mana-gate call site or the human castability gate
 *  (`coloredCostLeftover`, rules.ts) and the bot's payment planner
 *  (`planManaPayment`, moves.ts) silently diverge again (issue #1751 finding
 *  4). Three independent inline `.map`s used to build it (rules.ts,
 *  `manaTapBattlefields` in game.ts, moves.ts); this is now the one place
 *  that does, called from all three so the invariant is enforced by
 *  construction instead of by convention. */
export function manaGateBattlefields(
    state: GameState
): ReadonlyArray<ManaBattlefield> {
    const paymentInProgress = isPaymentInProgress(state);
    return state.players.map((p) => ({
        playerId: p.id,
        battlefield: p.battlefield,
        life: p.life,
        hand: p.hand,
        graveyard: p.graveyard,
        drawnThisTurn: p.drawnThisTurn,
        leftGraveyardThisTurn: p.leftGraveyardThisTurn,
        ...(p.speed !== undefined ? { speed: p.speed } : {}),
        ...(paymentInProgress ? { paymentInProgress } : {}),
        layers: state,
    }));
}

/** `rows` as a tap that pays a cost reads them, whether or not a payment window
 *  is open yet: an auto-tap is planned with priority and spent on a cost. The
 *  planner and the payment tap share it, so an option index means the same
 *  option to both. */
export function paymentBattlefields(
    rows: ReadonlyArray<ManaBattlefield>
): ReadonlyArray<ManaBattlefield> {
    return rows.map((row) => ({ ...row, paymentInProgress: true as const }));
}

/** CR 605.3a / 117.1a — whether a cost is being paid (a spell's, an ability's,
 *  an attack's) or an effect waits on a player's answer, its own payment
 *  included. Mana abilities may still be activated there; nobody has priority,
 *  so one that asks for it may not (`instantSpeedGateOpen`). Shared by the
 *  server and the client, which holds the same fields. */
export function isPaymentInProgress(state: {
    pendingCast?: unknown;
    pendingActivation?: unknown;
    fundedActivation?: unknown;
    pendingChoices?: readonly unknown[];
    combat?: { pendingAttackManaTax?: unknown };
}): boolean {
    return (
        !!state.pendingCast ||
        !!state.pendingActivation ||
        !!state.fundedActivation ||
        (state.pendingChoices?.length ?? 0) > 0 ||
        !!state.combat?.pendingAttackManaTax
    );
}

/** The {@link minimalManaGateView} of a whole `GameState`, for a mana-ability
 *  site holding the state itself. A raw `GameState` is a structurally valid
 *  `TriggerStateView`, but its instances carry BASE P/T (CR 613.4), so handing
 *  it to `getActivatedManaAbility` / `hasManaAbility` skips the layers. */
export function manaGateStateView(state: GameState): TriggerStateView {
    return minimalManaGateView(manaGateBattlefields(state));
}

/** The `TriggerStateView` a mana ability's own `canActivate` gate (CR 602.1b) is
 *  evaluated against, at every site that enumerates mana-tap options — including
 *  the auto-tap planner (`getProducibleManaOptions`), which holds battlefields
 *  rather than a `GameState`. Its rows are `buildTriggerStateView`'s rows
 *  (`gre/triggerStateViewRows.ts`), so a predicate reads the same effective
 *  characteristics on the server and on the client: P/T through the layer system
 *  (CR 613.4), `types`/`subtypes` as the layer-4 walk stamped them on the
 *  instance (CR 613.1d).
 *
 *  What stays absent, each failing CLOSED for the only predicate shape that
 *  would read it:
 *  - `life` and `hand`, on a hand-built row with no player state (the single-row
 *    boards `getManaTapOptions` callers without a `GameState` pass), read 0: a
 *    gate asking for "N or more" stays shut. `manaGateBattlefields` rows and the
 *    client's rows carry the real values.
 *  - `lifeGainedThisTurn` reads as nothing gained, so an "if you gained life"
 *    gate stays shut; no mana ability declares one.
 *  - `cannotActivateAbilitiesThisTurn` locks only abilities that aren't mana
 *    abilities (CR 602.5), so a mana gate has no use for it.
 *  - `enteredThisTurn` / `controlledSinceTurnStart` need the client's `turnState`
 *    and stay undefined, exactly as `buildTriggerStateView` leaves them without
 *    one. */
export function minimalManaGateView(
    battlefields?: ReadonlyArray<ManaBattlefield>,
    /** CR 613 — the registry, for a hand-built board. See `manaLayerView`. */
    continuousEffects?: readonly ContinuousEffect[]
): TriggerStateView {
    if (!battlefields) return { players: [] };
    const layerView = manaLayerView(battlefields, continuousEffects);
    const pass = beginLayer7Pass(layerView);
    return {
        players: battlefields.map((b) => ({
            id: b.playerId,
            life: b.life ?? 0,
            hand: { length: b.hand?.length ?? 0 },
            // CR 121.1 / 400.7 — the two per-turn player tallies a CR 603.4
            // intervening-if reads; forwarded as `buildTriggerStateView` does.
            ...(b.drawnThisTurn ? { drawnThisTurn: b.drawnThisTurn } : {}),
            ...(b.leftGraveyardThisTurn !== undefined
                ? { leftGraveyardThisTurn: b.leftGraveyardThisTurn }
                : {}),
            // CR 702.179b — read by a "Max speed —" mana ability's gate.
            ...(b.speed !== undefined ? { speed: b.speed } : {}),
            graveyard: (b.graveyard ?? []).map(triggerViewGraveyardCard),
            battlefield: b.battlefield.map((c) =>
                triggerViewPermanent(
                    c,
                    getEffectivePT(layerView, c as unknown as PermanentView, {
                        pass,
                    })
                )
            ),
        })),
        activePlayerId: layerView.activePlayerId,
        // CR 400.7 — read with the source's `enteredOnTurn` stamp by a mana
        // ability gated on "this land entered this turn".
        ...(layerView.turn !== undefined ? { turn: layerView.turn } : {}),
        ...(battlefields[0]?.paymentInProgress
            ? { paymentInProgress: true as const }
            : {}),
        ptIsEffective: true,
    };
}

/** CR 602.1 — every OTHER activation-cost leg besides `tap`, `tapOtherFilter`
 *  and `mana`. `isAutoPayableManaAbilityCost` fails CLOSED on any of these
 *  being present — none of them may be spent on the payer's behalf by an
 *  automatic planner.
 *
 *  DERIVED from `COST_LEG_CLAIMS` (`gre/costLegClaims.ts`), not listed (issue
 *  #3007). It used to be a hand-maintained array, and its own comment claimed
 *  "a NEW cost leg added to the type is excluded by default until someone
 *  deliberately reviews it here". That was overstated about the ARRAY —
 *  `as const satisfies readonly (keyof …)[]` checks each member IS a key and
 *  stays green when one is added — but not about the FILE: the witness below
 *  already red on an unclassified leg. What the table adds is that the leg must
 *  now be adjudicated in prose by a human, not merely appear on a list; the
 *  witness below is unchanged in strength and consumes the derived
 *  `NeverAutoPayableCostLeg` type so it stays that way.
 *
 *  Note what `cost.tap` does NOT get from this: it is admitted BEFORE this list
 *  is consulted (deliberately — that branch keeps its exact pre-existing
 *  behaviour), so a `{T}, {1}: Add {G}` ability declaring a `selfReduction` is
 *  still admitted and still funded at its printed price (CR 601.2f, ADR 0096).
 *  The exclusion covers the non-tap shapes only. */
const NEVER_AUTO_PAYABLE_COST_LEGS = DERIVED_NEVER_AUTO_PAYABLE_COST_LEGS;

/** CR 602.1 (issue #2420) — the fixed generic amount a `cost.mana` leg
 *  declares when it is EXACTLY "N generic, nothing else" (Farrelite Priest /
 *  Initiate's Ebon Hand's "{1}: Add <color>." — `{ X: 1 }`, a literal number,
 *  never the player-chosen `"X"` marker a spell's variable cost uses).
 *  `null` for any other shape (a coloured sub-cost, a variable `"X"`, a mixed
 *  generic+coloured leg like Nomadic Elf's "{1}{G}: Add one mana of any
 *  color" — `{ X: 1, G: 1 }` — …) — the automatic planner
 *  (`planManaPayment`'s `consume()`, moves.ts) funds only this one shape;
 *  anything else fails closed rather than mis-funding. Hoisted here (out of
 *  moves.ts) so `isAutoPayableManaAbilityCost` below can gate admission on
 *  the SAME predicate that decides executability, instead of the two
 *  drifting apart (review finding, issue #2420 round 2 — Nomadic Elf's
 *  `{X:1,G:1}` cost.mana used to be ADMITTED here but was never executable by
 *  `consume()`, which nulled the WHOLE plan instead of skipping the one
 *  unexecutable source). */
export function pureGenericManaSubCost(mana: ManaCost): number | null {
    if (typeof mana.X !== "number") return null;
    const keys = Object.keys(mana) as (keyof ManaCost)[];
    if (keys.some((k) => k !== "X" && mana[k] !== undefined)) return null;
    return mana.X;
}

/** CR 602.1 / 605.1a (issue #2420) — which `useStack: false` mana-ability
 *  cost shapes the AUTOMATIC planner (the bot's `planManaPayment`, the
 *  shared castability census) may fund without asking the player.
 *
 *  `cost.tap` keeps its exact pre-existing behaviour — always payable
 *  regardless of what else rides along (a {T}+Sacrifice ability like Basal
 *  Thrull was already admitted here before this issue; unchanged).
 *
 *  NEWLY admitted, and ONLY when no leg in `NEVER_AUTO_PAYABLE_COST_LEGS`
 *  is also present:
 *   - `cost.tapOtherFilter` alone (Urza, Lord High Artificer — CR 602.1: the
 *     cost taps a DIFFERENT permanent, never the source itself).
 *   - a PURE-GENERIC `cost.mana` alone — `pureGenericManaSubCost` returns
 *     non-null (Farrelite Priest / Initiate's Ebon Hand's "{1}: Add
 *     <color>." — a repeatable generic-for-colour conversion, itself funded
 *     by the planner's OTHER sources; see `planManaPayment`'s recursion
 *     guard, moves.ts). A `cost.mana` leg that ALSO demands a coloured
 *     component (Nomadic Elf's "{1}{G}: Add one mana of any color",
 *     `{X:1,G:1}`) is deliberately EXCLUDED — `planManaPayment`'s `consume()`
 *     can only execute the pure-generic shape, so admitting anything wider
 *     here would hand the planner a source it cannot actually pay for
 *     (review finding, issue #2420 round 2: this used to admit ANY
 *     `cost.mana` shape, and an unexecutable one nulled the entire plan
 *     instead of the planner simply not offering it as a source — measured
 *     regression on Nomadic Elf, `convex/cards/sets/inv/green.cards.ts`).
 *
 *  Still EXCLUDED, deliberately, because the issue's acceptance criteria
 *  name only the two shapes above: a `removeCounter` cost (Rasputin
 *  Dreamweaver's dream counters) and a `life` cost (Channel's granted "Pay 1
 *  life: Add {C}.") spend a resource the bot should choose to spend, not
 *  have auto-committed — same rationale `sacrifice` already carried, now
 *  applied structurally instead of leaving them reachable by accident. */
export function isAutoPayableManaAbilityCost(
    cost: ActivatedAbility["cost"]
): boolean {
    // CR 605.1a — {T} beside a tap-other leg (Springleaf Drum) is paid on the
    // tap-other route only, never as a plain tap: the planner reaches it as a
    // converter (`manaConverters.ts`), which names the creature it taps.
    if (cost.tap) return !isTapOtherTapManaAbilityCost(cost);
    if (NEVER_AUTO_PAYABLE_COST_LEGS.some((leg) => cost[leg] !== undefined)) {
        return false;
    }
    if (cost.tapOtherFilter) return true;
    return !!cost.mana && pureGenericManaSubCost(cost.mana) !== null;
}

/** CR 605.1a / 302.6 — a mana ability's cost is "{T}, Tap an untapped
 *  <permanent> you control" (Springleaf Drum, Gene Pollinator): the source's
 *  own {T} AND a pick of other permanents. The single authority for the route:
 *  `activateManaAbility` pays both legs with the picks up front
 *  (`payTapOtherAbilityCost`), while the tap route (`tapUntap` /
 *  `tapSourceIntoPayment`, `getManaTapOptionsDetailed`'s option list) refuses
 *  it, because a plain tap would produce the mana and tap nothing else. */
export function isTapOtherTapManaAbilityCost(
    cost: Pick<ActivatedAbility["cost"], "tap" | "tapOtherFilter">
): boolean {
    return cost.tap === true && cost.tapOtherFilter !== undefined;
}

/** CR 605.1a / 701.10f — a mana ability with a {T} cost whose mana only its
 *  Effect Script knows ("{3}, {T}: Double the amount of each type of unspent
 *  mana you have", Doubling Cube): it declares no production, so no tap option
 *  exists for it and `activateManaAbility` pays and resolves it. */
export function isScriptedTapManaAbility(
    ability: Pick<
        ActivatedAbility,
        | "useStack"
        | "effects"
        | "manaProduced"
        | "manaChoices"
        | "manaColorSource"
        | "getManaChoices"
    > &
        Partial<Pick<ActivatedAbility, "cost">>
): boolean {
    return (
        !ability.useStack &&
        ability.cost?.tap === true &&
        ability.cost.sacrifice !== true &&
        ability.effects !== undefined &&
        ability.getManaChoices === undefined &&
        !isManaAbilityDefinition(ability)
    );
}

/** CR 605.1a — a {T} mana ability the tap toggle does not pay:
 *  `activateManaAbility` taps the source itself. */
export function tapsSourceOffTheToggle(
    ability: Parameters<typeof isScriptedTapManaAbility>[0] &
        Pick<ActivatedAbility, "cost">
): boolean {
    return (
        isTapOtherTapManaAbilityCost(ability.cost) ||
        isScriptedTapManaAbility(ability)
    );
}

/** CR 701.9a / 118.3 — "Discard your hand" rides the `discardAtRandom` cost with
 *  a count above any reachable hand size: the payer clamps to the hand, so every
 *  card is discarded and the random order is moot. */
export const DISCARD_HAND_COUNT = 99;

/** CR 602.1 / 118.3 / 118.5 (issue #3455) — does this activation cost carry a
 *  FILTERED GIVE-UP leg: "Sacrifice a creature" / "Sacrifice a Goblin" /
 *  "Discard a card"? Both legs name a FILTER rather than the source itself, so
 *  neither can be paid without the player naming which card goes — which is why
 *  a `useStack: false` ability carrying one parks on a choice window instead of
 *  resolving inline (`beginNonStackFilterCostActivation`, `convex/game.ts`).
 *
 *  Deliberately NOT `cost.sacrifice` (the source sacrifices ITSELF — no victim
 *  to name, no choice, and `getFixedSacrificeManaAbility` already resolves that
 *  shape inline) and not `cost.tapOtherFilter` (a filter too, but the client
 *  collects those picks up front and submits them with the activation).
 *
 *  The single authority for the gate, shared by the engine's option list below,
 *  the three mutation entry points, and the client's mana-ability menu
 *  (`getManaCostMenuAbility`, `src/lib/card-utils.ts`) — a private copy in any
 *  one of them is how a "clickable but rejected" mana source ships. */
export function hasFilteredGiveUpCost(cost: ActivatedAbility["cost"]): boolean {
    // CR 701.61a — forage's half is the payer's choice too, and its picks ride
    // the same window once the half is flattened (`flattenForageCost`).
    return (
        permanentGiveUpCostLegs(cost).length > 0 ||
        !!cost.discardFilter ||
        !!cost.forage
    );
}

/** CR 602.1a / 118.3 — one activation-cost leg that gives up CHOSEN
 *  permanents the activator controls, matching `filter`: `count` of them leave
 *  the battlefield by `action` (CR 701.21 sacrifice, or a bounce to the
 *  owner's hand, or CR 701.13a exile). */
export type PermanentGiveUpCostLeg = {
    filter: PermanentFilter;
    count: number;
    action: "sacrifice" | "return" | "exile";
};

/** The cost keys {@link permanentGiveUpCostLegs} reads — a `Pick`, so a
 *  narrowed client-side cost shape (`getStackAbilities`) can be passed too. */
export type PermanentGiveUpCostFields = Pick<
    ActivatedAbility["cost"],
    | "sacrificeFilter"
    | "sacrificeFilterCount"
    | "returnToHandFilter"
    | "exileFilter"
>;

/** The filtered give-up-a-permanent legs of an activation cost —
 *  `sacrificeFilter` (× `sacrificeFilterCount`), `returnToHandFilter` and
 *  `exileFilter`. The
 *  single authority on WHICH cost keys name a chosen permanent and how many
 *  each owes, read by the selection builder
 *  (`buildActivationSacrificeSelection`), the server gate
 *  (`assertPermanentGiveUpCostAffordable`), the Bot's enumerator, the
 *  mana-ability option list below and the client's menu gates — so a new leg
 *  is one row here rather than one more copy of the count check at each site.
 *  Pure data: callers match candidates with their own view of the board. */
export function permanentGiveUpCostLegs(
    cost: PermanentGiveUpCostFields
): PermanentGiveUpCostLeg[] {
    const legs: PermanentGiveUpCostLeg[] = [];
    if (cost.sacrificeFilter) {
        legs.push({
            filter: cost.sacrificeFilter,
            count: cost.sacrificeFilterCount ?? 1,
            action: "sacrifice",
        });
    }
    if (cost.returnToHandFilter) {
        legs.push({
            filter: cost.returnToHandFilter,
            count: 1,
            action: "return",
        });
    }
    if (cost.exileFilter) {
        legs.push({ filter: cost.exileFilter, count: 1, action: "exile" });
    }
    return legs;
}

/** CR 118.3 — can every filtered give-up leg of `cost` be paid, given a count
 *  of the activator's permanents matching a filter? The count rule ("at least
 *  `count` matching permanents", never mere existence) lives here once; the
 *  matcher is the caller's, because the server reads the layered permanent view
 *  and the client its projected board. */
export function canPayPermanentGiveUpCostLegs(
    cost: PermanentGiveUpCostFields,
    countMatching: (filter: PermanentFilter) => number
): boolean {
    return permanentGiveUpCostLegs(cost).every(
        (leg) => countMatching(leg.filter) >= leg.count
    );
}

/** Compile-time witness that every leg of `ActivatedAbility["cost"]` has been
 *  deliberately classified by `isAutoPayableManaAbilityCost` above — either
 *  admitted inline (`tap`, `tapOtherFilter`, a pure-generic `mana`) or
 *  excluded via `NEVER_AUTO_PAYABLE_COST_LEGS`. `NEVER_AUTO_PAYABLE_COST_LEGS
 *  satisfies readonly (keyof …)[]` only checks that each LISTED member is a
 *  valid cost key — it says nothing about a cost key that's missing from
 *  every list. This does: a leg newly added to `ActivatedAbility["cost"]`
 *  and left off both the admitted set and the never-list narrows
 *  `_UnclassifiedManaAbilityCostLeg` away from `never`, and the assignment
 *  below fails to compile until someone puts it on one list or the other
 *  (same idiom as `expectedInput.ts`'s `_expectedInputKindsExhaustive`; the
 *  card-field census is the `satisfies` clause on `CARD_FIELD_LIFECYCLE`,
 *  `gre/state/cardFieldLifecycle.ts`). */
type _UnclassifiedManaAbilityCostLeg = Exclude<
    keyof ActivatedAbility["cost"],
    | "tap"
    | "mana"
    | "tapOtherFilter"
    // NOT `(typeof NEVER_AUTO_PAYABLE_COST_LEGS)[number]` (issue #3007, caught
    // in review): the derived runtime array is typed `readonly
    // NeverAutoPayableCostLeg[]`, so `[number]` would be the projection anyway —
    // but a later widening of that annotation to `readonly (keyof …)[]` would
    // make this `Exclude` unconditionally `never` and leave the witness below
    // vacuously true. Consuming the TYPE directly cannot fail that way.
    | NeverAutoPayableCostLeg
>;
const _manaAbilityCostLegsExhaustive: _UnclassifiedManaAbilityCostLeg extends never
    ? true
    : [
          "unclassified ActivatedAbility cost legs:",
          _UnclassifiedManaAbilityCostLeg,
      ] = true;
void _manaAbilityCostLegsExhaustive;

/** CR 118.3 / 122.1b — whether `card` carries enough counters to pay a
 *  `cost.removeCounter` leg (Thallid's three spore counters, a depletion
 *  land's one).
 *
 *  The SINGLE authority every consumer shares: the server's up-front
 *  validation (`convex/game.ts`, which throws "Not enough counters to pay
 *  activation cost"), the bot's move enumerator (`enumerateAbilityMoves`,
 *  `moves.ts`), the search's cost payment (`applyActivationCostsForSearch`,
 *  `applyMove.ts`), the two mana-source authorities below
 *  (`getManaTapOptionsDetailed`, `getActivatedManaAbility`) and the client's
 *  own mirrors (`src/lib/card-utils.ts` — permitted to import this module,
 *  ADR 0074).
 *
 *  It exists because the first three disagreed (issue #1920 review round 2).
 *  The enumerator had no gate at all, so a Thallid holding ONE spore counter
 *  still offered its three-counter activation; the search then applied it,
 *  could not pay, and — once the ability's payoff became visible — ranked a
 *  move the server rejects ABOVE `pass`. Spore counters accrue one per upkeep,
 *  so that was the commonest Thallid board state, not an edge case.
 *
 *  It lives HERE rather than in `gre/state.ts` (issue #2712) because
 *  `constants.ts` is the leaf `state.ts` imports, not the other way round: the
 *  mana authorities below could not have reached it there, and the fix for
 *  that must not be a fourth copy of one comparison. `state.ts` re-exports it,
 *  so no existing importer moved. */
export function canPayRemoveCounterCost(
    card: CardInstanceState,
    cost: { type: string; count: number }
): boolean {
    return (card.counters?.[cost.type] ?? 0) >= cost.count;
}

/** Cheap "could this permanent carry a mana ability that does NOT tap itself?"
 *  prefilter (issue #2420), reading the PRINTED definition without
 *  materialising the post-layer set. Deliberately a SUPERSET: a permanent with
 *  any granted ability at all falls through to the real, post-layer check, and
 *  ability suppression can only REMOVE abilities, so a `false` here is never
 *  hiding one.
 *
 *  Exists purely for cost. `planManaPayment` (moves.ts) has to know which
 *  ABILITY backs each colour a source offers — but only when one of them might
 *  be a non-tap shape (Urza's `tapOtherFilter`, Farrelite Priest's pure
 *  `cost.mana`). On an ordinary board — lands and `{T}` rocks — this returns
 *  false for every permanent and the planner skips the post-layer ability walk
 *  entirely, which is what keeps the hot `enumerateCastMoves` path at its
 *  pre-issue cost. */
export function mayHaveNonTapManaAbility(card: CardInstanceState): boolean {
    if (card.grantedActivatedAbilities?.length) return true;
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return false;
    const printed = tryGetDefinition(cardId)?.activatedAbilities;
    if (!printed) return false;
    for (let i = 0; i < printed.length; i++) {
        const ability = printed[i];
        // CR 605.1a — a {T} + tap-other cost (Springleaf Drum) is no plain
        // tap either: it rides the converter model too (`manaConverters.ts`).
        if (
            !ability.useStack &&
            (!ability.cost.tap || isTapOtherTapManaAbilityCost(ability.cost))
        )
            return true;
    }
    return false;
}

/** Cheap prefilter, the `mayHaveNonTapManaAbility` idiom: could paying this
 *  permanent for mana SACRIFICE it? Reads the PRINTED definition plus any
 *  granted abilities, so an ordinary board — every land, every Mox, every
 *  `{T}` rock — answers false with one cached lookup and a short array scan,
 *  and the caller skips the real resolution entirely.
 *
 *  Used by the search's coarse mana model (`applyTapPlanInSearch`,
 *  `searchTapPlan.ts`), which otherwise leaves a sacrificed source sitting tapped
 *  on the battlefield forever — see those call sites for what that cost. */
export function mayBeSacrificedForMana(card: CardInstanceState): boolean {
    // Same conservative shape as `mayHaveNonTapManaAbility`: the granted list
    // holds REFERENCES, not abilities, so a card carrying any granted ability
    // falls through to the real resolution rather than being prefiltered out.
    if (card.grantedActivatedAbilities?.length) return true;
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return false;
    const printed = tryGetDefinition(cardId)?.activatedAbilities;
    if (!printed) return false;
    for (let i = 0; i < printed.length; i++) {
        const ability = printed[i];
        if (!ability.useStack && ability.cost.sacrifice) return true;
        // CR 701.21 (the depletion lands) — a CONDITIONAL self-sacrifice is
        // still a way for a permanent to leave the battlefield by being tapped
        // for mana, so the prefilter must let it through to the real
        // resolution; whether THIS activation is the one that empties the last
        // counter is `manaTapSacrificesSource`'s question, not the
        // prefilter's.
        if (!ability.useStack && ability.sacrificesSourceWhenNoCountersRemain)
            return true;
    }
    return false;
}

/** Cheap prefilter, the `mayBeSacrificedForMana` idiom: could paying this
 *  permanent for mana REMOVE COUNTERS from it (a depletion land's
 *  `cost.removeCounter`, a Mana Battery's scaling `manaChoiceRemovesCounters`)?
 *  Reads the PRINTED definition plus any granted abilities, so an ordinary
 *  board — every basic land, every Mox, every `{T}` rock — answers false with
 *  one cached lookup and a short array scan, and the caller skips the real
 *  resolution entirely.
 *
 *  Used by the search's coarse mana model (`applyTapPlanInSearch`,
 *  `searchTapPlan.ts`), which otherwise leaves a depletion land's counters at two
 *  in every simulated future: it untaps next simulated turn, taps again, and
 *  never dies, so the bot plans around a permanent mana source it does not
 *  have. */
export function mayRemoveCountersForMana(card: CardInstanceState): boolean {
    // Same conservative shape as `mayBeSacrificedForMana`: a card carrying any
    // granted ability falls through to the real resolution.
    if (card.grantedActivatedAbilities?.length) return true;
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return false;
    const printed = tryGetDefinition(cardId)?.activatedAbilities;
    if (!printed) return false;
    for (let i = 0; i < printed.length; i++) {
        const ability = printed[i];
        if (ability.useStack) continue;
        if (ability.cost.removeCounter) return true;
        if (ability.manaChoiceRemovesCounters) return true;
    }
    return false;
}

/** CR 118.3 / 122.1 — the counters this tap plan entry's mana activation
 *  actually spends, or null. Resolves the SAME unified option list the tap
 *  mutations read, exactly as `manaTapSacrificesSource` does, so the search's
 *  model and `tapSourceIntoPayment` agree about which ability a
 *  `manaChoiceIndex` names AND about what it costs.
 *
 *  Covers both shapes: the FIXED `cost.removeCounter` leg, and the SCALING
 *  `manaChoiceRemovesCounters` cost whose count IS the chosen option's index
 *  (the Mana Batteries) — the count the existing `getManaChoiceCounterCost`
 *  derives, reused here rather than re-derived.
 *
 *  Guarded by `mayRemoveCountersForMana` at every call site — this function
 *  itself does the full scan and must not run on an ordinary board. */
export function manaTapCounterCost(
    card: CardInstanceState,
    controllerId: string | undefined,
    battlefields:
        | ReadonlyArray<{
              playerId: string;
              battlefield: readonly CardInstanceState[];
          }>
        | undefined,
    manaChoiceIndex: number | undefined
): { type: string; count: number } | null {
    const detailed = getManaTapOptionsDetailed(
        card,
        controllerId,
        battlefields,
        { requireTap: true }
    );
    // A plan with no index taps a single-option source (`manaTapNeedsChoice`),
    // so index 0 is the option it names.
    const opt = detailed[manaChoiceIndex ?? 0];
    if (!opt || opt.source.kind !== "activated") return null;
    const scaling = getManaChoiceCounterCost(card, opt.source);
    if (scaling) return { type: scaling.counterType, count: scaling.count };
    const abilityId = opt.source.abilityId;
    const entries = getEffectiveActivatedAbilities(card);
    for (let i = 0; i < entries.length; i++) {
        const { ability } = entries[i];
        if (ability.id !== abilityId) continue;
        return ability.cost.removeCounter ?? null;
    }
    return null;
}

/** Cheap prefilter, the `mayBeSacrificedForMana` idiom: could paying this
 *  permanent for mana EXERT it (Arena of Glory's "{R}, {T}, Exert this land:
 *  Add {R}{R}")? Reads the PRINTED definition plus any granted abilities, so an
 *  ordinary board — every basic land, every Mox, every `{T}` rock — answers
 *  false with one cached lookup and a short array scan, and the caller skips
 *  the real resolution entirely.
 *
 *  Used by the search's coarse mana model (`applyTapPlanInSearch`,
 *  `searchTapPlan.ts`), which otherwise leaves an exerted source
 *  untapping in every simulated future although the payment spent its next
 *  untap step — the Bot getting the costed half of the card for free
 *  (issue #3359). */
export function mayExertForMana(card: CardInstanceState): boolean {
    // Same conservative shape as `mayBeSacrificedForMana`: a card carrying any
    // granted ability falls through to the real resolution.
    if (card.grantedActivatedAbilities?.length) return true;
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return false;
    const printed = tryGetDefinition(cardId)?.activatedAbilities;
    if (!printed) return false;
    for (let i = 0; i < printed.length; i++) {
        const ability = printed[i];
        if (!ability.useStack && ability.cost.exertThis) return true;
    }
    return false;
}

/** Cheap prefilter, the `mayHaveNonTapManaAbility` idiom: could this permanent
 *  offer a COSTED mana-tap option — one whose ability taps the source AND
 *  charges mana of its own and/or exerts it (Arena of Glory's "{R}, {T}, Exert
 *  this land: Add {R}{R}")? Reads the PRINTED definition plus any granted
 *  abilities, so an ordinary board — every basic land, every Mox, every `{T}`
 *  rock — answers false with one cached lookup and a short array scan, and a
 *  `false` is never hiding one (ability suppression only REMOVES abilities).
 *
 *  Exists purely for cost, like its siblings: `castTapPlans` (`gre/moves.ts`)
 *  asks it before spending a second `planManaPayment` call on the costed-option
 *  candidate (issue #3359), exactly as it asks `finiteManaUsesRemaining` before
 *  the finite one. It runs on `enumerateCastMoves`, i.e. every ISMCTS rollout,
 *  so a board with no such card must pay nothing for the feature. */
export function mayHaveCostedManaTapOption(card: CardInstanceState): boolean {
    // Same conservative shape as `mayBeSacrificedForMana`: a card carrying any
    // granted ability falls through to the real resolution.
    if (card.grantedActivatedAbilities?.length) return true;
    const cardId = (card.card as { id?: string }).id;
    if (!cardId) return false;
    const printed = tryGetDefinition(cardId)?.activatedAbilities;
    if (!printed) return false;
    for (let i = 0; i < printed.length; i++) {
        const ability = printed[i];
        if (ability.useStack || !ability.cost.tap) continue;
        if (ability.cost.exertThis || ability.cost.mana) return true;
    }
    return false;
}

/** CR 701.43a / 602.1a (issue #3359) — does this tap plan entry's mana
 *  activation EXERT its source? The exert twin of `manaTapSacrificesSource`,
 *  resolving the SAME unified option list the tap mutations read, so "this plan
 *  exerts" means exactly what `tapSourceIntoPayment` (`convex/game.ts`) does
 *  with it: `applyManaAbilityExertCost` pays the leg of the ability the
 *  `manaChoiceIndex` NAMES, never of the source's first mana ability. A card
 *  mixing a free option with an exerting one (Arena of Glory) therefore answers
 *  per option, which is the whole reason this takes an index at all.
 *
 *  Guarded by `mayExertForMana` at every call site — this function itself does
 *  the full scan and must not run on an ordinary board. */
export function manaTapExertsSource(
    card: CardInstanceState,
    controllerId: string | undefined,
    battlefields:
        | ReadonlyArray<{
              playerId: string;
              battlefield: readonly CardInstanceState[];
          }>
        | undefined,
    manaChoiceIndex: number | undefined
): boolean {
    const detailed = getManaTapOptionsDetailed(
        card,
        controllerId,
        battlefields,
        { requireTap: true }
    );
    // A plan with no index taps a single-option source (`manaTapNeedsChoice`),
    // so index 0 is the option it names.
    const opt = detailed[manaChoiceIndex ?? 0];
    if (!opt || opt.source.kind !== "activated") return false;
    const abilityId = opt.source.abilityId;
    return getEffectiveActivatedAbilities(card).some(
        ({ ability }) =>
            ability.id === abilityId && ability.cost.exertThis === true
    );
}

/** CR 702.177a — the exhaust mana ability this tap plan entry activates, or
 *  null: the exhaust twin of {@link manaTapExertsSource}, resolving the same
 *  option list. Behind its own printed-definition prefilter, so an ordinary
 *  board pays one cached lookup per tap. */
export function manaTapExhaustAbility(
    card: CardInstanceState,
    controllerId: string | undefined,
    battlefields:
        | ReadonlyArray<{
              playerId: string;
              battlefield: readonly CardInstanceState[];
          }>
        | undefined,
    manaChoiceIndex: number | undefined
): ActivatedAbility | null {
    const cardId = (card.card as { id?: string }).id;
    const printed = cardId ? tryGetDefinition(cardId) : undefined;
    const mayExhaust =
        !!card.grantedActivatedAbilities?.length ||
        !!printed?.activatedAbilities?.some((a) => !a.useStack && a.exhaust);
    if (!mayExhaust) return null;
    const opt = getManaTapOptionsDetailed(card, controllerId, battlefields, {
        requireTap: true,
    })[manaChoiceIndex ?? 0];
    if (!opt || opt.source.kind !== "activated") return null;
    const abilityId = opt.source.abilityId;
    const ability = getEffectiveActivatedAbilities(card).find(
        (entry) => entry.ability.id === abilityId
    )?.ability;
    return ability?.exhaust === true ? ability : null;
}

/** CR 605.1a / 118.3 / 122.1 (issue #3530) — the FIXED counter-removal leg that
 *  makes a mana ability FINITE: the ability pays by removing counters from its
 *  own source, so the counters on the source are the only fuel it has and every
 *  activation spends one charge of it. Returns the leg, or null when the
 *  ability is not a mana ability or its mana is renewable.
 *
 *  Derived from the COST, never from a card name or a counter type: any mana
 *  ability with a fixed `cost.removeCounter` is finite, whatever the counter is
 *  called. The SCALING `manaChoiceRemovesCounters` shape (the Mana Batteries)
 *  is deliberately NOT finite — its zero-counter option still makes mana, so
 *  the source is renewable and the counters are a bonus rather than a fuel
 *  gauge.
 *
 *  The single authority both readers share: the evaluation prices what is left
 *  (`finiteManaUsesRemaining` below, `evaluate.ts`' `finiteManaUses` term) and
 *  the payment planner decides whether a plan spends one (`moves.ts`). */
export function finiteManaCounterLeg(
    ability: ActivatedAbility
): { type: string; count: number } | null {
    // The same mana-output declaration `getActivatedManaAbility` reads, so a
    // descriptor-only ability counts here exactly as it counts there.
    if (!isManaAbilityDefinition(ability)) return null;
    const leg = ability.cost.removeCounter;
    if (!leg || leg.count <= 0) return null;
    // The SAME admission the payment planner uses (PR #3566 review finding 3):
    // a counter leg with no {T} to hang it on is one the planner may not pay on
    // its own (`COST_LEG_CLAIMS.removeCounter.autoPayable: false`), so its
    // charges are unreachable to the search and pricing them would move
    // positions the Bot cannot act on. It also settles the RENEWABLE cases the
    // cost alone cannot tell apart: Iceberg spends ice counters but puts them
    // back for {3}, and Rasputin Dreamweaver's dream counters fuel two non-mana
    // abilities besides — neither is a source with a fixed number of
    // activations in it, and neither carries a {T}.
    if (!isAutoPayableManaAbilityCost(ability.cost)) return null;
    return leg;
}

/** How many more times this permanent's FINITE mana abilities can be activated
 *  — its remaining CHARGES (CR 118.3 / 122.1, issue #3530). Zero for every
 *  renewable source, which is every permanent on an ordinary board.
 *
 *  The maximum over the permanent's finite abilities rather than their sum: one
 *  activation spends one ability's leg, and two abilities reading the same
 *  counter pool are two ways to spend the SAME charges, never twice as many.
 *
 *  Behind the `mayRemoveCountersForMana` prefilter, so a board of lands and
 *  `{T}` rocks pays one cached definition lookup per permanent and nothing
 *  else. */
export function finiteManaUsesRemaining(card: CardInstanceState): number {
    if (!mayRemoveCountersForMana(card)) return 0;
    let uses = 0;
    const entries = getEffectiveActivatedAbilities(card);
    for (let i = 0; i < entries.length; i++) {
        const { ability } = entries[i];
        const leg = finiteManaCounterLeg(ability);
        if (!leg) continue;
        const held = card.counters?.[leg.type] ?? 0;
        uses = Math.max(uses, Math.floor(held / leg.count));
    }
    return uses;
}

/** CR 118.3 (issue #3530) — does this tap plan entry spend a FINITE mana
 *  source's charge? The counter-cost twin of `manaTapSacrificesSource`,
 *  resolving the SAME unified option list the tap mutations read, so "this plan
 *  spends a use" means exactly what `applyTapPlanInSearch` will do with it.
 *
 *  Narrower than `manaTapCounterCost`, deliberately: that function reports
 *  EVERY counter a tap removes, the scaling Mana-Battery shape included, while
 *  this one asks the question the evaluation prices — was a finite source's
 *  fuel spent.
 *
 *  Guarded by `mayRemoveCountersForMana` at its call site, like its siblings. */
export function manaTapSpendsFiniteUse(
    card: CardInstanceState,
    controllerId: string | undefined,
    battlefields:
        | ReadonlyArray<{
              playerId: string;
              battlefield: readonly CardInstanceState[];
          }>
        | undefined,
    manaChoiceIndex: number | undefined
): boolean {
    const detailed = getManaTapOptionsDetailed(
        card,
        controllerId,
        battlefields,
        {
            requireTap: true,
        }
    );
    const opt = detailed[manaChoiceIndex ?? 0];
    if (!opt || opt.source.kind !== "activated") return false;
    const entries = getEffectiveActivatedAbilities(card);
    for (let i = 0; i < entries.length; i++) {
        const { ability } = entries[i];
        if (ability.id !== opt.source.abilityId) continue;
        return finiteManaCounterLeg(ability) !== null;
    }
    return false;
}

/** Does the mana ability this tap plan entry activates sacrifice its source?
 *  Resolves the SAME unified option list the tap mutations read
 *  (`getManaTapOptionsDetailed(..., { requireTap: true })`), so the search's
 *  model and `tapSourceIntoPayment` (`convex/game.ts`) agree about which
 *  ability a `manaChoiceIndex` names.
 *
 *  Guarded by `mayBeSacrificedForMana` at every call site — this function
 *  itself does the full scan and must not run on an ordinary board. */
export function manaTapSacrificesSource(
    card: CardInstanceState,
    controllerId: string | undefined,
    battlefields:
        | ReadonlyArray<{
              playerId: string;
              battlefield: readonly CardInstanceState[];
          }>
        | undefined,
    manaChoiceIndex: number | undefined
): boolean {
    return (
        manaTapSacrificingAbility(
            card,
            controllerId,
            battlefields,
            manaChoiceIndex
        ) !== null
    );
}

/** CR 605.1a — the mana-ability costs the MANUAL tap list offers: a `{T}` or
 *  self-sacrifice leg, or a FILTERED give-up cost (issue #3455):
 *  Ashnod's Altar and Skirk Prospector have neither a {T} leg nor a
 *  self-sacrifice leg, and skipping them is what kept them out of the option
 *  list the client menu, the payment-source click and the castability census
 *  all read. They are NOT admitted to the `requireTap` (automatic planner)
 *  list — giving up a creature is a decision, never an auto-payment, which is
 *  the same rule `NEVER_AUTO_PAYABLE_COST_LEGS` already applies. */
function manualListAdmitsManaAbilityCost(
    cost: ActivatedAbility["cost"]
): boolean {
    return !!cost.tap || !!cost.sacrifice || hasFilteredGiveUpCost(cost);
}

/** The mana ability this tap plan entry activates when it SACRIFICES its
 *  source, else null — {@link manaTapSacrificesSource} with the ability
 *  handed back, for a caller that must also read the rest of its cost and
 *  riders (the dominance probe's spent-cost reading, `gre/ai/dominance.ts`).
 *  Same option list, same index rule, same `mayBeSacrificedForMana` guard. */
export function manaTapSacrificingAbility(
    card: CardInstanceState,
    controllerId: string | undefined,
    battlefields:
        | ReadonlyArray<{
              playerId: string;
              battlefield: readonly CardInstanceState[];
          }>
        | undefined,
    manaChoiceIndex: number | undefined
): ActivatedAbility | null {
    const detailed = getManaTapOptionsDetailed(
        card,
        controllerId,
        battlefields,
        { requireTap: true }
    );
    // A plan with no index taps a single-option source (`manaTapNeedsChoice`),
    // so index 0 is the option it names.
    const opt = detailed[manaChoiceIndex ?? 0];
    if (!opt || opt.source.kind !== "activated") return null;
    const abilityId = opt.source.abilityId;
    const found = getEffectiveActivatedAbilities(card).find(({ ability }) => {
        if (ability.id !== abilityId) return false;
        if (ability.cost.sacrifice) return true;
        // CR 118.3 / 701.21 — a depletion land sacrifices itself only on the
        // activation that spends its LAST counter, so the answer depends on
        // the counters currently on the source minus the ones this activation
        // pays. The type the rider READS need not be the type the cost SPENDS
        // (the field is declared independently), so both are resolved here.
        const rider = ability.sacrificesSourceWhenNoCountersRemain;
        if (!rider) return false;
        const leg = ability.cost.removeCounter;
        const have = card.counters?.[rider] ?? 0;
        const spent = leg && leg.type === rider ? leg.count : 0;
        return have - spent <= 0;
    });
    return found?.ability ?? null;
}

export function getManaTapOptionsDetailed(
    card: CardInstanceState,
    controllerId?: string,
    battlefields?: ReadonlyArray<ManaBattlefield>,
    opts?: {
        requireTap?: boolean;
        boardScan?: ManaBoardScan;
    },
    /** CR 613 (PRD #2064 S6) — the Continuous Effects Registry, for the layer-7
     *  read behind a board-conditional `manaAmount`. See `manaLayerView`. */
    continuousEffects?: readonly ContinuousEffect[],
    /** CR 106.7 / 614 — the per-turn replacements (Deep Water, False Dawn,
     *  Chaos Moon). The battlefield-borne ones (Infernal Darkness) are read off
     *  `battlefields` regardless. See {@link replaceLandManaType}. */
    replacements?: ManaReplacementView
): ManaTapOption[] {
    // CR 602.5 / 605.1a — an `activation-restriction` static (Cursed Totem)
    // prohibits this permanent's mana abilities, intrinsic basic-land mana
    // (CR 305.6) included: no option exists, so the tap mutations, the auto-tap
    // planner, the castability census and the client menu all see none.
    if (
        battlefields &&
        opts?.boardScan?.activationRestricted !== false &&
        activationRestrictionViolation(
            { players: battlefields },
            card.id,
            true
        ) !== null
    ) {
        return [];
    }
    const nonSacrifice: ManaTapOption[] = [];
    const sacrifice: ManaTapOption[] = [];
    const requireTap = opts?.requireTap ?? false;
    /** Under `requireTap`: an ability the MANUAL list admits was refused by the
     *  automatic gate, so the two lists no longer share indices past the
     *  automatic list's primary options — see the sacrifice append below. */
    let requireTapRefusedManualOption = false;

    const cardId = (card.card as { id?: string }).id;
    const def = cardId ? tryGetDefinition(cardId) : undefined;
    const controllerBattlefield =
        controllerId && battlefields
            ? battlefields.find((b) => b.playerId === controllerId)?.battlefield
            : undefined;

    // CR 113.1 / 611.2a (issue #1880) — the POST-LAYER set: printed abilities
    // PLUS every one granted to this permanent (Urza's Saga chapter I's
    // "{T}: Add {C}"), so a granted mana ability is a real tap option for the
    // auto-tap planner and the tap mutations, not merely a client-side menu
    // entry. `def` is still consulted for its EXISTENCE (a slim client
    // instance with no definition exposes no activated options).
    if (def) {
        const entries2 = getEffectiveActivatedAbilities(card);
        for (let i = 0; i < entries2.length; i++) {
            const { ability } = entries2[i];
            if (ability.useStack) continue;
            // CR 605.1a — a {T} + tap-other cost is no tap option: the tap
            // mutations would tap the source and nothing else. It is paid by
            // `activateManaAbility` (see `isTapOtherTapManaAbilityCost`).
            if (isTapOtherTapManaAbilityCost(ability.cost)) continue;
            // A one-shot mana ability activated by tapping AND/OR sacrificing the
            // source (ADR 0039 — Lion's Eye Diamond sacrifices without tapping).
            // `requireTap` gates the AUTOMATIC planner (issue #2420): it now
            // admits `tap`, a `tapOtherFilter`-only cost (Urza, Lord High
            // Artificer — taps a DIFFERENT permanent, never this source) and a
            // pure `cost.mana` (Farrelite Priest "{1}: Add {W}") — see
            // `isAutoPayableManaAbilityCost` for the exact, fail-closed
            // allow-list. It still never auto-commits a sacrifice-only source
            // (discarding the hand to LED is a strategic choice, never an
            // auto-payment) or any other resource-spending leg (life, loyalty,
            // counters, discard, exile, …).
            if (requireTap) {
                // CR 602.5e — a plan pays a cost, and nobody has priority
                // then. No index moves: the manual list drops the ability too
                // for as long as that cost is being paid.
                if (ability.instantSpeedOnly) continue;
                if (!isAutoPayableManaAbilityCost(ability.cost)) {
                    if (manualListAdmitsManaAbilityCost(ability.cost))
                        requireTapRefusedManualOption = true;
                    continue;
                }
            } else if (!manualListAdmitsManaAbilityCost(ability.cost)) {
                continue;
            }
            // CR 602.5b (issue #947) — an ability whose own `canActivate`
            // precondition is false is not a usable mana-tap option at all
            // (an un-imprinted Chrome Mox has no active mana ability, not
            // merely one with an empty choice list). `source` carries effective
            // P/T like every row of the view (CR 613.4), so a gate reading its
            // own power is as trustworthy as one reading a neighbour's.
            // The same holds for a restriction carried as data
            // (`activationCondition`, CR 602.1b) or as timing
            // (`instantSpeedOnly`): `ownActivationGateOpen` reads them all.
            if (
                hasOwnActivationGate(ability) &&
                !ownActivationGateOpen(
                    ability,
                    battlefields
                        ? withEffectivePT(
                              card,
                              manaLayerView(battlefields, continuousEffects)
                          )
                        : (card as unknown as PermanentView),
                    minimalManaGateView(battlefields, continuousEffects)
                )
            ) {
                continue;
            }
            // CR 702.178a — "Max speed — {T}: Add …" is an ability the
            // permanent has only while its controller's speed is 4. Dropped
            // as a whole ability like the `canActivate` drop above; with no
            // boards to read a speed from, it is dropped too (fail-closed).
            if (
                !maxSpeedGateOpen(
                    ability,
                    { controllerId: card.controllerId ?? controllerId },
                    battlefields ?? []
                )
            ) {
                continue;
            }
            // CR 702.177a — an exhaust mana ability already activated is not a
            // mana source, read off the instance like the counter leg below.
            if (!exhaustGateOpen(ability, card)) continue;
            // CR 722.2a — a station striation's mana ability below its charge;
            // CR 702.169d — an unsolved Case's "Solved" one.
            if (!sectionAbilityGateOpen(ability, card)) continue;
            // CR 602.1 / 118.3 (issue #3455) — an unpayable FILTERED give-up
            // leg (sacrifice or return-to-hand, `permanentGiveUpCostLegs`) is
            // not a mana source: with no legal victim the activation is
            // illegal, and both the client picker and the payment-source click
            // resolve their `manaChoiceIndex` against THIS list, so leaving it
            // in is the "clickable but rejected" shape. Dropped as a whole
            // ABILITY (never one entry of a chooser's list), exactly like the
            // `canActivate` drop above — so an index space is never partially
            // renumbered, and Orcish Lumberjack's four RRR/RRG/RGG/GGG entries
            // come and go together.
            //
            // Only when the controller's board is in hand: a caller that
            // supplied none gets the pre-existing behaviour, and the server
            // re-validates (`assertPermanentGiveUpCostAffordable`). The
            // DISCARD leg has no twin here — no caller passes a hand — so it
            // stays a server-side rejection; `getManaCostMenuAbility`
            // (`src/lib/card-utils.ts`) covers it on the menu surface.
            // CR 118.3 / 602.1a — an unpayable FIXED counter-removal leg is
            // not a mana source either (a depletion land whose last counter is
            // gone, or one whose counters an opponent's effect removed). Same
            // whole-ABILITY drop as the two above, for the same reason: the
            // client menu, the payment-source click and the auto-tap planner
            // all resolve their `manaChoiceIndex` against THIS list, so leaving
            // an unaffordable ability in is the "clickable but rejected" shape.
            // Read off the source's own counters, so no board snapshot is
            // needed and every caller — including the slim client ones — gets
            // the same answer.
            const counterLeg = ability.cost.removeCounter;
            if (counterLeg && !canPayRemoveCounterCost(card, counterLeg)) {
                continue;
            }
            if (
                controllerBattlefield &&
                !canPayPermanentGiveUpCostLegs(
                    ability.cost,
                    (filter) =>
                        controllerBattlefield.filter((c) =>
                            matchesPermanentFilter(
                                c as unknown as MatchablePermanent,
                                filter,
                                {
                                    selfControllerId: controllerId,
                                    // CR 109.2 — honoured only by an
                                    // `excludeSource` filter: Skirk Prospector
                                    // IS a Goblin and may eat itself.
                                    selfInstanceId: card.id,
                                    // "Sacrifice enchanted creature":
                                    // `hostOfSource` fails closed without the
                                    // host.
                                    selfAttachedToId: card.attachedTo,
                                    supertypesOf: liveSupertypesOf,
                                }
                            )
                        ).length
                )
            ) {
                continue;
            }
            const target = ability.cost.sacrifice ? sacrifice : nonSacrifice;
            const sacrificeMark = ability.cost.sacrifice
                ? ({ sacrificesSource: true } as const)
                : {};
            // A choice ability (dual land, Talisman, Fellwar Stone, storage
            // land): each option is one entry, tagged with its ability-local
            // choice index so the counter-removal rider (Mana Battery / storage
            // land) reads the right count.
            const choices =
                (ability.getManaChoices || ability.manaColorSource) &&
                controllerId &&
                battlefields
                    ? getDynamicManaChoices(
                          card,
                          controllerId,
                          battlefields,
                          continuousEffects
                      )
                    : ((battlefields &&
                          scaledManaChoices(
                              card,
                              ability,
                              battlefields,
                              continuousEffects
                          )) ??
                      ability.manaChoices ??
                      null);
            if (choices) {
                // CR 605.1a (issue #1889) — the zero-output drop below is
                // deliberately NOT applied to a CHOICE list. A storage land's
                // choices ARE its "remove N counters" ladder, and the index IS
                // the counter count, so dropping the index-0 "remove 0" entry
                // would shift every later index by one: `tapSourceIntoPayment`
                // would remove N+1 counters for the player's pick of N, and the
                // unified list would stop agreeing with `getEffectiveManaChoices`
                // (which keeps the entry) — two index spaces for one tap.
                // A chooser's zero entry is a legal, deliberate pick, not a dead
                // payment source; the zero-output problem #1889 fixes is the
                // FIXED-output branch (a `manaAmount` hook resolving to 0).
                choices.forEach((choice, index) => {
                    target.push({
                        mana: choice,
                        source: {
                            kind: "activated",
                            abilityId: ability.id,
                            choiceIndex: index,
                        },
                        ...sacrificeMark,
                    });
                });
                continue;
            }
            if (ability.manaProduced) {
                // CR 106.1 — resolve a board-conditional amount (Urza trio) when
                // the board is available; else the static output is the snapshot.
                // CR 605.1a (issue #5195) — THIS ability's count, never the
                // source's first scaled ability's: Cabal Stronghold's "{T}: Add
                // {C}" stays {C} beside its Swamp-counting "{3}, {T}: Add {B}".
                const dynamic = controllerBattlefield
                    ? getAbilityDynamicManaProduced(
                          card,
                          ability,
                          controllerBattlefield,
                          continuousEffects,
                          battlefields
                      )
                    : null;
                const mana = dynamic ?? ability.manaProduced;
                // CR 605.1a (issue #1889) — a mana ability whose CURRENT output
                // is zero (Everflowing Chalice with no charge counters, an empty
                // Gaea's Cradle, the Urza trio one piece short) is not a source
                // that can pay for anything: offering it made the auto-tap
                // solver tap it, gain nothing, and leave the cost unpaid — then
                // abandon the cast. The ability itself stays legal to activate
                // (CR 605.1a does not forbid a pointless activation); it is only
                // removed from the payment / affordability option list, which is
                // what every consumer of this function is asking about.
                if (totalManaCount(mana) === 0) continue;
                target.push({
                    mana,
                    source: { kind: "activated", abilityId: ability.id },
                    ...sacrificeMark,
                });
            }
        }
    }

    // CR 305.6 — one intrinsic {T}: Add {C} option per DISTINCT basic land
    // subtype (text-change aware, like `getBasicLandMana`). Always a
    // non-destructive alternative. `?? []` tolerates a slim client
    // `CardInstance` whose `subtypes` may be absent; the server always has it.
    const subtypeList = intrinsicManaSubtypes(card);
    for (let i = 0; i < subtypeList.length; i++) {
        const subtype = subtypeList[i];
        nonSacrifice.push({
            mana: { [LAND_SUBTYPE_MANA[subtype]]: 1 } as ManaCost,
            source: { kind: "basic", subtype },
        });
    }

    // Prefer non-destructive options; fall back to sacrifice abilities only when
    // there is no other way to tap this source for mana (Lotus Petal).
    const primary = nonSacrifice.length > 0 ? nonSacrifice : sacrifice;
    // The board is read only for the substitution a clear scan rules out.
    const substitutionBoard =
        opts?.boardScan?.landManaSubstituted === false
            ? undefined
            : battlefields;
    // CR 614 / 616.1 — a land whose mana is a colour of its controller's
    // choice offers each option once per colour; see `expandToChosenColors`.
    const chosen =
        !!substitutionBoard && landManaColorIsChosen(substitutionBoard, card);
    const signatureOf = (option: ManaTapOption) =>
        manaTapOptionRiderSignature(card, option);
    const group = (options: readonly ManaTapOption[]) =>
        chosen
            ? dedupByProducedMana(expandToChosenColors(options), signatureOf)
            : dedupByProducedMana(options, signatureOf);
    const out = group(dedupByProducedMana(primary, signatureOf));
    // CR 605.3a / 601.2g — a PLAYER may activate any mana ability while paying,
    // so the destructive alternatives (a sacrifice land's "{T}, Sacrifice this
    // land: Add {G}{G}" beside its "{T}: Add {G}") are offered APPENDED behind
    // the primary options: every primary option sits at the same index in both
    // lists, and so does every alternative, so an index the automatic planner
    // builds names the same ability to the tap mutations. The automatic list
    // (`requireTap`) carries them too — the castability census and the Bot's
    // planner must see a cast only the alternative pays (issue #11968) — and
    // its consumers decide when one may be spent (`planManaPayment` only once
    // no plan without it pays; the human Auto-Tap never, `buildAutoTapSources`).
    // When the automatic gate refused an ability the manual list keeps, the
    // two lists part ways past the primary options, so the automatic list
    // stops there rather than emit an index that names a different ability.
    if (
        primary !== sacrifice &&
        !(requireTap && requireTapRefusedManualOption)
    ) {
        out.push(...group(dedupByProducedMana(sacrifice, signatureOf)));
    }
    const substituted = substituteTapOptionMana(
        out,
        card,
        controllerId,
        substitutionBoard,
        replacements
    );
    if (!chosen || requireTap || !controllerId) return substituted;
    // CR 616.1 — the other orderings: a fixed replacement applied AFTER the
    // chosen colour rewrites it, so a result no colour pick reaches (Chaos
    // Moon's Mountain → {C}) is an option too. APPENDED behind every other
    // option, destructive ones included, so no index moves for a reader that
    // cannot see the per-turn replacements (the client picker), and absent
    // from the automatic planner's list (`requireTap`), whose indices must
    // match the manual list's primary options.
    const reached = new Set(substituted.map((o) => manaCostKey(o.mana)));
    const extras: ManaTapOption[] = [];
    for (let i = 0; i < out.length; i++) {
        const option = out[i];
        const mana = replaceLandManaType(
            replacements,
            substitutionBoard ?? [],
            controllerId,
            card,
            option.mana,
            true
        );
        const key = manaCostKey(mana);
        if (totalManaCount(mana) === 0 || reached.has(key)) continue;
        reached.add(key);
        extras.push({ ...option, mana });
    }
    return substituted.concat(extras);
}

/** CR 614 — "it produces mana of a color of your choice instead of any other
 *  type": each option becomes five, one per colour, carrying the SAME total
 *  quantity and the same provenance (an activated ability's riders still fire
 *  for its pick). The pick is the tap index, so the server mutations, the
 *  planner and the client picker resolve one list with no picker of their own.
 *  A zero-output option (a storage land's "remove 0") is kept as it is: its
 *  index is load-bearing and it produces no mana to substitute. */
function expandToChosenColors(
    options: readonly ManaTapOption[]
): ManaTapOption[] {
    const out: ManaTapOption[] = [];
    for (let i = 0; i < options.length; i++) {
        const option = options[i];
        const total = totalManaCount(option.mana);
        if (total === 0) {
            out.push(option);
            continue;
        }
        const colorList = COLORED_MANA_COLORS;
        for (let j = 0; j < colorList.length; j++) {
            const color = colorList[j];
            out.push({ ...option, mana: { [color]: total } as ManaCost });
        }
    }
    return out;
}

/** CR 106.7 / 614 — rewrite each option's `mana` to what tapping it would
 *  actually add under the active type replacements. Runs AFTER the dedup so the
 *  index space (`manaChoiceIndex`) is identical for a caller that cannot see a
 *  replacement and one that can; two options may then read equal, which the
 *  pool-time funnel (idempotent on type) tolerates. Additive riders are left to
 *  `applyLandManaReplacement`. */
function substituteTapOptionMana(
    options: ManaTapOption[],
    card: CardInstanceState,
    controllerId: string | undefined,
    battlefields:
        | ReadonlyArray<{
              playerId: string;
              battlefield: readonly CardInstanceState[];
          }>
        | undefined,
    replacements: ManaReplacementView | undefined
): ManaTapOption[] {
    if (!controllerId || options.length === 0) return options;
    if (!isLand(card) && !replacements?.manaProductionColorThisTurn)
        return options;
    const board = battlefields ?? [];
    return options.map((o) => {
        const mana = replaceLandManaType(
            replacements,
            board,
            controllerId,
            card,
            o.mana
        );
        return mana === o.mana ? o : { ...o, mana };
    });
}

/** Whether two produced costs are the same mana — `manaCostKey` equality
 *  without building either key. */
function sameProducedMana(a: ManaCost, b: ManaCost): boolean {
    const cList = MANA_COLORS;
    for (let i = 0; i < cList.length; i++) {
        const c = cList[i];
        if ((a[c] ?? 0) !== (b[c] ?? 0)) return false;
    }
    return true;
}

/** Above this many options the dedup keys a `Set`; below it, a pairwise scan
 *  over the kept options allocates nothing (JavaScriptCore builds a `Set` in
 *  C++, a visible cost on the census path, issue #10152). */
const DEDUP_SCAN_LIMIT = 8;

/** CR 605.1a / 305.6 / 605.3a (issue #12571) — what activating this option
 *  costs or does BEYOND tapping for its mana: the ability's non-{T} cost legs
 *  (life, mana, counters, exert, discard, …) and every tap rider the tap path
 *  fires for it (self-damage, depletion counter, stackless effects, spend
 *  restriction). `""` = a free, rider-less option: an intrinsic basic-land
 *  option, or a printed "{T}: Add {G}". Two options are interchangeable only
 *  when mana AND signature match; the signature is also what the picker labels
 *  (`getManaChoiceCostLabels`, src/lib/card-utils.ts). A coloured-tap self-damage rider reads
 *  the option's OWN mana: a painland's {C} is painless, its {G} is not. */
export function manaTapOptionRiderSignature(
    card: CardInstanceState,
    option: ManaTapOption
): string {
    if (option.source.kind !== "activated") return "";
    const { abilityId, choiceIndex } = option.source;
    const ability = getEffectiveActivatedAbilities(card).find(
        ({ ability: a }) => a.id === abilityId
    )?.ability;
    if (!ability) return "";
    const { tap: _tap, ...legs } = ability.cost;
    const parts: unknown[] = [];
    if (Object.keys(legs).length > 0) parts.push(legs);
    const coloured = COLORED_MANA_COLORS.some((c) => (option.mana[c] ?? 0) > 0);
    if (coloured && ability.dealsDamageToControllerOnColoredTap) {
        parts.push([
            "colouredTapDamage",
            ability.dealsDamageToControllerOnColoredTap,
        ]);
    }
    if (ability.dealsDamageToControllerOnTap) {
        parts.push(["tapDamage", ability.dealsDamageToControllerOnTap]);
    }
    if (ability.putDepletionCounterOnTap) parts.push("depletion");
    if (ability.manaAbilityEffects?.length) {
        parts.push(["effects", ability.manaAbilityEffects]);
    }
    if (ability.manaRestriction)
        parts.push(["restriction", ability.manaRestriction]);
    if (ability.manaChoiceRemovesCounters && (choiceIndex ?? 0) > 0) {
        parts.push(["counters", choiceIndex]);
    }
    return parts.length === 0 ? "" : JSON.stringify(parts);
}

/** Dedup by produced `ManaCost` AND rider signature, keeping the first
 *  occurrence's provenance (CR 605.3a, issue #12571). A free option is placed
 *  BEFORE the first costed one with equal output, so "the cheaper one first"
 *  holds and every other index keeps its place. */
function dedupByProducedMana(
    options: readonly ManaTapOption[],
    signatureOf: (option: ManaTapOption) => string
): ManaTapOption[] {
    const out: ManaTapOption[] = [];
    const sigs: string[] = [];
    const seen = options.length > DEDUP_SCAN_LIMIT ? new Set<string>() : null;
    for (let i = 0; i < options.length; i++) {
        const opt = options[i];
        const sig = signatureOf(opt);
        if (seen) {
            const key = `${manaCostKey(opt.mana)}#${sig}`;
            if (seen.has(key)) continue;
            seen.add(key);
        } else if (
            out.some(
                (kept, k) =>
                    sigs[k] === sig && sameProducedMana(kept.mana, opt.mana)
            )
        ) {
            continue;
        }
        let at = out.length;
        if (sig === "") {
            const costed = out.findIndex(
                (kept, k) =>
                    sigs[k] !== "" && sameProducedMana(kept.mana, opt.mana)
            );
            if (costed !== -1) at = costed;
        }
        out.splice(at, 0, opt);
        sigs.splice(at, 0, sig);
    }
    return out;
}

/** CR 605.3a (issue #3630) — the PRIMARY options of a manual mana-tap list: the
 *  non-destructive ones, or every option when the source has nothing but
 *  sacrifice abilities (Lotus Petal). They decide whether a tap needs a choice
 *  at all, and they are what an index-free tap resolves against — the
 *  destructive alternatives appended behind them are reached only by naming
 *  their index ({@link isAppendedSacrificeManaTapOption}). */
export function primaryManaTapOptions(
    options: readonly ManaTapOption[]
): readonly ManaTapOption[] {
    const nonDestructive = options.filter((o) => !o.sacrificesSource);
    return nonDestructive.length > 0 ? nonDestructive : options;
}

/** CR 605.3a (issue #3630) — does `manaChoiceIndex` name a destructive
 *  alternative appended behind a source's non-destructive options? Only such an
 *  index turns a source that otherwise taps with no choice into a choice. */
export function isAppendedSacrificeManaTapOption(
    options: readonly ManaTapOption[],
    manaChoiceIndex: number
): boolean {
    return (
        options[manaChoiceIndex]?.sacrificesSource === true &&
        options.some((o) => !o.sacrificesSource)
    );
}

/** The mana-cost list a player picks from when tapping a source for mana —
 *  `getManaTapOptionsDetailed` without provenance. The index into this list is
 *  the `manaChoiceIndex` the tap mutations expect. */
export function getManaTapOptions(
    card: CardInstanceState,
    controllerId?: string,
    battlefields?: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>
): ManaCost[] {
    return getManaTapOptionsDetailed(card, controllerId, battlefields).map(
        (o) => o.mana
    );
}

/** Total mana count across all colours in a `ManaCost` (ignoring `X`). */
export function totalManaCount(produced: ManaCost): number {
    let total = 0;
    const cList = MANA_COLORS;
    for (let i = 0; i < cList.length; i++) {
        const c = cList[i];
        total += produced[c] ?? 0;
    }
    return total;
}

/** What one read-only walk over every battlefield proves for every source on
 *  them, so that a reader asking about each source in turn (a mana census) does
 *  not walk the board once per source. Valid only while those battlefields are
 *  not mutated. A `false` is a proof the board has none; a `true` only sends
 *  the reader to the per-source check. */
export type ManaBoardScan = {
    /** CR 602.5 — some permanent declares an `activation-restriction` static. */
    activationRestricted: boolean;
    /** CR 614 — some permanent declares a `landManaSubstitution`. */
    landManaSubstituted: boolean;
};

export function scanManaBoard(
    battlefields: ReadonlyArray<{
        playerId: string;
        battlefield: readonly CardInstanceState[];
    }>
): ManaBoardScan {
    return {
        activationRestricted: boardDeclaresActivationRestriction({
            players: battlefields,
        }),
        landManaSubstituted: battlefields.some((player) =>
            player.battlefield.some(
                (source) =>
                    liveStaticDefinition(source)?.landManaSubstitution !==
                    undefined
            )
        ),
    };
}

/** Scans every battlefield for an active continuous land-mana substitution
 *  (CR 614 — Infernal Darkness / Naked Singularity) and returns the override
 *  colour for `card`, or null when no source applies. A `byBasicSubtype`
 *  source maps the FIRST of `card`'s basic land subtypes it covers; a `color`
 *  source overrides any land unconditionally. The substitution is global —
 *  every player's lands are affected — so all battlefields are scanned. First
 *  applicable source wins (the in-scope cards never overlap on a legal board,
 *  so battlefield order is sufficient — CR 614.1 fine-grained replacement
 *  layering is not needed here). */
function getContinuousLandManaOverride(
    battlefields: ReadonlyArray<{ battlefield: readonly CardInstanceState[] }>,
    card: CardInstanceState
): Color | null {
    if (!isLand(card)) return null;
    for (let i = 0; i < battlefields.length; i++) {
        const player = battlefields[i];
        const sourceList = player.battlefield;
        for (let j = 0; j < sourceList.length; j++) {
            const source = sourceList[j];
            const sub = liveStaticDefinition(source)?.landManaSubstitution;
            if (!sub) continue;
            if ("color" in sub) return sub.color;
            // A chosen-colour shape fixes no colour: it is read by
            // `landManaColorIsChosen`, never here.
            if ("chosenColor" in sub || "collapseMultiMana" in sub) continue;
            const subtypeList = card.subtypes;
            for (let k = 0; k < subtypeList.length; k++) {
                const subtype = subtypeList[k];
                const mapped = sub.byBasicSubtype[subtype];
                if (mapped) return mapped;
            }
        }
    }
    return null;
}

/** The colour a live `collapseMultiMana` {@link LandManaSubstitution} reduces a
 *  multi-mana land tap to, or null when no permanent declares one. Global, like
 *  the fixed substitutions; the first source wins. */
function collapseMultiManaColor(
    battlefields: ReadonlyArray<{ battlefield: readonly CardInstanceState[] }>
): Color | null {
    for (let i = 0; i < battlefields.length; i++) {
        const player = battlefields[i];
        const sourceList = player.battlefield;
        for (let j = 0; j < sourceList.length; j++) {
            const source = sourceList[j];
            const sub = liveStaticDefinition(source)?.landManaSubstitution;
            if (sub && "collapseMultiMana" in sub) return sub.collapseMultiMana;
        }
    }
    return null;
}

/** CR 614 / 616.1 — is `card` a land whose mana is a colour of its
 *  controller's choice (a `chosenColor` {@link LandManaSubstitution} in scope:
 *  Pulse of Llanowar)? `"basic-lands-you-control"` reaches a land with the live
 *  `Basic` supertype (CR 205.4c) whose controller also controls the source.
 *
 *  Such a land's tap options are one per colour (`getManaTapOptionsDetailed`),
 *  and the colour its controller picks is FINAL: CR 616.1 lets the affected
 *  object's controller order the replacements, and applying this one last
 *  turns the fixed-colour results of the other land substitutions into the
 *  picked colour, so {@link replaceLandManaType} leaves a picked colour alone.
 *  Two sources make no difference: the colours on offer are the same. */
export function landManaColorIsChosen(
    battlefields: ReadonlyArray<{ battlefield: readonly CardInstanceState[] }>,
    card: CardInstanceState
): boolean {
    if (!isLand(card)) return false;
    if (!liveSupertypesOf(card).includes("Basic")) return false;
    for (let i = 0; i < battlefields.length; i++) {
        const player = battlefields[i];
        const sourceList = player.battlefield;
        for (let j = 0; j < sourceList.length; j++) {
            const source = sourceList[j];
            if (source.controllerId !== card.controllerId) continue;
            const sub = liveStaticDefinition(source)?.landManaSubstitution;
            if (sub && "chosenColor" in sub) return true;
        }
    }
    return false;
}

/** The per-turn slice of `GameState` the land-mana replacements read, so a
 *  pre-tap reader without a whole state (the planner, the Bot) can pass it. */
export type ManaReplacementView = Pick<
    GameState,
    "landManaRidersThisTurn" | "manaProductionColorThisTurn"
>;

/** CR 614.1a / 106.3 (issue #3811) — the until-end-of-turn replacement on
 *  the mana `controllerId`'s spells and abilities PRODUCE (False Dawn: "spells
 *  and abilities you control that would add colored mana instead add that much
 *  white mana"). Every coloured unit becomes that much of the replacement
 *  colour; colourless is not coloured (CR 105.1) and passes through; the
 *  non-mana keys a `ManaCost` may carry are dropped, as every pool writer
 *  already ignores them. Returns `produced` itself when no replacement is live.
 *
 *  The ONE helper production sites call: the tap funnel
 *  `applyLandManaReplacement` below, the `SpellContext` mana writers, and the
 *  deposits that bypass the funnel (auto-tap `manaFromPlan` totals, sacrifice
 *  and choice mana abilities, player-sourced mana abilities, the Bot
 *  sandboxes). A NEW production site must call it too. Idempotent. Keyed on
 *  the CONTROLLER of the producing spell or ability, never on the receiving
 *  pool. */
export function replaceProducedManaColor(
    state: Pick<GameState, "manaProductionColorThisTurn">,
    controllerId: string,
    produced: ManaCost
): ManaCost {
    const color = state.manaProductionColorThisTurn?.[controllerId];
    if (color === undefined) return produced;
    let colored = 0;
    const result: ManaCost = {};
    const cList = MANA_COLORS;
    for (let i = 0; i < cList.length; i++) {
        const c = cList[i];
        const n = produced[c] ?? 0;
        if (n <= 0) continue;
        if (c === "C") result.C = n;
        else colored += n;
    }
    if (colored > 0) result[color] = (result[color] ?? 0) + colored;
    return result;
}

/** The TYPE half of the land-mana replacements (CR 614, CR 106.7): everything
 *  that changes WHICH mana a source adds, never how much. Three families
 *  compose, in order:
 *
 *  1. Continuous battlefield substitution (Infernal Darkness — all lands →
 *     {B}; Naked Singularity — per-basic-subtype permutation). Rewrites a
 *     LAND's whole output to the same TOTAL quantity of the override colour.
 *  2. Per-turn "override" riders (`landManaRidersThisTurn`): Deep Water —
 *     the tapping player's lands → {U}; Chaos Moon — every Mountain → {C}.
 *     Same all-or-nothing type rewrite; the riders over any land apply before
 *     the subtype-keyed ones — a fixed order where CR 616.1 lets the land's
 *     controller choose (deviation: the choice is not offered, so Deep Water
 *     + Chaos Moon on a Mountain always ends {C}).
 *  3. The production-colour replacement (False Dawn), keyed on the tapping
 *     player.
 *
 *  Idempotent and keyed on the SOURCE card, never on the mana it is handed, so
 *  the pre-tap readers (tap options, planner, "could produce") apply it to the
 *  mana a tap WOULD add and the pool-time funnel
 *  {@link applyLandManaReplacement} re-applies it without a double rewrite.
 *  Non-land sources keep their output except under (3). Pure.
 *
 *  A land whose colour is its controller's pick ({@link landManaColorIsChosen})
 *  skips (1)–(2): the mana it is handed IS the picked option, which CR 616.1
 *  makes final. `fixedOnly` reads what (1)–(3) alone would make of it — the
 *  orderings in which the chosen colour is not applied last. (3) is still
 *  applied after the pick, in the funnel's fixed order (CR 616.1 is not
 *  modelled between a production replacement and a land substitution). */
export function replaceLandManaType(
    view: ManaReplacementView | undefined,
    battlefields: ReadonlyArray<{ battlefield: readonly CardInstanceState[] }>,
    controllerId: string,
    card: CardInstanceState,
    produced: ManaCost,
    fixedOnly = false
): ManaCost {
    const typeFixed = fixedOnly || !landManaColorIsChosen(battlefields, card);
    let result = produced;
    const onLand = isLand(card) && typeFixed;
    const override = typeFixed
        ? getContinuousLandManaOverride(battlefields, card)
        : null;
    if (override) {
        const total = totalManaCount(result);
        if (total > 0) result = { [override]: total };
    }
    if (onLand) {
        const riderList = view?.landManaRidersThisTurn ?? [];
        // Pass 0: riders over any land; pass 1: subtype-keyed riders.
        for (let pass = 0; pass < 2; pass++) {
            for (let i = 0; i < riderList.length; i++) {
                const rider = riderList[i];
                if (rider.mode !== "override") continue;
                if ((rider.subtype === undefined) !== (pass === 0)) continue;
                if (!landManaRiderApplies(rider, controllerId, card)) continue;
                const total = totalManaCount(result);
                if (total > 0) result = { [rider.color]: total };
            }
        }
    }
    // CR 614.1 — "tapped for two or more mana, it produces {C} instead of any
    // other type and amount" (Damping Sphere): runs after the type rewrites
    // above, so a land they made two-or-more mana still collapses.
    if (isLand(card) && totalManaCount(result) >= 2) {
        const collapse = collapseMultiManaColor(battlefields);
        if (collapse) result = { [collapse]: 1 };
    }
    // CR 614.1a / 106.3 — runs on the source's own (possibly overridden)
    // output, BEFORE the additive riders of {@link applyLandManaReplacement}.
    return view ? replaceProducedManaColor(view, controllerId, result) : result;
}

/** Whether a `landManaRidersThisTurn` entry covers `card` tapped for mana by
 *  `tapperId` (CR 614): its `playerId`, when set, must be the tapping player
 *  ("a land you control" — Deep Water), and its `subtype`, when set, must be
 *  one of the land's subtypes (High Tide's Island, Chaos Moon's Mountain). */
function landManaRiderApplies(
    rider: NonNullable<GameState["landManaRidersThisTurn"]>[number],
    tapperId: string,
    card: CardInstanceState
): boolean {
    if (rider.playerId !== undefined && rider.playerId !== tapperId)
        return false;
    return rider.subtype === undefined || card.subtypes.includes(rider.subtype);
}

/** Applies the active land-mana replacements (CR 614) to the mana a source is
 *  about to add to a pool: the type half ({@link replaceLandManaType}, already
 *  applied by the pre-tap readers and idempotent), then the ADDITIVE riders
 *  (FEM High Tide — Island +{U}; Chaos Moon — Mountain +{R}), which change the
 *  quantity and so are applied here only, never to a pre-tap option list: the
 *  planner under-counts them rather than double-count (CR 106.7 concerns the
 *  type of mana a permanent could produce, which they leave unchanged).
 *
 *  Pure — the single funnel every tap path routes its produced mana through so
 *  the rewrite can't desync across sites. */
export function applyLandManaReplacement(
    state: GameState,
    controllerId: string,
    card: CardInstanceState,
    produced: ManaCost
): ManaCost {
    let result = replaceLandManaType(
        state,
        state.players,
        controllerId,
        card,
        produced
    );
    // The additive riders are mana a DIFFERENT effect adds (CR 106.3: its
    // source is the rider's spell, controlled by whoever cast it), so each unit
    // is replaced under ITS controller, never the tapper's. The order among
    // replacements is fixed rather than chosen by the affected player
    // (CR 616.1): no legal board makes the colour depend on it except via two
    // opposing production replacements, which no printed card pairs.
    const addUnit = (color: Color, producerId: string) => {
        const unit = replaceProducedManaColor(state, producerId, {
            [color]: 1,
        });
        const cList = MANA_COLORS;
        for (let i = 0; i < cList.length; i++) {
            const c = cList[i];
            const n = unit[c] ?? 0;
            if (n > 0) result = { ...result, [c]: (result[c] ?? 0) + n };
        }
    };
    if (isLand(card)) {
        const riderList = state.landManaRidersThisTurn ?? [];
        for (let i = 0; i < riderList.length; i++) {
            const rider = riderList[i];
            if (rider.mode !== "additional") continue;
            if (!landManaRiderApplies(rider, controllerId, card)) continue;
            addUnit(rider.color, rider.controllerId ?? controllerId);
        }
    }
    return result;
}

/** Spend restriction (CR 106.6) carried by a card's fixed tap mana ability, or
 *  null when the produced mana is unrestricted. Mishra's Workshop returns
 *  `"artifact-spell"`; basic lands and ordinary mana rocks return null. Reads
 *  the POST-LAYER set (issue #1880) so a GRANTED restricted mana ability is
 *  not silently spent as unrestricted mana. */
export function getActivatedManaRestriction(
    card: CardInstanceState
): ManaRestriction | null {
    const ability = getEffectiveActivatedAbilities(card).find(
        ({ ability: a }) => a.cost.tap && !a.useStack && a.manaProduced
    )?.ability;
    return ability?.manaRestriction ?? null;
}

/** Spend restriction (CR 106.6) carried by the SPECIFIC ability that offers a
 *  `getManaTapOptionsDetailed` option (`ManaTapOption.source`), or null when
 *  that particular option is unrestricted. Unlike `getActivatedManaRestriction`
 *  above (which inspects only the FIRST tap mana ability on the card — correct
 *  for a single-ability source like Mishra's Workshop, but blind to a SECOND,
 *  distinct ability), this resolves the EXACT ability behind `source` so a
 *  card mixing a free ability with a restricted one reports restriction
 *  per-OPTION, not per-card (Delighted Halfling, issue #1559 review: "{T}: Add
 *  {C}." is unrestricted, the separate "{T}: Add one mana of any color. Spend
 *  this mana only to cast a legendary spell..." is). A `"basic"` intrinsic
 *  basic-land-subtype pick (CR 305.6) carries no restriction. Used by the
 *  auto-tap solver (`autoTap.ts`) to exclude only the actually-restricted
 *  options from its candidate set, instead of the whole source. */
export function getManaTapOptionRestriction(
    card: CardInstanceState,
    source: ManaTapOptionSource
): ManaRestriction | null {
    if (source.kind !== "activated") return null;
    return abilityBehindOption(card, source.abilityId)?.manaRestriction ?? null;
}

/** The ability a mana-tap option names, printed on the card or GRANTED to it
 *  (CR 113.1a) — the option list is built from the post-layer set, so a lookup
 *  in the printed definition alone reads a granted ability's restriction and
 *  costs as absent. The printed list is asked first: it is the common case, and
 *  this runs per option on the search's hot path. */
function abilityBehindOption(
    card: CardInstanceState,
    abilityId: string
): ActivatedAbility | undefined {
    const cardId = (card.card as { id?: string }).id;
    const printed = cardId
        ? tryGetDefinition(cardId)?.activatedAbilities?.find(
              (a) => a.id === abilityId
          )
        : undefined;
    return (
        printed ??
        getEffectiveActivatedAbilities(card).find(
            ({ ability }) => ability.id === abilityId
        )?.ability
    );
}

/** CR 601.2g / 106.6 — what an AUTOMATIC mana plan is being built FOR, so an
 *  option carrying its own cost legs can be judged against the payment it is
 *  meant to fund instead of being excluded unconditionally.
 *
 *  Empty / omitted is the conservative default every existing caller keeps: no
 *  costed option is ever admitted, exactly as before this type existed. Only
 *  the human payment path (`autoTapForPayment`, `convex/game.ts`) fills it in,
 *  from the SAME `cardDef.types` the payment seam itself reads
 *  (`payManaCostForSpell`) — so planner and payment agree about what the mana
 *  is being spent on. The Bot's own planner is issue #3359 and passes nothing
 *  yet, which is precisely why the default must stay exclusion. */
export type ManaTapPlanContext = {
    /** CR 106.6 / 702.103b — the cost being planned for belongs to a CREATURE
     *  spell, so a creature-only mana rider (Arena of Glory's haste) is worth
     *  reaching for. A BESTOWED cast is an Aura spell, not a creature spell, so
     *  it is false there — the same gate `manaRiderStackStamps` applies when it
     *  decides whether to stamp `dynamicHasteFromMana`, and the two must agree
     *  or the plan pays an exert for a rider the stack item then discards. */
    payingForCreatureSpell?: boolean;
    /** CR 702.10b — the spell already HAS haste from its own text, so the rider
     *  would buy nothing and the exert leg is a resource spent for free. */
    spellAlreadyHasHaste?: boolean;
    /** CR 609.4b — the substitutions an ABILITY payment will see when it pays a
     *  planned option's own mana leg (`applyManaAbilityManaCost` →
     *  `getAbilityManaSubstitutions`). It is NOT the set the surrounding cast is
     *  planned with: a CAST-scoped permission (Robber of the Rich's exiled
     *  card, a North Star one-shot grant) reaches the spell's total cost and not
     *  a mana ability's activation cost, so validating the leg with the cast set
     *  would admit a plan `applyManaAbilityManaCost` then refuses — the exact
     *  planner/payment disagreement issue #3384 exists to remove. Omitted means
     *  none: the leg must be payable with no substitution at all, which
     *  under-admits and never over-admits. */
    abilityManaSubstitutions?: ManaSubstitution[];
    /** CR 106.6 (issue #9861) — the spell or ability this payment is for. With
     *  it, an option carrying a spend restriction (Eldrazi Temple's {C}{C},
     *  Mishra's Workshop) is a candidate exactly when `restrictedManaMayPay`
     *  allows that object — the judgement the castability census makes.
     *  Omitted (companion, enlist tax, special actions, cost probes): every
     *  restricted option stays excluded, the conservative default. */
    payingFor?: ManaPaymentSubject;
};

/** CR 106.6 — does this option's mana carry a rider the current plan is
 *  actually reaching FOR? Only then may the planner spend the option's own
 *  cost legs on the player's behalf: the exert / mana leg buys something the
 *  payment would otherwise not get, rather than being a resource silently
 *  taken. Today that is `manaHasteRider` under `payingForCreatureSpell`; a
 *  rider whose condition the context cannot express answers false and the
 *  option stays manual.
 *
 *  The mana leg must also be a shape the solver can fund — every entry a plain
 *  number. A variable `X` cost has no value at plan time, so it is refused
 *  here rather than planned at a price the payment primitive would reject. */
function manaTapOptionRiderIsSought(
    ability: ActivatedAbility,
    context: ManaTapPlanContext | undefined
): boolean {
    if (!context?.payingForCreatureSpell) return false;
    if (context.spellAlreadyHasHaste) return false;
    if (!ability.manaHasteRider) return false;
    const mana = ability.cost.mana;
    if (mana) {
        const valueList = Object.values(mana);
        for (let i = 0; i < valueList.length; i++) {
            const value = valueList[i];
            if (typeof value !== "number") return false;
        }
    }
    return true;
}

/** True when the SPECIFIC option a `manaChoiceIndex` resolves to carries an
 *  activation-cost leg the AUTOMATIC planner must never pay on the player's
 *  behalf, beyond what `getManaTapOptionRestriction` / `getManaChoiceCounterCost`
 *  already cover. Three legs qualify today, for three different reasons:
 *
 *   - **`cost.exertThis` (CR 701.43a)** — Arena of Glory's "{R}, {T}, Exert
 *     this land: Add {R}{R}". Exerting spends a real, permanent resource (the
 *     source's next untap step), which is exactly the "stored resource the
 *     player must not have spent on their behalf" category the counter-burning
 *     exclusion above was written for. `isAutoPayableManaAbilityCost` cannot
 *     catch it: `cost.tap` short-circuits that predicate to `true` before the
 *     never-list is consulted (deliberate, pre-existing — Basal Thrull's
 *     {T}+sacrifice is admitted the same way), and Arena's exert ability taps.
 *   - **a `cost.mana` leg the planner cannot fund** — the solver reasons about
 *     mana a source PRODUCES, never about mana it CONSUMES, so an option whose
 *     ability charges mana of its own is planned at a price the payment
 *     primitive then refuses (`applyManaAbilityManaCost` throws "Not enough
 *     mana to activate this ability" and the whole mutation rolls back). Only
 *     the PURE-GENERIC shape is fundable, and only through
 *     `planManaPayment`'s own recursion, which this solver does not run — so
 *     any `cost.mana` at all disqualifies the option here.
 *   - **a FILTERED give-up leg (CR 118.3 / 118.5, issue #3455)** — Ashnod's
 *     Altar's "Sacrifice a creature", Bog Witch's "Discard a card". Same
 *     category as `cost.sacrifice`, which `buildAutoTapSources` has always
 *     skipped outright: giving up a creature or a card in hand is a decision,
 *     never an auto-payment. It reaches here rather than that per-SOURCE skip
 *     because it must be per-OPTION — Phyrexian Tower's plain "{T}: Add {C}"
 *     stays auto-tappable while its "{T}, Sacrifice a creature: Add {B}{B}"
 *     does not — and because the option now PARKS on a pick
 *     (`beginNonStackFilterCostActivation`, `convex/game.ts`) that no solver
 *     can answer: planning it would stall the payment, not merely overpay.
 *
 *  Per-OPTION, not per-source, and indices are never renumbered: a card mixing
 *  a free ability with a costed one (Arena of Glory's plain "{T}: Add {R}")
 *  stays auto-tappable on the free option.
 *
 *  CR 106.6 (issue #3384) — CONTEXT-AWARE, not unconditional: "a resource the
 *  player must not have spent on their behalf" is a statement about the plan,
 *  not about the option. When the plan is paying for a creature spell and the
 *  option's mana carries the creature-only haste rider, the exert IS what the
 *  plan is reaching for and the mana leg is fundable by an earlier tap in the
 *  same plan, so the option is admitted (`manaTapOptionRiderIsSought` above).
 *  With no context — every caller but the human payment path — the answer is
 *  byte-identical to the unconditional one. */
export function manaTapOptionSpendsUnplannedResource(
    card: CardInstanceState,
    source: ManaTapOptionSource,
    context?: ManaTapPlanContext
): boolean {
    if (source.kind !== "activated") return false;
    // POST-LAYER set (CR 113.1 / 611.2a, issue #3455 review finding 10) — the
    // option was enumerated from `getEffectiveActivatedAbilities`, so resolving
    // it against the PRINTED list alone made every GRANTED ability answer
    // `undefined` here and fall through as auto-payable. Harmless for the exert
    // / mana legs (the plan merely overpays); not harmless for a filtered
    // give-up leg, which PARKS — the solver's next step then throws and takes
    // the whole payment with it.
    const ability = getEffectiveActivatedAbilities(card).find(
        ({ ability: a }) => a.id === source.abilityId
    )?.ability;
    if (!ability) return false;
    // CR 118.3 / 118.5 (issue #3455) — unconditional, and checked before the
    // context-aware branch below: a give-up leg is never what a plan is
    // "reaching for", so no context can admit it.
    if (hasFilteredGiveUpCost(ability.cost)) return true;
    if (!ability.cost.exertThis && ability.cost.mana === undefined) {
        return false;
    }
    // CR 605.1a / 601.2g (issue #5444) — a FILTER land's "{1}, {T}: Add {W}{U}"
    // spends nothing but mana: its pure-generic leg is funded by an earlier tap
    // of the SAME plan (`applyOption` refuses the option until the pool covers
    // it, which orders the funder first), so it is no resource taken on the
    // player's behalf. Without `{T}` the leg can repeat and nets zero or less
    // (Farrelite Priest, Nomadic Elf), so those stay excluded.
    if (
        ability.cost.tap &&
        !ability.cost.exertThis &&
        ability.cost.mana &&
        pureGenericManaSubCost(ability.cost.mana) !== null
    ) {
        return false;
    }
    return !manaTapOptionRiderIsSought(ability, context);
}

/** CR 106.6 — the option's own MANA leg (`ActivatedAbility.cost.mana`), or null
 *  when it has none. The auto-tap solver reads it to plan a funding tap BEFORE
 *  the costed option in the same plan, so `applyManaAbilityManaCost` finds the
 *  pool it needs when the plan executes. Per-OPTION for the same reason
 *  {@link manaTapOptionSpendsUnplannedResource} is. */
export function getManaTapOptionManaCost(
    card: CardInstanceState,
    source: ManaTapOptionSource
): ManaCost | null {
    if (source.kind !== "activated") return null;
    const cardId = (card.card as { id?: string }).id;
    const ability = tryGetDefinition(cardId ?? "")?.activatedAbilities?.find(
        (a) => a.id === source.abilityId
    );
    return ability?.cost.mana ?? null;
}

/** CR 106.6 — true when this option's mana carries a rider the supplied plan
 *  context is reaching for (Arena of Glory's haste while paying for a creature
 *  spell). The solver ranks a plan that obtains it above an equal-tap-count
 *  plan that does not. False with no context, so every other caller is
 *  unchanged. */
export function manaTapOptionCarriesSoughtRider(
    card: CardInstanceState,
    source: ManaTapOptionSource,
    context?: ManaTapPlanContext
): boolean {
    if (source.kind !== "activated") return false;
    const cardId = (card.card as { id?: string }).id;
    const ability = tryGetDefinition(cardId ?? "")?.activatedAbilities?.find(
        (a) => a.id === source.abilityId
    );
    if (!ability) return false;
    return manaTapOptionRiderIsSought(ability, context);
}

/** Counter cost (CR 122.6) carried by the SPECIFIC option a `getManaChoices`
 *  index resolves to — a Mana Battery / storage land whose ability declares
 *  `manaChoiceRemovesCounters`: choosing index N removes N counters of that
 *  type as part of paying the ability's cost (`game.ts`'s
 *  `manaChoiceRemovesCounters` handling). Null for any option that removes no
 *  counters, including index 0 — the storage land's "remove 0 counters, add
 *  the base amount" pick is a free (non-destructive) option, exactly like an
 *  ordinary `{T}: Add` ability. Used by the auto-tap solver (`autoTap.ts`,
 *  issue #2240 regression) to exclude only the counter-BURNING options from
 *  its candidate set — the same per-OPTION-not-per-source shape as
 *  `getManaTapOptionRestriction` above — so a battery stays auto-tappable for
 *  its free base mana without the solver ever spending the player's stored
 *  counters on their behalf. */
export function getManaChoiceCounterCost(
    card: CardInstanceState,
    source: ManaTapOptionSource
): { counterType: string; count: number } | null {
    if (source.kind !== "activated" || !source.choiceIndex) return null;
    const ability = abilityBehindOption(card, source.abilityId);
    if (!ability?.manaChoiceRemovesCounters) return null;
    return {
        counterType: ability.manaChoiceRemovesCounters,
        count: source.choiceIndex,
    };
}

/** CR 605.1a — whether an ACTIVATED ability DEFINITION is a mana ability: it
 *  does not use the stack and declares a mana output — `manaProduced`,
 *  `manaChoices`, or a `manaColorSource` descriptor (issue #1941: a descriptor
 *  is a mana-output declaration in its own right, exactly like the other two;
 *  every shipped descriptor card also carries a static `manaChoices` fallback,
 *  so this clause is inert today, but a descriptor-ONLY ability would
 *  otherwise read as having NO mana ability). The ONE predicate every site
 *  that classifies a definition's abilities reads (issue #5155):
 *  `getActivatedManaAbility` / `hasNonManaActivatedAbility` /
 *  `finiteManaCounterLeg` here, the search's standing-spend hold
 *  (`search.ts`), and the Brain's standing-ability reader
 *  (`ai/cardScriptValue.ts`), which must skip a land's mana abilities because
 *  the `mana` term already scores them. A `getManaChoices` chooser with no
 *  static output declared beside it is NOT counted, because it reads every
 *  battlefield, which a definition-level predicate cannot supply, and because
 *  the click-to-tap recognizer must not take a non-tap chooser for a tappable
 *  source (`fin/multicolor.cards.ts`). What a RULE exempts is the wider
 *  {@link isManaAbilityForRules}. */
export function isManaAbilityDefinition(
    ability: Pick<
        ActivatedAbility,
        "useStack" | "manaProduced" | "manaChoices" | "manaColorSource"
    >
): boolean {
    return (
        !ability.useStack &&
        Boolean(
            ability.manaProduced ||
            ability.manaChoices ||
            ability.manaColorSource
        )
    );
}

/** CR 605.1a — whether a rule that exempts mana abilities exempts this one
 *  (CR 702.61b, or an `exemptManaAbilities` restriction). The rule asks what the
 *  ability IS, not how the engine pays with it, so a non-stack ability declaring
 *  only a `getManaChoices` chooser counts here, where
 *  {@link isManaAbilityDefinition} leaves it out for its own readers. */
export function isManaAbilityForRules(
    ability: Pick<
        ActivatedAbility,
        | "useStack"
        | "manaProduced"
        | "manaChoices"
        | "manaColorSource"
        | "getManaChoices"
        | "effects"
    > &
        Partial<Pick<ActivatedAbility, "cost">>
): boolean {
    return (
        isManaAbilityDefinition(ability) ||
        isScriptedTapManaAbility(ability) ||
        (!ability.useStack && ability.getManaChoices !== undefined)
    );
}

/** CR 113.6b / 113.6m — an ability that names the zone it is activated from
 *  (`activateFromHand`: Elvish Spirit Guide's "Exile this card from your hand:
 *  Add {G}."; `activateFromGraveyard`) functions only there, so a PERMANENT
 *  carrying it has no such ability on the battlefield. The gate every
 *  battlefield mana-ability reader applies before offering one. */
export function functionsOnBattlefield(
    ability: Pick<
        ActivatedAbility,
        "activateFromHand" | "activateFromGraveyard" | "activateFromExile"
    >
): boolean {
    return (
        !ability.activateFromHand &&
        !ability.activateFromGraveyard &&
        !ability.activateFromExile
    );
}

/** Returns the activated mana ability definition for a card, or null.
 *
 *  CR 602.5b (issue #947) — when the found ability declares its own
 *  `canActivate` precondition and a state snapshot is supplied, the ability
 *  is gated: an un-imprinted Chrome Mox has NO usable mana ability at all
 *  (not merely one whose `manaChoices` happens to resolve empty), so it must
 *  not be offered as a tappable mana source or reach the tap-for-mana
 *  pipeline. `state` is optional so shape-only callers (definition
 *  introspection with no board snapshot) keep compiling; every real
 *  tap-decision site (the three tap mutations, `hasManaAbility`) passes one.
 *
 *  CR 113.1 / 611.2a (issue #1880) — the search runs over the POST-LAYER
 *  effective set (`getEffectiveActivatedAbilities`), not
 *  `cardDef.activatedAbilities` alone: a permanent GRANTED a `{T}: Add …`
 *  (Urza's Saga chapter I) has a real mana ability, and reading only the
 *  printed list left it invisible to the auto-tap solver and the castability
 *  probe while the client menu still offered it — clickable but contributing
 *  nothing. A "loses all abilities" effect (CR 613.1f, Titania's Song) takes
 *  the printed ones and every grant made before it; that set already says so. */
export function getActivatedManaAbility(
    card: CardInstanceState,
    state?: TriggerStateView
) {
    // CR 702.178a — a "Max speed —" mana ability the permanent does not have
    // right now (its controller's speed is below 4) is skipped, so a land
    // printing an ungated "{T}: Add {C}." beside it still finds that one.
    // Read only with a `state`, the `canActivate` convention below.
    const ability =
        getEffectiveActivatedAbilities(card).find(
            ({ ability: a }) =>
                isManaAbilityDefinition(a) &&
                functionsOnBattlefield(a) &&
                // CR 702.177a — an exhausted ability is skipped the same way.
                exhaustGateOpen(a, card) &&
                // CR 722.2a / 702.169d — likewise a station striation not
                // reached, or the "Solved" section of an unsolved Case.
                sectionAbilityGateOpen(a, card) &&
                (state === undefined ||
                    (maxSpeedGateOpen(a, card, state.players) &&
                        // CR 602.5e — skipped while a cost is being paid, so
                        // an unrestricted ability beside it is still found.
                        instantSpeedGateOpen(a, state)))
        )?.ability ?? null;
    if (!ability) return null;
    // CR 602.5 / 605.1a — a mana ability an `activation-restriction` static
    // prohibits (Cursed Totem) is no usable mana ability, like an
    // un-imprinted Chrome Mox below.
    if (
        state &&
        activationRestrictionViolation(state, card.id, true) !== null
    ) {
        return null;
    }
    // CR 602.1b — its own restriction, closure or data (`activationCondition`).
    if (
        state &&
        !ownActivationGateOpen(ability, card as unknown as PermanentView, state)
    ) {
        return null;
    }
    // CR 118.3 / 602.1a — an UNPAYABLE fixed counter-removal leg means there is
    // no usable mana ability here at all, the same conclusion the `canActivate`
    // gate above reaches for an un-imprinted Chrome Mox and `hasManaAbility`
    // reaches for an Everflowing Chalice with no charge counters (issue #1889).
    // A depletion land normally sacrifices itself the moment its last counter
    // is spent, so this state is only reachable when something ELSE stripped
    // the counters (Vampire Hexmage, Thief of Blood) — and then the land sits
    // inert, which every consumer of this predicate must see: `hasManaAbility`
    // (so the bot's coarse mana proxy stops counting it), `getFixedManaAmount`,
    // and the tap mutations' fixed branch, which rejects rather than tapping a
    // source it cannot charge. Needs no `state`: the counters are on the
    // instance.
    const counterLeg = ability.cost.removeCounter;
    if (counterLeg && !canPayRemoveCounterCost(card, counterLeg)) return null;
    return ability;
}

/** CR 302.6 — true when this permanent's mana ability is paid PURELY by
 *  sacrificing the source: no {T} leg, and no intrinsic basic-land mana that
 *  would be tapped for instead (Eldrazi Spawn's "Sacrifice this token: Add
 *  {C}.", Lion's Eye Diamond's "Discard your hand, Sacrifice this artifact:
 *  …").
 *
 *  Such an ability is reachable in two states the two standard tap gates
 *  otherwise refuse:
 *    • SUMMONING SICK — CR 302.6 restricts an activated ability only when its
 *      cost contains {T} or {Q}, so a freshly-created Eldrazi Spawn may be
 *      sacrificed for mana the turn it arrives.
 *    • ALREADY TAPPED — "already tapped" is a statement about paying {T};
 *      sacrificing a tapped permanent is legal.
 *
 *  A {T}+sacrifice ability (Basal Thrull) is deliberately NOT included: it has
 *  a tap leg, so both gates keep applying to it exactly as before.
 *
 *  Scope note — this exception belongs to the EXPLICIT payment path
 *  (`tapSourceIntoPayment`, `convex/game.ts`), where the player picked this
 *  source. It is deliberately NOT wired into the castability mana census
 *  (`getProducibleManaOptions` / `getProducibleManaUnits`, `gre/rules.ts`):
 *  those pass `requireTap: true` so the AUTO-tap planner can never commit a
 *  sacrifice-only source on the player's behalf — auto-sacrificing a token, or
 *  losing a hand to its discard leg, is a decision the planner has no standing
 *  to make. */
export function manaAbilityPaidWithoutTapping(
    card: CardInstanceState,
    state?: TriggerStateView
): boolean {
    const ability = getActivatedManaAbility(card, state);
    return (
        ability?.cost.sacrifice === true &&
        ability.cost.tap !== true &&
        !hasBasicLandMana(card)
    );
}

/** Returns true if a card has a tap mana ability (basic land subtype or
 *  activated), consulting the activated ability's own `canActivate` gate
 *  when `state` is supplied (CR 602.5b, issue #947).
 *
 *  CR 106.1 / 605.1a (issue #1889) — when `controllerBattlefield` is supplied
 *  AND the ability declares a board-conditional `manaAmount` hook, the CURRENT
 *  output is resolved and a source that would add ZERO mana right now
 *  (Everflowing Chalice with no charge counters, an empty Gaea's Cradle, the
 *  Urza trio one piece short) does NOT count. Without that argument the
 *  predicate is unchanged, so the delta versus the pre-#1889 behaviour is
 *  EXACTLY ZERO for every source with no `manaAmount` hook — the same narrow
 *  support discipline #1499 used for the fetchland fix.
 *
 *  A `getManaChoices` chooser (Fellwar Stone) is deliberately NOT gated here:
 *  it reads EVERY player's battlefield (the opponents' lands), which this
 *  controller-battlefield-only argument cannot supply — evaluating it against a
 *  partial board would wrongly erase a real source. That shape is handled one
 *  level down, in `getManaTapOptionsDetailed`, which does receive every
 *  battlefield and is what the payment / auto-tap paths actually read. */
export function hasManaAbility(
    card: CardInstanceState,
    state?: TriggerStateView,
    controllerBattlefield?: readonly CardInstanceState[],
    continuousEffects?: readonly ContinuousEffect[]
): boolean {
    // CR 602.5 / 305.6 — a prohibited intrinsic basic-land mana ability
    // (a Dryad Arbor under Cursed Totem) produces nothing either.
    if (hasBasicLandMana(card)) {
        return (
            !state ||
            activationRestrictionViolation(state, card.id, true) === null
        );
    }
    const ability = getActivatedManaAbility(card, state);
    if (!ability) return false;
    // CR 608.2h (issue #5195) — a `manaAmountSource` count is gated the same
    // way, but only when the controller's battlefield answers it exactly
    // ("for each creature you control"): a whole-board count ("for each Elf
    // on the battlefield") resolves to null here, for the reason the
    // `getManaChoices` chooser is not gated — a partial board would erase a
    // real source.
    if (
        controllerBattlefield &&
        (ability.manaAmount || ability.manaAmountSource)
    ) {
        const dynamic = getAbilityDynamicManaProduced(
            card,
            ability,
            controllerBattlefield,
            continuousEffects
        );
        if (dynamic && totalManaCount(dynamic) === 0) return false;
        // The same gate for a chooser whose amount is counted.
        if (
            ability.manaAmountSource &&
            ability.manaChoices &&
            abilityManaCount(
                card,
                ability.manaAmountSource,
                controllerBattlefield,
                continuousEffects
            ) === 0
        )
            return false;
    }
    return true;
}

/** Whether a permanent counts as ONE available untapped mana source for the
 *  bot's coarse, colour-blind SOURCE COUNT — `untappedSourceQuality`
 *  (`evaluate.ts`) and nothing else since issue #3531, which moved the
 *  `evaluate` flexibility terms, `hasCastableInstant` and the held-interaction
 *  predictor onto the colour-aware census in `gre/manaAvailability.ts`. A source
 *  counts only if it is UNTAPPED and can ACTUALLY produce mana (CR 605.1a): a
 *  basic-land subtype (`getBasicLandMana`) or an activated mana ability
 *  (`!useStack && manaProduced|manaChoices|manaColorSource`). A land with NO mana ability does
 *  NOT count even though `isLand` is true — a fetchland (CR 305.6: its only
 *  ability is "search your library", never a mana ability) or a Maze of Ith.
 *
 *  Fixes the pre-#1499 predicate `isLand(perm) || hasManaAbility(perm)`, which
 *  counted every untapped land as a source: a fetchland's controller was
 *  over-valued by one `W_MANA`, so cracking the fetchland read as a pure life
 *  loss with no mana gain (the phantom source it sacrificed was already
 *  counted, and the real source it fetched merely replaced that phantom). That
 *  mis-valued the entire fetch subtree — the bot converged AWAY from a forced
 *  crack as search deepened (issue #1499). The delta versus the old predicate
 *  is EXACTLY ZERO for any position whose untapped lands all have a mana
 *  ability (every ordinary board), and non-zero only when a non-mana land is
 *  present — the narrow support ADR 0070 §5 asks for. Pure.
 *
 *  CR 106.1 / 605.1a (issue #1889) — `controllerBattlefield`, when supplied,
 *  is forwarded to `hasManaAbility` so a board-conditional source whose CURRENT
 *  output is zero (Everflowing Chalice with no charge counters) stops counting
 *  as one available mana. Same narrow-support discipline as above: the delta is
 *  EXACTLY ZERO for every source without a `manaAmount` hook. */
export function isUntappedManaSource(
    card: CardInstanceState,
    controllerBattlefield?: readonly CardInstanceState[]
): boolean {
    return (
        !card.isTapped && hasManaAbility(card, undefined, controllerBattlefield)
    );
}

/** Returns true if a card carries an activated ability that is NOT a mana
 *  ability (CR 605.1a) — i.e. a "dual-purpose" source that can do something
 *  beyond tapping for mana: a manland's animate (`{1}: becomes a 2/2`, on the
 *  stack), a firebreathing pump, a Factory's Assembly-Worker buff. Used by the
 *  bot's static Evaluation (issue #794) to value leaving such a source untapped
 *  when auto-tapping. A mana ability is `!useStack && (manaProduced ||
 *  manaChoices || manaColorSource)` (CR 605.3a, issue #1941); anything else
 *  (a stack ability, or an activated
 *  ability with no mana output) makes the permanent dual-purpose. Suppressed
 *  permanents expose no abilities (CR 613.1f). POST-LAYER set (CR 113.1 /
 *  611.2a, issue #1880) — a GRANTED non-mana ability makes its holder
 *  dual-purpose exactly like a printed one. */
export function hasNonManaActivatedAbility(card: CardInstanceState): boolean {
    return getEffectiveActivatedAbilities(card).some(
        ({ ability: a }) => !isManaAbilityDefinition(a)
    );
}

/** True when two string lists hold the same members in the same order.
 *
 *  The layer system's "did the derivation change anything?" test, shared by the
 *  layers-2-to-5 and layer-6 sync fast paths (PRD #2064 S4/S7). Kept here
 *  rather than private to either module because two hot paths comparing a
 *  derived multiset against its base by hand are two paths that can disagree —
 *  and layer 6's list is a MULTISET (CR 113.1: two grants of flying are two
 *  occurrences), so order and repetition both count and a `Set` comparison
 *  would be wrong. */
export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

/** Starting life total for a two-player game (CR 103.4). Read by the setup and
 *  by the compiler's "half your starting life total" gate. */
export const STARTING_LIFE = 20;
