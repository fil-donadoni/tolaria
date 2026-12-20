// `mass-removal` (a family of ADR 0192 Amendment I, point 4, with no
// variants; the owner's ruling of 2026-12-19, issue #13547): a sweep, every
// creature or every permanent of a kind an opponent controls taken at once.
// One role only, as `removal`: the sweep meets the goal, on the enabler side,
// and no card of its own deck needs it. Its hate is `hate.ts`'s.
//
// ENABLER — a sweep not only of its controller's permanents, at any site the
// card works at (`effectSitesOf`, as `removal` reads them):
//
// - every sweep `go-wide` hate reads too (`sweepReachesOf`): a `forEach`
//   over the permanents that destroys, exiles, bounces, shrinks (CR 704.5f)
//   or deals damage to each (Wrath of God, Toxic Deluge, Armageddon), damage
//   dealt to each creature (CR 120.3, Tectonic Hazard), an opponent's
//   permanents divided into piles, one of them taken (CR 700.3, Do or Die),
//   all but the ones a player keeps sacrificed (Global Ruin), an overloaded
//   spell (CR 702.96a, Cyclonic Rift), and a static −N/−N or a granted
//   ability that takes its bearer, read off a compiled filter;
// - a sacrifice an opponent, or each player, makes of a number of
//   permanents that is not fixed (CR 701.21a: Tectonic Break's X, Balance's
//   difference) — an edict of a fixed number is `removal`'s alone (Diabolic
//   Edict, Barter in Blood);
// - a static −N/−N (CR 613.4c) or a granted ability that takes its bearer
//   (CR 613.1f) whose reach no compiled filter says — a hand-written closure
//   (The Tabernacle at Pendrell Vale, Vile Consumption) or a chosen creature
//   type (Engineered Plague) — read by probing its `applies` closure with a
//   creature of an opponent's: of each colour or none, a token or not, of
//   the type its source chose. The probe is attached to nothing: an Aura's
//   or an Equipment's static, which reaches only what it is attached to, is
//   never read.
//
// A removal of one target, or of a few chosen ones, is `removal`'s alone.

import type {
    EffectOp,
    ExpandedCardDefinition,
    PermanentView,
} from "../../../../cards/types";
import { STATIC_EFFECT_CTX } from "../../../layers";
import type { CapabilityRule, FamilyMeetsReading } from "../types";
import { fields, refOf, type Fields } from "./reads";
import {
    bearerTakingGrantsOf,
    namesOpponent,
    sweepReachesOf,
    takesEach,
    victimOf,
} from "./removal";
import { effectSitesOf, type ScriptedSite } from "./sites";

const FAMILY = "mass-removal";

// --- scripts: edicts of a number not fixed ---------------------------------

/** Whether a player value may be an opponent of the site's controller: an
 *  opponent, a target player not only its controller, or each player in a
 *  walk of the players (`$each`). */
function mayBeOpponent(
    site: ScriptedSite,
    op: EffectOp,
    player: unknown
): boolean {
    return refOf(player) === "$each" || namesOpponent(site, op, player);
}

/** Whether some Op of the site takes what `bind` names: as its victim, or
 *  each of them in a walk of the bound set. */
function takesBound(site: ScriptedSite, bind: unknown): boolean {
    if (typeof bind !== "string") return false;
    return site.ops.some((op) => {
        const f = fields(op);
        if (refOf(victimOf(f)) === bind) return true;
        const select = fields(f.select);
        return (
            f.op === "forEach" &&
            select.set === "bound" &&
            select.ref === bind &&
            takesEach(op)
        );
    });
}

/** A choice on the battlefield an opponent may make of a number of
 *  permanents that is not fixed (Tectonic Break's X, Balance's difference),
 *  which the site then takes — an edict of a fixed number is `removal`'s. */
function variableEdict(site: ScriptedSite, op: EffectOp, f: Fields): boolean {
    return (
        f.op === "choice" &&
        f.zone === "battlefield" &&
        f.count !== undefined &&
        typeof f.count !== "number" &&
        mayBeOpponent(site, op, f.player) &&
        takesBound(site, f.bind)
    );
}

// --- statics: shrinks and granted removal ----------------------------------

