/**
 * What the Bot-play sweep's generated position must CONTAIN for a targeted
 * spell to be castable at all (issue #4259).
 *
 * The position (`botReachSpec`) seeds one plain creature per side, so a spell
 * whose target requirement narrows the creature — "power 4 or greater", "a
 * Human", "an attacking creature", "a tapped creature", "a white creature" —
 * finds no legal target, the engine refuses a HUMAN the cast too, and the
 * verdict reads `position-unmodelled`. That is a limit of the harness, never
 * a fact about the Bot, so the position learns the shape instead:
 *
 *  - {@link targetPose} adds a creature that satisfies the requirement, on the
 *    side where the spell is worth casting (the holder's own creature for a
 *    pump, the opponent's for everything else), and seeds the combat a
 *    `combatRoleFilter` names (CR 508.1 attacking, CR 509.1 blocking);
 *  - {@link costPose} adds what an additional cost or a colourless mana symbol
 *    needs (CR 601.2h: unpayable costs can't be paid): a real card to discard
 *    (an opaque placeholder has no definition, so it matches no discard
 *    filter), graveyard cards to exile, and floating {C} (a basic land type's
 *    intrinsic ability adds a coloured mana, CR 305.6).
 *
 * Lives beside `botReach.ts` for the same reason as its sibling helpers: it
 * decides what the position CONTAINS, so it is a verdict input and sits inside
 * the Bot hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import { namesOnlyYours } from "../targetFilters";
import { tryGetCardByName } from "../../cards/catalogue";
import { getCardColors } from "../../cards/colors";
import { expandDefinition, registeredDefinitions } from "../../cards/registry";
import type {
    CardDefinition,
    CombatRole,
    CardSupertype,
    EffectCardFilter,
    EffectForEachSelector,
    EffectOp,
    TargetRequirement,
} from "../../cards/types";
import {
    matchesPermanentFilter,
    type PermanentFilter,
} from "../../cards/filters";
import type {
    ScenarioCard,
    ScenarioCombatantRef,
    ScenarioSpec,
} from "../../debugScenarioSpec";
import { manaValue } from "../constants";
import { targetSlotBeneficence } from "./beneficence";
import { childOpArrays } from "./effectOpChildren";
import { etbAbilities } from "./botReachTriggers";
import { sweepScope } from "./sweepScope";
import { sweepPermanentFilter, UNREADABLE_SWEEP_FILTER } from "./latentBoard";

/** The plain creature every generated position seeds (both sides), and the
 *  first choice for a requirement it already satisfies. */
const BASE_CREATURE = "Grizzly Bears";
/** The holder's attacker in a pose that saves it (3/3): worth more than the
 *  generated position's plain creature, so losing it reads in the search. */
const SAVED_ATTACKER = "Hill Giant";
/** The opposing blocker that kills {@link SAVED_ATTACKER} and survives it
 *  (6/4 against 3/3). */
const KILLING_BLOCKER = "Craw Wurm";
/** A land card is a legal thing to discard for any cost that does not name a
 *  type, and, unlike a creature, never competes with the spell for the mana
 *  the position gives the holder. */
const DISCARD_LAND = "Plains";
/** Cards in hand to discard for a cost of "discard X cards" (CR 601.2b: the
 *  caster names X; CR 118.3: a cost needs the cards to pay it). */
const X_DISCARD_FODDER = 3;
/** A graveyard card an "exile N cards from your graveyard" cost exiles: a
 *  land the evaluator prices at nothing there, so paying it reads as free. */
const GRAVEYARD_EXILE_FODDER = "Plains";
/** The opponent's land a land-targeting spell is posed against. */
const TARGET_LAND = "Forest";
/** The lands a land target is posed with, first match wins: the plain basics
 *  ({@link TARGET_LAND} first), their snow twins (CR 205.4g), then nonbasic
 *  duals with no ability beyond their mana — together every basic land type
 *  (CR 305.6) on each side of the basic / snow / nonbasic split. */
const LAND_TARGET_CANDIDATES = [
    TARGET_LAND,
    "Plains",
    "Island",
    "Swamp",
    "Mountain",
    "Snow-Covered Forest",
    "Snow-Covered Plains",
    "Snow-Covered Island",
    "Snow-Covered Swamp",
    "Snow-Covered Mountain",
    "Volcanic Island",
    "Savannah",
    "Bayou",
] as const;
/** The artifact card a graveyard-recursion spell returns: a big body, worth
 *  more than the recursion spell it costs the holder (a card in hand) and than
 *  the position's own artifact filler (Ornithopter), which a recursion that
 *  sacrifices an artifact gives up — a smaller one is a swap the Bot rightly
 *  declines. Castable off the pose's few lands: a ten-drop there is a card the
 *  base never casts, which the hand term's lone wait reads as dead (issue
 *  #11473). */
const GRAVEYARD_ARTIFACT = "Myr Battlesphere";
/** The spell card a spell-recursion ("return target instant or sorcery card
 *  from your graveyard") returns: a one-mana draw-three, worth more than the
 *  recursion spell it costs the holder, so casting it is an outcome the caster
 *  can want. */
const GRAVEYARD_SPELL = "Ancestral Recall";
/** The sorcery card a sorcery-only recursion ("return target sorcery card from
 *  your graveyard") returns: an extra turn, worth more than the recursion spell
 *  it costs the holder. Ancestral Recall is an instant, so a requirement naming
 *  only the sorcery type cannot be posed with it. */
const GRAVEYARD_SORCERY = "Time Walk";
/** The land card a land recursion ("put target land card from a graveyard onto
 *  the battlefield") returns: a land creature, mana and a body with nothing else
 *  to it. A basic adds less than the spell costs the holder, so the Bot rightly
 *  keeps the card. */
const GRAVEYARD_LAND = "Dryad Arbor";

/** How many cards of the kind a look-and-distribute ETB Ability finds sit in
 *  the holder's library. The search re-deals the library's ORDER at every
 *  iteration (`determinizeObserver` keeps the content), so the top cards it
 *  looks at are a draw from the whole library: this many of its 20 cards match
 *  — more than the look (4) — so every look finds one. */
const LOOKED_FOR_CARDS = 12;

/** Keys a definition may carry and still be a body with nothing else to it: no
 *  ability, no effect, no replacement — a creature the position can place
 *  without changing what any other card in it does. */
const PLAIN_KEYS: ReadonlySet<string> = new Set([
    "id",
    "name",
    "rarity",
    "manaCost",
    "types",
    "subtypes",
    "supertypes",
    "power",
    "toughness",
    "oracleText",
    "setCode",
    "artist",
    "flavorText",
    "imagePrintId",
]);

/** 0 — a body with nothing else to it; 1 — the same body with `defender`
 *  (CR 702.3), which changes nothing about a target a spell answers (every
 *  Wall is one), or with the one keyword `required` names (CR 115.1 — "target
 *  creature with horsemanship" needs a body that carries it); `null` —
 *  anything with a behaviour of its own. */
function plainRank(def: CardDefinition, required?: string): 0 | 1 | null {
    if (def.types.length !== 1 || def.types[0] !== "Creature") return null;
    if (typeof def.power !== "number" || typeof def.toughness !== "number")
        return null;
    let rank: 0 | 1 = 0;
    const entries2 = Object.entries(def);
    for (let i = 0; i < entries2.length; i++) {
        const [key, value] = entries2[i];
        if (PLAIN_KEYS.has(key) || value === undefined) continue;
        if (Array.isArray(value) && value.length === 0) continue;
        if (
            key === "staticAbilities" &&
            Array.isArray(value) &&
            value.every(
                (ability) => ability === "defender" || ability === required
            )
        ) {
            rank = 1;
            continue;
        }
        return null;
    }
    return rank;
}

function asList<T>(value: T | readonly T[] | undefined): readonly T[] {
    if (value === undefined) return [];
    return Array.isArray(value) ? (value as readonly T[]) : [value as T];
}

function withinRange(
    value: number,
    range: { min?: number; max?: number } | undefined
): boolean {
    if (!range) return true;
    return (
        (range.min === undefined || value >= range.min) &&
        (range.max === undefined || value <= range.max)
    );
}

/** Does a mana value meet an `mvFilter`? An `"X"` / `"sourcePower"` bound is
 *  read off an announcement or a source the position has not got, so no body
 *  is posed for it (the spell stays unposed, as before). */
function withinManaValue(
    mv: number,
    filter: NonNullable<TargetRequirement["mvFilter"]>
): boolean {
    const bounds = [filter.min, filter.max, filter.equals];
    if (bounds.some((b) => b !== undefined && typeof b !== "number"))
        return false;
    return (
        withinRange(mv, {
            min: filter.min as number | undefined,
            max: filter.max as number | undefined,
        }) &&
        (filter.equals === undefined || mv === filter.equals)
    );
}

/** Does `def` satisfy the CHARACTERISTIC clauses of `req` — the ones a body
 *  carries by itself. (Tapped and combat role are position, not printed.) */
function satisfiesCharacteristics(
    def: CardDefinition,
    req: TargetRequirement
): boolean {
    if (typeof def.power !== "number" || typeof def.toughness !== "number")
        return false;
    if (!withinRange(def.power, req.powerFilter)) return false;
    if (!withinRange(def.toughness, req.toughnessFilter)) return false;
    if (!withinRange(def.power + def.toughness, req.totalPowerToughnessFilter))
        return false;
    // CR 208.1 — a disjunction: one of the two values inside the bound.
    if (
        req.powerOrToughnessFilter &&
        !withinRange(def.power, req.powerOrToughnessFilter) &&
        !withinRange(def.toughness, req.powerOrToughnessFilter)
    )
        return false;
    if (req.mvFilter && !withinManaValue(manaValue(def.manaCost), req.mvFilter))
        return false;
    if (
        req.requireAbility &&
        !(def.staticAbilities ?? []).includes(req.requireAbility)
    )
        return false;
    if (req.colorFilter && !getCardColors(def).includes(req.colorFilter))
        return false;
    if (
        req.colorFilterAny &&
        !req.colorFilterAny.some((c) => getCardColors(def).includes(c))
    )
        return false;
    if (!withinRange(getCardColors(def).length, req.colorCountFilter))
        return false;
    const subtypes = asList(req.subtypeFilter);
    if (
        subtypes.length > 0 &&
        !subtypes.some((s) => (def.subtypes ?? []).includes(s))
    )
        return false;
    const supertypes: readonly CardSupertype[] = asList(req.supertypeFilter);
    return supertypes.every((s) => (def.supertypes ?? []).includes(s));
}

