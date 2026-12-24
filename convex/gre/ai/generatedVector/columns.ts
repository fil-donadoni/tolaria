// The COLUMNS of the generated vector (ADR 0186, Decision 1; issue #10853).
//
// The Evaluation's 36 inputs are hand-written terms. This is the list of a
// second set of inputs that nobody writes: every column is one class of thing
// a card definition or the board already DECLARES, counted per zone and per
// side. The list is derived from the Mechanics Registry, the Effect Script Op
// registry and a handful of closed engine vocabularies, so a new Op or an
// implemented keyword has its columns the moment its registry row exists —
// there is no table here to remember to extend.
//
// THE NAME IS THE IDENTITY. A column is named
//
//     <family>.<item…>.<zone>.<side>
//
// (a pointer family ends `.<whose>.<side>` instead: the side of the thing
// pointed at, then the side the pointer belongs to)
//
// with `.` between segments, and every segment is drawn from a closed
// vocabulary: a family tag, a registry name (an Op's name, a keyword row's
// id), or an engine constant (a zone, a card type, a mana symbol, a step).
// Nothing in a name is free text, which is what lets a test prove that no
// column names a card (ADR 0186, Decision 4).
//
// THE INDEX IS A HANDLE, NOT AN IDENTITY. Columns are laid out as one regular
// grid per family, families in the order of `FAMILY_ORDER`, items in code-unit
// order of their names — a fixed order, the same on every machine. A new Op
// therefore SHIFTS the indexes after it. Anything stored outside a process (a
// fitted weight, a research note) is keyed by the column's NAME; an index is
// only good inside the build it was read from.
//
// THE COUNTS ARE UNIT COUNTS. A column counts occurrences ("one `dealDamage`
// on a spell in my hand"), never a priced quantity. What an occurrence is
// WORTH is the Weight Fit's to say (ADR 0124); how MUCH one deals is a
// quantity this slice does not read yet. The exceptions are quantities the
// engine itself computes for the whole board: life, mana units, the
// `combat` family's power, toughness and forecast (issue #13540), and the
// `selfHarm` family's life a seat's own step triggers take.

import {
    EFFECT_OP_REGISTRY,
    MECHANICS_REGISTRY,
} from "../../../cards/mechanicsRegistry";
import {
    CARD_TYPES,
    PLAYER_COUNTER_KINDS,
    colors,
    type ActivatedAbility,
} from "../../../cards/types";
import type { Phase } from "../../types";
import {
    ADMITTED_CAPABILITY_ROWS,
    type AdmittedCapabilityRow,
} from "../capabilities/admitted";
import {
    capabilityMagnitudeKey,
    capabilityQuantityKeys,
    capabilityRuleKey,
    capabilityRuleKeys,
} from "../capabilities/derive";
import { goalMeetingSide } from "../../../cards/capabilityRegistry";

/** The seat the vector is read for, and everybody else. With more than two
 *  players every other seat adds into `opp`. */
export const SIDES = ["self", "opp"] as const;
export type Side = (typeof SIDES)[number];

/** The zones whose CARDS are read (their Ops, keywords, types, costs). The
 *  library and exile are counted (`cards.*`) but never read: a library's
 *  order is hidden from everyone, and what may be done with an exiled card
 *  is a permission this slice does not read. */
export const READ_ZONES = [
    "hand",
    "battlefield",
    "graveyard",
    "stack",
] as const;
export type ReadZone = (typeof READ_ZONES)[number];

/** Every zone a card can be COUNTED in. */
export const COUNT_ZONES = [
    "hand",
    "library",
    "battlefield",
    "graveyard",
    "exile",
    "stack",
] as const;
export type CountZone = (typeof COUNT_ZONES)[number];

/** Where on a card an Effect Script sits. One `draw` is three different
 *  things: a spell's effect happens once, an activated ability's whenever its
 *  cost is paid, a triggered ability's whenever its event occurs. */
export const CARRIERS = ["spell", "activated", "triggered"] as const;
export type Carrier = (typeof CARRIERS)[number];

/** The symbols a printed mana cost is counted in: the five colours and
 *  colourless, the generic part, and a variable `{X}`. */
export const MANA_SYMBOLS = [...colors, "generic", "X"] as const;

/** The mana census columns: every unit, then the units that can be each
 *  colour (a dual land's unit counts under both). */
export const MANA_UNIT_KINDS = ["total", ...colors] as const;