const PROBE_CONTROLLER = "mass-removal-probe-controller";
const PROBE_OPPONENT = "mass-removal-probe-opponent";
/** The type the probe's source names as chosen, and its victim has. */
const PROBE_CHOSEN_SUBTYPE = "Human";
/** A colourless cost, then one of each colour (CR 202.2). */
const PROBE_COSTS: readonly Record<string, number>[] = [
    { X: 1 },
    { W: 1 },
    { U: 1 },
    { B: 1 },
    { R: 1 },
    { G: 1 },
];

/** The card as a permanent of the probe's controller, which chose a type. */
function probeSource(def: ExpandedCardDefinition): PermanentView {
    return {
        id: "mass-removal-probe-source",
        controllerId: PROBE_CONTROLLER,
        ownerId: PROBE_CONTROLLER,
        types: [...def.types],
        subtypes: [...(def.subtypes ?? [])],
        chosenSubtypes: [PROBE_CHOSEN_SUBTYPE],
        power: def.power,
        toughness: def.toughness,
        isTapped: false,
        card: { manaCost: def.manaCost },
    } as unknown as PermanentView;
}

/** Creatures an opponent controls: of each colour and colourless, a token
 *  or not, of the chosen type. No card identity: the colours come from the
 *  cost. */
const PROBE_VICTIMS: readonly PermanentView[] = PROBE_COSTS.flatMap(
    (manaCost) =>
        [false, true].map(
            (isToken) =>
                ({
                    id: "mass-removal-probe-victim",
                    controllerId: PROBE_OPPONENT,
                    ownerId: PROBE_OPPONENT,
                    types: ["Creature"],
                    subtypes: [PROBE_CHOSEN_SUBTYPE],
                    power: 1,
                    toughness: 1,
                    isTapped: false,
                    isToken,
                    card: { manaCost },
                }) as unknown as PermanentView
        )
);

/** Whether a static effect reaches a creature an opponent may control. An
 *  `applies` closure that cannot be evaluated off the board reaches none;
 *  an Aura's or an Equipment's reaches only what it is attached to, and the
 *  probe's victim is attached to nothing. */
function reachesOpponentCreature(
    def: ExpandedCardDefinition,
    effect: unknown
): boolean {
    const applies = fields(effect).applies;
    if (typeof applies !== "function") return false;
    const source = probeSource(def);
    return PROBE_VICTIMS.some((victim) => {
        try {
            return (
                (
                    applies as (
                        target: PermanentView,
                        source: PermanentView,
                        ctx: typeof STATIC_EFFECT_CTX
                    ) => unknown
                )(victim, source, STATIC_EFFECT_CTX) === true
            );
        } catch {
            return false;
        }
    });
}

/** A static −N/−N (CR 613.4c) on creatures an opponent may control. */
function shrinksStatically(def: ExpandedCardDefinition): boolean {
    return (def.staticEffects ?? []).some((effect) => {
        const f = fields(effect);
        return (
            f.kind === "pt-buff" &&
            typeof f.toughness === "number" &&
            f.toughness < 0 &&
            reachesOpponentCreature(def, effect)
        );
    });
}

/** An ability granted (CR 613.1f) to creatures an opponent may control
 *  that takes the creature bearing it (`bearerTakingGrantsOf`). */
function grantsSelfRemoval(def: ExpandedCardDefinition): boolean {
    return bearerTakingGrantsOf(def).some(({ effect }) =>
        reachesOpponentCreature(def, effect)
    );
}

/** Whether `def` sweeps: a sweep `go-wide` hate reads too, an edict of a
 *  number not fixed, or a static effect the probe finds reaching an
 *  opponent's creatures. */
export function sweeps(def: ExpandedCardDefinition): boolean {
    return (
        sweepReachesOf(def).length > 0 ||
        effectSitesOf(def).some((site) =>
            site.ops.some((op) => variableEdict(site, op, fields(op)))
        ) ||
        shrinksStatically(def) ||
        grantsSelfRemoval(def)
    );
}

function readMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    return { variants: sweeps(def) ? [null] : [], unread: [] };
}

/** One role only: the sweep meets the goal; no card needs it. */
export const MASS_REMOVAL_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: readMeets },
];
