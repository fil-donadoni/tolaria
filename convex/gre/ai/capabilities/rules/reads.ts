// The structural readers the Capability rules share (ADR 0192): what a
// filter's card types are, what a script puts onto the battlefield and from
// where, whether it takes that card away again, what it counts, the tokens it
// makes and the permanents its controller sacrifices to it. Every reader
// reads structured definition fields only — never a card's name, id or
// Oracle text (`__tests__/ruleSource.bot.test.ts`).

import {
    compiledStaticOf,
    type CompiledStaticEffect,
} from "../../../../cards/compiledStatics";
import type {
    CardDefinition,
    EffectOp,
    TargetRequirement,
} from "../../../../cards/types";
import { CASTABLE_PERMANENT_TYPES } from "../../../../cards/types";
import { LAND_TYPES, manaValue } from "../../../constants";
import type { NeedHome, SupplyZone, UnreadShape } from "../types";
import { childOpArrays } from "../../effectOpChildren";
import { flattenOps, type ScriptedSite } from "./sites";

/** A loosely-read object: the readers walk definition data whose exact Op
 *  shape varies by Op. */
type Fields = Readonly<Record<string, unknown>>;

export function fields(value: unknown): Fields {
    return value !== null && typeof value === "object" ? (value as Fields) : {};
}