/** `scripts/oracle-compile.ts` registers each card it plays under this prefix;
 *  what the sweep has registered so far must not decide who is posed. */
const SWEEP_ID_PREFIX = "oracle-bot-reach:";

const creatureCache = new Map<string, CardDefinition | null>();

/** Power plus toughness of a body {@link satisfiesCharacteristics} admitted,
 *  whose numbers are printed. */
function bodySize(def: CardDefinition): number {
    return (def.power as number) + (def.toughness as number);
}

/** Between two bodies of one rank: the bigger when `largest` asks, else (and on
 *  a tie) the first by name. */
function precedes(
    a: CardDefinition,
    b: CardDefinition,
    largest: boolean
): boolean {
    if (largest && bodySize(a) !== bodySize(b))
        return bodySize(a) > bodySize(b);
    return a.name < b.name;
}

/** A plain creature satisfying `req`: the base creature when it
 *  already does, else the best plain one in the catalogue (a card a spec can
 *  place by name — never a synthesized token) — by rank, then by
 *  name, because the registry's load order must not move a verdict. With
 *  `largest`, the biggest body of the best rank, the base creature getting no
 *  preference. `null` when there is none. */
function creatureFor(
    req: TargetRequirement,
    largest = false
): CardDefinition | null {
    const key = `${largest}:${JSON.stringify(req)}`;
    const cached = creatureCache.get(key);
    if (cached !== undefined) return cached;
    let found: { def: CardDefinition; rank: number } | null = null;
    // oxlint-disable-next-line tolaria/no-for-of -- an iterable or generator, not an array (issue #10126)
    for (const def of registeredDefinitions()) {
        if (def.id.startsWith(SWEEP_ID_PREFIX)) continue;
        // A synthesized token (`gen-source-…`, registered by a scenario
        // generator or a `createToken`) sits in the registry by id but has no
        // NAME entry, so a spec naming it throws "Card not found by name" in
        // `buildStateFromScenario`; and its presence depends on what the sweep
        // played before, which must not move a verdict either.
        if (tryGetCardByName(def.name)?.id !== def.id) continue;
        const rank =
            def.name === BASE_CREATURE && !largest
                ? -1
                : plainRank(def, req.requireAbility);
        if (rank === null || !satisfiesCharacteristics(def, req)) continue;
        if (
            found === null ||
            rank < found.rank ||
            (rank === found.rank && precedes(def, found.def, largest))
        )
            found = { def, rank };
    }
    const body = found?.def ?? null;
    creatureCache.set(key, body);
    return body;
}

/** The body a "creature with <keyword>" requirement is posed with when no
 *  plain catalogue creature carries the keyword: a plain body that satisfies
 *  the rest of the requirement, with the
 *  keyword GRANTED to it (CR 613.1f, layer 6), which is what a granted
 *  keyword is for. `null` when the requirement names no keyword or no body. */
function grantedBody(
    req: TargetRequirement
): { body: CardDefinition; keyword: string } | null {
    const keyword = req.requireAbility;
    if (keyword === undefined) return null;
    const body = creatureFor({ ...req, requireAbility: undefined });
    return body === null ? null : { body, keyword };
}

/** The requirement a single-target creature spell states, if it is one. */
function creatureRequirement(
    req: CardDefinition["targetRequirement"]
): TargetRequirement | null {
    if (!req || Array.isArray(req)) return null;
    const types = Array.isArray(req.type) ? req.type : [req.type];
    return types.includes("Creature") ? req : null;
}

/** The requirement a single-target LAND spell states on the battlefield, if it
 *  is one — a type list of exactly Land: a land destroyer's, or an Aura's
 *  enchant ability (CR 303.4a). A land CARD in a graveyard is
 *  {@link graveyardCardRequirement}'s. */
function landRequirement(
    req: CardDefinition["targetRequirement"]
): TargetRequirement | null {
    if (!req || Array.isArray(req) || req.zone === "graveyard") return null;
    const types = Array.isArray(req.type) ? req.type : [req.type];
    return types.length === 1 && types[0] === "Land" ? req : null;
}

/** Does the land `def` satisfy the land clauses of `req` — a land subtype (any
 *  of them), the supertypes it must carry and the ones it must not (CR 205.4a:
 *  "snow", "nonbasic")? A "snow or could produce {C}" clause is read as snow:
 *  no candidate produces {C}. */
function satisfiesLandClauses(
    def: CardDefinition,
    req: TargetRequirement
): boolean {
    const subtypes = asList(req.subtypeFilter);
    if (
        subtypes.length > 0 &&
        !subtypes.some((s) => (def.subtypes ?? []).includes(s))
    )
        return false;
    const supertypes: readonly CardSupertype[] = def.supertypes ?? [];
    const required = asList(req.supertypeFilter).concat(
        req.supertypeOrProducesFilter
            ? [req.supertypeOrProducesFilter.supertype]
            : []
    );
    if (!required.every((s) => supertypes.includes(s))) return false;
    return !asList(req.excludeSupertypes).some((s) => supertypes.includes(s));
}

/** The land a land requirement is posed with: the first of
 *  {@link LAND_TARGET_CANDIDATES} it admits, or `null` when none does (a
 *  nonbasic land type: the requirement stays unposed). */
function landFor(req: TargetRequirement): string | null {
    for (let i = 0; i < LAND_TARGET_CANDIDATES.length; i++) {
        const name = LAND_TARGET_CANDIDATES[i];
        const def = tryGetCardByName(name);
        if (def && satisfiesLandClauses(def, req)) return name;
    }
    return null;
}

/** Does every basic land admit `req`? Then the holder's own lands — basics of
 *  its cost's colours — are already a legal target on its side. */
function admitsEveryBasic(req: TargetRequirement): boolean {
    return (
        asList(req.subtypeFilter).length === 0 &&
        req.supertypeOrProducesFilter === undefined &&
        asList(req.supertypeFilter).every((s) => s === "Basic") &&
        !asList(req.excludeSupertypes).includes("Basic")
    );
}

/** The land a land-targeting spell is cast at. The position's only lands are
 *  the holder's own (its cost), so with no land on the other side the one
 *  legal target is the holder's own mana: the Bot declines it, correctly, and
 *  the verdict read `never-chosen` about a position that never posed the
 *  question (issue #4262). A land destroyer is posed on the side where it is
 *  worth casting — the opponent's, or the holder's own for a boon. The land is
 *  the first candidate the requirement admits ({@link landFor}). On the
 *  holder's side its own basics stand in, unless the requirement narrows past
 *  them — "Enchant Mountain you control" on a white Aura, "Enchant snow land
 *  you control": then the land is posed there too, or the engine refuses a
 *  human the cast (CR 303.4a: no legal object to enchant). */
function landPose(
    def: CardDefinition,
    req: TargetRequirement,
    modeId: string | undefined
): TargetPose {
    const owner = favoursItsTarget(def, req, modeId) ? "me" : "opp";
    const land = landFor(req);
    // The opponent's side keeps its historical Forest when no candidate fits;
    // the holder's gains no land it cannot enchant or target.
    const name = owner === "opp" ? (land ?? TARGET_LAND) : land;
    const posed = owner === "opp" || !admitsEveryBasic(req);
    return {
        cards:
            posed && name !== null
                ? [{ name, owner, zone: "battlefield" }]
                : [],
        omitToughnessBoost: false,
        position: {},
    };
}

/** Is the spell's effect on its target a boon, so the holder casts it on ITS
 *  OWN creature rather than the opponent's? The Bot's own sign
 *  (`targetSlotBeneficence`), so the pose and the valuation cannot disagree;
 *  a requirement that says "you control" says the same thing outright. */
function favoursItsTarget(
    def: CardDefinition,
    req: TargetRequirement,
    modeId?: string,
    slot = 0
): boolean {
    return (
        namesOnlyYours(req) ||
        targetSlotBeneficence(expandDefinition(def), modeId, slot) ===
            "beneficial"
    );
}

/** The toughness the position's global enchantment (Castle) gives its
 *  controller's untapped creatures. */
const TOUGHNESS_BOOST = 2;

/** The literal damage the script deals to its first target — every
 *  `dealDamage` naming `{ target: 0 }` with a numeric amount, summed. A
 *  computed amount (X, a count, a ref) is not read: the pose cannot size it.
 *  An `if` with an `else` runs ONE branch, so it deals the smaller of the two:
 *  the damage the cast is sure of whatever the pose's creature turns out to be
 *  (1 to any creature, 4 only to a white or blue one). */
function damageToFirstTarget(node: unknown): number {
    if (Array.isArray(node))
        return node.reduce((n: number, c) => n + damageToFirstTarget(c), 0);
    if (node === null || typeof node !== "object") return 0;
    const record = node as Record<string, unknown>;
    if (record.op === "if" && record.else !== undefined)
        return Math.min(
            damageToFirstTarget(record.then),
            damageToFirstTarget(record.else)
        );
    const own =
        record.op === "dealDamage" &&
        typeof record.amount === "number" &&
        (record.to as { target?: unknown } | undefined)?.target === 0
            ? record.amount
            : 0;
    return (
        own +
        Object.values(record).reduce(
            (n: number, c) => n + damageToFirstTarget(c),
            0
        )
    );
}

/**
 * CR 704.5g — does the toughness boost ALONE keep the opposing creature the
 * spell is cast at alive through the damage its script deals it? Then the
 * damage is a toughness ceiling exactly like "toughness N or less": with the
 * boost the spell kills nothing, the Bot rightly holds it, and the verdict
 * reads `never-chosen` about a position that never posed the removal. A
 * requirement that can also name an enchantment keeps the boost: the
 * enchantment filler is its target.
 */
