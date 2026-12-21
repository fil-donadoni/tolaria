// `land-enters` (Capability Registry, Lands cluster): the derivator's rules
// for both sides of the row. A enabler makes a land enter BEYOND the one
// land drop a turn gives (CR 305.2; the owner's ruling of 2026-12-15, issue
// #12945), so a land is no enabler for being a land, and neither is a
// permission to play one from another zone: that spends the same drop.
//
// PAYOFF — a triggered ability whose Trigger Head is CR 603.6a's "whenever
// a [type] enters": an `entered` head, alone or one of a union, whose filter
// names a land — by the card type, or by land types only (CR 205.3i) — over a
// permanent its controller controls ("yours", "another-yours"), or over
// anyone's when the body does nothing to whoever played it (a body that reads
// the event's player or permanent is aimed at them). Or a script that asks
// whether a land entered under its controller's control this turn. A head
// read with its narrowing predicate still requires a land entering: the
// narrowing only drops some of those entries. A trigger on PERMANENT_ENTERED
// with NO head keeps what enters inside a closure: it is reported unread,
// never guessed.
//
// ENABLER — one more land drop (a static, an Op), or a script that puts a
// land card onto the battlefield for its controller: what a choice or a
// target in a graveyard picked under a filter naming lands, every land card
// of the graveyard, what a look or a reveal of the library found, the card
// itself when it is a land (an ability of it in hand or graveyard), a land
// token (CR 111.1), a permanent it exiles and returns — or the same in
// an ability of a token it makes, or in a triggered ability it grants to
// permanents. A land handed to another player
// supplies nothing. By ADR 0192 Amendment I the goal is the entry, whatever
// the means: "a permanent card" a land can be counts as a land does (Sun
// Titan), and so does a card each player puts in (Show and Tell).

import type { ExpandedCardDefinition, EffectOp } from "../../../../cards/types";
import { childOpArrays } from "../../effectOpChildren";
import { WHERE_IT_WORKS } from "../types";
import type {
    CapabilityAsk,
    RowRule,
    MeetsReading,
    NeedHome,
    NeedsReading,
    UnreadShape,
} from "../types";
import {
    actsOnSource,
    asList,
    countsOwn,
    fields,
    filtersLands,
    hasType,
    landCanAnswer,
    namesLand,
    refOf,
} from "./reads";
import {
    grantedSitesOf,
    scriptedSitesOf,
    targetAt,
    triggersOn,
    type ScriptedSite,
} from "./sites";

const CAPABILITY = "land-enters";

/** The head scopes that read a permanent the ability's controller controls. */
const CONTROLLER_SCOPES: ReadonlySet<string> = new Set([
    "yours",
    "another-yours",
]);

const asksFrom = (from: NeedHome): CapabilityAsk => ({
    from,
    suppliedIn: WHERE_IT_WORKS,
});

/** Whether a script reads what the triggering event carries: whose permanent
 *  entered, or which one. */
function readsEvent(value: unknown): boolean {
    if (typeof value === "string") return value.startsWith("$event");
    if (value === null || typeof value !== "object") return false;
    return Object.values(value).some(readsEvent);
}

/** Whether a Trigger Head fires on a land its ability's controller is paid
 *  for. `ops` is the trigger's body. */
function paysOnLand(head: unknown, ops: readonly EffectOp[]): boolean {
    const f = fields(head);
    if (f.kind === "union") {
        return asList(f.heads as unknown).some((h) => paysOnLand(h, ops));
    }
    if (f.kind !== "entered" || !filtersLands(f.filter)) return false;
    if (CONTROLLER_SCOPES.has(f.scope as string)) return true;
    return f.scope === "any" && ops.length > 0 && !readsEvent(ops);
}

/** Whether a script asks if a land entered under its controller's control
 *  this turn. */
function asksLandThisTurn(value: unknown): boolean {
    if (value === null || typeof value !== "object") return false;
    if (fields(value).landEnteredThisTurn === "controller") return true;
    return Object.values(value).some(asksLandThisTurn);
}

