// The hate role (ADR 0192 Amendment I, point 5): the card that DENIES a goal
// to the other deck. One rule per family that declares it
// (`CapabilityFamily.hate`). Hate lives mostly in static effects and
// replacement effects whose reach is a closure: each such shape is named
// unread, never guessed into a tag.
//
// `in-graveyard` — a script that exiles cards from a graveyard not only its
// controller's, or shuffles them into a library (CR 406, Tormod's Crypt,
// Relic of Progenitus), the graveyard of a target's owner included
// (Surgical Extraction), of the variants its filter lets through: every card
// denies all three. The cards it takes are picked by a choice or at random
// (Crabomination), announced as targets and walked (CR 701.24a, Memory's
// Journey; Kozilek's Command's mode), captured by a delayed trigger that
// exiles a target creature as it dies (CR 603.7a, Whippoorwill), or the card
// a trigger saw put into a graveyard not only its controller's (CR 603.6c,
// Planar Void). Beside it, a cast restriction that forbids a spell cast from
// a graveyard and not from a hand (CR 601.3, Grafdigger's Cage, Soulless
// Jailer), asked of a probe spell of each type. Unread: a replacement on
// cards bound for a graveyard (CR 614.1a, Rest in Peace, Leyline of the
// Void: whose cards, and which, is a closure), a cast restriction the probe
// cannot ask.
//
// `go-wide` — a tax on each attacker (CR 508.1h, Ghostly Prison,
// Propaganda), a cap on how many creatures attack, or a sweep that takes or
// hurts creatures not only its controller's, by any site the card works at
// (`sweepReachesOf`): Pyroclasm, Tectonic Hazard, an overload (CR 702.96a,
// Mizzium Mortars), a pile taken whole (CR 700.3, Do or Die), a keep whose
// rest is sacrificed (Cataclysm), an ability granted to a land (Noxious
// Field), a static toughness loss read off its compiled filter (CR 613.4c,
// Dread of Night), a granted trigger that takes each creature bearing it
// (Magus of the Tabernacle). Unread: an attack restriction on every
// creature (Moat: which creatures it stops is a closure), an attack paid
// for by a sacrifice, a hand-written static toughness loss or grant that
// takes its bearer (The Tabernacle at Pendrell Vale: whom it reaches is a
// closure).
//
// `aggro` — `go-wide`'s reading, shared, never copied: an attack tax or cap,
// a creature sweep (Pyroclasm, an overload, Elesh Norn's static -2/-2).
// Beside it, an attack restriction on every creature (CR 508.1c, Moat,
// Ensnaring Bridge): whichever creatures it stops, each would have attacked.
// The damage of attackers prevented (CR 615.1a): all combat damage (Holy
// Day), a creature's or a source's that may be an opponent's (Maze of Ith,
// Kor Haven), never its controller's own creature's or the card's. And life
// gain, the owner's call: its controller gains life (CR 119.3), a target
// player who may be its controller or each player included, or lifelink
// (CR 702.15b). Life given to an opponent denies nothing, nor does a
// token's (a Food's), nor a lifelink chosen among other keywords, nor an
// ability any player may activate (CR 602.2, Warmonger). Unread: a
// prevention by replacement (Solitary Confinement: whose damage it stops is
// a closure).
//
// `ramp` — a removal that can take a land not only its controller's (Stone
// Rain, Armageddon, and Pillage's "artifact or land", Jokulhaups' sweep: what
// the removal reaches, `removalOf`), a sacrifice of lands asked of another
// player or of each player (CR 701.21a, Tremble), or a type-changing effect
// that makes nonbasic lands a basic land type (CR 305.7, Blood Moon).
// Unread: an untap restriction (Winter Orb), lands made to enter tapped, any
// other land type change.
//
// `mass-removal` — indestructible or protection given to each permanent of
// its controller's, or of every player's, whose filter lets creatures
// through (CR 702.12b, 702.16e; Selfless Spirit, Boros Charm), by any site
// the card works at (`effectSitesOf`); the same keywords granted by a
// compiled static effect to a group of any kind of permanent, read off its
// filter (Avacyn, Angel of Hope; Darksteel Forge; Terra Eternal); all
// damage to a group of creatures prevented (CR 615.1a, Surge of
// Salvation). Not one creature's, not the card's own, not hexproof, not
// combat damage prevented (Holy Day). Unread: the same keywords granted by
// a hand-written static effect (which permanents it reaches is a closure),
// never an Aura's or an Equipment's, which reach the one permanent they are
// attached to.