function boostOutlastsDamage(
    def: CardDefinition,
    target: CardDefinition["targetRequirement"],
    later: readonly TargetRequirement[],
    effects: unknown,
    modeId: string | undefined
): boolean {
    const req = creatureRequirement(target);
    if (!req || favoursItsTarget(def, req, modeId)) return false;
    const groups = [req].concat(later);
    if (groups.some((g) => asList(g.type).includes("Enchantment")))
        return false;
    const toughness = creatureFor(req)?.toughness;
    if (typeof toughness !== "number") return false;
    const damage = damageToFirstTarget(effects);
    return damage >= toughness && damage < toughness + TOUGHNESS_BOOST;
}

/**
 * CR 704.5g — the requirement the spell is posed with when its literal damage
 * to an opposing creature is below the printed toughness of the body
 * {@link creatureFor} would seat. That damage destroys nothing in the position,
 * so the Bot rightly holds the spell and the verdict reads `never-chosen` about
 * a position that never posed the removal. The damage is a toughness ceiling
 * like "toughness N or less", and it is posed as one: the body is a creature
 * the damage kills, with no toughness boost. Otherwise `target` is returned
 * unchanged. A requirement that can also name an enchantment is left as it is,
 * because the enchantment filler is its target.
 */
function damageCeilingRequirement(
    def: CardDefinition,
    target: CardDefinition["targetRequirement"],
    later: readonly TargetRequirement[],
    effects: unknown,
    modeId: string | undefined
): CardDefinition["targetRequirement"] {
    const req = creatureRequirement(target);
    if (!req || favoursItsTarget(def, req, modeId)) return target;
    const groups = [req].concat(later);
    if (groups.some((g) => asList(g.type).includes("Enchantment")))
        return target;
    const toughness = creatureFor(req)?.toughness;
    const damage = damageToFirstTarget(effects);
    if (typeof toughness !== "number" || damage <= 0 || damage >= toughness)
        return target;
    const max = Math.min(damage, req.toughnessFilter?.max ?? damage);
    const capped: TargetRequirement = {
        ...req,
        toughnessFilter: { ...req.toughnessFilter, max },
    };
    return creatureFor(capped) === null ? target : capped;
}

/** Does the spell's script raise a creature's power or toughness with a
 *  literal amount — the shape of a combat trick? (A `negate`d or computed
 *  amount is not read: it is not a trick the pose can size.) */
function raisesStats(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(raisesStats);
    if (node === null || typeof node !== "object") return false;
    const record = node as Record<string, unknown>;
    const up = (v: unknown): boolean => typeof v === "number" && v > 0;
    return (
        (record.op === "pump" && (up(record.power) || up(record.toughness))) ||
        Object.values(record).some(raisesStats)
    );
}

/** CR 615.7 — does the script put a damage shield on its first target
 *  ("prevent the next N damage that would be dealt to any target")? The shield
 *  absorbs only damage that is about to be dealt, so like a pump it is worth
 *  something in a declared combat and nothing in a main phase. */
function shieldsFirstTarget(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(shieldsFirstTarget);
    if (node === null || typeof node !== "object") return false;
    const record = node as Record<string, unknown>;
    return (
        (record.op === "preventDamage" &&
            (record.to as { target?: unknown } | undefined)?.target === 0) ||
        Object.values(record).some(shieldsFirstTarget)
    );
}

/** The requirement a combat trick is posed with: a creature spell's, or a
 *  single "any target" one — CR 115.4: a creature is among what it can
 *  name, and the shield's holder names its own blocked attacker. */
function trickRequirement(
    req: CardDefinition["targetRequirement"]
): TargetRequirement | null {
    const creature = creatureRequirement(req);
    if (creature) return creature;
    if (!req || Array.isArray(req)) return null;
    return asList(req.type).includes("any") ? req : null;
}

/** Is the spell an instant that raises its one target creature's stats, or
 *  shields it from damage — a combat trick? Its value lies in a declared
 *  combat, so a main phase with no combat in it never poses the question and
 *  the Bot rightly passes: the verdict read `never-chosen` about a timing the
 *  position did not offer. */
function isCombatTrick(def: CardDefinition, req: TargetRequirement): boolean {
    return (
        def.types.includes("Instant") &&
        favoursItsTarget(def, req) &&
        (raisesStats(def.effects) || shieldsFirstTarget(def.effects))
    );
}

/** The holder's plain creature attacks and the opponent's blocks it: the
 *  declare-blockers step, where the holder holds priority with the trick that
 *  decides the combat. Both are the position's own bodies. */
const TRICK_COMBAT: TargetPose["position"] = {
    phase: "DECLARE_BLOCKERS",
    activePlayer: "me",
    priority: "me",
    combat: {
        attackers: [BASE_CREATURE],
        confirmed: true,
        blockers: [{ blocker: BASE_CREATURE, blocking: [0] }],
        blockersConfirmed: true,
    },
};

/**
 * The declared combat a combat trick is posed in, or `null` when `def` is not
 * one. It is a THIRD window, tried only after both main phases passed the card
 * over (`playSeat`): a trick some position already plays there must not lose
 * that position, and one a main phase never poses (a pump has nothing to pump
 * before blockers) gets the combat it is worth casting in.
 */
export function combatTrickPosition(
    def: CardDefinition
): TargetPose["position"] | null {
    const req = trickRequirement(def.targetRequirement);
    if (req && !narrows(req) && isCombatTrick(def, req)) return TRICK_COMBAT;
    return massPumpTrickPose(def)?.position ?? null;
}

/** A mass pump of the holder's own creatures: the filter its members match,
 *  and the literal toughness it adds to each of them. */
interface OwnMassPump {
    readonly filter: PermanentFilter | undefined;
    readonly toughness: number;
}

/** A literal string or list of them — never a dynamic `{ ref }` read. */
function isLiteralList(value: unknown): value is string | string[] {
    return (
        typeof value === "string" ||
        (Array.isArray(value) && value.every((v) => typeof v === "string"))
    );
}

/** CR 105.2 / CR 205.3 — the filter a mass pump's members match:
 *  `sweepPermanentFilter`'s literal mapping, plus the "nongreen" / "other than
 *  Zombies" exclusions a split pump ("Zombies get +2/+1, other creatures
 *  +1/+1") names its second half with. `null` when any part is unreadable. */
function pumpFilter(
    filter: EffectCardFilter | undefined
): PermanentFilter | undefined | null {
    if (filter === undefined) return undefined;
    const { excludeColor, excludeSubtype, ...rest } = filter;
    if (excludeColor !== undefined && !isLiteralList(excludeColor)) return null;
    if (excludeSubtype !== undefined && !isLiteralList(excludeSubtype))
        return null;
    const read = sweepPermanentFilter(rest);
    if (read === UNREADABLE_SWEEP_FILTER) return null;
    return {
        ...read,
        ...(excludeColor === undefined
            ? {}
            : {
                  excludeColors:
                      excludeColor as PermanentFilter["excludeColors"],
              }),
        ...(excludeSubtype === undefined
            ? {}
            : { excludeSubtypes: excludeSubtype }),
    };
}

/** The largest literal toughness a `pump` under `node` adds. */
function toughnessRaise(node: unknown): number {
    if (Array.isArray(node))
        return node.reduce((m: number, n) => Math.max(m, toughnessRaise(n)), 0);
    if (node === null || typeof node !== "object") return 0;
    const record = node as Record<string, unknown>;
    const own =
        record.op === "pump" && typeof record.toughness === "number"
            ? Math.max(0, record.toughness)
            : 0;
    return Object.values(record).reduce(
        (m: number, n) => Math.max(m, toughnessRaise(n)),
        own
    );
}

/** CR 613.4c — the mass pumps of the holder's own creatures in the SPELL
 *  script: each `forEach` over the holder's battlefield
 *  (`controller: "controller"`) whose body raises a stat by a literal amount
 *  and whose filter {@link pumpFilter} reads. */
function ownMassPumps(def: CardDefinition): OwnMassPump[] {
    const found: OwnMassPump[] = [];
    const visit = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (node === null || typeof node !== "object") return;
        const record = node as Record<string, unknown>;
        const select = record.select as EffectForEachSelector | undefined;
        if (
            record.op === "forEach" &&
            select?.set === "permanents" &&
            select.controller === "controller" &&
            raisesStats(record.effects)
        ) {
            const filter = pumpFilter(select.filter);
            if (filter !== null)
                found.push({
                    filter,
                    toughness: toughnessRaise(record.effects),
                });
        }
        Object.values(record).forEach(visit);
    };
    visit(def.effects);
    return found;
}

/** Does `filter` admit the printed `body` — a creature on its controller's
 *  battlefield, read by the same matcher the `forEach` resolves with? */
function admits(
    filter: PermanentFilter | undefined,
    body: CardDefinition
): boolean {
    return (
        body.types.includes("Creature") &&
        (filter === undefined ||
            matchesPermanentFilter(
                {
                    id: body.id,
                    types: body.types,
                    subtypes: body.subtypes ?? [],
                    supertypes: body.supertypes ?? [],
                    colors: getCardColors(body),
                    staticAbilities: body.staticAbilities ?? [],
                },
                filter
            ))
    );
}

/** CR 510.1 + CR 704.5g — is `body` an attacker the base creature's block
 *  kills unpumped, and the pumps that reach it save? Every pump admitting it
 *  adds its toughness (two clauses can both name one body). */
function pumpTurnsTheBlock(
    pumps: readonly OwnMassPump[],
    body: CardDefinition,
    blockerPower: number
): boolean {
    if (typeof body.toughness !== "number") return false;
    let raise = 0;
    for (let i = 0; i < pumps.length; i++)
        if (admits(pumps[i].filter, body)) raise += pumps[i].toughness;
    return (
        body.toughness <= blockerPower && body.toughness + raise > blockerPower
    );
}