function readNeeds(def: ExpandedCardDefinition): NeedsReading {
    const sites = scriptedSitesOf(def);
    let asks: CapabilityAsk | null = null;
    const unread: UnreadShape[] = [];
    (def.triggeredAbilities ?? []).forEach((ability, i) => {
        if (!triggersOn(ability, "PERMANENT_ENTERED")) return;
        const site = `triggeredAbilities[${i}]`;
        if (!ability.head) {
            unread.push({
                site,
                reason: "a PERMANENT_ENTERED trigger with no Trigger Head: what enters is decided by a closure",
            });
            return;
        }
        const ops = sites.find((s) => s.site === site)?.ops ?? [];
        if (paysOnLand(ability.head, ops)) asks = asksFrom("battlefield");
    });
    const asking = sites.find((site) => asksLandThisTurn(site.ops));
    asks ??= asking ? asksFrom(asking.home) : null;
    return asks ? { fires: true, asks, unread } : { fires: false, unread };
}

/** Whether a `forEach` moves the land cards of its controller's graveyard
 *  onto the battlefield. */
function sweepsGraveyardLands(op: EffectOp): boolean {
    const f = fields(op);
    if (f.op !== "forEach") return false;
    const { set: zone, controller, filter } = fields(f.select);
    if (zone !== "graveyard" || !countsOwn({ zone, controller, filter })) {
        return false;
    }
    return (
        namesLand(filter) &&
        childOpArrays(op).some((body) =>
            body.some(
                (inner) =>
                    inner.op === "moveZone" &&
                    inner.to === "battlefield" &&
                    refOf(fields(inner).target) === "$each"
            )
        )
    );
}

/** Whether a `forEach` over cards the script set aside puts those a land can
 *  be among onto the battlefield (Deep Space 9). */
function putsBoundInPlay(op: EffectOp): boolean {
    const f = fields(op);
    if (f.op !== "forEach") return false;
    const select = fields(f.select);
    return (
        select.set === "bound" &&
        select.filter !== undefined &&
        landCanAnswer(select.filter) &&
        childOpArrays(op).some((body) =>
            body.some(
                (inner) =>
                    inner.op === "moveZone" &&
                    inner.to === "battlefield" &&
                    refOf(fields(inner).target) === "$each"
            )
        )
    );
}

/** Whether what a site does makes one more land enter under its
 *  controller's control. `putsItself`: the card is a land, so moving itself
 *  onto the battlefield is one. A pick or a target "a permanent card" can
 *  answer with a land counts (ADR 0192 Amendment I): the goal is the entry.
 *  `blinks`: whether a permanent exiled and returned (a flicker) counts — an
 *  entry, but the land was already in play. */