import { familyVariantFilters } from "../../../../cards/capabilityRegistry";
import { compiledStaticOf } from "../../../../cards/compiledStatics";
import {
    BASIC_LAND_SUBTYPES,
    type EffectOp,
    type ExpandedCardDefinition,
    type StaticEffect,
    type TargetRequirement,
} from "../../../../cards/types";
import type { FamilyHateReading, HateRule, UnreadShape } from "../types";
import {
    asList,
    excludedTypes,
    fields,
    hasKeyword,
    hasType,
    landCanAnswer,
    namedTypes,
    refOf,
    scriptGivesKeyword,
    typeCanAnswer,
    type Fields,
} from "./reads";
import {
    aimsAtOpponents,
    bearerTakingGrantsOf,
    reachesLand,
    removalOf,
    sweepReachesOf,
    victimOf,
    type RemovalReach,
} from "./removal";
import { childOpArrays } from "../../effectOpChildren";
import { graveyardCastsForbidden } from "./staticProbe";
import {
    effectSitesOf,
    flattenOps,
    grantedAbilitySitesOf,
    grantedSitesOf,
    scriptedSitesOf,
    targetAt,
    type ScriptedSite,
} from "./sites";

// ── in-graveyard ────────────────────────────────────────────────────────

/** Where graveyard hate puts the cards it takes: out of the graveyard for
 *  good, or back into a library. */
const HATE_DESTINATIONS: ReadonlySet<unknown> = new Set([
    "exile",
    "library",
    "library-top",
    "library-bottom",
]);

/** Whether a move takes cards from a graveyard. */
function fromGraveyard(f: Fields): boolean {
    return (
        f.from === "graveyard" ||
        asList(f.fromZones as string[] | undefined).includes("graveyard")
    );
}

/** Whether a player value names a graveyard not only the controller's: an
 *  opponent's, or a target player the card may aim at one. */
function anotherPlayers(
    site: ScriptedSite,
    op: EffectOp,
    player: unknown
): boolean {
    if (player === "opponent") return true;
    const index = fields(player).target;
    if (typeof index !== "number") return false;
    const req = targetAt(site, op, index);
    return req !== undefined && req.controller !== "you";
}

/** Whether a zone owner is the owner of a target not only its controller's:
 *  the graveyard of the card Surgical Extraction targets. */
function ownsAnotherTarget(
    site: ScriptedSite,
    op: EffectOp,
    owner: unknown
): boolean {
    const index = fields(fields(owner).ownerOf).target;
    if (typeof index !== "number") return false;
    const req = targetAt(site, op, index);
    return req !== undefined && req.controller !== "you";
}

/** What a graveyard move takes: whether the graveyard may be another
 *  player's, and the filter of its cards. */
interface Taken {
    readonly hits: boolean;
    readonly filter: unknown;
}

const MISSES: Taken = { hits: false, filter: undefined };

/** The card filter a target requirement asks for: none when it lets every
 *  card through (`card`, `any`). */
function cardFilterOf(req: unknown): unknown {
    const types = namedTypes(req);
    const excluded = excludedTypes(req);
    if (types === null && excluded.length === 0) return undefined;
    return { type: types ?? undefined, excludeType: excluded };
}

/** A target card in a graveyard that may be another player's. */
function takenTarget(req: TargetRequirement | undefined): Taken {
    if (req === undefined || req.controller === "you") return MISSES;
    return { hits: true, filter: cardFilterOf(req) };
}

/** The cards a `forEach` over the announced targets walks (`$each`), when
 *  `op` sits in its body: those of its targets in a graveyard (CR 701.24a,
 *  Memory's Journey's "up to three target cards from their graveyard";
 *  Kozilek's Command's "up to X target cards from graveyards"). */
function walkedTargets(site: ScriptedSite, op: EffectOp): Taken {
    for (let i = 0; i < site.ops.length; i++) {
        const outer = site.ops[i];
        const f = fields(outer);
        if (f.op !== "forEach" || fields(f.select).set !== "targets") continue;
        const body: EffectOp[] = [];
        childOpArrays(outer).forEach((ops) => flattenOps(ops, body));
        if (!body.includes(op)) continue;
        const reqs = (site.targetsByOp.get(outer) ?? []).filter(
            (req) => req.zone === "graveyard"
        );
        const taken = reqs.map(takenTarget).find((t) => t.hits);
        return taken ?? MISSES;
    }
    return MISSES;
}

/** The target a delayed trigger captured under `ref` (CR 603.7a): the
 *  creature Whippoorwill exiles as it dies, when it may be another
 *  player's. */
function capturedTarget(site: ScriptedSite, ref: string): Taken {
    for (let i = 0; i < site.ops.length; i++) {
        const outer = site.ops[i];
        const f = fields(outer);
        if (f.op !== "delayedTrigger" || f.timing !== "dies") continue;
        const index = fields(fields(f.capture)[ref]).target;
        if (typeof index !== "number") continue;
        return takenTarget(targetAt(site, outer, index));
    }
    return MISSES;
}

/** The card a trigger saw put into a graveyard not only its controller's
 *  (CR 603.6c, Planar Void's "another card is put into a graveyard from
 *  anywhere"), of the card types its head names. */
function enteredCard(site: ScriptedSite): Taken {
    const head = fields(site.head);
    if (
        head.kind !== "graveyard-entry" ||
        head.scope === "self" ||
        head.graveyard === "yours"
    ) {
        return MISSES;
    }
    const types = asList(head.cardTypes as string[] | undefined);
    return {
        hits: true,
        filter: types.length > 0 ? { type: types } : undefined,
    };
}