export function asList<T>(value: T | readonly T[] | undefined): readonly T[] {
    if (value === undefined) return [];
    return Array.isArray(value) ? (value as readonly T[]) : [value as T];
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

/** What a target requirement's `type` names that is no card type. */
const NON_CARD_TARGETS: ReadonlySet<string> = new Set([
    "player",
    "spell",
    "spell-or-permanent",
    "opponent",
]);

/**
 * The card types a filter names, ORed — `null` when it names none (every card
 * type passes). Reads an Effect Script card filter's `type`, a permanent
 * filter's `types` and a target requirement's `type` (where `any` and `card`
 * name no type, and a player or a spell is no card: an empty list).
 */
export function namedTypes(filter: unknown): readonly string[] | null {
    const f = fields(filter);
    const raw = f.types ?? f.type;
    if (raw === undefined) return null;
    const list = asList(raw as string | string[]).filter(
        (t) => typeof t === "string"
    );
    if (list.some((t) => NON_CARD_TARGETS.has(t))) return [];
    if (list.some((t) => t === "any" || t === "card")) return null;
    return list.length > 0 ? list : null;
}

/** The card types a filter excludes: a permanent filter's `excludeTypes`, an
 *  Effect Script card filter's `excludeType`. */
export function excludedTypes(filter: unknown): readonly string[] {
    const f = fields(filter);
    return asList((f.excludeTypes ?? f.excludeType) as string | string[]);
}

/** Whether a card of `type` can pass `filter`. */
export function passesType(filter: unknown, type: string): boolean {
    const types = namedTypes(filter);
    if (excludedTypes(filter).includes(type)) return false;
    return types === null || types.includes(type);
}

/** Whether only cards of `type` pass `filter`. */
export function onlyType(filter: unknown, type: string): boolean {
    const types = namedTypes(filter);
    return types !== null && types.length > 0 && types.every((t) => t === type);
}

/** Every land type, and at least one (CR 205.3i). */
function onlyLandTypes(subtypes: readonly unknown[]): boolean {
    return (
        subtypes.length > 0 &&
        subtypes.every((s) => typeof s === "string" && LAND_TYPES.has(s))
    );
}

/** A filter (permanent or card) that only lands pass: by the card type, by
 *  land types only, or by the basic supertype (CR 205.4c: a basic land). */
export function filtersLands(filter: unknown): boolean {
    if (filter === undefined) return false;
    const types = namedTypes(filter);
    if (types !== null) return onlyType(filter, "Land");
    const f = fields(filter);
    const supertypes = asList((f.supertypes ?? f.supertype) as unknown);
    if (supertypes.includes("Basic")) return true;
    return onlyLandTypes(asList((f.subtypes ?? f.subtype) as unknown));
}

/** CR 110.4 — every card type a permanent has in a "permanent card" filter,
 *  which the compiler writes out as the whole list. */
function namesAnyPermanent(filter: unknown): boolean {
    return ["Artifact", "Creature", "Enchantment", "Planeswalker"].every(
        (type) => passesType(filter, type)
    );
}

/** A filter that NAMES lands, alone or among other types ("an artifact or
 *  land"): its controller can answer it with a land. "A permanent" names
 *  none, whether it is written with no type or with every one. */
export function namesLand(filter: unknown): boolean {
    if (filter === undefined) return false;
    if (filtersLands(filter)) return true;
    const either = asList(fields(filter).any as unknown);
    if (either.some(namesLand)) return true;
    return (
        (namedTypes(filter) ?? []).includes("Land") &&
        !excludedTypes(filter).includes("Land") &&
        !namesAnyPermanent(filter)
    );
}

/** The filter keys that never keep a land out: a card type, the source
 *  aside, a nontoken, where it is, whose it is, how many, and a ceiling on
 *  mana value (a land's is 0, CR 202.3). */
const LAND_NEUTRAL_KEYS: ReadonlySet<string> = new Set([
    "type",
    "types",
    "excludeType",
    "excludeTypes",
    "excludeSource",
    "isToken",
    "zone",
    "controller",
    "count",
    "manaValueAtMost",
    "mvFilter",
]);

/** Whether a land can be the card or permanent `filter` asks for: the filter
 *  names lands, or is "a card" / "a permanent" with nothing narrower (Claws of
 *  Gix, Sun Titan, a discard of any card). A colour, a subtype, a name, a
 *  token or a floor on mana value asked for keeps lands out. */
export function landCanAnswer(filter: unknown): boolean {
    if (filter === undefined || namesLand(filter)) return true;
    const f = fields(filter);
    return (
        Object.keys(f).every((key) => LAND_NEUTRAL_KEYS.has(key)) &&
        f.isToken !== true &&
        fields(f.mvFilter).min === undefined &&
        fields(f.mvFilter).equals === undefined &&
        passesType(filter, "Land")
    );
}

/** Whether a nonland card of `type` can be the card or permanent `filter`
 *  asks for: the filter lets the type through, asks for a card (never a
 *  token only), and is no filter of lands. */
export function typeCanAnswer(filter: unknown, type: string): boolean {
    if (filter === undefined) return true;
    return (
        fields(filter).isToken !== true &&
        passesType(filter, type) &&
        !filtersLands(filter)
    );
}

/** Whether any card at all can be the card or permanent `filter` asks for: it
 *  asks for a card (no token) of some card type. */
export function cardCanAnswer(filter: unknown): boolean {
    if (filter === undefined) return true;
    const types = namedTypes(filter);
    return (
        fields(filter).isToken !== true && (types === null || types.length > 0)
    );
}

/** CR 110.4 — the card types a permanent can have; a land among them has no
 *  mana cost to cheat (CR 202.1b). */
export const NONLAND_PERMANENT_TYPES: readonly string[] =
    CASTABLE_PERMANENT_TYPES;

/** Whether a nonland permanent card can pass `filter`. */
export function passesNonlandPermanent(filter: unknown): boolean {
    return NONLAND_PERMANENT_TYPES.some((t) => passesType(filter, t));
}

// ---------------------------------------------------------------------------
// The card itself
// ---------------------------------------------------------------------------

export function hasType(def: CardDefinition, type: string): boolean {
    return def.types.includes(type as never);
}

/** The card's mana value (CR 202.3), the magnitude of the rows that declare
 *  one. */
export function manaValueOf(def: CardDefinition): number {
    return manaValue(def.manaCost);
}

/** Whether the card has the keyword `keyword` (a static ability string, its
 *  parameter after a space). */
export function hasKeyword(def: CardDefinition, keyword: string): boolean {
    return (def.staticAbilities ?? []).some(
        (k) => k === keyword || k.startsWith(`${keyword} `)
    );
}

// ---------------------------------------------------------------------------
// References inside a script
// ---------------------------------------------------------------------------

/** The binding a value refers to (`{ ref: "$x" }`, or `$x.field`). */
export function refOf(value: unknown): string | null {
    const ref = fields(value).ref;
    if (typeof ref !== "string") return null;
    const dot = ref.indexOf(".");
    return dot === -1 ? ref : ref.slice(0, dot);
}

/** The target index a value names (`{ target: i }`). */
function targetIndexOf(value: unknown): number | null {
    const target = fields(value).target;
    return typeof target === "number" ? target : null;
}

/** Every object an Op acts on, as a value: its `target`, `cards` or
 *  `permanents` operand. */
function operands(op: EffectOp): unknown[] {
    const f = fields(op);
    return [f.target, f.cards, f.permanents, f.card].filter(
        (v) => v !== undefined
    );
}

/** What each `delayedTrigger` capture names, so `$captured` reads as the
 *  binding it was captured from. */
function captureAliases(ops: readonly EffectOp[]): Map<string, string> {
    const out = new Map<string, string>();
    for (let i = 0; i < ops.length; i++) {
        const capture = fields(fields(ops[i]).capture);
        const nameList = Object.keys(capture);
        for (let nameAt = 0; nameAt < nameList.length; nameAt++) {
            const name = nameList[nameAt];
            const ref = refOf(capture[name]);
            if (ref !== null) out.set(name, ref);
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// What a script puts onto the battlefield
// ---------------------------------------------------------------------------

/** One card a script puts onto the battlefield: where from, what its pick
 *  accepted, and the bindings that name it afterwards. */
export interface Placement {
    /** The zone it comes from; undefined when the script does not say. */
    readonly from: string | undefined;
    /** What the choice or the target that picked it accepts. */
    readonly filter: unknown;
    readonly refs: ReadonlySet<string>;
    /** The same script exiled it first: a flicker (CR 603.6a re-entry). */
    readonly flickered: boolean;
}

/** The binding an Op names the card itself by. */
const SOURCE = "$source";

/** Every card the site's script moves onto the battlefield, with the choice
 *  or the target that picked it. */
export function placementsOf(site: ScriptedSite): Placement[] {
    const aliases = captureAliases(site.ops);
    const choices = new Map<string, Fields>();
    const exiled = new Set<string>();
    for (let i = 0; i < site.ops.length; i++) {
        const f = fields(site.ops[i]);
        if (f.op === "choice" && typeof f.bind === "string") {
            choices.set(f.bind, f);
        }
        if (f.op === "exile" && typeof f.bind === "string") {
            exiled.add(f.bind);
        }
    }
    const out: Placement[] = [];
    for (let i = 0; i < site.ops.length; i++) {
        const op = site.ops[i];
        const f = fields(op);
        if (f.op === "sacrificeAndReturn") {
            const index = targetIndexOf(f.returned);
            const target = index === null ? undefined : site.targets[index];
            out.push({
                from: target?.zone ?? "battlefield",
                filter: target,
                refs: new Set(),
                flickered: false,
            });
            continue;
        }
        if (f.op !== "moveZone" || f.to !== "battlefield") continue;
        const refs = new Set<string>();
        if (typeof f.bind === "string") refs.add(f.bind);
        const picked = f.cards ?? f.target;
        const named = refOf(picked);
        const ref = named === null ? null : (aliases.get(named) ?? named);
        const index = targetIndexOf(picked);
        if (ref === SOURCE) continue;
        if (ref !== null) {
            refs.add(ref);
            const choice = choices.get(ref);
            const flickered = exiled.has(ref);
            const from =
                (f.from as string | undefined) ??
                (choice?.zone as string | undefined) ??
                (flickered ? "exile" : undefined);
            out.push({ from, filter: choice?.filter, refs, flickered });
        } else if (index !== null) {
            const target: TargetRequirement | undefined = site.targets[index];
            out.push({
                from:
                    (f.from as string | undefined) ??
                    target?.zone ??
                    "battlefield",
                filter: target,
                refs,
                flickered: false,
            });
        }
    }
    return out;
}

/** Whether an Op acts on the card itself (`$source`): a graveyard trigger
 *  that shuffles or exiles the card it sits on. */
export function actsOnSource(op: EffectOp): boolean {
    return operands(op).some((v) => refOf(v) === SOURCE);
}

/** What each pick of a card in a graveyard accepts — a `choice` over a
 *  graveyard, a target there — whatever the script then does with it. */
export function graveyardPicks(site: ScriptedSite): unknown[] {
    const out: unknown[] = [];
    for (let i = 0; i < site.ops.length; i++) {
        const f = fields(site.ops[i]);
        if (f.op === "choice" && f.zone === "graveyard") out.push(f.filter);
    }
    for (let i = 0; i < site.targets.length; i++) {
        if (site.targets[i].zone === "graveyard") out.push(site.targets[i]);
    }
    return out;
}

/** How a script takes a permanent off the battlefield again: into a
 *  graveyard — it dies (CR 700.4) — or into any other zone, where it only
 *  leaves. */
export type Removal = "dies" | "leaves";

/** The removal each Op that takes a permanent off the battlefield is. */
function removalBy(f: Fields): Removal | null {
    switch (f.op) {
        case "sacrifice":
        case "destroy":
            return "dies";
        case "exile":
            return "leaves";
        case "moveZone":
            if (f.to === "battlefield") return null;
            return f.to === "graveyard" ? "dies" : "leaves";
        default:
            return null;
    }
}

/** How the site's script later takes the placed card away again — a
 *  sacrifice at the next end step (it dies), an exile or a return to hand (it
 *  leaves) — or null when it stays: it touches the battlefield for a moment,
 *  not for good. A script that may do either is read as one that kills. */
export function removalOf(
    site: ScriptedSite,
    placement: Placement
): Removal | null {
    if (placement.refs.size === 0) return null;
    const aliases = captureAliases(site.ops);
    const names = (ref: string): boolean =>
        placement.refs.has(ref) || placement.refs.has(aliases.get(ref) ?? "");
    let found: Removal | null = null;
    for (let i = 0; i < site.ops.length; i++) {
        const op = site.ops[i];
        const removal = removalBy(fields(op));
        if (removal === null || found === "dies") continue;
        const named = operands(op).some((v) => {
            const ref = refOf(v);
            return ref !== null && names(ref);
        });
        if (named) found = removal;
    }
    return found;
}

/** The zones a bounce returns a permanent to. */
const BOUNCE_ZONES: ReadonlySet<unknown> = new Set([
    "hand",
    "library",
    "library-top",
]);

/** Whether the site's script returns a target permanent its controller
 *  controls to a hand or a library — a bounce of its own permanent, any but
 *  lands only. The card itself (`$source`) is no target of its own. */
export function bouncesOwnPermanent(site: ScriptedSite): boolean {
    return site.ops.some((op) => {
        const f = fields(op);
        if (f.op !== "moveZone" || !BOUNCE_ZONES.has(f.to)) return false;
        const index = targetIndexOf(f.target);
        const target = index === null ? undefined : site.targets[index];
        return (
            target !== undefined &&
            target.controller === "you" &&
            (target.zone === undefined || target.zone === "battlefield") &&
            !filtersLands(target)
        );
    });
}

/** Whether the site's script grants the placed card haste (CR 702.10). */
export function hastedPlacement(
    site: ScriptedSite,
    placement: Placement
): boolean {
    return site.ops.some((op) => {
        const f = fields(op);
        if (f.op !== "grantAbility" || f.ability !== "haste") return false;
        const ref = refOf(f.target);
        return ref !== null && placement.refs.has(ref);
    });
}

// ---------------------------------------------------------------------------
// What a card counts
// ---------------------------------------------------------------------------

/** A `count` amount: how many objects of a zone a filter passes. */
export interface CountRead {
    readonly zone: unknown;
    readonly controller: unknown;
    readonly filter: unknown;
}

function collectCounts(value: unknown, out: CountRead[]): void {
    if (value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) collectCounts(value[i], out);
        return;
    }
    const f = value as Fields;
    const count = fields(f.count);
    if (count.zone !== undefined) {
        out.push({
            zone: count.zone,
            controller: count.controller,
            filter: count.filter,
        });
    }
    const keys = Object.keys(f);
    for (let k = 0; k < keys.length; k++) collectCounts(f[keys[k]], out);
}

/** Every `count` amount anywhere in the site's script. */
export function countsIn(ops: readonly EffectOp[]): CountRead[] {
    const out: CountRead[] = [];
    collectCounts(ops, out);
    return out;
}

/** Whether a count reads the ability controller's own objects (or every
 *  player's, which include them). */
export function countsOwn(read: CountRead): boolean {
    return (
        read.controller === undefined ||
        read.controller === "controller" ||
        read.controller === "you" ||
        read.controller === "any"
    );
}

/** The permanents a board-sized mana ability counts (`manaAmountSource`, a
 *  Gaea's Cradle shape), on the controller's own battlefield. */
export function manaSourceFilters(def: CardDefinition): unknown[] {
    const out: unknown[] = [];
    const abilityList = def.activatedAbilities ?? [];
    for (let abilityAt = 0; abilityAt < abilityList.length; abilityAt++) {
        const ability = abilityList[abilityAt];
        const source = fields(ability.manaAmountSource);
        const filter = fields(source.filter);
        if (
            source.filter !== undefined &&
            (filter.controllerRelation === undefined ||
                filter.controllerRelation === "you")
        ) {
            out.push(source.filter);
        }
    }
    return out;
}

/** A `forEach` over the controller's own permanents (an anthem written as a
 *  script, a team pump): the filter it walks. */
export function ownPermanentWalks(ops: readonly EffectOp[]): unknown[] {
    const out: unknown[] = [];
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        if (f.op !== "forEach") continue;
        const select = fields(f.select);
        if (
            select.set === "permanents" &&
            (select.controller === "controller" || select.controller === "you")
        ) {
            out.push(select.filter);
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

/** The tokens a site's script makes. `count` is null when the script says
 *  how many only by an amount computed in play. */
export interface TokensMade {
    readonly types: readonly string[] | null;
    readonly count: number | null;
}

export function tokensMadeIn(ops: readonly EffectOp[]): TokensMade[] {
    const out: TokensMade[] = [];
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        if (f.op !== "createToken" && f.op !== "createTokenCopy") continue;
        const types =
            f.op === "createToken" ? namedTypes(fields(f.token)) : null;
        const count =
            f.count === undefined
                ? 1
                : typeof f.count === "number"
                  ? f.count
                  : null;
        out.push({ types, count });
    }
    return out;
}

// ---------------------------------------------------------------------------
// Sacrifice costs
// ---------------------------------------------------------------------------

/** A cost leg that sacrifices permanents (`permanent: { action:
 *  "sacrifice" }`, the shape every optional cost shares): what it accepts;
 *  undefined for any other cost. */
function sacrificeLeg(cost: unknown): unknown {
    const permanent = fields(fields(cost).permanent);
    return permanent.action === "sacrifice" ? permanent.filter : undefined;
}

/** A permanent its controller sacrifices to a card, other than the card
 *  itself: where, and what the cost accepts. */
export interface OwnSacrifice {
    readonly site: string;
    readonly home: NeedHome;
    readonly filter: unknown;
}

/** Every sacrifice of the controller's own OTHER permanents a card asks for:
 *  an activation cost (CR 602.1), an additional or alternative cost to cast
 *  it (CR 601.2b) — a kicker (CR 702.33a) and a flashback cost (CR 702.34a)
 *  among them — a cumulative upkeep (CR 702.24a), a choice as it enters
 *  (CR 614.12), or a script whose controller chooses what to sacrifice or
 *  pays for an effect with it. */
export function ownSacrificesOf(
    def: CardDefinition,
    sites: readonly ScriptedSite[]
): OwnSacrifice[] {
    const out: OwnSacrifice[] = [];
    (def.activatedAbilities ?? []).forEach((ability, i) => {
        if (ability.cost.sacrificeFilter) {
            out.push({
                site: `activatedAbilities[${i}]`,
                home: "battlefield",
                filter: ability.cost.sacrificeFilter,
            });
        }
    });
    const additional = fields(def.additionalCosts);
    if (additional.sacrificeFilter !== undefined) {
        out.push({
            site: "spell",
            home: "hand",
            filter: additional.sacrificeFilter,
        });
    }
    const alternativeList = def.alternativeCosts ?? [];
    for (
        let alternativeAt = 0;
        alternativeAt < alternativeList.length;
        alternativeAt++
    ) {
        const alternative = alternativeList[alternativeAt];
        const filter = sacrificeLeg(alternative);
        if (filter !== undefined) {
            out.push({ site: "spell", home: "hand", filter });
        }
    }
    const kickerList = def.kickers ?? [];
    for (let k = 0; k < kickerList.length; k++) {
        const filter = sacrificeLeg(kickerList[k]);
        if (filter !== undefined) {
            out.push({ site: "spell", home: "hand", filter });
        }
    }
    const flashback = fields(def.flashback).sacrifice;
    if (flashback !== undefined) {
        out.push({ site: "spell", home: "hand", filter: flashback });
    }
    const upkeep = sacrificeLeg(def.cumulativeUpkeep);
    if (upkeep !== undefined) {
        out.push({
            site: "cumulativeUpkeep",
            home: "battlefield",
            filter: upkeep,
        });
    }
    const entering = def.entersWith?.asEnters ?? [];
    for (let e = 0; e < entering.length; e++) {
        const f = fields(entering[e]);
        if (f.kind === "sacrifice") {
            out.push({ site: "entersWith", home: "hand", filter: f.filter });
        }
    }
    for (let s = 0; s < sites.length; s++) {
        const filters = scriptSacrifices(sites[s].ops);
        for (let i = 0; i < filters.length; i++) {
            out.push({
                site: sites[s].site,
                home: sites[s].home,
                filter: filters[i],
            });
        }
    }
    return out;
}

/** What a script's controller chooses and then sacrifices, or pays a "you
 *  may" with. */
function scriptSacrifices(ops: readonly EffectOp[]): unknown[] {
    return sacrificesChosenBy(ops, (player) => player === "controller");
}

/** The filter of each sacrifice in `ops` whose chooser `isChooser` accepts:
 *  a choice of what to sacrifice, a choice of what to keep when lands can be
 *  among the rest, or a "may" payment of one. */
function sacrificesChosenBy(
    ops: readonly EffectOp[],
    isChooser: (player: unknown) => boolean
): unknown[] {
    const given = new Set<string>();
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        const ref = f.op === "sacrifice" ? refOf(f.permanents) : null;
        if (ref !== null) given.add(ref);
    }
    const out: unknown[] = [];
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        if (!isChooser(f.player)) continue;
        if (f.op === "choice") {
            const sacrifices =
                f.kind === "sacrifice-permanents" ||
                (f.zone === "battlefield" &&
                    typeof f.bind === "string" &&
                    given.has(f.bind));
            if (sacrifices) out.push(f.filter);
        } else if (f.op === "chooseCategorized") {
            const sweep = fields(f.sweep);
            const landsGo =
                f.zone === "battlefield" &&
                sweep.action === "sacrifice" &&
                passesType(sweep.filter, "Land");
            // The rest may be any permanent ("sacrifices the rest"): when a
            // land is one, the chooser decides which.
            if (landsGo) out.push({ type: "Land" });
        } else if (f.op === "mayPay") {
            const filter = sacrificeLeg(f.cost);
            if (filter !== undefined) out.push(filter);
        }
    }
    return out;
}

/** The filter of each sacrifice a card asks of EVERY player, its controller
 *  among them, each choosing their own permanents (CR 701.21a): a sweep of
 *  the players ("each player sacrifices a land"), or a trigger that asks the
 *  player its event names when that can be any of them: the one whose step
 *  begins, or the one who controlled a creature that died. A sacrifice asked
 *  of an opponent is not one. */
export function sharedSacrificesOf(sites: readonly ScriptedSite[]): unknown[] {
    const out: unknown[] = [];
    sites.forEach(({ ops, head: siteHead }) => {
        ops.forEach((op) => {
            if (op.op !== "forEach" || op.select.set !== "players") return;
            const body: EffectOp[] = [];
            childOpArrays(op).forEach((child) => flattenOps(child, body));
            out.push(...sacrificesChosenBy(body, (p) => refOf(p) === "$each"));
        });
        const asked = anyPlayerOf(fields(siteHead));
        if (asked !== null) {
            out.push(
                ...sacrificesChosenBy(ops, (p) => fields(p).ref === asked)
            );
        }
    });
    return out;
}

/** How a trigger's script names the player its event is about, when the head
 *  fires for every player alike; `null` for any other head. */
function anyPlayerOf(head: Readonly<Record<string, unknown>>): string | null {
    if (head.kind === "phase" && head.scope === "each") {
        return "$event.activePlayerId";
    }
    return head.kind === "died" && head.scope === "any"
        ? "$event.controllerId"
        : null;
}

/** The keys a sweep may carry and still reach every land: no narrower than by
 *  card type, its own source aside. */
const WHOLE_SWEEP_KEYS: ReadonlySet<string> = new Set([
    "set",
    "zone",
    "controller",
    "filter",
    "excludeSource",
]);
const CARD_TYPE_KEYS: ReadonlySet<string> = new Set(["type", "excludeType"]);

/** Whether a script destroys (CR 701.8a) or sacrifices every land its
 *  controller has, with everyone's or alone ("destroy all lands", "destroy
 *  all permanents"). One land type, or lands picked out by anything else, is
 *  not every land. */
export function sweepsOwnLands(ops: readonly EffectOp[]): boolean {
    return ops.some((op) => {
        if (op.op !== "forEach" || op.select.set !== "permanents") return false;
        const select = fields(op.select);
        return (
            countsOwn({
                zone: select.zone,
                controller: select.controller,
                filter: select.filter,
            }) &&
            Object.keys(select).every((key) => WHOLE_SWEEP_KEYS.has(key)) &&
            Object.keys(fields(select.filter)).every((key) =>
                CARD_TYPE_KEYS.has(key)
            ) &&
            passesType(select.filter, "Land") &&
            op.effects.some(
                (inner) =>
                    (inner.op === "destroy" || inner.op === "sacrifice") &&
                    refOf(fields(inner).target) === "$each"
            )
        );
    });
}

/** The filter of each sacrifice that is the cost of an activated ability
 *  `def` grants to a permanent (CR 613.1f — Lunarch Mantle). */
export function grantedSacrificeCostsOf(def: CardDefinition): unknown[] {
    return (def.grantTemplates ?? [])
        .map(({ cost }) => cost.sacrificeFilter)
        .filter((filter) => filter !== undefined);
}

/** The filter of each optional sacrifice a site offers to the controller of a
 *  permanent it targets, when that can be its own controller: they pick a
 *  permanent of theirs and take the offer (Chain of Vapor). */
export function offeredSacrificesOf(site: ScriptedSite): unknown[] {
    const bound = new Set<string>();
    for (let i = 0; i < site.ops.length; i++) {
        const f = fields(site.ops[i]);
        const index = targetIndexOf(f.target);
        const target = index === null ? undefined : site.targets[index];
        const mayBeOwn =
            target !== undefined && target.controller === undefined;
        if (mayBeOwn && typeof f.bind === "string") bound.add(f.bind);
    }
    const out: unknown[] = [];
    for (let i = 0; i < site.ops.length; i++) {
        const f = fields(site.ops[i]);
        if (f.op !== "mayPay") continue;
        const player = fields(f.player).ref;
        if (typeof player !== "string" || !player.endsWith(".controller")) {
            continue;
        }
        const filter = sacrificeLeg(f.cost);
        if (filter !== undefined && bound.has(refOf(f.player) ?? "")) {
            out.push(filter);
        }
    }
    return out;
}

/** Whether a script destroys lands its controller chose on the battlefield
 *  ("choose a land of each basic land type, then destroy those lands"). Lands
 *  it TARGETS are aimed at an opponent, and are not read here. */
export function destroysChosenLands(ops: readonly EffectOp[]): boolean {
    const chosen = new Set<string>();
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        if (
            f.op === "choice" &&
            f.player === "controller" &&
            f.zone === "battlefield" &&
            typeof f.bind === "string" &&
            filtersLands(f.filter)
        ) {
            chosen.add(f.bind);
        }
    }
    return ops.some((op) => {
        if (op.op !== "forEach" || op.select.set !== "bound") return false;
        return (
            chosen.has(op.select.ref) &&
            op.effects.some(
                (inner) =>
                    inner.op === "destroy" &&
                    refOf(fields(inner).target) === "$each"
            )
        );
    });
}

/** The filters of a cost leg that discards cards from hand (`hand: { action:
 *  "discard" }`); `{}` for a requirement of any card. */
function discardLeg(cost: unknown): unknown[] {
    const hand = fields(fields(cost).hand);
    if (hand.action !== "discard") return [];
    return asList(hand.requirements as unknown).map(
        (r) => fields(r).filter ?? {}
    );
}

/** One discard of the controller's own cards: what it accepts (`{}` for any
 *  card) and where the card has to be to make it. */
export interface OwnDiscard {
    readonly filter: unknown;
    readonly from: SupplyZone;
}

/** What each discard of the controller's own OTHER cards accepts, `{}` for
 *  any card: an activation cost, an additional or alternative cost to cast
 *  the card, a choice as it enters, a "you may" payment, a script whose
 *  controller chooses what to discard or discards their whole hand — or one
 *  that asks it of every player, its controller among them. */
export function ownDiscardsOf(
    def: CardDefinition,
    sites: readonly ScriptedSite[]
): unknown[] {
    return ownDiscardSourcesOf(def, sites).map((discard) => discard.filter);
}

/** `ownDiscardsOf`, each discard with where the card makes it from: an
 *  ability where its site works from (a granted one in play), a cost to cast
 *  the card or a choice as it enters from hand, a flashback cost from the
 *  graveyard (CR 702.34a), a script where its site does its work. */
export function ownDiscardSourcesOf(
    def: CardDefinition,
    sites: readonly ScriptedSite[]
): OwnDiscard[] {
    const out: OwnDiscard[] = [];
    const push = (from: SupplyZone, filters: readonly unknown[]): void => {
        for (let i = 0; i < filters.length; i++) {
            out.push({ filter: filters[i], from });
        }
    };
    const siteZone = (site: string): SupplyZone =>
        sites.find((s) => s.site === site)?.suppliesFrom ?? "battlefield";
    (def.activatedAbilities ?? []).forEach(({ cost }, i) =>
        push(siteZone(`activatedAbilities[${i}]`), costDiscardsOf(cost))
    );
    (def.grantTemplates ?? []).forEach(({ cost }) =>
        push("battlefield", costDiscardsOf(cost))
    );
    // An additional cost, alone or one of a choice; a flashback cost.
    const additional = fields(def.additionalCosts);
    push("hand", costDiscardsOf(additional));
    asList(additional.oneOf as unknown).forEach((cost) =>
        push("hand", costDiscardsOf(cost))
    );
    push("graveyard", costDiscardsOf(def.flashback));
    (def.alternativeCosts ?? []).forEach((cost) =>
        push("hand", discardLeg(cost))
    );
    (def.entersWith?.asEnters ?? []).forEach((entry) => {
        const f = fields(entry);
        if (f.kind === "discard") push("hand", [f.filter ?? {}]);
    });
    for (let s = 0; s < sites.length; s++) {
        push(sites[s].suppliesFrom, scriptDiscardsOf(sites[s].ops));
    }
    return out;
}

/** What a cost's discard accepts: a card of its controller's choice, one at
 *  random, the last drawn. On an ability of its own or one it grants
 *  (CR 613.1f), or a cost to cast the card. */
function costDiscardsOf(cost: unknown): unknown[] {
    const c = fields(cost);
    const out: unknown[] = [];
    if (c.discardFilter !== undefined) {
        out.push(fields(c.discardFilter).filter ?? {});
    }
    if (c.discardAtRandom !== undefined || c.discardLastDrawn === true) {
        out.push({});
    }
    if (c.discard !== undefined) out.push(fields(c.discard).filter ?? {});
    return out;
}

/** What each discard a script asks of its controller accepts. */
function scriptDiscardsOf(ops: readonly EffectOp[]): unknown[] {
    const out: unknown[] = [];
    const own = (player: unknown): boolean =>
        player === "controller" || refOf(player) === "$each";
    const discarded = new Set<string>();
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        // Whose hand: a card chosen from another player's is theirs.
        const ref = f.op === "discard" && own(f.player) ? refOf(f.cards) : null;
        if (ref !== null) discarded.add(ref);
    }
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        if (!own(f.player)) continue;
        if (f.op === "mayPay") out.push(...discardLeg(f.cost));
        // A discard that names no cards takes the whole hand; one at
        // random can take any card of it.
        if (
            (f.op === "discard" && f.cards === undefined) ||
            f.op === "discardAtRandom"
        ) {
            out.push(f.filter ?? {});
        }
        if (
            f.op === "choice" &&
            f.zone === "hand" &&
            typeof f.bind === "string" &&
            discarded.has(f.bind)
        ) {
            out.push(f.filter ?? {});
        }
    }
    return out;
}

