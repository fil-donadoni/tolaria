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
// denies all three. Unread: a replacement on cards bound for a graveyard
// (CR 614.1a, Rest in Peace, Leyline of the Void: whose cards, and which, is
// a closure), a cast restriction (Grafdigger's Cage: from which zone is a
// closure).
//
// `go-wide` — a tax on each attacker (CR 508.1h, Ghostly Prison,
// Propaganda), a cap on how many creatures attack, or a sweep that takes or
// hurts every creature not only its controller's (Pyroclasm, Tectonic
// Hazard). Unread: an attack restriction on every creature (Moat: which
// creatures it stops is a closure), an attack paid for by a sacrifice, a
// toughness lowered by a static effect (Night of Souls' Betrayal: which
// creatures is a closure).
//
// `ramp` — a removal that can take a land not only its controller's (Stone
// Rain, Armageddon, and Pillage's "artifact or land", Jokulhaups' sweep: what
// the removal reaches, `removalOf`), a sacrifice of lands asked of another
// player or of each player (CR 701.21a, Tremble), or a type-changing effect
// that makes nonbasic lands a basic land type (CR 305.7, Blood Moon).
// Unread: an untap restriction (Winter Orb), lands made to enter tapped, any
// other land type change.

import { familyVariantFilters } from "../../../../cards/capabilityRegistry";
import {
    BASIC_LAND_SUBTYPES,
    type EffectOp,
    type ExpandedCardDefinition,
} from "../../../../cards/types";
import type { FamilyHateReading, HateRule, UnreadShape } from "../types";
import {
    asList,
    fields,
    landCanAnswer,
    refOf,
    typeCanAnswer,
    type Fields,
} from "./reads";
import { answerOfSweep, reachesLand, removalOf } from "./removal";
import { childOpArrays } from "../../effectOpChildren";
import {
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

/** The filter of the cards a graveyard move takes: the choice that picked
 *  them, else its own, else the target card's. */
function takenFilter(
    site: ScriptedSite,
    op: EffectOp,
    f: Fields
): { readonly hits: boolean; readonly filter: unknown } {
    const ref = refOf(f.cards);
    if (ref !== null) {
        const choice = site.ops
            .map(fields)
            .find((c) => c.op === "choice" && c.bind === ref);
        if (choice === undefined || choice.zone !== "graveyard") {
            return { hits: false, filter: undefined };
        }
        return {
            hits:
                anotherPlayers(site, op, choice.player) ||
                ownsAnotherTarget(site, op, choice.zoneOwnerId),
            filter: choice.filter,
        };
    }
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
        unread.push({
            site: `staticEffects[${i}]`,
            reason: "a cast restriction: the zone it forbids casting from is a closure",
        });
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

/** Whether a static effect lowers toughness by a fixed amount: a `pt-buff`
 *  whose creatures are a closure (`applies`), so it may be every creature,
 *  an opponent's, or the card itself, and is named unread, never tagged.
 *  Never an Aura's or an Equipment's, which lowers the one creature it is
 *  attached to (CR 303.4m, 301.5f). */
function lowersToughnessStatically(
    def: ExpandedCardDefinition,
    effect: unknown
): boolean {
    const f = fields(effect);
    const attached = (def.subtypes ?? []).some(
        (subtype) => subtype === "Aura" || subtype === "Equipment"
    );
    return (
        !attached &&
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

/** Whether a script sweeps creatures not only its controller's: a sweep
 *  removal (`answerOfSweep`) whose filter lets creatures through, or damage
 *  dealt to each creature not only its controller's (CR 120.3). */
function sweepsCreatures(def: ExpandedCardDefinition): boolean {
    return scriptedSitesOf(def).some((site) =>
        site.ops.some((op) => {
            const f = fields(op);
            if (f.op === "dealDamageToEach") {
                return (
                    f.creatures !== undefined &&
                    fields(f.creatures).controller !== "controller"
                );
            }
            if (answerOfSweep(op) === null) return false;
            const types = asList(
                fields(fields(fields(op).select).filter).type as
                    | string
                    | string[]
                    | undefined
            );
            return types.length === 0 || types.includes("Creature");
        })
    );
}

function readGoWideHate(def: ExpandedCardDefinition): FamilyHateReading {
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
    const denies = statics.some(limitsAttackers) || sweepsCreatures(def);
    return { variants: denies ? [null] : [], unread };
}

// ── ramp ────────────────────────────────────────────────────────────────

/** Whether a static effect makes nonbasic lands a basic land type: it sets
 *  land types only, and reads the basic supertype to spare basics. */
function turnsNonbasics(effect: unknown): boolean {
    const f = fields(effect);
    if (f.kind !== "subtype-set") return false;
    const subtypes = asList(f.subtypes as string[] | undefined);
    const readsBasic = asList(f.reads as unknown[] | undefined).some((read) => {
        const r = fields(read);
        return (
            r.characteristic === "supertypes" &&
            asList(r.values as string[] | undefined).includes("Basic")
        );
    });
    return (
        readsBasic &&
        subtypes.length > 0 &&
        subtypes.every((type) => BASIC_LAND_SUBTYPES.includes(type))
    );
}

/** The static effects that may deny `ramp` and cannot be read. */
const RAMP_UNREAD: Readonly<Record<string, string>> = {
    "untap-restriction":
        "an untap restriction: whose permanents it holds down, and whether it spares its controller, is not read",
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
 *  land of their choice (CR 701.21a): an opponent, a target player, or each
 *  player in turn (Tremble, Wildfire). An edict an opponent answers is
 *  `removal`'s too; one asked of every player, its controller included, is
 *  not, and still denies the other deck its lands. */
function sacrificesOthersLands(def: ExpandedCardDefinition): boolean {
    const sites = [
        ...scriptedSitesOf(def),
        ...grantedAbilitySitesOf(def),
        ...grantedSitesOf(def),
    ];
    return sites.some((site) =>
        site.ops.some(
            (op) =>
                eachPlayerSacrificesLand(op) ||
                (landSacrifice(fields(op)) &&
                    anotherPlayers(site, op, fields(op).player))
        )
    );
}

function readRampHate(def: ExpandedCardDefinition): FamilyHateReading {
    const statics = def.staticEffects ?? [];
    const unread: UnreadShape[] = [];
    statics.forEach((effect, i) => {
        const kind = fields(effect).kind as string;
        const reason =
            RAMP_UNREAD[kind] ??
            (kind === "subtype-set" && !turnsNonbasics(effect)
                ? "a land type change that does not read the basic supertype: whose lands it changes is a closure"
                : undefined);
        if (reason !== undefined) {
            unread.push({ site: `staticEffects[${i}]`, reason });
        }
    });
    const denies =
        removalOf(def).reaches.some(reachesLand) ||
        sacrificesOthersLands(def) ||
        statics.some(turnsNonbasics);
    return { variants: denies ? [null] : [], unread };
}

/** Every hate rule, in family order (`CAPABILITY_FAMILIES`). */
export const HATE_RULES: readonly HateRule[] = [
    { family: "in-graveyard", read: readGraveyardHate },
    { family: "ramp", read: readRampHate },
    { family: "go-wide", read: readGoWideHate },
];