const plainCreatureCache = new Map<string, CardDefinition | null>();

/** The first plain catalogue creature by name (a card a spec can place by
 *  name, no defender) that `accepts` takes, or `null`. Cached under `key`,
 *  which must name everything `accepts` reads: the registry scan is the
 *  cost. */
function firstPlainCreature(
    key: string,
    accepts: (def: CardDefinition) => boolean
): CardDefinition | null {
    const cached = plainCreatureCache.get(key);
    if (cached !== undefined) return cached;
    let found: CardDefinition | null = null;
    // oxlint-disable-next-line tolaria/no-for-of -- an iterable or generator, not an array (issue #10126)
    for (const def of registeredDefinitions()) {
        if (def.id.startsWith(SWEEP_ID_PREFIX)) continue;
        if (tryGetCardByName(def.name)?.id !== def.id) continue;
        if (plainRank(def) !== 0) continue;
        if (!accepts(def)) continue;
        if (found === null || def.name < found.name) found = def;
    }
    plainCreatureCache.set(key, found);
    return found;
}

/** The attacker a mass pump saves from the base creature's block
 *  ({@link pumpTurnsTheBlock}): the base creature when it is one, else the
 *  first plain catalogue creature by name. `null` when no body is — a pump of
 *  power alone turns no block. */
function pumpedAttacker(pumps: readonly OwnMassPump[]): CardDefinition | null {
    const base = tryGetCardByName(BASE_CREATURE);
    if (base === null || typeof base.power !== "number") return null;
    const blockerPower = base.power;
    if (pumpTurnsTheBlock(pumps, base, blockerPower)) return base;
    return firstPlainCreature(`pump:${JSON.stringify(pumps)}`, (def) =>
        pumpTurnsTheBlock(pumps, def, blockerPower)
    );
}

/**
 * CR 613.4c + CR 509.1 — the declared combat an instant that pumps the
 * holder's OWN creatures (a `forEach` over its battlefield, "white creatures
 * you control get +2/+2") is posed in, or `null` when `def` is not one. It is
 * the combat trick {@link combatTrickPosition} poses for a targeted pump,
 * minus the target: in a main phase the holder's surplus of attackers already
 * wins, so pumping them and holding the card tie and the Bot rightly keeps
 * the card. Here the holder's attacker is blocked by the opponent's plain
 * creature and the two trade unless the pump lands. The attacker is one the
 * pump's filter admits — a colour or a creature type the base creature lacks
 * gets a plain body that carries it, on the holder's side.
 */
export function massPumpTrickPose(def: CardDefinition): TargetPose | null {
    // A targeted pump is {@link combatTrickPosition}'s own trick.
    if (!def.types.includes("Instant") || def.targetRequirement !== undefined)
        return null;
    const pumps = ownMassPumps(def);
    if (pumps.length === 0) return null;
    const attacker = pumpedAttacker(pumps);
    if (attacker === null) return null;
    const cards: ScenarioCard[] =
        attacker.name === BASE_CREATURE
            ? []
            : [{ name: attacker.name, owner: "me", zone: "battlefield" }];
    return {
        cards,
        // Castle gives the UNTAPPED blocker +0/+2 (and the attacker, which the
        // pose declares without tapping): a +1/+1 then kills nothing and saves
        // nothing. Without it the bodies trade, and the pump turns the trade.
        omitToughnessBoost: true,
        position: {
            ...TRICK_COMBAT,
            combat: {
                attackers: [attacker.name],
                confirmed: true,
                blockers: [{ blocker: BASE_CREATURE, blocking: [0] }],
                blockersConfirmed: true,
            },
        },
    };
}

/** The opponent's plain creature attacks the holder, who holds priority in the
 *  declare-attackers step (CR 508.1, CR 117.1a): the moment an instant-speed
 *  creature is cast to block. */
const FLASH_AMBUSH: TargetPose["position"] = {
    phase: "DECLARE_ATTACKERS",
    activePlayer: "opp",
    priority: "me",
    combat: { attackers: [BASE_CREATURE], confirmed: true },
};

/**
 * The declared attack a flash creature is posed against, or `null` when `def`
 * is not one. A FOURTH window, tried only after both main phases passed the
 * card over (`playSeat`), like {@link combatTrickPosition}: in a main phase
 * holding a flash creature and casting it are the same play a turn later, so
 * the search sees a tie there; against an attacker it is not one, since the
 * creature cast now can block and win the combat (a flash creature is cast
 * any time its controller could cast an instant, CR 702.8a).
 */
export function flashAmbushPosition(
    def: CardDefinition
): TargetPose["position"] | null {
    return def.types.includes("Creature") &&
        (def.staticAbilities ?? []).includes("flash") &&
        def.targetRequirement === undefined
        ? FLASH_AMBUSH
        : null;
}

/**
 * CR 509.1 + CR 510.1 — the blocked attack an answer to the OPPONENT's
 * attacking creature is posed in, or `null` when `def` is not one (issue
 * #5816). The requirement's own pose holds the attack before blocks, where the
 * holder still has a blocker to declare and the Bot rightly keeps an answer it
 * can cast once the block is known: a shield on the attacker's damage
 * (Warning) is worth a card only when that damage would kill something. Here
 * the opponent's bigger creature attacks and the holder's plain creature
 * blocks it, so the answer has a loss to turn. A FIFTH window, tried only
 * after every earlier one passed the card over (`playSeat`), like
 * {@link combatTrickPosition} — the mirror of the holder-side attacker pose
 * in `requirementPose`.
 */
export function blockedAttackPose(def: CardDefinition): TargetPose | null {
    const req = creatureRequirement(def.targetRequirement);
    if (!req || !asList(req.combatRoleFilter).includes("attacking"))
        return null;
    if (favoursItsTarget(def, req)) return null;
    const body = creatureFor(req);
    if (body === null) return null;
    const attacker = body.name === BASE_CREATURE ? SAVED_ATTACKER : body.name;
    const pose: TargetPose = {
        cards: [{ name: attacker, owner: "opp", zone: "battlefield" }],
        // Castle gives the holder's UNTAPPED blocker +0/+2, and a 2/4 survives
        // the 3/3: the block would cost nothing for the answer to turn.
        omitToughnessBoost: true,
        position: {
            phase: "DECLARE_BLOCKERS",
            activePlayer: "opp",
            priority: "me",
            combat: {
                attackers: [attacker],
                confirmed: true,
                blockers: [{ blocker: BASE_CREATURE, blocking: [0] }],
                blockersConfirmed: true,
            },
        },
    };
    return withLaterCombatants(
        pose,
        def.targetRequirement,
        def.additionalTargetRequirements ?? []
    );
}

/**
 * CR 701.21 + CR 508.1 — the declared attack an edict over ATTACKING creatures
 * is posed against, or `null` when `def` is not one ("target player sacrifices
 * an attacking creature"). It shares the flash ambush's window
 * ({@link flashAmbushPosition}): no main phase holds an attacker, so the
 * spell has nothing to make the target player sacrifice there, and the Bot
 * rightly keeps it until the opponent's attack is declared.
 */
export function attackEdictPosition(
    def: CardDefinition
): TargetPose["position"] | null {
    const targetsPlayer = def.targetRequirement?.type === "player";
    const edictsAttacker = (node: unknown): boolean => {
        if (Array.isArray(node)) return node.some(edictsAttacker);
        if (node === null || typeof node !== "object") return false;
        const record = node as Record<string, unknown>;
        const filter = record.filter as { isAttacking?: unknown } | undefined;
        const player = record.player as { target?: unknown } | undefined;
        return (
            (record.op === "choice" &&
                record.kind === "sacrifice-permanents" &&
                record.zone === "battlefield" &&
                player?.target !== undefined &&
                filter?.isAttacking === true) ||
            Object.values(record).some(edictsAttacker)
        );
    };
    return targetsPlayer && edictsAttacker(def.effects) ? FLASH_AMBUSH : null;
}

/** The literal power a sorcery's script adds to its one target creature, when
 *  the script is that pump and nothing else; `null` for any other spell. */
function soleSorceryPumpPower(def: CardDefinition): number | null {
    const [only, ...rest] = def.effects ?? [];
    if (!def.types.includes("Sorcery") || !only || rest.length > 0) return null;
    const power = (only as { power?: unknown }).power;
    return only.op === "pump" && typeof power === "number" && power > 0
        ? power
        : null;
}

/**
 * The race a sorcery pump is posed in (issue #4270). A pump has nothing to
 * pay for until its creature attacks, and the same main phase goes on to make
 * that attack; the generated position (level bodies, a full life total) never
 * shows the search a swing the pump decides, so the Bot rightly keeps the
 * card. Here the opponent is at as much life as the pump adds power — out of
 * reach of the base creature (Grizzly Bears, power 2) alone, within reach of
 * the pumped one — and the holder has a spare body to attack beside it.
 * `null` when `def` is not a pump of the holder's own creature.
 */
export function sorceryPumpRace(
    def: CardDefinition
): { cards: ScenarioCard[]; life: { opp: number } } | null {
    const req = creatureRequirement(def.targetRequirement);
    const power = soleSorceryPumpPower(def);
    if (!req || narrows(req) || power === null || !favoursItsTarget(def, req))
        return null;
    return {
        cards: [{ name: BASE_CREATURE, owner: "me", zone: "battlefield" }],
        life: { opp: power },
    };
}

/** The opponent's life in the life-gain race: within reach of one swing of the
 *  holder's base creature (Grizzly Bears, power 2), so the holder only has to
 *  live through one opposing attack for the gain to win the race. */
const LIFE_GAIN_RACE_OPP_LIFE = 2;

/** Is `def` a sorcery whose whole script is the controller gaining life? */
function isSorceryLifeGain(def: CardDefinition): boolean {
    const [only, ...rest] = def.effects ?? [];
    return (
        def.types.includes("Sorcery") &&
        only !== undefined &&
        rest.length === 0 &&
        only.op === "gainLife" &&
        (only as { player?: unknown }).player === "controller"
    );
}