/** What each search of its controller's library accepts when the card found
 *  goes to the graveyard (Entomb); `{}` for any card. */
export function graveyardSearchesOf(sites: readonly ScriptedSite[]): unknown[] {
    const out: unknown[] = [];
    for (let s = 0; s < sites.length; s++) {
        const ops = sites[s].ops;
        for (let i = 0; i < ops.length; i++) {
            const f = fields(ops[i]);
            if (
                f.op !== "choice" ||
                f.zone !== "library" ||
                f.player !== "controller" ||
                typeof f.bind !== "string"
            ) {
                continue;
            }
            const buried = ops.some((op) => {
                const moved = fields(op);
                return (
                    moved.op === "moveZone" &&
                    moved.to === "graveyard" &&
                    refOf(moved.cards) === f.bind
                );
            });
            if (buried) out.push(f.filter ?? {});
        }
    }
    return out;
}

/** Whether a site puts unchosen cards from the top of its controller's
 *  library into their graveyard (CR 701.17a): their own library, every
 *  player's, or a target player's when they may be the target. */
export function millsOwnLibrary(site: ScriptedSite): boolean {
    return site.ops.some((op) => {
        const f = fields(op);
        // A look whose rest goes to the graveyard leaves there what was not
        // kept (Satyr Wayfinder).
        const mills =
            f.op === "mill" ||
            (f.op === "revealUntilMatch" && f.rest === "graveyard") ||
            (f.op === "lookDistribute" && f.destination === "graveyard");
        if (!mills) return false;
        if (f.player === "controller" || refOf(f.player) === "$each") {
            return true;
        }
        const index = targetIndexOf(f.player);
        const target = index === null ? undefined : site.targets[index];
        return (
            target !== undefined &&
            asList(target.type as string | string[]).includes("player") &&
            target.controller === undefined
        );
    });
}

