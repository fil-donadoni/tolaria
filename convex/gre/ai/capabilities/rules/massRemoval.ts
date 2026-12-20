// `mass-removal` (a family of ADR 0192 Amendment I, point 4, with no
// variants; the owner's ruling of 2026-12-19, issue #13547): a sweep, every
// creature or every permanent of a kind an opponent controls taken at once.
// One role only, as `removal`: the sweep meets the goal, on the enabler side,
// and no card of its own deck needs it. Its hate is `hate.ts`'s.
//
// ENABLER — at any site the card works at (`effectSitesOf`, as `removal`
// reads them), a sweep not only of its controller's permanents:
//
// - a `forEach` over the permanents that destroys, exiles, bounces, shrinks
//   (CR 704.5f) or deals damage to each (Wrath of God, Toxic Deluge,
//   Armageddon), or damage dealt to each creature (CR 120.3, Tectonic
//   Hazard) — `sweepReachOf`, part of the wider reading `go-wide` hate
//   makes (`sweepReachesOf`: piles, keeps, static shrinks, grants too);
// - an overloaded spell, whose "target" becomes "each" (CR 702.96a,
//   Cyclonic Rift) — `overloadReachesOf`;
// - a sacrifice an opponent, or each player, makes of a number of
//   permanents that is not fixed (CR 701.21a: Tectonic Break's X, Balance's
//   difference), or of all but the ones they keep (Global Ruin);
// - a division of an opponent's permanents into piles (CR 700.3), one of
//   them taken (Do or Die, Liliana of the Veil's −6);
// - a static −N/−N (CR 613.4c, 704.5f) on creatures an opponent may control:
//   every creature, an opponent's, or every one of a colour, a kind or a
//   chosen type (Elesh Norn, Kaervek, Dread of Night, Engineered Plague);
// - a triggered ability granted to creatures an opponent may control
//   (CR 613.1f) that takes the creature it is granted to (The Tabernacle at
//   Pendrell Vale, Vile Consumption).
//
// A removal of one target, or of a few chosen ones, is `removal`'s alone, as
// is an edict of a fixed number (Diabolic Edict, Barter in Blood). A static
// effect is read by probing its `applies` closure with a creature of an
// opponent's, in each colour and as a token or not; an Aura's or an
// Equipment's reaches the one creature it is attached to (CR 303.4, 301.5),
// never read.

import type {
    EffectOp,
    ExpandedCardDefinition,
    PermanentView,
} from "../../../../cards/types";
import { STATIC_EFFECT_CTX } from "../../../layers";
import type { CapabilityRule, FamilyMeetsReading } from "../types";
import { fields, refOf, type Fields } from "./reads";
import {
    namesOpponent,
    overloadReachesOf,
    sweepReachOf,
    takesEach,
    victimOf,
} from "./removal";
import { effectSitesOf, grantedSitesOf, type ScriptedSite } from "./sites";

const FAMILY = "mass-removal";

// --- scripts: edicts, keeps and piles --------------------------------------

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

/** Each permanent an opponent may control taken but the ones they keep
 *  (Global Ruin, Cataclysm): a categorized pick on the battlefield with a
 *  sweep of the rest. */
function sweepsAllButKept(
    site: ScriptedSite,
    op: EffectOp,
    f: Fields
): boolean {
    return (
        f.op === "chooseCategorized" &&
        f.zone === "battlefield" &&
        f.sweep !== undefined &&
        mayBeOpponent(site, op, f.player)
    );
}

/** An opponent's permanents divided into piles (CR 700.3), one of the piles
 *  taken (Do or Die, Bend or Break). */
function takesPile(site: ScriptedSite, op: EffectOp, f: Fields): boolean {
    if (f.op !== "divideIntoPiles") return false;
    const objects = fields(f.objects);
    if (objects.set !== "permanents") return false;
    const owner = objects.controller;
    if (owner !== undefined && !mayBeOpponent(site, op, owner)) return false;
    return takesBound(site, f.chosenBind) || takesBound(site, f.otherBind);
}

/** Whether one Op of a site sweeps by a choice its players make. */
function sweepsByChoice(site: ScriptedSite, op: EffectOp): boolean {
    const f = fields(op);
    return (
        variableEdict(site, op, f) ||
        sweepsAllButKept(site, op, f) ||
        takesPile(site, op, f)
    );
}

// --- statics: shrinks and granted removal ----------------------------------

const PROBE_CONTROLLER = "mass-removal-probe-controller";
const PROBE_OPPONENT = "mass-removal-probe-opponent";
/** The type the probe's source names as chosen, and its victim has. */
const PROBE_CHOSEN_SUBTYPE = "Human";
/** A colourless cost, then one of each colour (CR 202.2). */
const PROBE_COSTS: readonly Record<string, number>[] = [
    { X: 2 },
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
                    power: 2,
                    toughness: 2,
                    isTapped: false,
                    isToken,
                    card: { manaCost },
                }) as unknown as PermanentView
        )
);

/** Whether a static effect reaches a creature an opponent may control. An
 *  `applies` closure that cannot be evaluated off the board reaches none,
 *  nor does an Aura's or an Equipment's. */
function reachesOpponentCreature(
    def: ExpandedCardDefinition,
    effect: unknown
): boolean {
    const subtypes = def.subtypes ?? [];
    if (subtypes.includes("Aura") || subtypes.includes("Equipment")) {
        return false;
    }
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

/** A triggered ability granted (CR 613.1f) to creatures an opponent may
 *  control that takes the creature it is granted to: its script's victim is
 *  `$source`, the recipient. */
function grantsSelfRemoval(def: ExpandedCardDefinition): boolean {
    const templates = def.triggeredGrantTemplates ?? [];
    const sites = grantedSitesOf(def);
    const takesRecipient = new Set(
        templates
            .filter((_, i) =>
                sites[i].ops.some(
                    (op) => refOf(victimOf(fields(op))) === "$source"
                )
            )
            .map((template) => template.id)
    );
    if (takesRecipient.size === 0) return false;
    return (def.staticEffects ?? []).some((effect) => {
        const f = fields(effect);
        return (
            f.kind === "triggered-grant" &&
            takesRecipient.has(f.abilityId as string) &&
            reachesOpponentCreature(def, effect)
        );
    });
}

/** Whether `def` sweeps: a sweep at any of its sites, by a script or by a
 *  choice its players make, an overload, or a static effect. */
export function sweeps(def: ExpandedCardDefinition): boolean {
    return (
        effectSitesOf(def).some((site) =>
            site.ops.some(
                (op) => sweepReachOf(op) !== null || sweepsByChoice(site, op)
            )
        ) ||
        overloadReachesOf(def).length > 0 ||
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