/** The ops that pick cards a later move takes by a bound name. */
const PICKS: ReadonlySet<unknown> = new Set(["choice", "selectAtRandom"]);

/** The filter of the cards a graveyard move takes: the choice or the random
 *  pick that bound them, the targets a walk names, the creature a delayed
 *  trigger captured, the card a trigger saw enter a graveyard, else its own,
 *  else the target card's. */
function takenFilter(site: ScriptedSite, op: EffectOp, f: Fields): Taken {
    const ref = refOf(f.cards);
    if (ref !== null) {
        const pick = site.ops
            .map(fields)
            .find((c) => PICKS.has(c.op) && c.bind === ref);
        if (pick === undefined || pick.zone !== "graveyard") return MISSES;
        return {
            hits:
                anotherPlayers(site, op, pick.player) ||
                anotherPlayers(site, op, pick.zoneOwnerId) ||
                ownsAnotherTarget(site, op, pick.zoneOwnerId),
            filter: pick.filter,
        };
    }
    const named = fields(f.target).ref;
    const read =
        named === "$each"
            ? walkedTargets(site, op)
            : named === "$event.card"
              ? enteredCard(site)
              : typeof named === "string" && f.from === "graveyard"
                ? capturedTarget(site, named)
                : MISSES;
    if (read.hits) return read;
    const index = fields(f.target).target;
    if (typeof index === "number") {
        const req = targetAt(site, op, index);
        return {
            hits:
                req !== undefined &&
                req.zone === "graveyard" &&
                req.controller !== "you",
            filter: undefined,
        };
    }
    return {
        hits: fromGraveyard(f) && anotherPlayers(site, op, f.player),
        filter: f.filter,
    };
}

/** Whether a filter lets every card through. */
function everyCard(filter: unknown): boolean {
    return filter === undefined || Object.keys(fields(filter)).length === 0;
}

const GRAVEYARD_VARIANTS = familyVariantFilters("in-graveyard");

/** The `in-graveyard` variants a filter of taken cards denies. */
function deniedGraveyardVariants(filter: unknown): string[] {
    return GRAVEYARD_VARIANTS.filter(([, variant]) => {
        const types = variant.cardTypes;
        if (types === undefined) return everyCard(filter);
        return types.some((type) =>
            type === "Land"
                ? landCanAnswer(filter)
                : typeCanAnswer(filter, type)
        );
    }).map(([variant]) => variant);
}

/** The `in-graveyard` variants a cast restriction denies, from the spell
 *  types it forbids casting from a graveyard (CR 601.3): `any` for one type
 *  at least (Soulless Jailer's noncreature spells), a typed variant for its
 *  own type. A land is played, never cast (CR 305.1): no cast restriction
 *  denies `land`. */
function deniedByCastRestriction(types: readonly string[]): string[] {
    if (types.length === 0) return [];
    return GRAVEYARD_VARIANTS.filter(([, variant]) => {
        const wanted = variant.cardTypes;
        if (wanted === undefined) return true;
        return wanted.some((type) => types.includes(type));
    }).map(([variant]) => variant);
}

function readGraveyardHate(def: ExpandedCardDefinition): FamilyHateReading {
    const denied = new Set<string>();
    const sites = scriptedSitesOf(def);
    for (let s = 0; s < sites.length; s++) {
        const site = sites[s];
        for (let i = 0; i < site.ops.length; i++) {
            const op = site.ops[i];
            const f = fields(op);
            const moves =
                (f.op === "moveZone" && HATE_DESTINATIONS.has(f.to)) ||
                f.op === "exile";
            if (!moves) continue;
            const taken = takenFilter(site, op, f);
            if (!taken.hits) continue;
            deniedGraveyardVariants(taken.filter).forEach((v) => denied.add(v));
        }
    }
    const unread: UnreadShape[] = [];
    (def.replacementEffects ?? []).forEach((effect, i) => {
        if (effect.eventKind !== "graveyard-bound") return;
        unread.push({
            site: `replacementEffects[${i}]`,
            reason: "a replacement on cards bound for a graveyard: whose cards, and which, is a closure",
        });
    });
    (def.staticEffects ?? []).forEach((effect, i) => {
        if (fields(effect).kind !== "cast-restriction") return;
        const types = graveyardCastsForbidden(def, effect);
        if (types === undefined) {
            unread.push({
                site: `staticEffects[${i}]`,
                reason: "a cast restriction the probe cannot ask: the zone it forbids casting from is a closure",
            });
            return;
        }
        deniedByCastRestriction(types).forEach((v) => denied.add(v));
    });
    return {
        variants: GRAVEYARD_VARIANTS.map(([variant]) => variant).filter(
            (variant) => denied.has(variant)
        ),
        unread,
    };
}

// ── go-wide ─────────────────────────────────────────────────────────────

/** Whether a static effect taxes or caps the creatures attacking. */
function limitsAttackers(effect: unknown): boolean {
    const f = fields(effect);
    return (
        f.kind === "attack-mana-tax" ||
        (f.kind === "combat-declaration-cap" && f.side === "attack")
    );
}