/**
 * The race a life-gain sorcery is posed in. Life pays only when it is
 * scarce: at a full life total the Bot rightly keeps the card, so the holder
 * is one point from dead against a board that outnumbers its blockers (the
 * position's own opposing bodies plus two more plain creatures), and the
 * opponent is one swing from dead, so surviving the attack the pass does not
 * is worth the game. `null` when `def` is not a sorcery that only gains its controller life.
 */
export function sorceryLifeGainRace(
    def: CardDefinition
): { cards: ScenarioCard[]; life: { me: number; opp: number } } | null {
    if (!isSorceryLifeGain(def)) return null;
    return {
        cards: [
            {
                name: BASE_CREATURE,
                owner: "opp",
                zone: "battlefield",
                count: 2,
            },
        ],
        life: { me: 1, opp: LIFE_GAIN_RACE_OPP_LIFE },
    };
}

/** A tap sweep of the spell script: the filter its `forEach` members match,
 *  and whether the holder's own creatures are among them (no `controller`:
 *  every player's battlefield). */
type TapSweep = {
    readonly filter: PermanentFilter | undefined;
    readonly reachesHolder: boolean;
};

/** Does `node` tap the `forEach`'s iterated permanent (`$each`)? */
function tapsEach(node: unknown): boolean {
    if (Array.isArray(node)) return node.some(tapsEach);
    if (node === null || typeof node !== "object") return false;
    const record = node as Record<string, unknown>;
    return (
        (record.op === "tapUntap" &&
            record.action === "tap" &&
            (record.target as { ref?: unknown } | undefined)?.ref ===
                "$each") ||
        Object.values(record).some(tapsEach)
    );
}

/** CR 701.26a — the tap sweeps in the SPELL script: each `forEach` over a
 *  battlefield that is every player's or the opponent's, whose body taps the
 *  iterated permanent, and whose filter {@link pumpFilter} reads. */
function tapSweeps(def: CardDefinition): TapSweep[] {
    const found: TapSweep[] = [];
    const visit = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (node === null || typeof node !== "object") return;
        const record = node as Record<string, unknown>;
        const select = record.select as EffectForEachSelector | undefined;
        if (
            record.op === "forEach" &&
            select?.set === "permanents" &&
            (sweepScope(select) === undefined ||
                sweepScope(select) === "opponent") &&
            tapsEach(record.effects)
        ) {
            const filter = pumpFilter(select.filter);
            if (filter !== null)
                found.push({
                    filter,
                    reachesHolder: sweepScope(select) === undefined,
                });
        }
        Object.values(record).forEach(visit);
    };
    visit(def.effects);
    return found;
}

/**
 * The race a sorcery that taps creatures en masse is posed in. A tap is worth
 * something only before the attack it clears (CR 509.1a: a blocker must be
 * untapped), and the creatures untap in their controller's next untap step;
 * on the generated board (level bodies, a full life total) the sweep taps the
 * holder's attackers with the opponent's blockers, and the Bot rightly keeps
 * the card. Here the holder has an attacker the sweep leaves untapped (a
 * plain creature its filter does not admit, when the holder's side is swept
 * too), every opposing creature is one it taps, and the opponent is at as
 * much life as that attacker's power: blocked without the card, lethal with
 * it. `null` when `def` is not such a sorcery, when a creature in
 * `opposingCreatures` (the position's own opposing bodies) escapes every
 * sweep, or when no plain creature escapes it.
 */
export function sorceryTapSweepRace(
    def: CardDefinition,
    opposingCreatures: readonly string[]
): { cards: ScenarioCard[]; life: { opp: number } } | null {
    if (!def.types.includes("Sorcery")) return null;
    const sweeps = tapSweeps(def);
    if (sweeps.length === 0) return null;
    const tapped = (body: CardDefinition): boolean =>
        sweeps.some((s) => admits(s.filter, body));
    for (let i = 0; i < opposingCreatures.length; i++) {
        const body = tryGetCardByName(opposingCreatures[i]);
        if (body === null || !tapped(body)) return null;
    }
    const escapes = (body: CardDefinition): boolean =>
        typeof body.power === "number" &&
        body.power > 0 &&
        !sweeps.some((s) => s.reachesHolder && admits(s.filter, body));
    const base = tryGetCardByName(BASE_CREATURE);
    const attacker =
        base !== null && escapes(base)
            ? base
            : firstPlainCreature(`tap:${JSON.stringify(sweeps)}`, escapes);
    if (attacker === null || typeof attacker.power !== "number") return null;
    return {
        cards: [{ name: attacker.name, owner: "me", zone: "battlefield" }],
        life: { opp: attacker.power },
    };
}

export type TargetPose = {
    readonly cards: readonly ScenarioCard[];
    /** The position's global enchantment gives its controller's untapped
     *  creatures +0/+2, which puts every body over a "toughness N or less"
     *  ceiling: a requirement that has one is posed without it. */
    readonly omitToughnessBoost: boolean;
    readonly position: Pick<
        ScenarioSpec,
        "phase" | "activePlayer" | "priority" | "combat"
    >;
};

const NO_POSE: TargetPose = {
    cards: [],
    omitToughnessBoost: false,
    position: {},
};

/** Does the requirement narrow the target beyond "a creature" — i.e. is the
 *  position's plain creature possibly not enough? */
function narrows(req: TargetRequirement): boolean {
    return (
        req.powerFilter !== undefined ||
        req.powerBelowSource === true ||
        req.toughnessFilter !== undefined ||
        req.totalPowerToughnessFilter !== undefined ||
        req.powerOrToughnessFilter !== undefined ||
        req.colorFilter !== undefined ||
        req.colorFilterAny !== undefined ||
        req.colorCountFilter !== undefined ||
        req.subtypeFilter !== undefined ||
        req.supertypeFilter !== undefined ||
        req.tappedFilter !== undefined ||
        req.mvFilter !== undefined ||
        req.mvBelowEventObject === true ||
        req.requireAbility !== undefined ||
        req.combatRoleFilter !== undefined
    );
}

/**
 * The creature and, when the requirement names a combat role, the declared
 * combat that make `def` castable; seats are the position's own (`"me"` is
 * the holder). The card's ETB Abilities (CR 603.6a) are posed like its own
 * spell: their target requirements name what the position must hold for the
 * trigger to be worth putting on the stack, and a look-and-distribute one
 * names what the library must hold for the look to find something (issue
 * #4904).
 */
export function targetPose(def: CardDefinition): TargetPose {
    const own = spellPose(def);
    const etb = etbAbilityScripts(def).map((script) => spellPose(script));
    const poses = [own].concat(etb);
    return {
        cards: poses.flatMap((p) => p.cards).concat(etbLibraryCards(def)),
        omitToughnessBoost: poses.some((p) => p.omitToughnessBoost),
        // The combat a target's role names is the SPELL's: a creature is cast
        // in a main phase, so an ETB Ability's combat window would be one the
        // card cannot be cast in.
        position: own.position,
    };
}

/** The pose of `def`'s own target requirement(s) — a spell's, or an ETB
 *  Ability's script wearing the card's identity ({@link etbAbilityScripts}). */
function spellPose(def: CardDefinition): TargetPose {
    const modes = def.targetRequirement ? [] : (def.modes ?? []);
    if (modes.length === 0)
        return withDamageCeiling(
            withLaterBodies(
                withLaterCombatants(
                    requirementPose(
                        def,
                        damageCeilingRequirement(
                            def,
                            def.targetRequirement,
                            def.additionalTargetRequirements ?? [],
                            def.effects,
                            undefined
                        ),
                        undefined
                    ),
                    def.targetRequirement,
                    def.additionalTargetRequirements ?? []
                ),
                def,
                def.additionalTargetRequirements ?? [],
                undefined
            ),
            boostOutlastsDamage(
                def,
                def.targetRequirement,
                def.additionalTargetRequirements ?? [],
                def.effects,
                undefined
            )
        );
    // A modal spell states its targets per mode (CR 700.2a): the position holds
    // what EACH mode needs, so whichever the Bot picks has a legal target
    // (issue #4268). A combat a mode's role names is the first such mode's.
    const poses = modes.map((m) =>
        withDamageCeiling(
            withLaterBodies(
                withLaterCombatants(
                    requirementPose(
                        def,
                        damageCeilingRequirement(
                            def,
                            m.targetRequirement,
                            m.additionalTargetRequirements ?? [],
                            m.effects,
                            m.id
                        ),
                        m.id
                    ),
                    m.targetRequirement,
                    m.additionalTargetRequirements ?? []
                ),
                def,
                m.additionalTargetRequirements ?? [],
                m.id
            ),
            boostOutlastsDamage(
                def,
                m.targetRequirement,
                m.additionalTargetRequirements ?? [],
                m.effects,
                m.id
            )
        )
    );
    return {
        cards: poses.flatMap((p) => p.cards),
        omitToughnessBoost: poses.some((p) => p.omitToughnessBoost),
        position: poses.find((p) => p.position.phase)?.position ?? {},
    };
}

/** `pose`, left without the toughness boost when the spell's damage is a
 *  ceiling the boost lifts its target over ({@link boostOutlastsDamage}). */
function withDamageCeiling(pose: TargetPose, ceiling: boolean): TargetPose {
    return ceiling && !pose.omitToughnessBoost
        ? { ...pose, omitToughnessBoost: true }
        : pose;
}

/**
 * CR 603.6a — each ETB Ability of `def` that announces a target, as a
 * definition: the card's own, with the ability's script, target requirement
 * and modes standing where the spell's would, so every spell rule below
 * (the Bot's own beneficence sign, an untap, a narrowing requirement) reads
 * the ability unchanged. Read off the expanded abilities by the head each
 * keeps ({@link etbAbilities}): the caller may hand this module either form,
 * and a hand-written card's own enters trigger counts like a compiled one's.
 */