function givesLand(
    site: ScriptedSite,
    putsItself: boolean,
    blinks: boolean
): boolean {
    const landPicks = new Set<string>();
    for (let i = 0; i < site.ops.length; i++) {
        const f = fields(site.ops[i]);
        // A permanent exiled and named: it may come back (a flicker).
        if (f.op === "exile" && typeof f.bind === "string") {
            if (!blinks) continue;
            const index = fields(f.target).target;
            const target =
                typeof index === "number"
                    ? targetAt(site, site.ops[i], index)
                    : undefined;
            if (
                target !== undefined &&
                target.controller !== "opponent" &&
                landCanAnswer(target)
            ) {
                landPicks.add(f.bind);
            }
            continue;
        }
        const chooser =
            f.player === "controller" || refOf(f.player) === "$each";
        if (f.op !== "choice" || !chooser || f.zone === "battlefield") continue;
        const picksLand =
            f.categories === undefined
                ? landCanAnswer(f.filter)
                : asList(f.categories as unknown).some((c) =>
                      namesLand(fields(c).filter)
                  );
        if (picksLand && typeof f.bind === "string") landPicks.add(f.bind);
    }
    // What a delayed trigger captured keeps the name it was captured under.
    for (let i = 0; i < site.ops.length; i++) {
        const capture = fields(fields(site.ops[i]).capture);
        Object.keys(capture).forEach((name) => {
            const from = refOf(capture[name]);
            if (from !== null && landPicks.has(from)) landPicks.add(name);
        });
    }
    return site.ops.some((op) => {
        const f = fields(op);
        switch (f.op) {
            case "grantExtraLandDrops":
                return f.player === "controller";
            case "lookDistribute":
                return (
                    f.player === "controller" &&
                    f.keepTo === "battlefield" &&
                    f.filter !== undefined &&
                    landCanAnswer(f.filter)
                );
            case "revealUntilMatch":
                return (
                    f.player === "controller" &&
                    f.match === "battlefield" &&
                    f.filter !== undefined &&
                    landCanAnswer(f.filter)
                );
            case "revealTopAndRoute":
                return (
                    f.player === "controller" &&
                    asList(f.routes as unknown).some((route) => {
                        const r = fields(route);
                        return (
                            r.to === "battlefield" &&
                            r.filter !== undefined &&
                            landCanAnswer(r.filter)
                        );
                    })
                );
            case "forEach":
                return sweepsGraveyardLands(op) || putsBoundInPlay(op);
            case "createToken":
                return (
                    f.controller === "controller" &&
                    (hasType(f.token as ExpandedCardDefinition, "Land") ||
                        scriptedSitesOf(f.token as ExpandedCardDefinition).some(
                            (s) => givesLand(s, false, blinks)
                        ))
                );
            case "moveZone": {
                if (f.to !== "battlefield") return false;
                const picked = refOf(f.cards) ?? refOf(f.target);
                if (picked !== null && landPicks.has(picked)) return true;
                if (putsItself && actsOnSource(op)) return true;
                const index = fields(f.target).target;
                if (typeof index !== "number") return false;
                const target = targetAt(site, op, index);
                return (
                    target?.zone === "graveyard" &&
                    target.controller !== "opponent" &&
                    landCanAnswer(target)
                );
            }
            default:
                return false;
        }
    });
}

function readMeets(def: ExpandedCardDefinition): MeetsReading {
    return readLandEntries(def, true);
}

/** The sites of a card that make a land enter under its controller's
 *  control. `blinks`: as `readLandEntries` reads it. */
export function landGivingSites(
    def: ExpandedCardDefinition,
    blinks: boolean
): ScriptedSite[] {
    const isLand = hasType(def, "Land");
    return [
        ...scriptedSitesOf(def).filter((s) => givesLand(s, isLand, blinks)),
        // The ability moves a library card, never the permanent it was given to.
        ...grantedSitesOf(def).filter((s) => givesLand(s, false, blinks)),
    ];
}

/** Whether a card makes one more land enter under its controller's control,
 *  and from where it does. `blinks`: whether a land exiled and returned
 *  counts — an entry the `land-enters` payoff sees, though no land more is
 *  in play after it (the `ramp` enabler's question). */
export function readLandEntries(
    def: ExpandedCardDefinition,
    blinks: boolean
): MeetsReading {
    const extraDrop =
        def.extraLandDrops !== undefined ||
        (def.classLevelBars ?? []).some((b) => b.extraLandDrops !== undefined);
    const giving = landGivingSites(def, blinks);
    if (!extraDrop && giving.length === 0) return { fires: false, unread: [] };
    const inPlay =
        extraDrop || giving.some((site) => site.suppliesFrom === "battlefield");
    return {
        fires: true,
        worksFrom: inPlay ? "battlefield" : giving[0].suppliesFrom,
        unread: [],
    };
}

export const LAND_ENTERS_RULES: readonly RowRule[] = [
    { capability: CAPABILITY, role: "meets", read: readMeets },
    { capability: CAPABILITY, role: "needs", read: readNeeds },
];