/** Whether `def` is an Aura or an Equipment: its static effects reach the
 *  one object it is attached to (CR 303.4m, 301.5f), never a group. */
function attachesToOne(def: ExpandedCardDefinition): boolean {
    return (def.subtypes ?? []).some(
        (subtype) => subtype === "Aura" || subtype === "Equipment"
    );
}

/** Whether a static effect lowers toughness by a fixed amount and is
 *  hand-written: a `pt-buff` whose creatures are a closure (`applies`), so
 *  it may be every creature, an opponent's, or the card itself, and is named
 *  unread, never tagged. One rebuilt from a compiled descriptor is read off
 *  its filter (`sweepReachesOf`). Never an Aura's or an Equipment's,
 *  which lowers the one creature it is attached to (CR 303.4m, 301.5f). */
function lowersToughnessStatically(
    def: ExpandedCardDefinition,
    effect: StaticEffect
): boolean {
    const f = fields(effect);
    return (
        !attachesToOne(def) &&
        compiledStaticOf(effect) === undefined &&
        f.kind === "pt-buff" &&
        typeof f.toughness === "number" &&
        f.toughness < 0
    );
}

/** The static effects that may deny `go-wide` and cannot be read. */
const GO_WIDE_UNREAD: Readonly<Record<string, string>> = {
    "global-attack-restriction":
        "an attack restriction on every creature: which creatures it stops is a closure",
    "attack-sacrifice-tax":
        "an attack paid for by a sacrifice: whose attackers it taxes is not read",
};

/** Whether a sweep can take a creature: a target that may be one (an
 *  overload's), or a filter that lets creatures through. */
function sweepsCreature(reach: RemovalReach): boolean {
    if ("types" in reach) {
        return (
            !reach.excluded.includes("Creature") &&
            (reach.types.includes("Creature") || reach.types.includes("any"))
        );
    }
    const f = fields(reach.filter);
    const types = asList(f.type as string | string[] | undefined);
    const excluded = asList(f.excludeType as string | string[] | undefined);
    return (
        !excluded.includes("Creature") &&
        (types.length === 0 || types.includes("Creature"))
    );
}

/** Whether `def` sweeps creatures not only its controller's: any sweep it
 *  makes (`sweepReachesOf` — a sweep Op, piles, a keep, an overload, a
 *  static toughness loss, a grant that takes each creature bearing it) that
 *  can take a creature. */
function sweepsCreatures(def: ExpandedCardDefinition): boolean {
    return sweepReachesOf(def).some(sweepsCreature);
}

/** What denies the other deck its attacks, read once for the two families
 *  it denies: `go-wide` and `aggro` (issue #13549) — a tax or cap on
 *  attackers, a creature sweep, and the shapes of either that cannot be
 *  read. */
function attackHate(def: ExpandedCardDefinition): {
    readonly denies: boolean;
    readonly unread: readonly UnreadShape[];
} {
    const statics = def.staticEffects ?? [];
    const unread: UnreadShape[] = [];
    statics.forEach((effect, i) => {
        const reason =
            GO_WIDE_UNREAD[fields(effect).kind as string] ??
            (lowersToughnessStatically(def, effect)
                ? "a toughness lowered by a static effect: which creatures it lowers is a closure"
                : undefined);
        if (reason !== undefined) {
            unread.push({ site: `staticEffects[${i}]`, reason });
        }
    });
    if (!attachesToOne(def)) {
        bearerTakingGrantsOf(def).forEach(({ index, effect }) => {
            if (compiledStaticOf(effect) !== undefined) return;
            unread.push({
                site: `staticEffects[${index}]`,
                reason: "a granted ability that takes the permanent bearing it: which permanents bear it is a closure",
            });
        });
    }
    const denies = statics.some(limitsAttackers) || sweepsCreatures(def);
    return { denies, unread };
}

function readGoWideHate(def: ExpandedCardDefinition): FamilyHateReading {
    const { denies, unread } = attackHate(def);
    return { variants: denies ? [null] : [], unread };
}

// ── aggro ───────────────────────────────────────────────────────────────

const LIFELINK = "lifelink";

/** `def` without the abilities any player may activate (CR 602.2: "unless
 *  the object specifically says otherwise", Warmonger): its controller's
 *  opponent can use them as well, so they deny that deck nothing. The
 *  abilities left are numbered anew: a site it names is not the card's own
 *  `activatedAbilities[i]`, so no unread shape may name one. */
function withoutSharedAbilities(
    def: ExpandedCardDefinition
): ExpandedCardDefinition {
    const abilities = def.activatedAbilities;
    if (abilities === undefined) return def;
    if (!abilities.some((ability) => ability.activatableByAnyPlayer)) {
        return def;
    }
    return {
        ...def,
        activatedAbilities: abilities.filter(
            (ability) => !ability.activatableByAnyPlayer
        ),
    };
}

/** Whether a static effect stops creatures from attacking (CR 508.1c),
 *  read as a tag on the owner's call. Which creatures it stops is a closure
 *  (`forbids`), so a restriction of its controller's own side is tagged too
 *  (Akron Legionnaire, Glacial Chasm, Ketramose). */