export function etbAbilityScripts(def: CardDefinition): CardDefinition[] {
    const scripts: CardDefinition[] = [];
    const tList = etbAbilities(def);
    for (let i = 0; i < tList.length; i++) {
        const t = tList[i];
        if (!t.targetRequirement && !(t.modes ?? []).length) continue;
        scripts.push({
            ...def,
            subtypes: [],
            effects: t.effects,
            targetRequirement: t.targetRequirement,
            additionalTargetRequirements: t.additionalTargetRequirements,
            modes: t.modes,
        });
    }
    return scripts;
}

/**
 * Does a target requirement of `def` — its own, a mode's, or an ETB
 * Ability's ({@link etbAbilityScripts}) — keep only graveyard cards put there
 * THIS turn (`TargetRequirement.putIntoGraveyardThisTurn`)? The position's
 * graveyards are built, not filled by play, so no card in them wears the stamp
 * and such a requirement finds no legal target (CR 115.1, CR 603.3d): the
 * caller stamps them instead. The scenario spec has no field for the stamp,
 * which is why this is a predicate and not a {@link TargetPose}.
 */
export function wantsGraveyardThisTurn(def: CardDefinition): boolean {
    const defs = [def].concat(etbAbilityScripts(def));
    for (let i = 0; i < defs.length; i++) {
        const d = defs[i];
        const reqs = [d.targetRequirement]
            .concat(d.additionalTargetRequirements ?? [])
            .concat((d.modes ?? []).map((m) => m.targetRequirement))
            .flat();
        if (reqs.some((r) => r?.putIntoGraveyardThisTurn === true)) return true;
    }
    return false;
}

/** Every `lookDistribute` the controller's ETB Abilities run whose kept cards
 *  a literal subtype restricts, as the subtypes. */
function etbLookedForSubtypes(def: CardDefinition): string[] {
    const found: string[] = [];
    const visit = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (node === null || typeof node !== "object") return;
        const record = node as Record<string, unknown>;
        const subtype = (record.filter as { subtype?: unknown } | undefined)
            ?.subtype;
        if (
            record.op === "lookDistribute" &&
            record.player === "controller" &&
            typeof subtype === "string"
        )
            found.push(subtype);
        Object.values(record).forEach(visit);
    };
    const tList = etbAbilities(def);
    for (let i = 0; i < tList.length; i++) visit(tList[i].effects);
    return found;
}

/** The library an ETB look-and-distribute ("reveal the top four cards, put all
 *  Goblin cards among them into your hand") finds something in: plain
 *  creatures of the subtype it keeps, many of them (the generated library is
 *  basic lands, which a look takes nothing from). A subtype no plain catalogue
 *  creature has seeds nothing. */
function etbLibraryCards(def: CardDefinition): ScenarioCard[] {
    return etbLookedForSubtypes(def).flatMap((subtype) => {
        const body = creatureFor({
            type: "Creature",
            count: 1,
            subtypeFilter: subtype,
        });
        return body === null
            ? []
            : [
                  {
                      name: body.name,
                      owner: "me" as const,
                      zone: "library" as const,
                      position: 1,
                      count: LOOKED_FOR_CARDS,
                  },
              ];
    });
}

/** An "untap all creatures you control" sweep: a `forEach` over the
 *  controller's creatures whose body untaps the iterated permanent. */
function untapsOwnCreatures(op: EffectOp): boolean {
    if (op.op !== "forEach") return false;
    const select = op.select as {
        controller?: unknown;
        filter?: { type?: unknown };
    };
    return (
        select.controller === "controller" &&
        select.filter?.type === "Creature" &&
        op.effects.some((e) => e.op === "tapUntap" && e.action === "untap")
    );
}

/**
 * A spell that untaps an announced target (or every creature its controller
 * has) needs something TAPPED to untap
 * (CR 701.26b — an untapped permanent does not untap). The position seeds only
 * untapped permanents, so the effect changes nothing in it and passing is the
 * right play; the pose gives the holder a tapped body of its own, the thing an
 * untap is worth casting on (issue #4288). `null` when `def` untaps no
 * announced target.
 */
function untapPose(def: CardDefinition): TargetPose | null {
    const untaps = (def.effects ?? []).some(
        (e) =>
            (e.op === "tapUntap" &&
                e.action === "untap" &&
                typeof (e.target as { target?: unknown }).target ===
                    "number") ||
            untapsOwnCreatures(e)
    );
    if (!untaps) return null;
    return {
        cards: [
            {
                name: BASE_CREATURE,
                owner: "me",
                zone: "battlefield",
                tapped: true,
            },
        ],
        omitToughnessBoost: false,
        position: {},
    };
}

/** The opposing creature an exchange of control is posed against: an 8/8,
 *  worth more than any body the exchange hands over, so trading for it is an
 *  outcome the holder can want. Against the position's plain creature the
 *  exchange is a downgrade and passing is the right play. */
const EXCHANGE_PRIZE = "Force of Nature";

/** Does `ops` (or any script nested in it) run a `gainControl` on `$source`
 *  (the card hands itself over) beside one on an announced target (it takes
 *  that permanent) — an exchange of control (CR 701.12)? */
function exchangesControl(ops: readonly EffectOp[]): boolean {
    let gives = false;
    let takes = false;
    const walk = (list: readonly EffectOp[]): void => {
        for (let i = 0; i < list.length; i++) {
            const op = list[i];
            if (op.op === "gainControl") {
                const target = op.target as { ref?: unknown; target?: unknown };
                if (target.ref === "$source") gives = true;
                else if (typeof target.target === "number") takes = true;
            }
            const childList = childOpArrays(op);
            for (let j = 0; j < childList.length; j++) {
                const child = childList[j];
                walk(child);
            }
        }
    };
    walk(ops);
    return gives && takes;
}

/**
 * CR 701.12 — an exchange of control with the card itself hands the opponent
 * the card's own body for theirs. In the position's plain-creature board that
 * is a downgrade (the card is the better body), and passing is the right
 * play; the pose gives the opponent a creature worth more than the card, the
 * thing an exchange is worth casting for. `null` when `def` exchanges nothing.
 */
function exchangePose(def: CardDefinition): TargetPose | null {
    if (!exchangesControl(def.effects ?? [])) return null;
    return {
        cards: [{ name: EXCHANGE_PRIZE, owner: "opp", zone: "battlefield" }],
        omitToughnessBoost: false,
        position: {},
    };
}

/** The opposing creature a pair-split spell is posed against: a 6/4 with
 *  nothing else to it, worth more than the growth the split hands the pair's
 *  other member, so removing it is an outcome the holder can want. */
const SPLIT_PRIZE = "Craw Wurm";

/** Does `ops` (or any script nested in it) both take a permanent off the
 *  battlefield (a `destroy`, an `exile`, a `moveZone` anywhere else) and grow
 *  a creature (`+1/+1` counters added, or a literal raise)? */
function removesAndGrows(ops: readonly EffectOp[]): boolean {
    let removes = false;
    let grows = false;
    const walk = (list: readonly EffectOp[]): void => {
        for (let i = 0; i < list.length; i++) {
            const op = list[i];
            if (
                op.op === "destroy" ||
                op.op === "exile" ||
                (op.op === "moveZone" && op.to !== "battlefield")
            )
                removes = true;
            if (
                (op.op === "counters" &&
                    op.action === "add" &&
                    op.counter === "+1/+1") ||
                raisesStats(op)
            )
                grows = true;
            const childList = childOpArrays(op);
            for (let j = 0; j < childList.length; j++) walk(childList[j]);
        }
    };
    walk(ops);
    return removes && grows;
}

/**
 * A spell that announces a fixed two or more creature targets, removes one
 * and grows another ("exile one of those creatures and put two +1/+1 counters
 * on the other") splits the pair between a loss and a gain. Against the
 * position's two plain fillers the split trades the opponent a body for a
 * bigger one, and passing is the right play; the pose gives the opponent a
 * creature worth more than the growth, the thing the split is cast to remove.
 * `null` when `def` announces fewer than two creatures, a range or an X
 * count ("up to two" may announce one), or splits nothing.
 */
function pairSplitPose(
    def: CardDefinition,
    req: TargetRequirement | null
): TargetPose | null {
    const count = req?.count;
    if (typeof count !== "number" || count < 2) return null;
    if (!removesAndGrows(def.effects ?? [])) return null;
    return {
        cards: [{ name: SPLIT_PRIZE, owner: "opp", zone: "battlefield" }],
        omitToughnessBoost: false,
        position: {},
    };
}

/** An artifact, for artifact targets: each side of the generated position
 *  holds one. NOT a noncreature one: Ornithopter is an artifact CREATURE, so
 *  a surplus of it is a surplus of bodies too. */
export const FILLER_ARTIFACT = "Ornithopter";
/** A global enchantment, for enchantment targets: each side holds one. It
 *  gives its controller's untapped creatures +0/+2, so it is not inert to a
 *  toughness shrink and the shrink pose leaves it out. */
export const FILLER_ENCHANTMENT = "Castle";
/** The filler each side of the position already holds one of, by the type a
 *  plain battlefield requirement names. */
const PAIR_FILLER: Readonly<Record<string, string>> = {
    Creature: BASE_CREATURE,
    Artifact: FILLER_ARTIFACT,
    Enchantment: FILLER_ENCHANTMENT,
};

/** The battlefield requirement a hostile pair is posed on — a creature one
 *  (it may narrow: the plain body still meets it, or {@link requirementPose}
 *  never reaches here), or a plain artifact or enchantment one. */
function pairRequirement(
    target: CardDefinition["targetRequirement"]
): TargetRequirement | null {
    const creature = creatureRequirement(target);
    if (creature) return creature;
    if (!target || Array.isArray(target) || target.zone === "graveyard")
        return null;
    const types = Array.isArray(target.type) ? target.type : [target.type];
    return types.length === 1 &&
        PAIR_FILLER[types[0]] !== undefined &&
        !narrows(target) &&
        target.excludeTypes === undefined &&
        target.requireTypes === undefined
        ? target
        : null;
}

