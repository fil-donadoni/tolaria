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
//   creature of an opponent's: of each colour or none, of the type its
//   source chose. The probe is attached to nothing: an Aura's
//   or an Equipment's static, which reaches only what it is attached to, is
//   never read.
//
// A removal of one target, or of a few chosen ones, is `removal`'s alone.

import type { EffectOp, ExpandedCardDefinition } from "../../../../cards/types";
import type { CapabilityRule, FamilyMeetsReading } from "../types";
import { fields, refOf, type Fields } from "./reads";
import {
    mayBeOpponent,
    sweepReachesOf,
    takesEach,
    takesOpponentCreaturesStatically,
    victimOf,
} from "./removal";
import { effectSitesOf, type ScriptedSite } from "./sites";

const FAMILY = "mass-removal";

// --- scripts: edicts of a number not fixed ---------------------------------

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

/** Whether `def` sweeps: a sweep `go-wide` hate reads too, an edict of a
 *  number not fixed, or a static effect the probe finds reaching an
 *  opponent's creatures. */
export function sweeps(def: ExpandedCardDefinition): boolean {
    return (
        sweepReachesOf(def).length > 0 ||
        effectSitesOf(def).some((site) =>
            site.ops.some((op) => variableEdict(site, op, fields(op)))
        ) ||
        takesOpponentCreaturesStatically(def)
    );
}

function readMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    return { variants: sweeps(def) ? [null] : [], unread: [] };
}

/** One role only: the sweep meets the goal; no card needs it. */
export const MASS_REMOVAL_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: readMeets },
];