/** The deck-relative distance measures (`deckNeeds.ts`): how many of the
 *  requirements a seat's cards state are met, how far the rest are, and what
 *  the seat's searches can fetch. Read for both sides, each from its own list
 *  (`NEED_SIDES`). */
export const NEED_MEASURES = [
    "requirements",
    "met",
    "distanceMin",
    "distance1",
    "distance2",
    "distance3",
    "distanceFar",
    "unreachable",
    "fetchable",
    "fetchableNow",
    "searches",
    "searchesPayable",
    "findsPiece",
    "findsSearch",
    "findsManaValueMax",
] as const;
export type NeedMeasure = (typeof NEED_MEASURES)[number];

/** The sides the `need` family is read for (ADR 0192, Amendment VI):
 *  - `self` — the seat's own list, its hand, its library as the list minus
 *    what is public and in hand, its searches in hand and in play;
 *  - `opp` — the other seat's list where the level grants it (zero without
 *    one), its hand never read: hand and library are one unseen set, the list
 *    minus what the observer sees in public zones, each unseen copy costing
 *    what a library copy costs; only a search on a permanent it controls. */
export const NEED_SIDES = ["self", "opp"] as const;

/** The one side the `mulligans` family is read for: what a hand is worth to
 *  the seat deciding on it depends on the mulligans IT has taken. */
export const MULLIGAN_SIDES = ["self"] as const;

/** The zones a Capability is counted in (ADR 0192, Decision 5): every zone
 *  but the stack, where a spell is passing through. The seat's own cards in
 *  all of them; another seat's only where they are public — battlefield,
 *  graveyard, exile — so its hand and library read zero. */
export const CAPABILITY_ZONES = [
    "hand",
    "library",
    "battlefield",
    "graveyard",
    "exile",
] as const;
export type CapabilityZone = (typeof CAPABILITY_ZONES)[number];

/** What a POINTER can point at: a player, or an object in one of the counted
 *  zones. A pointer is a choice already written into the game that names
 *  another object — the target of a spell or ability on the stack, the source
 *  a prevention shield was told to watch (issue #11125). */
export const POINTED_KINDS = ["player", ...COUNT_ZONES] as const;
export type PointedKind = (typeof POINTED_KINDS)[number];

/** What a pointed-at permanent is doing right now — the engine's own flags. */
export const OBJECT_STATUSES = ["tapped", "attacking", "blocking"] as const;
export type ObjectStatus = (typeof OBJECT_STATUSES)[number];

/** What an attack does (issue #13540), each read for the side it is about.
 *  Quantities the engine already computes, never a card's name:
 *  - the side's attacking creatures (CR 508.1a): how many, their total power
 *    and toughness (layers applied, CR 613; below zero reads as zero), how
 *    many attack a player and how many a planeswalker (CR 508.1b), how many
 *    were exerted (CR 701.43) and how many enlisted (CR 702.154) to attack;
 *  - the side's potential blockers: its untapped creatures not attacking
 *    (CR 509.1a), how many, their total power and toughness — for the side
 *    that attacks, what stays home;
 *  - the forecast of a declared attack before blocks, the Evaluation's own
 *    (`predictCombatOutcome`, `dangerClock.ts`, read where
 *    `declaredCombatDelta` reads it): the damage forecast to reach the side's
 *    life, its poison (CR 702.90b), the loyalty its planeswalkers lose
 *    (CR 120.3c), and how many of its creatures die. */
export const COMBAT_MEASURES = [
    "attackers",
    "attackPower",
    "attackToughness",
    "attackAtPlayer",
    "attackAtPlaneswalker",
    "exerted",
    "enlisted",
    "blockers",
    "blockPower",
    "blockToughness",
    "forecastDamage",
    "forecastPoison",
    "forecastLoyalty",
    "forecastDead",
] as const;
export type CombatMeasure = (typeof COMBAT_MEASURES)[number];

/** How a seat's own step triggers take life from it (issue #13881), each
 *  read for the side whose permanents they are:
 *  - `damage` — the damage they deal it (CR 120.3a), and `lifeLoss` — the
 *    life they make it lose (CR 119.3), apart: a prevention effect watches
 *    for damage (CR 615.1), never for life loss;
 *  - `lifeLeft` — the side's life minus both, and minus what its own objects
 *    on the stack are sure to take from it (issue #13882): what one firing of
 *    each leaves it. A tree splits on one column at a time and cannot subtract two, so
 *    the comparison with `life` is a column of its own. */