function forbidsAttacks(effect: unknown): boolean {
    return fields(effect).kind === "global-attack-restriction";
}

/** The prevention modes that stop combat damage, or all the damage a
 *  source deals (CR 615.1a): Fog's, Maze of Ith's, Kor Haven's. Not a
 *  shield of one recipient (`next-n`), of the next damage of one source, or
 *  of its controller's creatures. */
const ATTACK_PREVENTIONS: ReadonlySet<unknown> = new Set([
    "all-combat",
    "combat-to-and-by",
    "all-from-source",
    "all-from-chosen-source",
    "all-from-matching",
]);

/** Whether a selector names an object that may be an opponent's: never the
 *  card itself, never a target only its controller's. */
function mayNameAnothers(
    site: ScriptedSite,
    op: EffectOp,
    selector: unknown
): boolean {
    if (refOf(selector) === "$source") return false;
    const index = fields(selector).target;
    if (typeof index !== "number") return true;
    const req = targetAt(site, op, index);
    return req === undefined || req.controller !== "you";
}

/** Whether a script prevents the damage of attackers not only its
 *  controller's: all combat damage, or the damage of a creature or a source
 *  that may be an opponent's (CR 615.1a). */
function preventsAttacks(site: ScriptedSite): boolean {
    return site.ops.some((op) => {
        const f = fields(op);
        if (f.op !== "preventDamage" || !ATTACK_PREVENTIONS.has(f.mode)) {
            return false;
        }
        const named = f.mode === "combat-to-and-by" ? f.target : f.source;
        return named === undefined || mayNameAnothers(site, op, named);
    });
}

/** The Ops an `optionChoice` picks one of: a keyword chosen among others
 *  (Ezrim, Agency Chief's "your choice of vigilance, lifelink, or
 *  hexproof"). */
function chosenOps(site: ScriptedSite): ReadonlySet<EffectOp> {
    const chosen: EffectOp[] = [];
    site.ops.forEach((op) => {
        if (op.op === "optionChoice") {
            childOpArrays(op).forEach((ops) => flattenOps(ops, chosen));
        }
    });
    return new Set(chosen);
}

/** Whether a script gives lifelink: a grant (never one keyword chosen among
 *  others), or a token made with it (`scriptGivesKeyword`). */
function givesLifelink(site: ScriptedSite): boolean {
    const chosen = chosenOps(site);
    return scriptGivesKeyword(
        { ...site, ops: site.ops.filter((op) => !chosen.has(op)) },
        LIFELINK
    );
}

/** The sites at which the card's own life gain works: its scripts and the
 *  abilities it grants — never a token's it makes, whose life gain (a Food's)
 *  is another object's. */
function lifeGainSitesOf(def: ExpandedCardDefinition): ScriptedSite[] {
    return [
        ...scriptedSitesOf(def),
        ...grantedAbilitySitesOf(def),
        ...grantedSitesOf(def),
    ];
}

/** Whether a player value can be the site's controller: the controller, a
 *  target player not only an opponent, or each player in a walk of the
 *  players (`$each`). */
function mayBeController(
    site: ScriptedSite,
    op: EffectOp,
    player: unknown
): boolean {
    if (player === undefined || player === "controller") return true;
    if (refOf(player) === "$each") return true;
    const index = fields(player).target;
    if (typeof index !== "number") return false;
    const req = targetAt(site, op, index);
    return req !== undefined && req.controller !== "opponent";
}

/** Whether the card gains its controller life (CR 119.3): a script that
 *  does, by the card's own sites or an ability it grants (`lifeGainSitesOf`),
 *  or lifelink (CR 702.15b), its own, granted by a static ability or a
 *  script, or a token's it makes (`givesLifelink`). */
function gainsLife(def: ExpandedCardDefinition): boolean {
    if (hasType(def, "Creature") && hasKeyword(def, LIFELINK)) return true;
    if (
        (def.staticEffects ?? []).some((effect) => {
            const f = fields(effect);
            return f.kind === "keyword-grant" && f.keyword === LIFELINK;
        })
    ) {
        return true;
    }
    return lifeGainSitesOf(def).some((site) => {
        if (givesLifelink(site)) return true;
        return site.ops.some((op) => {
            const f = fields(op);
            return f.op === "gainLife" && mayBeController(site, op, f.player);
        });
    });
}

/** Whether a damage prevention is a replacement effect: whose damage it
 *  stops is a closure (`appliesTo`, Solitary Confinement's "dealt to you",
 *  a Phantom's own). */
function preventsByReplacement(effect: unknown): boolean {
    const f = fields(effect);
    return f.eventKind === "damage" && f.damageEffectKind === "prevention";
}

/** `go-wide`'s reading, shared (`attackHate`), save its attack restriction,
 *  which `aggro` reads as a tag; an attacker's damage prevented; and life
 *  gain, the owner's call (issue #13734). An ability any player may activate
 *  is not read (`withoutSharedAbilities`). */