/** Whether a card puts itself into its owner's graveyard as the cost of an
 *  ability of its own: sacrificed (a fetch land, Wasteland, Sakura-Tribe
 *  Elder) or discarded (cycling, CR 702.29a; a channel land). */
export function costSpendsItself(def: CardDefinition): boolean {
    return (def.activatedAbilities ?? []).some(
        ({ cost }) =>
            cost.sacrifice === true ||
            cost.discardThis === true ||
            cost.cyclingCost !== undefined
    );
}

/** Whether a card's script sacrifices the card itself, never as the penalty
 *  for a cost left unpaid (City of Traitors' trigger). */
export function scriptSpendsItself(sites: readonly ScriptedSite[]): boolean {
    return sites.some((site) => {
        const penalties = unlessPaid(site.ops);
        return site.ops.some(
            (op) =>
                op.op === "sacrifice" && actsOnSource(op) && !penalties.has(op)
        );
    });
}

/** The Ops a script runs only when its controller did not pay ("sacrifice it
 *  unless you pay {1}"): a penalty, not what the card is for. */
function unlessPaid(ops: readonly EffectOp[]): ReadonlySet<EffectOp> {
    const out = new Set<EffectOp>();
    for (let i = 0; i < ops.length; i++) {
        const op = ops[i];
        if (op.op !== "if") continue;
        const refused = fields(fields(op.predicate).not).binding;
        if (refused === undefined) continue;
        for (let t = 0; t < op.then.length; t++) out.add(op.then[t]);
    }
    return out;
}

// ---------------------------------------------------------------------------
// Static effects
// ---------------------------------------------------------------------------

/** The static effect fields that hold an amount or a condition as code. */
const STATIC_CLOSURES: readonly string[] = [
    "condition",
    "compute",
    "computeFor",
];

/** The card's static effects, each as the data it was rebuilt from, or as
 *  unread when its amount or condition is a closure with no data beside it
 *  (CR 611.3a). */
export function staticReadsOf(def: CardDefinition): {
    descriptors: CompiledStaticEffect[];
    unread: UnreadShape[];
} {
    const descriptors: CompiledStaticEffect[] = [];
    const unread: UnreadShape[] = [];
    (def.staticEffects ?? []).forEach((effect, i) => {
        const descriptor = compiledStaticOf(effect);
        if (descriptor !== undefined) {
            descriptors.push(descriptor);
            return;
        }
        const f = fields(effect);
        if (STATIC_CLOSURES.some((key) => typeof f[key] === "function")) {
            unread.push({
                site: `staticEffects[${i}]`,
                reason: "a static effect whose amount or condition is a closure: what it counts is not data",
            });
        }
    });
    return { descriptors, unread };
}