export const SELF_HARM_MEASURES = ["damage", "lifeLoss", "lifeLeft"] as const;
export type SelfHarmMeasure = (typeof SELF_HARM_MEASURES)[number];

/** Why a permanent will leave the battlefield this turn whatever its
 *  controller does (issue #13933):
 *  - `combat` — lethal combat damage is coming to it from a block already
 *    declared (CR 509.1h, 510.1c): combat damage is then dealt with no
 *    window between assignment and dealing (CR 510.2), and the creature is
 *    destroyed (CR 704.5g, 704.5h);
 *  - `sba` — it already meets a state-based action that puts it into a
 *    graveyard at the next check: toughness 0 or less (CR 704.5f), lethal
 *    damage marked (CR 704.5g), deathtouch damage (CR 704.5h), loyalty 0
 *    (CR 704.5i).
 *  An indestructible permanent is not destroyed (CR 702.12b), so it never
 *  reads as leaving by destruction. A regeneration shield, or an answer the
 *  controller could still give, is not read. */
export const LEAVING_CAUSES = ["combat", "sba"] as const;
export type LeavingCause = (typeof LEAVING_CAUSES)[number];

/** The kinds of pointer, each with its own grid of columns:
 *  `aim` — an object on the stack targets it (CR 115.1); the last side is the
 *  stack object's controller.
 *  `shield` — a damage-prevention effect names it as the source it prevents
 *  damage from (CR 615.1, CR 609.7); the last side is the player it
 *  protects. */
export const POINTER_KINDS = ["aim", "shield"] as const;
export type PointerKind = (typeof POINTER_KINDS)[number];

/** What is floating in a mana pool (CR 106.4): the six types of mana a unit
 *  spendable on anything can be, and the units that carry a spending
 *  restriction (CR 106.6), whatever their type. */
export const MANA_POOL_KINDS = [...colors, "restricted"] as const;

/** The classes of counter a PERMANENT carries. A counter's kind is free text
 *  on a card (`"charge"`, `"lore"`, `"time"`), so the columns name the three
 *  kinds the rules themselves single out and one class for all the rest:
 *  +1/+1 and −1/−1 change power and toughness (CR 122.1a), loyalty is a
 *  planeswalker's (CR 306.5b), and every other kind is a marker only the
 *  card's own text reads. */
export const PERMANENT_COUNTER_CLASSES = [
    "plusOnePlusOne",
    "minusOneMinusOne",
    "loyalty",
    "marker",
] as const;
export type PermanentCounterClass = (typeof PERMANENT_COUNTER_CLASSES)[number];

/** Every leg an activation cost can have, as a value. A
 *  `Record<keyof cost, true>` so `tsc` reds when the cost type gains a leg
 *  with no row here — the column list follows the type, not a hand count. */
const ACTIVATION_COST_LEG_PRESENCE: Record<
    keyof ActivatedAbility["cost"],
    true
> = {
    tap: true,
    mana: true,
    sacrifice: true,
    sacrificeFilter: true,
    forage: true,
    sacrificeFilterCount: true,
    returnToHandFilter: true,
    exileFilter: true,
    returnUnblockedAttacker: true,
    tapOtherFilter: true,
    life: true,
    loyalty: true,
    removeCounter: true,
    addCounter: true,
    discardLastDrawn: true,
    discardThis: true,
    cyclingCost: true,
    exileThis: true,
    returnThisToHand: true,
    exertThis: true,
    discardAtRandom: true,
    discardFilter: true,
    exileFromGraveyard: true,
    exileTopOfLibrary: true,
    xFromTargetSpellMv: true,
    manaEqualToEnchantedCreatureCost: true,
    manaEqualToCounterCount: true,
    selfReduction: true,
};

/** The steps and phases of a turn, as a value — total over `Phase` for the
 *  same reason as the cost legs. */
const PHASE_PRESENCE: Record<Phase, true> = {
    MULLIGAN: true,
    UNTAP: true,
    UPKEEP: true,
    DRAW: true,
    PRECOMBAT_MAIN: true,
    BEGINNING_OF_COMBAT: true,
    DECLARE_ATTACKERS: true,
    DECLARE_BLOCKERS: true,
    FIRST_STRIKE_DAMAGE: true,
    COMBAT_DAMAGE: true,
    END_OF_COMBAT: true,
    POSTCOMBAT_MAIN: true,
    END_STEP: true,
    CLEANUP: true,
};