function readAggroHate(card: ExpandedCardDefinition): FamilyHateReading {
    const def = withoutSharedAbilities(card);
    const statics = def.staticEffects ?? [];
    const { denies, unread } = attackHate(def);
    const restrictions = new Set(
        statics.flatMap((effect, i) =>
            forbidsAttacks(effect) ? [`staticEffects[${i}]`] : []
        )
    );
    const left = unread.filter((shape) => !restrictions.has(shape.site));
    (def.replacementEffects ?? []).forEach((effect, i) => {
        if (!preventsByReplacement(effect)) return;
        left.push({
            site: `replacementEffects[${i}]`,
            reason: "a damage prevention by replacement: whose damage it stops is a closure",
        });
    });
    const tags =
        denies ||
        statics.some(forbidsAttacks) ||
        effectSitesOf(def).some(preventsAttacks) ||
        gainsLife(def);
    return { variants: tags ? [null] : [], unread: left };
}

// ── ramp ────────────────────────────────────────────────────────────────

/** Whether a list of subtypes is basic land types only, and at least one. */
function basicLandTypes(subtypes: unknown): boolean {
    const list = asList(subtypes as string[] | undefined);
    return (
        list.length > 0 &&
        list.every(
            (type) =>
                typeof type === "string" && BASIC_LAND_SUBTYPES.includes(type)
        )
    );
}

/** Whether `def` is an Aura that may enchant a land not only its
 *  controller's (CR 303.4b): what its static effects and its triggers on the
 *  enchanted permanent reach. */
function enchantsAnothersLand(def: ExpandedCardDefinition): boolean {
    const req = def.targetRequirement;
    return (
        (def.subtypes ?? []).includes("Aura") &&
        req !== undefined &&
        aimsAtOpponents(req) &&
        reachesLand({
            types: asList(req.type),
            excluded: asList(req.excludeTypes),
            colored: false,
        })
    );
}

/** Whether a static effect changes the land type of lands not only its
 *  controller's (CR 305.7) to basic land types: an Aura's on the land it
 *  enchants (Sea's Claim), or a static over lands, on the owner's reading
 *  that it reaches every player's — nonbasics made Mountains (Blood Moon),
 *  every land of a type (Glaciers' "All Mountains are Plains"). Never one
 *  whose lands a counter marks (Gaea's Liege). */
function changesLandTypes(
    def: ExpandedCardDefinition,
    effect: unknown
): boolean {
    const f = fields(effect);
    if (f.kind !== "subtype-set" || !basicLandTypes(f.subtypes)) return false;
    if (f.dependsOnCounters === true) return false;
    return attachesToOne(def) ? enchantsAnothersLand(def) : true;
}

/** Whether a static effect is a land type change at all: it sets land types,
 *  or chosen ones (`subtypesFor`). One that sets only other subtypes (a
 *  creature type, Aura) changes no land. */
function setsLandTypes(effect: unknown): boolean {
    const f = fields(effect);
    if (f.kind !== "subtype-set") return false;
    const subtypes = asList(f.subtypes as string[] | undefined);
    return (
        subtypes.length === 0 ||
        subtypes.some((type) => BASIC_LAND_SUBTYPES.includes(type))
    );
}

/** Whether a static untap restriction holds down lands of any player
 *  (CR 502.3): its filter lets lands through (Winter Orb, Choke, Stasis),
 *  or it holds the land an Aura enchants. Not the card itself, nor a
 *  restriction whose permanents a predicate picks (`dynamicMatch`, Tsabo's
 *  Web), which is named unread. */
function holdsLandsDown(def: ExpandedCardDefinition, effect: unknown): boolean {
    const f = fields(effect);
    if (f.kind !== "untap-restriction" || f.appliesToSelf === true) {
        return false;
    }
    if (f.appliesToHost === true) return enchantsAnothersLand(def);
    return f.dynamicMatch === undefined && landCanAnswer(f.filter);
}

/** Whether a land's mana is replaced for every player (CR 106.12b): a
 *  colour for any land (Infernal Darkness), per basic land type (Reality
 *  Twist), or a single colourless mana for more (Damping Sphere). Not a
 *  colour of its controller's basics' choice (Pulse of Llanowar). */
function replacesLandMana(def: ExpandedCardDefinition): boolean {
    const sub = def.landManaSubstitution;
    return sub !== undefined && !("chosenColor" in sub);
}

/** Whether an Op sets a target land, which may be an opponent's, to basic
 *  land types (CR 305.7): Jinx, Mystic Compass, Reef Shaman. Not lands of a
 *  chosen type walked by a mode (Vision Charm), nor its controller's land. */
function retypesTargetLand(site: ScriptedSite, op: EffectOp): boolean {
    const f = fields(op);
    if (f.op !== "setSubtype" || !basicLandTypes(f.subtypes)) return false;
    const index = fields(f.target).target;
    if (typeof index !== "number") return false;
    const req = targetAt(site, op, index);
    return (
        req !== undefined &&
        aimsAtOpponents(req) &&
        asList(req.type).includes("Land")
    );
}

/** Whether a site takes the permanent its Aura enchants (`$host`): Blight's
 *  "When enchanted land becomes tapped, destroy it". */