/**
 * A spell that announces a fixed two or more permanent targets and harms every
 * one of them ("destroy two target creatures", "exile two target artifacts")
 * is aimed at the opponent's board alone. The position seeds each side ONE
 * filler of each type, so every such cast pairs the opponent's permanent with
 * one of the holder's own and the Bot rightly keeps the card. One more copy of
 * the opponent's filler per extra target poses it: identical permanents also
 * meet any resolution-time comparison the spell draws between its targets
 * (the same colours, CR 105.2). `null` for a range count ("up to two" may
 * announce one), a target the holder controls, or a slot the spell does not
 * harm.
 */
function hostilePairPose(
    def: CardDefinition,
    req: TargetRequirement | null
): TargetPose | null {
    const count = req?.count;
    if (!req || typeof count !== "number" || count < 2) return null;
    if (namesOnlyYours(req)) return null;
    const types = Array.isArray(req.type) ? req.type : [req.type];
    const filler = types.includes("Creature")
        ? BASE_CREATURE
        : PAIR_FILLER[types[0]];
    const expanded = expandDefinition(def);
    for (let slot = 0; slot < count; slot++)
        if (targetSlotBeneficence(expanded, undefined, slot) !== "harmful")
            return null;
    return {
        cards: [
            {
                name: filler,
                owner: "opp",
                zone: "battlefield",
                count: count - 1,
            },
        ],
        omitToughnessBoost: false,
        position: {},
    };
}

/** The card a recursion spell returns, by the card type its requirement names
 *  — an artifact (alone, or with enchantment), a sorcery, a land, or an instant
 *  or sorcery (the two spell types together). */
function graveyardCardFor(types: readonly string[]): string | null {
    if (types.length === 1 && types[0] === "Artifact")
        return GRAVEYARD_ARTIFACT;
    if (types.length === 1 && types[0] === "Sorcery") return GRAVEYARD_SORCERY;
    if (types.length === 1 && types[0] === "Land") return GRAVEYARD_LAND;
    // "artifact or enchantment": the artifact card satisfies either branch.
    if (
        types.length === 2 &&
        types.includes("Artifact") &&
        types.includes("Enchantment")
    )
        return GRAVEYARD_ARTIFACT;
    if (
        types.length === 2 &&
        types.includes("Instant") &&
        types.includes("Sorcery")
    )
        return GRAVEYARD_SPELL;
    return null;
}

/** The requirement a single-target spell states on an ARTIFACT (or ENCHANTMENT),
 *  a SORCERY, a LAND or an INSTANT OR SORCERY CARD in a graveyard, if it is one. */
function graveyardCardRequirement(
    req: CardDefinition["targetRequirement"]
): TargetRequirement | null {
    if (!req || Array.isArray(req) || req.zone !== "graveyard") return null;
    const types = Array.isArray(req.type) ? req.type : [req.type];
    return graveyardCardFor(types) === null ? null : req;
}

/** The card a recursion spell ("return target artifact card from your
 *  graveyard", "return target artifact or enchantment card from your graveyard",
 *  "return target sorcery card from your graveyard", "return target instant or
 *  sorcery card from your graveyard") is
 *  cast at. The position's graveyards hold only a creature card, so the engine
 *  refuses a HUMAN the cast too — no legal target. The card sits in the
 *  graveyard of the side the requirement names (the holder's own for "you", the
 *  opponent's for "opponent"; the holder's for either). */
function graveyardCardPose(req: TargetRequirement): TargetPose {
    const types = Array.isArray(req.type) ? req.type : [req.type];
    return {
        cards: [
            {
                name: graveyardCardFor(types)!,
                owner: req.controller === "opponent" ? "opp" : "me",
                zone: "graveyard",
            },
        ],
        omitToughnessBoost: false,
        position: {},
    };
}

/** The requirement a single-target spell states on a card of a SUBTYPE in a
 *  graveyard ("return target Villain card from your graveyard", "target Zombie
 *  creature card"), if it is one. */
function graveyardSubtypeRequirement(
    req: CardDefinition["targetRequirement"]
): TargetRequirement | null {
    if (!req || Array.isArray(req) || req.zone !== "graveyard") return null;
    return asList(req.subtypeFilter).length > 0 ? req : null;
}

const graveyardSubtypeCache = new Map<string, string | null>();

/** The catalogue card a subtype graveyard requirement is posed with: one of a
 *  type the requirement names ("card" names every type) carrying one of its
 *  subtypes — a plain body first ({@link plainRank}), then by name, because
 *  the registry's load order must not move a verdict. `null` when the
 *  catalogue holds none. */
function graveyardSubtypeCardFor(req: TargetRequirement): string | null {
    const types: readonly string[] = asList(req.type);
    const subtypes: readonly string[] = asList(req.subtypeFilter);
    const key = JSON.stringify([types, subtypes]);
    const cached = graveyardSubtypeCache.get(key);
    if (cached !== undefined) return cached;
    let found: { def: CardDefinition; rank: number } | null = null;
    // oxlint-disable-next-line tolaria/no-for-of -- an iterable or generator, not an array (issue #10126)
    for (const def of registeredDefinitions()) {
        if (def.id.startsWith(SWEEP_ID_PREFIX)) continue;
        if (tryGetCardByName(def.name)?.id !== def.id) continue;
        if (
            !types.includes("card") &&
            !def.types.some((t) => types.includes(t))
        )
            continue;
        if (!subtypes.some((s) => (def.subtypes ?? []).includes(s))) continue;
        const rank = plainRank(def) ?? 2;
        if (
            found === null ||
            rank < found.rank ||
            (rank === found.rank && def.name < found.def.name)
        )
            found = { def, rank };
    }
    const name = found?.def.name ?? null;
    graveyardSubtypeCache.set(key, name);
    return name;
}

/** The card a subtype recursion spell is cast at. The position's graveyards
 *  hold only the base creature, whose subtype the requirement rarely names, so
 *  the engine refuses a HUMAN the cast too — no mode or spell with a legal
 *  target (CR 700.2a). The card sits in the graveyard of the side the
 *  requirement names, as {@link graveyardCardPose} places it. */
function graveyardSubtypePose(req: TargetRequirement): TargetPose {
    const name = graveyardSubtypeCardFor(req);
    if (name === null) return NO_POSE;
    return {
        cards: [
            {
                name,
                owner: req.controller === "opponent" ? "opp" : "me",
                zone: "graveyard",
            },
        ],
        omitToughnessBoost: false,
        position: {},
    };
}

/** The pose for ONE target requirement — the spell's own, or a mode's; `slot`
 *  is the announced target it fills, whose sign picks the side. */
function requirementPose(
    def: CardDefinition,
    target: CardDefinition["targetRequirement"],
    modeId: string | undefined,
    slot = 0
): TargetPose {
    const landReq = landRequirement(target);
    if (landReq) return landPose(def, landReq, modeId);
    // A subtype narrows past the type's stand-in card: it is read first.
    const subtypeReq = graveyardSubtypeRequirement(target);
    if (subtypeReq) return graveyardSubtypePose(subtypeReq);
    const graveyardReq = graveyardCardRequirement(target);
    if (graveyardReq) return graveyardCardPose(graveyardReq);
    const req = creatureRequirement(target);
    // A requirement that narrows keeps its own pose (a combat role, a subtype);
    // the untap pose fills only the plain-creature case that had none.
    if (!req || !narrows(req))
        return (
            (modeId === undefined
                ? (untapPose(def) ??
                  exchangePose(def) ??
                  pairSplitPose(def, req) ??
                  hostilePairPose(def, pairRequirement(target)))
                : null) ?? NO_POSE
        );
    const owner = favoursItsTarget(def, req, modeId, slot) ? "me" : "opp";
    // A later group's opposing body is part of what the spell is cast to take.
    // The first plain body by name can be too small for that to pay for the
    // card, so the Bot rightly keeps it: the biggest one poses the removal.
    const printed = creatureFor(req, slot > 0 && owner === "opp");
    const granted = printed === null ? grantedBody(req) : null;
    const body = printed ?? granted?.body ?? null;
    if (body === null) return NO_POSE;
    const name = body.name;
    const other = owner === "me" ? "opp" : "me";
    // The position already seeds the base creature on both sides.
    const tapped = req.tappedFilter === "tapped";
    const cards: ScenarioCard[] =
        name === BASE_CREATURE && !tapped && !granted
            ? []
            : [
                  {
                      name,
                      owner,
                      zone: "battlefield",
                      ...(tapped ? { tapped: true } : {}),
                      ...(granted
                          ? {
                                animated: {
                                    power: body.power as number,
                                    toughness: body.toughness as number,
                                    grantedAbilities: [granted.keyword],
                                },
                            }
                          : {}),
                  },
              ];
    const omitToughnessBoost =
        req.toughnessFilter?.max !== undefined ||
        req.totalPowerToughnessFilter?.max !== undefined ||
        req.powerOrToughnessFilter !== undefined;
    const roles = asList(req.combatRoleFilter);
    // A granted keyword rides a second copy of the body, and the combat seed
    // resolves the FIRST card of that name: the role would land on the filler.
    if (granted && roles.length > 0) return NO_POSE;
    if (roles.includes("attacking") && owner === "me") {
        // CR 509.1 + CR 510.1 — a spell that helps its own attacking creature
        // is posed after blocks: a bigger opposing creature blocks it, so the
        // help (a shield, a pump) has a loss to turn. Before blocks the
        // attacker is unblocked and passing reads about as well as casting.
        const attacker = name === BASE_CREATURE ? SAVED_ATTACKER : name;
        return {
            cards: cards.concat(
                attacker === name
                    ? []
                    : [
                          {
                              name: attacker,
                              owner: "me" as const,
                              zone: "battlefield" as const,
                          },
                      ],
                [
                    {
                        name: KILLING_BLOCKER,
                        owner: "opp" as const,
                        zone: "battlefield" as const,
                    },
                ]
            ),
            omitToughnessBoost,
            position: {
                phase: "DECLARE_BLOCKERS",
                activePlayer: "me",
                priority: "me",
                combat: {
                    attackers: [attacker],
                    confirmed: true,
                    blockers: [{ blocker: KILLING_BLOCKER, blocking: [0] }],
                    blockersConfirmed: true,
                },
            },
        };
    }
    if (roles.includes("attacking")) {
        // CR 508.1 — the target attacks, its controller is the active player
        // and the holder answers at instant speed (CR 117.1a).
        return {
            cards,
            omitToughnessBoost,
            position: {
                phase: "DECLARE_ATTACKERS",
                activePlayer: owner,
                priority: "me",
                combat: { attackers: [name], confirmed: true },
            },
        };
    }
    if (roles.includes("blocking")) {
        // CR 509.1 — the target blocks the other side's plain creature; the
        // attacker's controller is the active player.
        return {
            cards,
            omitToughnessBoost,
            position: {
                phase: "DECLARE_BLOCKERS",
                activePlayer: other,
                priority: "me",
                combat: {
                    attackers: [BASE_CREATURE],
                    confirmed: true,
                    blockers: [{ blocker: name, blocking: [0] }],
                    blockersConfirmed: true,
                },
            },
        };
    }
    return { cards, omitToughnessBoost, position: {} };
}