/** Code-unit order: the same on every machine, whatever its locale. */
function sorted(names: Iterable<string>): string[] {
    return [...new Set(names)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Every Effect Script Op the interpreter runs, by name. Structural
 *  constructs (`if`, `forEach`) are Ops like any other here: how often a
 *  card's text is conditional is itself a class of effect. */
function implementedOpNames(): string[] {
    return sorted(
        EFFECT_OP_REGISTRY.filter((row) => row.status === "implemented").map(
            (row) => row.op
        )
    );
}

/** Every keyword ability the engine enforces, by registry row id. A
 *  `planned` keyword is inert on a card, so it has nothing to count. */
function implementedKeywordIds(): string[] {
    return sorted(
        MECHANICS_REGISTRY.filter(
            (row) =>
                row.kind === "keyword-ability" && row.status === "implemented"
        ).map((row) => row.id)
    );
}

/** One family of columns: a tag and the axes its grid is the product of, the
 *  LAST axis varying fastest. A column's name is the tag and one value per
 *  axis, joined by `.`. */
export type ColumnFamily = {
    readonly tag: string;
    readonly axes: readonly (readonly string[])[];
};

/** The families, by key, in the order their columns are laid out. */
const FAMILY_ORDER = [
    "op",
    "kw",
    "type",
    "costMana",
    "costManaValue",
    "costActivation",
    "manaNow",
    "manaBase",
    "life",
    "counter",
    "cards",
    "hidden",
    "step",
    "need",
    // Issue #11125 — the holes the Census gate named. Appended, so the
    // families above keep the indexes they had.
    "manaPool",
    "counterPermanent",
    "mode",
    "aimAt",
    "aimOp",
    "aimKw",
    "aimType",
    "aimCostMana",
    "aimCostManaValue",
    "aimCostActivation",
    "aimStatus",
    "aimHidden",
    "shieldAt",
    "shieldOp",
    "shieldKw",
    "shieldType",
    "shieldCostMana",
    "shieldCostManaValue",
    "shieldCostActivation",
    "shieldStatus",
    "shieldHidden",
    // Mulligans taken before the game (CR 103.5).
    "mulligans",
    // Issue #13347 — the status of the permanents on each battlefield.
    "statusOp",
    "statusKw",
    "statusType",
    "statusCostMana",
    "statusCostManaValue",
    "statusCostActivation",
    "statusHidden",
    // Issue #13540 — what an attack does.
    "combat",
    // Issue #13881 — the life a seat's own step triggers take from it.
    "selfHarm",
    // Issue #13933 — the permanents leaving the battlefield this turn anyway.
    "leavingOp",
    "leavingKw",
    "leavingType",
    "leavingCostMana",
    "leavingCostManaValue",
    "leavingCostActivation",
    "leavingHidden",
    // Issue #13882 — a seat that has lost the game.
    "lostGame",
    // ADR 0192 — derived Capabilities. Last, so admitting a row moves no
    // column above it: every other column keeps its index.
    "capability",
] as const;
export type FamilyKey = (typeof FAMILY_ORDER)[number];

/** The families that read ONE card: its Ops, keywords, types and costs, and
 *  the count of cards that cannot be read. The zone grid (`op`, `kw`, …) and
 *  each pointer's grid are the same seven families over different last two
 *  axes, so one walk fills either (`generate.ts`). */
export type CardGrid = {
    readonly op: FamilyKey;
    readonly kw: FamilyKey;
    readonly type: FamilyKey;
    readonly costMana: FamilyKey;
    readonly costManaValue: FamilyKey;
    readonly costActivation: FamilyKey;
    readonly hidden: FamilyKey;
};

/** A pointer's grid: what it points at, the pointed-at card read as a card,
 *  and what a pointed-at permanent is doing. */
export type PointerGrid = CardGrid & {
    readonly at: FamilyKey;
    readonly status: FamilyKey;
};

/** The grid of the cards in a zone: the last two axes are zone and side. */
export const ZONE_GRID: CardGrid = {
    op: "op",
    kw: "kw",
    type: "type",
    costMana: "costMana",
    costManaValue: "costManaValue",
    costActivation: "costActivation",
    hidden: "hidden",
};

/** Each pointer's grid: the last two axes are whose the pointed-at thing is,
 *  and the side the pointer belongs to. */
export const POINTER_GRIDS: Record<PointerKind, PointerGrid> = {
    aim: {
        at: "aimAt",
        op: "aimOp",
        kw: "aimKw",
        type: "aimType",
        costMana: "aimCostMana",
        costManaValue: "aimCostManaValue",
        costActivation: "aimCostActivation",
        status: "aimStatus",
        hidden: "aimHidden",
    },
    shield: {
        at: "shieldAt",
        op: "shieldOp",
        kw: "shieldKw",
        type: "shieldType",
        costMana: "shieldCostMana",
        costManaValue: "shieldCostManaValue",
        costActivation: "shieldCostActivation",
        status: "shieldStatus",
        hidden: "shieldHidden",
    },
};

/** The grid of the permanents on each battlefield that are doing something
 *  (issue #13347): the last two axes are the status (`OBJECT_STATUSES`) and
 *  the side of the permanent. A permanent is read here once per status it
 *  has, beside its reading in the zone grid — so which creatures attack,
 *  block or are tapped is part of the board, not only of what points at it. */
export const STATUS_GRID: CardGrid = {
    op: "statusOp",
    kw: "statusKw",
    type: "statusType",
    costMana: "statusCostMana",
    costManaValue: "statusCostManaValue",
    costActivation: "statusCostActivation",
    hidden: "statusHidden",
};

/** The grid of the permanents that will leave the battlefield this turn
 *  whatever their controller does (issue #13933): the last two axes are the
 *  cause (`LEAVING_CAUSES`) and the side of the permanent. Such a permanent
 *  is read here INSTEAD of the zone grid's battlefield, so a cost paid with
 *  it — a sacrifice, a discard of what was going anyway — leaves the
 *  battlefield reading as it was: what it costs is this grid, not the board. */
export const LEAVING_GRID: CardGrid = {
    op: "leavingOp",
    kw: "leavingKw",
    type: "leavingType",
    costMana: "leavingCostMana",
    costManaValue: "leavingCostManaValue",
    costActivation: "leavingCostActivation",
    hidden: "leavingHidden",
};

/** The seven families that read one card — its Ops, keywords, types, costs,
 *  and the count of cards that cannot be read — over the grid's own last two
 *  axes (`CardGrid`). One builder, so every grid reads a card alike. */
function cardGridFamilies(
    prefix: string,
    last: readonly [readonly string[], readonly string[]],
    ops: readonly string[],
    keywords: readonly string[],
    costLegs: readonly string[]
): Record<keyof CardGrid, ColumnFamily> {
    return {
        op: { tag: `${prefix}.op`, axes: [ops, CARRIERS, ...last] },
        kw: { tag: `${prefix}.kw`, axes: [keywords, ...last] },
        type: { tag: `${prefix}.type`, axes: [CARD_TYPES, ...last] },
        costMana: { tag: `${prefix}.cost.mana`, axes: [MANA_SYMBOLS, ...last] },
        costManaValue: { tag: `${prefix}.cost.manaValue`, axes: [...last] },
        costActivation: {
            tag: `${prefix}.cost.activation`,
            axes: [costLegs, ...last],
        },
        // A card the seat cannot read (a face-down one, a hidden slot).
        hidden: { tag: `${prefix}.hidden`, axes: [...last] },
    };
}

/** One pointer's nine families. `whose` × `by`: the side of the thing
 *  pointed at, then the side the pointer belongs to — so "my spell aims at
 *  their creature" and "their spell aims at my creature" are two columns. */
function pointerFamilies(
    kind: PointerKind,
    ops: readonly string[],
    keywords: readonly string[],
    costLegs: readonly string[]
): Record<keyof PointerGrid, ColumnFamily> {
    return {
        // How many pointers point at a player, or at an object in each zone.
        at: { tag: `${kind}.at`, axes: [POINTED_KINDS, SIDES, SIDES] },
        // The pointed-at card's own counts, as the zone grid reads a card.
        ...cardGridFamilies(kind, [SIDES, SIDES], ops, keywords, costLegs),
        // A pointed-at permanent that is tapped, attacking or blocking.
        status: {
            tag: `${kind}.status`,
            axes: [OBJECT_STATUSES, SIDES, SIDES],
        },
    };
}

/** The rows admitted into the vector: the committed list, unless a test has
 *  swapped one in (`withAdmittedCapabilities`). */
let admittedOverride: readonly AdmittedCapabilityRow[] | undefined;

/** The `cap` family's first axis: one `<goal>.<enabler|payoff>` item per
 *  admitted side of a goal (a family, or `<family>.<variant>`), and for an
 *  admitted side that MEETS its goal (`goalMeetingSide`) whose family declares
 *  a magnitude one `<goal>.<side>.<magnitude>` item more (ADR 0192, Decision
 *  3), and one `<goal>.enabler.<quantity>` item per quantity its family reads
 *  of the enabler (Amendment I, point 6) — in code-unit order. A goal no derivation rule reads is refused by
 *  name: it could only ever count zero. */
function admittedCapabilityKeys(): string[] {
    const rows = admittedOverride ?? ADMITTED_CAPABILITY_ROWS;
    const ruled = new Set(capabilityRuleKeys());
    const keys = rows.map((row) => capabilityRuleKey(row.goal, row.relation));
    const unruled = keys.filter((key) => !ruled.has(key));
    if (unruled.length > 0) {
        throw new Error(
            `generated vector: admitted Capability goals with no derivation rule: ${unruled.join(", ")}`
        );
    }
    const magnitudes = rows.flatMap((row) => {
        if (row.relation !== goalMeetingSide(row.goal)) return [];
        const key = capabilityMagnitudeKey(row.goal);
        return [
            ...(key === null ? [] : [key]),
            ...capabilityQuantityKeys(row.goal),
        ];
    });
    return sorted([...keys, ...magnitudes]);
}

function buildFamilies(): Record<FamilyKey, ColumnFamily> {
    const ops = implementedOpNames();
    const keywords = implementedKeywordIds();
    const costLegs = sorted(Object.keys(ACTIVATION_COST_LEG_PRESENCE));
    const aim = pointerFamilies("aim", ops, keywords, costLegs);
    const shield = pointerFamilies("shield", ops, keywords, costLegs);
    const status = cardGridFamilies(
        "status",
        [OBJECT_STATUSES, SIDES],
        ops,
        keywords,
        costLegs
    );
    const leaving = cardGridFamilies(
        "leaving",
        [LEAVING_CAUSES, SIDES],
        ops,
        keywords,
        costLegs
    );
    return {
        // An Op a card's script declares: by Op, by where on the card the
        // script sits, by the zone the card is in, by side.
        op: {
            tag: "op",
            axes: [ops, CARRIERS, READ_ZONES, SIDES],
        },
        // A keyword ability a card HAS in that zone, layer 6 applied (a
        // granted keyword counts, a removed one does not).
        kw: { tag: "kw", axes: [keywords, READ_ZONES, SIDES] },
        // A card type on a card's type line.
        type: { tag: "type", axes: [CARD_TYPES, READ_ZONES, SIDES] },
        // The printed mana cost, symbol by symbol, and as one mana value.
        costMana: { tag: "cost.mana", axes: [MANA_SYMBOLS, READ_ZONES, SIDES] },
        costManaValue: { tag: "cost.manaValue", axes: [READ_ZONES, SIDES] },
        // An activated ability's cost, leg by leg: one count per ability
        // that asks for that leg.
        costActivation: {
            tag: "cost.activation",
            axes: [costLegs, READ_ZONES, SIDES],
        },
        // What the seat can pay with right now, and what its mana base is
        // made of, in mana units (the engine's own census).
        manaNow: { tag: "mana.now", axes: [MANA_UNIT_KINDS, SIDES] },
        manaBase: { tag: "mana.base", axes: [MANA_UNIT_KINDS, SIDES] },
        life: { tag: "life", axes: [SIDES] },
        counter: { tag: "counter", axes: [PLAYER_COUNTER_KINDS, SIDES] },
        // How many cards each zone holds — public even where the cards are
        // not: a player may count the cards in another player's hand.
        cards: { tag: "cards", axes: [COUNT_ZONES, SIDES] },
        // How many of a read zone's cards the seat cannot read.
        hidden: { tag: "hidden", axes: [READ_ZONES, SIDES] },
        // The current step, and whose turn it is: exactly one of these is 1.
        step: { tag: "step", axes: [Object.keys(PHASE_PRESENCE), SIDES] },
        // How far each side's list is from what its cards require, and what
        // its searches can fetch (`deckNeeds.ts`). Zero on a side without
        // Deck Knowledge.
        need: { tag: "need", axes: [NEED_MEASURES, NEED_SIDES] },
        // What floats in each pool, by type of mana (CR 106.4). `mana.now`
        // already adds the pool to what the lands can still make; this is
        // the part of it that empties when the step ends (CR 500.5).
        manaPool: { tag: "mana.pool", axes: [MANA_POOL_KINDS, SIDES] },
        // Counters on permanents (CR 122.1): by class of counter and by the
        // card type of the permanent carrying them, summed over the side's
        // battlefield. The `counter` family above is a PLAYER's counters.
        counterPermanent: {
            tag: "counter.permanent",
            axes: [PERMANENT_COUNTER_CLASSES, CARD_TYPES, SIDES],
        },
        // The Ops of the modes CHOSEN for an object on the stack (CR 700.2):
        // `op.….stack` counts every mode the card prints, this counts the
        // ones that will happen.
        mode: { tag: "mode", axes: [ops, CARRIERS, SIDES] },
        aimAt: aim.at,
        aimOp: aim.op,
        aimKw: aim.kw,
        aimType: aim.type,
        aimCostMana: aim.costMana,
        aimCostManaValue: aim.costManaValue,
        aimCostActivation: aim.costActivation,
        aimStatus: aim.status,
        aimHidden: aim.hidden,
        shieldAt: shield.at,
        shieldOp: shield.op,
        shieldKw: shield.kw,
        shieldType: shield.type,
        shieldCostMana: shield.costMana,
        shieldCostManaValue: shield.costManaValue,
        shieldCostActivation: shield.costActivation,
        shieldStatus: shield.status,
        shieldHidden: shield.hidden,
        // A goal a card enables or pays off (ADR 0192 Amendment I): per
        // admitted goal and side, per zone, per seat — `cap.land-enters.
        // payoff.battlefield.self`. Unit counts: one per card tagged; a
        // magnitude item (`cap.cheat.creature-from-graveyard.payoff.
        // strength.graveyard.self`) sums the tagged cards' magnitudes, and
        // a quantity item (`cap.in-graveyard.land.enabler.cards.hand.self`)
        // their enabler quantities.
        capability: {
            tag: "cap",
            axes: [admittedCapabilityKeys(), CAPABILITY_ZONES, SIDES],
        },
        // How many mulligans the seat has taken (CR 103.5), while its opening
        // hand is still being decided; zero once the game has begun.
        mulligans: { tag: "mulligans", axes: [MULLIGAN_SIDES] },
        // A permanent that is tapped, attacking or blocking, read as the
        // card it is, by status and by its side — `status.kw.flying.
        // attacking.self`: one of my attackers has flying.
        statusOp: status.op,
        statusKw: status.kw,
        statusType: status.type,
        statusCostMana: status.costMana,
        statusCostManaValue: status.costManaValue,
        statusCostActivation: status.costActivation,
        statusHidden: status.hidden,
        // What an attack does, by measure and by the side it is about
        // (`COMBAT_MEASURES`) — `combat.attackPower.self`: the total power
        // of my attacking creatures.
        combat: { tag: "combat", axes: [COMBAT_MEASURES, SIDES] },
        // The most life the side's own permanents' "at the beginning of …"
        // abilities take from their controller, one firing each, and what
        // that leaves it (`SELF_HARM_MEASURES`) — `selfHarm.damage.self`:
        // what my own upkeep may deal me; `selfHarm.lifeLeft.self`: my life
        // after it.
        selfHarm: { tag: "selfHarm", axes: [SELF_HARM_MEASURES, SIDES] },
        // A permanent leaving the battlefield this turn anyway, read as the
        // card it is, by cause and by its side, in place of its battlefield
        // reading — `leaving.type.Creature.combat.self`: one of my creatures
        // is dealt lethal combat damage this turn.
        leavingOp: leaving.op,
        leavingKw: leaving.kw,
        leavingType: leaving.type,
        leavingCostMana: leaving.costMana,
        leavingCostManaValue: leaving.costManaValue,
        leavingCostActivation: leaving.costActivation,
        leavingHidden: leaving.hidden,
        // 1 on a side that has lost the game, or that loses it to its own
        // objects on the stack (`hasLostGameOnBoard`, `generate.ts`) —
        // `lostGame.self`: the move that led here loses.
        lostGame: { tag: "lostGame", axes: [SIDES] },
    };
}

/** Where one family's grid sits in the column list. */
type FamilyLayout = {
    readonly family: ColumnFamily;
    /** Index of the family's first column. */
    readonly base: number;
    /** `strides[k]` columns separate two neighbours along axis `k`. */
    readonly strides: readonly number[];
    readonly size: number;
};

export type ColumnLayout = {
    readonly names: readonly string[];
    readonly indexByName: ReadonlyMap<string, number>;
    readonly families: Readonly<Record<FamilyKey, FamilyLayout>>;
    /** Position of each Op name on the `op` family's first axis. */
    readonly opIndex: ReadonlyMap<string, number>;
    /** Position of each keyword row id on the `kw` family's first axis. */
    readonly keywordIndex: ReadonlyMap<string, number>;
    /** Position of each cost leg on `cost.activation`'s first axis. */
    readonly costLegIndex: ReadonlyMap<string, number>;
    /** Position of each admitted `<goal>.<relation>` on the `cap`
     *  family's first axis; empty when no row is admitted. */
    readonly capabilityIndex: ReadonlyMap<string, number>;
};

function positions(axis: readonly string[]): Map<string, number> {
    const out = new Map<string, number>();
    for (let i = 0; i < axis.length; i++) out.set(axis[i], i);
    return out;
}

function namesOf(family: ColumnFamily, out: string[]): void {
    const walk = (depth: number, prefix: string): void => {
        if (depth === family.axes.length) {
            out.push(prefix);
            return;
        }
        const axis = family.axes[depth];
        for (let i = 0; i < axis.length; i++) {
            walk(depth + 1, `${prefix}.${axis[i]}`);
        }
    };
    walk(0, family.tag);
}

function buildLayout(): ColumnLayout {
    const families = buildFamilies();
    const names: string[] = [];
    const laid = {} as Record<FamilyKey, FamilyLayout>;
    for (let f = 0; f < FAMILY_ORDER.length; f++) {
        const key = FAMILY_ORDER[f];
        const family = families[key];
        const strides: number[] = new Array(family.axes.length);
        let size = 1;
        for (let k = family.axes.length - 1; k >= 0; k--) {
            strides[k] = size;
            size *= family.axes[k].length;
        }
        laid[key] = { family, base: names.length, strides, size };
        namesOf(family, names);
    }
    return {
        names,
        indexByName: positions(names),
        families: laid,
        opIndex: positions(families.op.axes[0]),
        keywordIndex: positions(families.kw.axes[0]),
        costLegIndex: positions(families.costActivation.axes[0]),
        capabilityIndex: positions(families.capability.axes[0]),
    };
}

let cachedLayout: ColumnLayout | undefined;

/** The column layout, built on first ask: the registries are read once. */
export function columnLayout(): ColumnLayout {
    cachedLayout ??= buildLayout();
    return cachedLayout;
}

/**
 * Runs `fn` with `rows` admitted instead of the committed list, the column
 * layout rebuilt for it, then puts both back. The seam a test admits a row
 * through, so a test never depends on the committed list (ADR 0192). Not
 * for product code: a column index read inside `fn` is good only inside
 * `fn`.
 */
export function withAdmittedCapabilities<T>(
    rows: readonly AdmittedCapabilityRow[],
    fn: () => T
): T {
    const before = admittedOverride;
    admittedOverride = rows;
    cachedLayout = undefined;
    try {
        return fn();
    } finally {
        admittedOverride = before;
        cachedLayout = undefined;
    }
}

/** Every column's name, in column order. */
export function generatedColumns(): readonly string[] {
    return columnLayout().names;
}

/** The families and their axes, in column order — what a census or a
 *  report walks instead of parsing names. */
export function generatedColumnFamilies(): readonly ColumnFamily[] {
    const layout = columnLayout();
    return FAMILY_ORDER.map((key) => layout.families[key].family);
}

/** The index of the column named `name` in THIS build, or `undefined`. */
export function generatedColumnIndex(name: string): number | undefined {
    return columnLayout().indexByName.get(name);
}

/** The column of family `key` at the given position on each of its axes. */
export function columnAt(
    layout: ColumnLayout,
    key: FamilyKey,
    ...at: number[]
): number {
    const { base, strides } = layout.families[key];
    let index = base;
    for (let k = 0; k < strides.length; k++) index += at[k] * strides[k];
    return index;
}
