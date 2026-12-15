// `land-enters` (Capability Registry, Lands cluster): the derivator's rules
// for both sides of the row. The fact a requirer's own filter checks is "a
// land entered under my controller's control", so that is what each side
// states (ADR 0192, Decision 3) — no count of land entries per turn, no
// threshold.
//
// REQUIRES — a triggered ability whose Trigger Head is CR 603.6a's "whenever
// a [type] enters": an `entered` head over a permanent its controller
// controls ("yours", "another-yours") whose filter names a land — by the
// card type, or by land types only (CR 205.3i). A head read with its
// narrowing predicate still requires a land entering: the narrowing only
// drops some of those entries. A trigger on PERMANENT_ENTERED with NO head
// keeps what enters inside a closure: it is reported unread, never guessed.
//
// PROVIDES — a land card (it enters when played), and a card whose script
// puts a land onto the battlefield: a `moveZone` to the battlefield of the
// cards a `choice` picked under a land filter (a fetch land, Rampant
// Growth, Knight of the Reliquary).

import type { CardDefinition, EffectOp } from "../../../cards/types";
import type { PermanentFilter } from "../../../cards/filters";
import { LAND_TYPES } from "../../constants";
import { scriptedSitesOf, triggersOn } from "./sites";
import type {
    CapabilityAsk,
    CapabilityRule,
    ProvidesReading,
    RequiresReading,
    UnreadShape,
} from "./types";

const CAPABILITY = "land-enters";

/** The head scopes that read a permanent the ability's controller controls. */
const CONTROLLER_SCOPES: ReadonlySet<string> = new Set([
    "yours",
    "another-yours",
]);

function asList<T>(value: T | readonly T[] | undefined): readonly T[] {
    if (value === undefined) return [];
    return Array.isArray(value) ? (value as readonly T[]) : [value as T];
}

/** Every land type of `subtypes`, and at least one (CR 205.3i). */
function onlyLandTypes(subtypes: readonly unknown[]): boolean {
    return (
        subtypes.length > 0 &&
        subtypes.every((s) => typeof s === "string" && LAND_TYPES.has(s))
    );
}

/** Whether a type list names lands only: a filter's listed types are ORed,
 *  so "artifact or land" lets a non-land through. */
function onlyLand(types: readonly unknown[]): boolean {
    return types.length > 0 && types.every((t) => t === "Land");
}

/** A permanent filter that only lands pass. */
function filtersLands(filter: PermanentFilter | undefined): boolean {
    if (!filter) return false;
    const types = asList(filter.types);
    if (types.length > 0) return onlyLand(types);
    return onlyLandTypes(asList(filter.subtypes));
}

/** A card filter (an Effect Script `choice`'s) that only land cards pass. */
function filtersLandCards(
    filter: { type?: unknown; subtype?: unknown } | undefined
): boolean {
    if (!filter) return false;
    const types = asList(filter.type as string | string[] | undefined);
    if (types.length > 0) return onlyLand(types);
    return onlyLandTypes(asList(filter.subtype as unknown));
}

/** A landfall trigger functions on the battlefield and watches a land arrive
 *  there. */
const ASKS: CapabilityAsk = { from: "battlefield", suppliedIn: "battlefield" };

function readRequires(def: CardDefinition): RequiresReading {
    let fires = false;
    const unread: UnreadShape[] = [];
    (def.triggeredAbilities ?? []).forEach((ability, i) => {
        if (!triggersOn(ability, "PERMANENT_ENTERED")) return;
        const head = ability.head;
        if (!head) {
            unread.push({
                site: `triggeredAbilities[${i}]`,
                reason: "a PERMANENT_ENTERED trigger with no Trigger Head: what enters is decided by a closure",
            });
            return;
        }
        if (
            head.kind === "entered" &&
            CONTROLLER_SCOPES.has(head.scope) &&
            filtersLands(head.filter)
        ) {
            fires = true;
        }
    });
    return fires ? { fires, asks: ASKS, unread } : { fires, unread };
}

/** Whether `ops` (one site, flattened) put a land card onto the battlefield:
 *  a `moveZone` to the battlefield of a `choice`'s land-filtered picks. */
function putsLandOntoBattlefield(ops: readonly EffectOp[]): boolean {
    const landPicks = new Set<string>();
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (op.op === "choice" && op.bind && filtersLandCards(op.filter)) {
            landPicks.add(op.bind);
        }
    }
    if (landPicks.size === 0) return false;
    return ops.some(
        (op) =>
            op.op === "moveZone" &&
            "cards" in op &&
            op.to === "battlefield" &&
            landPicks.has(op.cards.ref)
    );
}

function readProvides(def: CardDefinition): ProvidesReading {
    const fires =
        def.types.includes("Land") ||
        scriptedSitesOf(def).some((site) => putsLandOntoBattlefield(site.ops));
    return { fires, unread: [] };
}

export const LAND_ENTERS_RULES: readonly CapabilityRule[] = [
    { capability: CAPABILITY, relation: "provides", read: readProvides },
    { capability: CAPABILITY, relation: "requires", read: readRequires },
];