function takesHost(site: ScriptedSite): boolean {
    return site.ops.some((op) => refOf(victimOf(fields(op))) === "$host");
}

/** The trigger scopes under which the event a trigger reads is its
 *  controller's own: its upkeep, its permanents, the card itself. */
const CONTROLLER_SCOPES: ReadonlySet<unknown> = new Set([
    "your",
    "you",
    "yours",
    "another-yours",
    "you-or-yours",
    "self",
]);

/** Whether a player read off a trigger's event may be another player than
 *  its controller: "that player" of each player's upkeep (Destructive Flow),
 *  the player a creature damaged (Destructive Urge). */
function eventNamesAnother(site: ScriptedSite, player: unknown): boolean {
    if (refOf(player) !== "$event" || site.head === undefined) return false;
    return !CONTROLLER_SCOPES.has(fields(site.head).scope);
}

/** The static effects that may deny `ramp` and cannot be read. */
const RAMP_UNREAD: Readonly<Record<string, string>> = {
    "enters-tapped-restriction":
        "permanents made to enter tapped: whose, and which, is not read",
};

/** Whether a choice makes a player sacrifice a land of their choice. */
function landSacrifice(f: Fields): boolean {
    return (
        f.op === "choice" &&
        f.kind === "sacrifice-permanents" &&
        landCanAnswer(f.filter)
    );
}

/** Whether a `forEach` over every player (`{ set: "players" }`) asks each
 *  of them, by `$each`, to sacrifice a land. */
function eachPlayerSacrificesLand(op: EffectOp): boolean {
    const f = fields(op);
    if (f.op !== "forEach" || fields(f.select).set !== "players") {
        return false;
    }
    const body: EffectOp[] = [];
    childOpArrays(op).forEach((ops) => flattenOps(ops, body));
    return body.some((inner) => {
        const g = fields(inner);
        return landSacrifice(g) && refOf(g.player) === "$each";
    });
}

/** Whether a script makes a player other than its controller sacrifice a
 *  land of their choice (CR 701.21a): an opponent, a target player, each
 *  player in turn (Tremble, Wildfire), or the player a trigger's event
 *  names (`eventNamesAnother`). An edict an opponent answers is `removal`'s
 *  too; one asked of every player, its controller included, is not, and
 *  still denies the other deck its lands. */
function sacrificesOthersLands(def: ExpandedCardDefinition): boolean {
    const sites = [
        ...scriptedSitesOf(def),
        ...grantedAbilitySitesOf(def),
        ...grantedSitesOf(def),
    ];
    return sites.some((site) =>
        site.ops.some((op) => {
            const f = fields(op);
            return (
                eachPlayerSacrificesLand(op) ||
                (landSacrifice(f) &&
                    (anotherPlayers(site, op, f.player) ||
                        eventNamesAnother(site, f.player)))
            );
        })
    );
}

/** Why a static effect that may deny `ramp` is not read; undefined when it
 *  is read, or denies nothing. */
function rampUnreadReason(effect: unknown): string | undefined {
    const f = fields(effect);
    const kind = f.kind as string;
    if (RAMP_UNREAD[kind] !== undefined) return RAMP_UNREAD[kind];
    if (
        kind === "untap-restriction" &&
        f.appliesToSelf !== true &&
        f.appliesToHost !== true &&
        f.dynamicMatch !== undefined &&
        landCanAnswer(f.filter)
    ) {
        return "an untap restriction whose permanents a predicate picks: which lands it holds is a closure";
    }
    if (
        setsLandTypes(effect) &&
        (!basicLandTypes(f.subtypes) || f.dependsOnCounters === true)
    ) {
        return "a land type change by counters or by a chosen type: whose lands it changes is a closure";
    }
    return undefined;
}

/** `ramp` hate: a removal that can take another player's land, a land
 *  sacrifice asked of another player, a keep whose rest is sacrificed or
 *  lands chosen among every player's and taken (`sweepReachesOf`,
 *  `removalOf`), an Aura that takes the land it enchants, lands held down
 *  in the untap step, a land type changed, the mana of lands replaced. */
function readRampHate(def: ExpandedCardDefinition): FamilyHateReading {
    const statics = def.staticEffects ?? [];
    const unread: UnreadShape[] = [];
    statics.forEach((effect, i) => {
        const reason = rampUnreadReason(effect);
        if (reason !== undefined) {
            unread.push({ site: `staticEffects[${i}]`, reason });
        }
    });
    const sites = scriptedSitesOf(def);
    const denies =
        removalOf(def).reaches.some(reachesLand) ||
        sweepReachesOf(def).some(reachesLand) ||
        sacrificesOthersLands(def) ||
        (enchantsAnothersLand(def) && sites.some(takesHost)) ||
        sites.some((site) =>
            site.ops.some((op) => retypesTargetLand(site, op))
        ) ||
        replacesLandMana(def) ||
        statics.some(
            (effect) =>
                changesLandTypes(def, effect) || holdsLandsDown(def, effect)
        );
    return { variants: denies ? [null] : [], unread };
}