/** The roles a pose can seat a creature in. `"blocked"` (CR 509.1h) is not a
 *  seat of its own: a blocked attacker is an `"attacking"` one that a pose
 *  built with blockers already makes blocked, so it is left out here. Nor is
 *  `"tapped"` (CR 110.5): it is printed only as an alternative to a role, and
 *  the role is what the pose seats. */
type PosedRole = Exclude<CombatRole, "blocked" | "tapped">;

function posedRoles(
    req: TargetRequirement | null | undefined
): readonly PosedRole[] {
    return asList(req?.combatRoleFilter).filter(
        (r): r is PosedRole => r === "attacking" || r === "blocking"
    );
}

/**
 * CR 115.3 + CR 508.1 / 509.1 — `pose` (the FIRST target group's), its combat
 * extended until every LATER group (`additionalTargetRequirements`) naming a
 * combat role has a creature in that role to choose (issue #6060). The first
 * group's combat declares one combatant per role, so "ANOTHER target blocking
 * creature" — a later group that may not choose an earlier group's pick
 * (`excludePriorTargets`) — had nothing left, and the announcement needs a
 * legal target in EVERY group (CR 601.2c). A later group takes a declared
 * combatant when it may (CR 115.3 lets one object be chosen once per
 * "target"), else one more is declared: a body satisfying the group's
 * characteristics, attacking for the active player or blocking the first
 * attacker for the defending one (CR 509.1a). A combat-role group whose
 * earlier groups declared no combat is left unposed (no catalogue card has
 * one), and so is a blocker the first attacker's own abilities could refuse.
 */
function withLaterCombatants(
    pose: TargetPose,
    first: CardDefinition["targetRequirement"],
    later: readonly TargetRequirement[]
): TargetPose {
    const { combat, activePlayer: active } = pose.position;
    const firstRoles = posedRoles(creatureRequirement(first));
    if (!combat || !active || firstRoles.length === 0) return pose;
    const sideOf = (role: PosedRole): "me" | "opp" =>
        role === "attacking" ? active : active === "me" ? "opp" : "me";
    // A pose names its combatants by bare name; an `nth` reference is read
    // as the name it carries.
    const nameOf = (ref: ScenarioCombatantRef): string =>
        typeof ref === "string" ? ref : ref.name;
    const attackers = (combat.attackers ?? []).map(nameOf);
    const blockers = (combat.blockers ?? []).slice();
    const declared = (role: PosedRole): readonly string[] =>
        role === "attacking"
            ? attackers
            : blockers.map((b) => nameOf(b.blocker));
    const cards = pose.cards.slice();
    // The first group's pick: its pose's first combatant in the role it
    // names, attacking before blocking as `requirementPose` reads them.
    const taken = new Set([
        `${firstRoles.includes("attacking") ? "attacking" : "blocking"}:0`,
    ]);
    const controls = (req: TargetRequirement, side: "me" | "opp") =>
        req.controller === undefined ||
        req.controller === "any" ||
        (req.controller === "active"
            ? side === active
            : (req.controller === "you") === (side === "me"));
    const fits = (name: string, role: PosedRole, req: TargetRequirement) => {
        const body = tryGetCardByName(name);
        return (
            body !== null &&
            satisfiesCharacteristics(body, req) &&
            controls(req, sideOf(role))
        );
    };
    // CR 509.1b — an evasion ability (flying, menace, horsemanship) on the
    // first attacker restricts what may block it, and the seeded combat does
    // not re-check evasion: only a plain attacker takes a posed blocker.
    const firstAttacker = tryGetCardByName(attackers[0] ?? "");
    const blockable =
        firstAttacker !== null &&
        (firstAttacker.staticAbilities ?? []).every((k) => k === "defender");
    // Bodies of `name` on `side` the position holds: the base creature it
    // seeds on both sides, plus the pose's own.
    const held = (name: string, side: "me" | "opp") =>
        (name === BASE_CREATURE ? 1 : 0) +
        cards
            .filter(
                (c) =>
                    c.name === name &&
                    c.owner === side &&
                    c.zone === "battlefield"
            )
            .reduce((n, c) => n + (c.count ?? 1), 0);
    let extended = false;
    // A later group's "toughness N or less" is read off the printed body, so
    // the position's +0/+2 enchantment must not lift it over (as for the
    // first group in `requirementPose`).
    let ceiling = false;
    for (let j = 0; j < later.length; j++) {
        const req = later[j];
        const roles = posedRoles(creatureRequirement(req));
        if (roles.length === 0) continue;
        if (
            req.toughnessFilter?.max !== undefined ||
            req.totalPowerToughnessFilter?.max !== undefined ||
            req.powerOrToughnessFilter !== undefined
        )
            ceiling = true;
        const reused = roles
            .flatMap((role) =>
                declared(role).map((name, i) => ({
                    role,
                    name,
                    key: `${role}:${i}`,
                }))
            )
            .find(
                ({ role, name, key }) =>
                    !(req.excludePriorTargets && taken.has(key)) &&
                    fits(name, role, req)
            );
        if (reused) {
            taken.add(reused.key);
            continue;
        }
        const role = roles[0]!;
        const body = creatureFor(req);
        if (body === null || !fits(body.name, role, req)) return pose;
        if (role === "blocking" && !blockable) return pose;
        const side = sideOf(role);
        const busy = declared(role).filter((n) => n === body.name).length;
        if (held(body.name, side) <= busy)
            cards.push({ name: body.name, owner: side, zone: "battlefield" });
        if (role === "attacking") attackers.push(body.name);
        else blockers.push({ blocker: body.name, blocking: [0] });
        taken.add(`${role}:${declared(role).length - 1}`);
        extended = true;
    }
    if (!extended && (!ceiling || pose.omitToughnessBoost)) return pose;
    return {
        ...pose,
        cards,
        omitToughnessBoost: pose.omitToughnessBoost || ceiling,
        position: {
            ...pose.position,
            ...(blockers.length > 0 ? { phase: "DECLARE_BLOCKERS" } : {}),
            combat: {
                ...combat,
                attackers,
                ...(blockers.length > 0
                    ? { blockers, blockersConfirmed: true }
                    : {}),
            },
        },
    };
}

/**
 * CR 601.2c — `pose`, plus a body for every LATER target group whose
 * characteristics narrow the creature and that names no combat role
 * ({@link withLaterCombatants} seats those). The announcement needs a legal
 * target in EVERY group, so "destroy target Plains and target white creature"
 * finds none in a position whose only creatures are the plain seeded ones: the
 * group is posed as a spell's own would be, on the side its own slot's sign
 * names (each earlier group read as one target, as every such card's is).
 */
function withLaterBodies(
    pose: TargetPose,
    def: CardDefinition,
    later: readonly TargetRequirement[],
    modeId: string | undefined
): TargetPose {
    const poses = later.flatMap((group, i) => {
        const req = creatureRequirement(group);
        return req && narrows(req) && req.combatRoleFilter === undefined
            ? [requirementPose(def, req, modeId, i + 1)]
            : [];
    });
    if (poses.length === 0) return pose;
    return {
        ...pose,
        cards: pose.cards.concat(poses.flatMap((p) => p.cards)),
        omitToughnessBoost:
            pose.omitToughnessBoost || poses.some((p) => p.omitToughnessBoost),
    };
}

export type CostPose = {
    readonly cards: readonly ScenarioCard[];
    readonly manaPool?: NonNullable<ScenarioSpec["manaPool"]>;
};

/** What paying `def` needs that the position's lands and opaque hand do not
 *  provide. */
export function costPose(def: CardDefinition): CostPose {
    const cards: ScenarioCard[] = [];
    // CR 601.2b — a discard leg of a caster-chosen disjunction ("discard a card
    // or sacrifice a creature") is as payable as a flat one: the position holds
    // its fodder, so paying it does not read as costing the opaque hand card.
    const discard =
        def.additionalCosts?.discard ??
        def.additionalCosts?.oneOf?.find((leg) => leg.discard)?.discard;
    if (discard && discard.count !== undefined) {
        const types = asList(discard.filter?.type);
        const name =
            types.length === 0 || types.includes("Land")
                ? DISCARD_LAND
                : BASE_CREATURE;
        cards.push({
            name,
            owner: "me",
            zone: "hand",
            count:
                typeof discard.count === "number"
                    ? discard.count
                    : X_DISCARD_FODDER,
        });
    }
    // CR 601.2h — "exile N cards from your graveyard" is unpayable with fewer
    // than N other cards there, and the position's graveyard holds one filler.
    const exiled = def.additionalCosts?.exileFromGraveyard;
    if (exiled)
        cards.push({
            name: GRAVEYARD_EXILE_FODDER,
            owner: "me",
            zone: "graveyard",
            count: exiled.count,
        });
    const colourless = def.manaCost?.C ?? 0;
    return {
        cards,
        ...(colourless > 0 ? { manaPool: { me: { C: colourless } } } : {}),
    };
}