// ── mass-removal ────────────────────────────────────────────────────────

/** Whether a keyword keeps a creature from a sweep: indestructible, which no
 *  destroy and no lethal damage takes (CR 702.12b), or protection, which
 *  prevents the damage of a source of its quality (CR 702.16e). Never
 *  hexproof: a sweep targets nothing. */
function shieldsFromSweep(ability: unknown): boolean {
    return (
        typeof ability === "string" &&
        (ability === "indestructible" || ability.startsWith("protection"))
    );
}

/** Whether a `forEach` over the permanents of its controller, or of every
 *  player, gives each a shield from a sweep (`shieldsFromSweep`), its filter
 *  letting creatures through: a board made indestructible as a group, never
 *  one creature. */
function shieldsBoard(op: EffectOp): boolean {
    const f = fields(op);
    if (f.op !== "forEach") return false;
    const select = fields(f.select);
    if (select.set !== "permanents" || select.controller === "opponent") {
        return false;
    }
    const types = asList(
        fields(select.filter).type as string | string[] | undefined
    );
    if (types.length > 0 && !types.includes("Creature")) return false;
    const body: EffectOp[] = [];
    childOpArrays(op).forEach((ops) => flattenOps(ops, body));
    return body.some((inner) => {
        const g = fields(inner);
        return (
            g.op === "grantAbility" &&
            refOf(g.target) === "$each" &&
            shieldsFromSweep(g.ability)
        );
    });
}

/** Whether a static keyword grant gives a sweep shield (`shieldsFromSweep`)
 *  to a group of permanents not only an opponent's, read off the compiled
 *  descriptor it was rebuilt from (CR 613.1f): a filter of any kind of
 *  permanent — other permanents you control (Avacyn, Angel of Hope),
 *  artifacts (Darksteel Forge), every land (Terra Eternal), a creature type
 *  (Sliver Hivelord) — or the creatures of a chosen type. Never the card
 *  itself (`appliesTo: "self"`, a `"self"` filter, Svyelun of Sea and Sky)
 *  nor the one permanent an Aura enchants (`"host"`). */
function shieldsGroupStatically(effect: StaticEffect): boolean {
    const descriptor = compiledStaticOf(effect);
    if (
        descriptor === undefined ||
        descriptor.kind !== "keyword-grant" ||
        !shieldsFromSweep(descriptor.keyword)
    ) {
        return false;
    }
    const d = fields(descriptor);
    if (d.appliesTo === "chosen-subtype") return true;
    if (d.filter === undefined) return false;
    const relation = fields(d.filter).controllerRelation;
    return relation !== "opponents" && relation !== "self";
}

/** Whether a script prevents all damage, not only combat damage, that would
 *  be dealt to the creatures of a player who may be its controller, from any
 *  source or from a source of a colour (CR 615.1a): Surge of Salvation's
 *  "Prevent all damage that black and/or red sources would deal to creatures
 *  you control this turn". A damage sweep is prevented whole. Never a combat
 *  damage prevention (Holy Day). */
function shieldsGroupFromDamage(site: ScriptedSite, op: EffectOp): boolean {
    const f = fields(op);
    if (
        f.op !== "preventDamage" ||
        f.mode !== "all-to-matching" ||
        f.combatOnly === true
    ) {
        return false;
    }
    const match = fields(f.match);
    return (
        (match.cardType === undefined || match.cardType === "Creature") &&
        mayBeController(site, op, match.controller)
    );
}

/** `mass-removal` hate: a sweep shield given to a group of permanents by a
 *  script (`shieldsBoard`) or by a compiled static grant
 *  (`shieldsGroupStatically`), or all damage to a group of creatures
 *  prevented (`shieldsGroupFromDamage`). A hand-written grant of the same
 *  keywords is named unread: which permanents it reaches is a closure. */
function readMassRemovalHate(def: ExpandedCardDefinition): FamilyHateReading {
    const unread: UnreadShape[] = [];
    const statics = attachesToOne(def) ? [] : (def.staticEffects ?? []);
    statics.forEach((effect, i) => {
        const f = fields(effect);
        if (f.kind !== "keyword-grant" || !shieldsFromSweep(f.keyword)) return;
        if (compiledStaticOf(effect) !== undefined) return;
        unread.push({
            site: `staticEffects[${i}]`,
            reason: "a keyword granted by a hand-written static effect: which permanents it reaches is a closure",
        });
    });
    const denies =
        statics.some(shieldsGroupStatically) ||
        effectSitesOf(def).some((site) =>
            site.ops.some(
                (op) => shieldsBoard(op) || shieldsGroupFromDamage(site, op)
            )
        );
    return { variants: denies ? [null] : [], unread };
}

/** Every hate rule, in family order (`CAPABILITY_FAMILIES`). */
export const HATE_RULES: readonly HateRule[] = [
    { family: "in-graveyard", read: readGraveyardHate },
    { family: "ramp", read: readRampHate },
    { family: "go-wide", read: readGoWideHate },
    { family: "mass-removal", read: readMassRemovalHate },
    { family: "aggro", read: readAggroHate },
];
