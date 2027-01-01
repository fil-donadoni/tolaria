// The structural readers the Capability rules share (ADR 0192): what a
// filter's card types are, what a script puts onto the battlefield and from
// where, whether it takes that card away again, what it counts, the tokens it
// makes and the permanents its controller sacrifices to it. Every reader
// reads structured definition fields only — never a card's name, id or
// Oracle text (`__tests__/ruleSource.bot.test.ts`).

import { namesOnlyYours } from "../../../targetFilters";
import {
    compiledStaticOf,
    type CompiledStaticEffect,
} from "../../../../cards/compiledStatics";
import type {
    CardDefinition,
    EffectOp,
    ExpandedCardDefinition,
} from "../../../../cards/types";
import { CASTABLE_PERMANENT_TYPES } from "../../../../cards/types";
import { DISCARD_HAND_COUNT, LAND_TYPES, manaValue } from "../../../constants";
import type { NeedHome, SupplyZone, UnreadShape } from "../types";
import { childOpArrays } from "../../effectOpChildren";
import {
    flattenOps,
    grantedAbilitySitesOf,
    targetAt,
    type ScriptedSite,
} from "./sites";

/** A loosely-read object: the readers walk definition data whose exact Op
 *  shape varies by Op. */
export type Fields = Readonly<Record<string, unknown>>;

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
    // "A basic land card or Planet card": every alternative a land.
    const either = asList(f.any as unknown);
    if (either.length > 0) return either.every(filtersLands);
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
export function manaValueOf(def: Pick<CardDefinition, "manaCost">): number {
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

/** Whether a script reveals, looks at or exiles cards off the top of a
 *  library its controller can own: theirs, that of a player it names, or a
 *  target player's when they may be the target. */
function readsOwnLibrary(site: ScriptedSite, op: EffectOp): boolean {
    const { player } = fields(op);
    return refOf(player) !== null || millsOwn(site, op, player);
}

/** What an Op puts from the top of a library straight onto the battlefield,
 *  as the filters of the cards it puts there: a reveal until a match (Oath of
 *  Druids), a look that keeps (Aang, at the Crossroads), a reveal routed by
 *  what the card is (Nadu). */
function topOfLibraryFilters(site: ScriptedSite, op: EffectOp): unknown[] {
    const f = fields(op);
    const puts =
        (f.op === "revealUntilMatch" && f.match === "battlefield") ||
        (f.op === "lookDistribute" && f.keepTo === "battlefield");
    if (puts) return readsOwnLibrary(site, op) ? [f.filter ?? {}] : [];
    if (f.op !== "revealTopAndRoute" || !readsOwnLibrary(site, op)) return [];
    return asList(f.routes as unknown)
        .map(fields)
        .filter((route) => route.to === "battlefield")
        .map((route) => route.filter ?? {});
}

/** The cards a `forEach` walks, as the zone they came from and the filter they
 *  passed — or null when the script does not say: the cards of a graveyard
 *  (Replenish), those this script exiled from one and linked to itself (Living
 *  End), those it revealed or exiled off the top of a library (Indomitable
 *  Creativity, Deep Space 9). */
function walkedCards(
    site: ScriptedSite,
    select: Fields
): { from: string; filter: unknown } | null {
    if (select.set === "graveyard") {
        const { set: zone, controller, filter } = select;
        return countsOwn({ zone, controller, filter })
            ? { from: "graveyard", filter: filter ?? {} }
            : null;
    }
    if (select.set === "exiledWithSource") {
        for (let i = 0; i < site.ops.length; i++) {
            const walk = site.ops[i];
            if (walk.op !== "forEach") continue;
            const links = walk.effects.some((inner) => {
                const f = fields(inner);
                return (
                    f.op === "moveZone" &&
                    f.to === "exile" &&
                    f.linkToSource === true &&
                    refOf(f.target) === EACH
                );
            });
            if (links) return walkedCards(site, fields(walk.select));
        }
        return null;
    }
    if (select.set !== "bound") return null;
    for (let i = 0; i < site.ops.length; i++) {
        const op = site.ops[i];
        const f = fields(op);
        const bound =
            (f.op === "revealUntilMatch" && f.bind === select.ref) ||
            (f.op === "exileTopOfLibrary" && f.bindAll === select.ref);
        if (bound && readsOwnLibrary(site, op)) {
            return { from: "library", filter: select.filter ?? f.filter ?? {} };
        }
    }
    return null;
}

/** The member a `forEach` body acts on. */
const EACH = "$each";

/** Every card a `forEach` of the script moves onto the battlefield as the
 *  member it walks. A later Op naming `$each` is another walk's, so only the
 *  move's own binding names the card afterwards. */
function walkedPlacements(site: ScriptedSite): Placement[] {
    const out: Placement[] = [];
    for (let i = 0; i < site.ops.length; i++) {
        const op = site.ops[i];
        if (op.op !== "forEach") continue;
        const body: EffectOp[] = [];
        flattenOps(op.effects, body);
        const move = body
            .map(fields)
            .find(
                (f) =>
                    f.op === "moveZone" &&
                    f.to === "battlefield" &&
                    refOf(f.target) === EACH
            );
        const walked = move && walkedCards(site, fields(op.select));
        if (!walked) continue;
        const refs = new Set<string>();
        if (typeof move.bind === "string") refs.add(move.bind);
        out.push({ ...walked, refs, flickered: false });
    }
    return out;
}

/** The target each name a delayed trigger captured stands for. */
function capturedTargets(ops: readonly EffectOp[]): Map<string, number> {
    const out = new Map<string, number>();
    for (let i = 0; i < ops.length; i++) {
        const capture = fields(fields(ops[i]).capture);
        Object.keys(capture).forEach((name) => {
            const index = targetIndexOf(capture[name]);
            if (index !== null) out.set(name, index);
        });
    }
    return out;
}

/** What a choice's pick accepts: its filter, or one of its categories' when
 *  it asks for one card of each (Gaea's Balance). */
function pickFilterOf(choice: Fields | undefined): unknown {
    if (choice?.filter !== undefined) return choice.filter;
    const categories = asList(choice?.categories as unknown);
    return categories.length === 0
        ? undefined
        : { any: categories.map((category) => fields(category).filter) };
}

/** Every card the site's script moves onto the battlefield, with the choice
 *  or the target that picked it, or the walk or the reveal that found it. */
export function placementsOf(site: ScriptedSite): Placement[] {
    const aliases = captureAliases(site.ops);
    const captured = capturedTargets(site.ops);
    const choices = new Map<string, Fields>();
    const exiled = new Set<string>();
    for (let i = 0; i < site.ops.length; i++) {
        const f = fields(site.ops[i]);
        if (
            (f.op === "choice" || f.op === "selectAtRandom") &&
            typeof f.bind === "string"
        ) {
            choices.set(f.bind, f);
        }
        if (f.op === "divideIntoPiles") {
            const { set: zone, filter } = fields(f.objects);
            [f.chosenBind, f.otherBind].forEach((bind) => {
                if (typeof bind === "string") {
                    choices.set(bind, { zone, filter });
                }
            });
        }
        if (f.op === "exile" && typeof f.bind === "string") {
            exiled.add(f.bind);
        }
    }
    const out: Placement[] = walkedPlacements(site);
    for (let i = 0; i < site.ops.length; i++) {
        const op = site.ops[i];
        const f = fields(op);
        if (f.op === "sacrificeAndReturn") {
            const target = targetAt(site, op, targetIndexOf(f.returned));
            out.push({
                from: target?.zone ?? "battlefield",
                filter: target,
                refs: new Set(),
                flickered: false,
            });
            continue;
        }
        const refs = new Set<string>();
        if (typeof f.bind === "string") refs.add(f.bind);
        const found = topOfLibraryFilters(site, op);
        for (let t = 0; t < found.length; t++) {
            out.push({
                from: "library",
                filter: found[t],
                refs,
                flickered: false,
            });
        }
        if (f.op !== "moveZone" || f.to !== "battlefield") continue;
        const picked = f.cards ?? f.target;
        const named = refOf(picked);
        const ref = named === null ? null : (aliases.get(named) ?? named);
        const index = targetIndexOf(picked);
        const { zone, position, filter } = fields(picked);
        if (ref === SOURCE || ref === EACH) continue;
        if (ref !== null) {
            refs.add(ref);
            const choice = choices.get(ref);
            const flickered = exiled.has(ref);
            const from =
                (f.from as string | undefined) ??
                (choice?.zone as string | undefined) ??
                (flickered ? "exile" : undefined);
            // A target the delayed trigger took with it (earthbend's land).
            const filter =
                pickFilterOf(choice) ??
                targetAt(site, op, captured.get(ref) ?? null);
            out.push({ from, filter, refs, flickered });
        } else if (index !== null) {
            const target = targetAt(site, op, index);
            out.push({
                from:
                    (f.from as string | undefined) ??
                    target?.zone ??
                    "battlefield",
                filter: target,
                refs,
                flickered: false,
            });
        } else if (typeof zone === "string" && position !== undefined) {
            // The top card of a zone (Shallow Grave).
            out.push({ from: zone, filter, refs, flickered: false });
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// What a script lets its controller cast for free
// ---------------------------------------------------------------------------

/** One card a script lets its controller cast or play without paying its
 *  mana cost (CR 118.9: an alternative cost): the zone it was picked in, before
 *  any exile the cast is made from, and what its pick accepted. An opponent's
 *  card is `"opponent"`, whatever zone it came from. */
export interface FreeCast {
    readonly from: string | undefined;
    readonly filter: unknown;
}

/** `FreeCast.from` for a card an opponent owns. */
export const OPPONENTS_CARD = "opponent";

/** Whether a zone named by `owner` (a choice's `zoneOwnerId`) can be its
 *  controller's own: unnamed, the controller, each player, or a target player
 *  who may be them. */
function ownZone(site: ScriptedSite, op: EffectOp, owner: unknown): boolean {
    return owner === undefined || millsOwn(site, op, owner);
}

/** Where the card `ref` names was picked, and what the pick accepted: a
 *  reveal or an exile off the top of a library, a choice or a random pick in
 *  a zone. A choice among exiled cards it names itself is read through the
 *  first of them. */
function boundPick(
    site: ScriptedSite,
    ref: string,
    seen: ReadonlySet<string> = new Set()
): FreeCast | null {
    if (seen.has(ref)) return null;
    for (let i = 0; i < site.ops.length; i++) {
        const op = site.ops[i];
        const f = fields(op);
        if (
            (f.op === "revealUntilMatch" && f.bind === ref) ||
            (f.op === "exileTopOfLibrary" && f.bindAll === ref)
        ) {
            return {
                from: readsOwnLibrary(site, op) ? "library" : OPPONENTS_CARD,
                filter: f.filter ?? {},
            };
        }
        if (
            (f.op !== "choice" && f.op !== "selectAtRandom") ||
            f.bind !== ref
        ) {
            continue;
        }
        const filter = pickFilterOf(f) ?? {};
        if (!ownZone(site, op, f.zoneOwnerId)) {
            return { from: OPPONENTS_CARD, filter };
        }
        const first = refOf(asList(f.candidates as unknown)[0]);
        if (f.zone === "exile" && first !== null) {
            const found = boundPick(site, first, new Set([...seen, ref]));
            return found && { from: found.from, filter };
        }
        return { from: f.zone as string | undefined, filter };
    }
    return null;
}

/** The card another ability of the card exiled and linked to it (CR 607.2a):
 *  hidden away off the top of its controller's library (CR 702.75a), or moved
 *  to exile from where its pick found it. */
function linkedPick(sites: readonly ScriptedSite[]): FreeCast | null {
    for (let s = 0; s < sites.length; s++) {
        const site = sites[s];
        for (let i = 0; i < site.ops.length; i++) {
            const op = site.ops[i];
            const f = fields(op);
            if (f.op === "hideaway") return { from: "library", filter: {} };
            if (f.op !== "moveZone" || f.to !== "exile") continue;
            if (f.linkToSource !== true) continue;
            const named = refOf(f.cards ?? f.target);
            const pick = named === null ? null : boundPick(site, named);
            const target = targetAt(site, op, targetIndexOf(f.target));
            if (pick?.from === OPPONENTS_CARD) return pick;
            if (target?.controller === "opponent") {
                return { from: OPPONENTS_CARD, filter: target };
            }
            return {
                from:
                    (f.from as string | undefined) ??
                    pick?.from ??
                    target?.zone,
                filter: pick?.filter ?? target ?? {},
            };
        }
    }
    return null;
}

/** What `pick` lets through once the cast names the spell types it allows:
 *  the types both allow, or null when they share none. */
function withSpellTypes(pick: FreeCast, spellTypes: unknown): FreeCast | null {
    const named = asList(spellTypes as string | string[]);
    if (named.length === 0) return pick;
    const types = named.filter((t) => passesType(pick.filter, t));
    if (types.length === 0) return null;
    return { from: pick.from, filter: { ...fields(pick.filter), type: types } };
}

/** The card one Op casts, or lets its controller cast or play, without paying
 *  its mana cost — now, during the resolution (CR 608.2g), or later from
 *  exile or a graveyard. */
function freeCastOf(
    site: ScriptedSite,
    sites: readonly ScriptedSite[],
    op: EffectOp
): FreeCast | null {
    const f = fields(op);
    const free =
        (f.op === "castDuringResolution" && f.free === true) ||
        ((f.op === "grantCastFromExile" || f.op === "grantCastFromGraveyard") &&
            f.withoutPayingManaCost === true);
    if (!free) return null;
    if (f.fromTopOfLibrary === true) return { from: "library", filter: {} };
    const card = fields(f.card);
    const index = targetIndexOf(f.card);
    const named = refOf(f.card);
    let pick: FreeCast | null = null;
    if (card.exiledWithSource === true) {
        pick = linkedPick(sites);
    } else if (index !== null) {
        const target = targetAt(site, op, index);
        pick = {
            from:
                target?.controller === "opponent"
                    ? OPPONENTS_CARD
                    : (target?.zone ??
                      (f.op === "grantCastFromGraveyard"
                          ? "graveyard"
                          : (f.source as string | undefined))),
            filter: target,
        };
    } else if (named !== null && named !== SOURCE) {
        pick = boundPick(site, named);
    }
    return pick && withSpellTypes(pick, f.spellTypes);
}

/** Every card the site's script casts, or lets its controller cast or play,
 *  without paying its mana cost; `sites` are the card's own, where an ability
 *  linked to this one exiled the card first. */
export function freeCastsOf(
    site: ScriptedSite,
    sites: readonly ScriptedSite[]
): FreeCast[] {
    const out: FreeCast[] = [];
    for (let i = 0; i < site.ops.length; i++) {
        const cast = freeCastOf(site, sites, site.ops[i]);
        if (cast !== null) out.push(cast);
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

/** One card a script moves out of the exile its own source put it in. */
export interface LinkedReturn {
    readonly site: ScriptedSite;
    /** The zone an ability of the card exiled it from. */
    readonly from: string;
    readonly filter: unknown;
    readonly refs: ReadonlySet<string>;
}

/** Each card an ability puts onto the battlefield, or takes back, among those
 *  another ability of the card exiled with it (CR 607.2a): Emperor of Bones'
 *  creature card, exiled from a graveyard. */
export function linkedReturnsOf(
    sites: readonly ScriptedSite[]
): LinkedReturn[] {
    let from: string | undefined;
    const back: LinkedReturn[] = [];
    for (let s = 0; s < sites.length; s++) {
        const site = sites[s];
        for (let i = 0; i < site.ops.length; i++) {
            const f = fields(site.ops[i]);
            if (f.op !== "moveZone") continue;
            if (f.to === "exile" && f.linkToSource === true) {
                const target = targetAt(
                    site,
                    site.ops[i],
                    targetIndexOf(f.target)
                );
                if (target?.controller !== "opponent") from ??= target?.zone;
            }
            if (!RETURN_ZONES.has(f.to)) continue;
            if (fields(f.target).exiledWithSource !== true) continue;
            const refs = new Set<string>();
            if (typeof f.bind === "string") refs.add(f.bind);
            back.push({ site, from: "", filter: f.filter ?? {}, refs });
        }
    }
    if (from === undefined) return [];
    const zone = from;
    return back.map((taken) => ({ ...taken, from: zone }));
}

/** Whether an amount of the script counts the nontoken creatures that went to
 *  its controller's graveyard this turn (Caller of the Claw). */
export function countsCreaturesBuriedThisTurn(value: unknown): boolean {
    if (value === null || typeof value !== "object") return false;
    const counted = fields(fields(value).nontokenCreaturesToGraveyardThisTurn);
    if (counted.of === "controller") return true;
    return Object.values(value).some(countsCreaturesBuriedThisTurn);
}

/** The zones a card taken back from a graveyard goes to. */
const RETURN_ZONES: ReadonlySet<unknown> = new Set([
    "hand",
    "battlefield",
    "library-top",
]);

/** The Ops that let a card in a graveyard be used from there. */
const GRAVEYARD_USE_OPS: ReadonlySet<unknown> = new Set([
    "grantFlashback",
    "grantCastFromGraveyard",
    "castDuringResolution",
    "becomeCopy",
]);

/** What each card the site's script takes out of, or uses from, a graveyard
 *  its controller can own accepts: a card of their own spent into exile, a
 *  return to hand, to the battlefield or on top of the library, a cast from
 *  there, a payment made of those cards — picked, targeted, the top one or
 *  every one. A card of their own buried in their library counts too (Soldevi
 *  Digger, ADR 0192 Amendment II); a card of any graveyard it
 *  only exiles or buries is aimed at an opponent, and a pick among the cards
 *  the same script has just put there reads no graveyard. */
export function graveyardReturns(site: ScriptedSite): unknown[] {
    const picks = new Map<string, unknown>();
    const out: unknown[] = [];
    for (let i = 0; i < site.ops.length; i++) {
        const op = site.ops[i];
        const f = fields(op);
        const own = f.player === "controller" || refOf(f.player) === EACH;
        // "At random" names no player when the graveyard is the controller's.
        if (
            f.op === "selectAtRandom" &&
            f.zone === "graveyard" &&
            (f.zoneOwnerId === undefined || f.zoneOwnerId === "controller") &&
            typeof f.bind === "string"
        ) {
            picks.set(f.bind, f.filter ?? {});
            continue;
        }
        if (f.op === "divideIntoPiles") {
            const { set: zone, controller, filter } = fields(f.objects);
            if (
                zone === "graveyard" &&
                countsOwn({ zone, controller, filter })
            ) {
                [f.chosenBind, f.otherBind].forEach((bind) => {
                    if (typeof bind === "string") picks.set(bind, filter ?? {});
                });
            }
            continue;
        }
        if (f.op === "choice" && f.zone === "graveyard" && own) {
            const theirs =
                f.candidates === undefined && f.zoneOwnerId === undefined;
            if (theirs && typeof f.bind === "string") {
                picks.set(f.bind, f.filter ?? {});
            }
            continue;
        }
        if (f.op === "mayPay" && f.player === "controller") {
            const paid = fields(fields(f.cost).graveyard);
            if (paid.action !== undefined) out.push(paid.filter ?? {});
            continue;
        }
        if (f.op === "forEach") {
            const { set: zone, controller, filter } = fields(f.select);
            // A walk that never names its member acts once for each (Songs of
            // the Damned): a count.
            const bodies = childOpArrays(op);
            const sweeps =
                zone === "graveyard" &&
                countsOwn({ zone, controller, filter }) &&
                (bodies.some((body) => body.some(takesEach)) ||
                    !JSON.stringify(bodies).includes(`"${EACH}"`));
            // "Return up to X target cards": each target of the site.
            if (
                zone === "targets" ||
                (fields(f.select).zone === "graveyard" && zone === undefined)
            ) {
                const picked = site.targets.filter(
                    (t) => t.zone === "graveyard" && t.controller === "you"
                );
                if (bodies.some((body) => body.some(takesEach))) {
                    out.push(...picked);
                }
            }
            const back =
                zone === "exiledWithSource"
                    ? walkedCards(site, fields(f.select))
                    : null;
            if (sweeps) out.push(filter ?? {});
            else if (back?.from === "graveyard") out.push(back.filter);
            continue;
        }
        const returns =
            f.op === "moveZone"
                ? RETURN_ZONES.has(f.to)
                : GRAVEYARD_USE_OPS.has(f.op);
        const taken = f.cards ?? f.target ?? f.card;
        const target = targetAt(site, op, targetIndexOf(taken));
        if (target?.zone === "graveyard") {
            const mine = target.controller === "you";
            if (mine || (returns && target.controller !== "opponent")) {
                out.push(target);
            }
            continue;
        }
        // Exiled from its controller's own graveyard, for value (Sin, Spira's
        // Punishment).
        const spends =
            f.op === "moveZone" &&
            f.to === "exile" &&
            f.player === "controller";
        const buries = f.op === "moveZone" && f.to === "library";
        if (!returns && !spends && !buries) continue;
        const picked = picks.get(refOf(taken) ?? "");
        if (picked !== undefined) out.push(picked);
        const top = fields(taken);
        if (top.zone === "graveyard" && top.player === "controller") {
            out.push(top.filter ?? {});
        }
    }
    return out;
}

/** What each cost to cast the card paid with cards of its controller's
 *  graveyard accepts (`{}` for any card): a leg of an alternative cost or a
 *  kicker (Spinning Darkness), cards exiled to flash it back, or
 *  collect evidence (CR 701.59a). */
export function graveyardCastCosts(def: CardDefinition): unknown[] {
    const out: unknown[] = [];
    const legs: unknown[] = [
        ...(def.alternativeCosts ?? []),
        ...(def.kickers ?? []),
        def.bestow,
        def.additionalCosts,
    ];
    for (let i = 0; i < legs.length; i++) {
        const leg = fields(legs[i]);
        const spent = fields(leg.graveyard);
        if (spent.action !== undefined) out.push(spent.filter ?? {});
        if (leg.collectEvidence !== undefined) out.push({});
    }
    const back = fields(def.additionalCosts).flashbackExileFromGraveyard;
    if (back !== undefined) out.push(back);
    return out;
}

/** The trigger conditions counting any card there: threshold, delirium. */
const ANY_CARD_CONDITIONS: ReadonlySet<unknown> = new Set([
    "graveyard-count",
    "graveyard-card-types",
]);

/** The trigger conditions counting creature cards above the card itself
 *  (Nether Shadow, CR 404.2). */
const CREATURES_ABOVE_CONDITIONS: ReadonlySet<unknown> = new Set([
    "graveyard-creature-cards-above",
    "graveyard-creature-above",
]);

/** What each condition an ability checks on its controller's graveyard
 *  counts (threshold, delirium): an activation condition (CR 602.5) or the
 *  condition of a trigger (CR 603.4). */
export function graveyardConditions(def: ExpandedCardDefinition): unknown[] {
    const out: unknown[] = [];
    const activated = def.activatedAbilities ?? [];
    for (let i = 0; i < activated.length; i++) {
        const condition = activated[i].activationCondition;
        const comparisons =
            condition !== undefined && "anyOf" in condition
                ? condition.anyOf
                : [condition];
        const sides = comparisons.flatMap((c) => {
            const { left, right } = fields(c);
            return [left, right];
        });
        sides.forEach((side) => {
            const { zone, controller, filter } = fields(fields(side).count);
            if (
                zone === "graveyard" &&
                countsOwn({ zone, controller, filter })
            ) {
                out.push(filter ?? {});
            }
        });
    }
    const triggered = def.triggeredAbilities ?? [];
    for (let i = 0; i < triggered.length; i++) {
        const condition = fields(fields(triggered[i]).headCondition);
        if (ANY_CARD_CONDITIONS.has(condition.kind)) out.push({});
        if (CREATURES_ABOVE_CONDITIONS.has(condition.kind)) {
            out.push({ type: "Creature" });
        }
    }
    return out;
}

/** What each card of a graveyard the permanent enters as a copy of is
 *  (CR 707.2). */
export function graveyardGuises(def: CardDefinition): unknown[] {
    const out: unknown[] = [];
    (def.entersWith?.asEnters ?? []).forEach((entry) => {
        const copied = fields(entry).fromGraveyard;
        if (copied !== undefined) out.push(copied);
    });
    return out;
}

/** What the cards of its controller's graveyard that make the card cost less
 *  are (CR 601.2f), or undefined when none do. */
export function graveyardCostReduction(def: CardDefinition): unknown {
    const { countMode, cardTypes, zones } = fields(
        fields(def.selfCostReduction).costReduction
    );
    if (countMode === "graveyard-card-types") return {};
    const counts =
        countMode === "owned-cards" && asList(zones).includes("graveyard");
    if (!counts) return undefined;
    return cardTypes === undefined ? {} : { type: cardTypes };
}

/** Whether an Op of a walk takes the member it walks out of a graveyard, or
 *  lets it be used from there. */
function takesEach(op: EffectOp): boolean {
    const f = fields(op);
    const acts =
        f.op === "moveZone"
            ? RETURN_ZONES.has(f.to)
            : GRAVEYARD_USE_OPS.has(f.op);
    return acts && refOf(f.target ?? f.card) === EACH;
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
        const target = targetAt(site, op, targetIndexOf(f.target));
        return (
            target !== undefined &&
            namesOnlyYours(target) &&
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

/** Whether the site's script grants `keyword` (CR 613.1f), or makes its
 *  controller a token that has it (CR 111.1) — haste for `aggro`, lifelink
 *  for its hate. */
export function scriptGivesKeyword(
    site: ScriptedSite,
    keyword: string
): boolean {
    return site.ops.some((op) => {
        const f = fields(op);
        if (f.op === "grantAbility") return f.ability === keyword;
        if (f.op !== "createToken" || f.controller !== "controller") {
            return false;
        }
        const statics = fields(f.token).staticAbilities;
        return Array.isArray(statics) && statics.includes(keyword);
    });
}

/** The triggered abilities of each token the site's script makes for its
 *  controller. */
export function tokenTriggersOf(site: ScriptedSite): readonly unknown[] {
    return site.ops.flatMap((op) => {
        const f = fields(op);
        if (f.op !== "createToken" || f.controller !== "controller") return [];
        const triggers = fields(f.token).triggeredAbilities;
        return Array.isArray(triggers) ? triggers : [];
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
// How many cards a means moves (ADR 0192 Amendment I, point 6)
// ---------------------------------------------------------------------------

/** Cards moved to a graveyard by one means, read as data: `filter` is what it
 *  accepts, `cards` how many — a literal, or null when the count is computed
 *  in play (X, a count of something, a whole hand) — and `chosen` whether its
 *  controller picks them rather than the top of a library, chance or a sweep
 *  (CR 701.9a, 701.17a). */
export interface CardsMoved {
    readonly filter: unknown;
    readonly cards: number | null;
    readonly chosen: boolean;
}

/** A literal count, or null for one computed in play. "Any number" is
 *  written as the largest safe count (Scapeshift's lands): as many as its
 *  controller picks, so computed in play too. */
export function literalCount(value: unknown): number | null {
    return typeof value === "number" && value < Number.MAX_SAFE_INTEGER
        ? value
        : null;
}

/** How many cards a `choice` Op's `count` picks: a literal, the literal
 *  ceiling of an "up to N" range, or null when computed in play. */
export function choiceCount(count: unknown): number | null {
    const range = fields(count);
    return "min" in range && "max" in range
        ? literalCount(range.max)
        : literalCount(count);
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

/** How many permanents a sacrifice leg gives up: its fixed cardinal, or null
 *  for a summed-power threshold (any number of them). */
function sacrificeLegCount(cost: unknown): number | null {
    return literalCount(fields(fields(cost).permanent).count);
}

/** A permanent its controller sacrifices to a card, other than the card
 *  itself: where, what the cost accepts and how many it takes. */
export interface OwnSacrifice {
    readonly site: string;
    readonly home: NeedHome;
    readonly filter: unknown;
    readonly cards: number | null;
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
                cards:
                    ability.cost.sacrificeFilterCount === undefined
                        ? 1
                        : literalCount(ability.cost.sacrificeFilterCount),
            });
        }
    });
    const additional = fields(def.additionalCosts);
    if (additional.sacrificeFilter !== undefined) {
        out.push({
            site: "spell",
            home: "hand",
            filter: additional.sacrificeFilter,
            cards: literalCount(additional.sacrificeFilterCount ?? 1),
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
            out.push({
                site: "spell",
                home: "hand",
                filter,
                cards: sacrificeLegCount(alternative),
            });
        }
    }
    const kickerList = def.kickers ?? [];
    for (let k = 0; k < kickerList.length; k++) {
        const filter = sacrificeLeg(kickerList[k]);
        if (filter !== undefined) {
            out.push({
                site: "spell",
                home: "hand",
                filter,
                cards: sacrificeLegCount(kickerList[k]),
            });
        }
    }
    const flashbackCost = fields(def.flashback);
    const flashback = flashbackCost.sacrifice;
    if (flashback !== undefined) {
        const count = flashbackCost.sacrificeCount;
        out.push({
            site: "spell",
            home: "hand",
            filter: flashback,
            cards: typeof count === "number" ? count : 1,
        });
    }
    // A cumulative upkeep asks more each turn (CR 702.24a): computed in play.
    const upkeep = sacrificeLeg(def.cumulativeUpkeep);
    if (upkeep !== undefined) {
        out.push({
            site: "cumulativeUpkeep",
            home: "battlefield",
            filter: upkeep,
            cards: null,
        });
    }
    const entering = def.entersWith?.asEnters ?? [];
    for (let e = 0; e < entering.length; e++) {
        const f = fields(entering[e]);
        if (f.kind === "sacrifice") {
            out.push({
                site: "entersWith",
                home: "hand",
                filter: f.filter,
                cards: 1,
            });
        }
    }
    for (let s = 0; s < sites.length; s++) {
        const moved = scriptSacrifices(sites[s].ops);
        for (let i = 0; i < moved.length; i++) {
            out.push({
                site: sites[s].site,
                home: sites[s].home,
                filter: moved[i].filter,
                cards: moved[i].cards,
            });
        }
    }
    return out;
}

/** What a script's controller chooses and then sacrifices, or pays a "you
 *  may" with. */
function scriptSacrifices(ops: readonly EffectOp[]): CardsMoved[] {
    return sacrificesChosenBy(ops, (f) => f.player === "controller");
}

/** Each sacrifice of its controller's own permanents a site's script lets an
 *  opponent pick (`player: "opponent"` over the controller's battlefield,
 *  `zoneOwnerId: "controller"`): the price of a drawback left unpaid, still
 *  a card of theirs put into their graveyard (ADR 0192 Amendment IV). The
 *  opponent picks, so none is chosen. */
export function opponentPickedSacrificesOf(site: ScriptedSite): CardsMoved[] {
    return sacrificesChosenBy(
        site.ops,
        (f) => f.player === "opponent" && f.zoneOwnerId === "controller"
    ).map((moved) => ({ ...moved, chosen: false }));
}

/** Each sacrifice in `ops` whose Op `isChooser` accepts, with what it
 *  takes: a choice of what to sacrifice, a choice of what to keep when lands
 *  can be among the rest (how many go is computed in play), or a "may"
 *  payment of one. */
function sacrificesChosenBy(
    ops: readonly EffectOp[],
    isChooser: (op: Fields) => boolean
): CardsMoved[] {
    const given = new Set<string>();
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        const ref = f.op === "sacrifice" ? refOf(f.permanents) : null;
        if (ref !== null) given.add(ref);
    }
    const out: CardsMoved[] = [];
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        if (!isChooser(f)) continue;
        if (f.op === "choice") {
            const sacrifices =
                f.kind === "sacrifice-permanents" ||
                (f.zone === "battlefield" &&
                    typeof f.bind === "string" &&
                    given.has(f.bind));
            if (sacrifices) {
                out.push({
                    filter: f.filter,
                    cards: choiceCount(f.count),
                    chosen: true,
                });
            }
        } else if (f.op === "chooseCategorized") {
            const sweep = fields(f.sweep);
            const landsGo =
                f.zone === "battlefield" &&
                sweep.action === "sacrifice" &&
                passesType(sweep.filter, "Land");
            // The rest may be any permanent ("sacrifices the rest"): when a
            // land is one, the chooser decides which.
            if (landsGo) {
                out.push({
                    filter: { type: "Land" },
                    cards: null,
                    chosen: true,
                });
            }
        } else if (f.op === "mayPay") {
            const filter = sacrificeLeg(f.cost);
            if (filter !== undefined) {
                out.push({
                    filter,
                    cards: sacrificeLegCount(f.cost),
                    chosen: true,
                });
            }
        }
    }
    return out;
}

/** Each sacrifice a card asks of EVERY player, its controller among them,
 *  each choosing their own permanents (CR 701.21a), with the site asking it:
 *  a sweep of the players ("each player sacrifices a land"), or a trigger
 *  that asks the player its event names when that can be any of them: the
 *  one whose step begins, or the one who controlled a creature that died. A
 *  sacrifice asked of an opponent is not one. */
export function sharedSacrificesOf(
    sites: readonly ScriptedSite[]
): (CardsMoved & { readonly site: string })[] {
    const out: (CardsMoved & { readonly site: string })[] = [];
    sites.forEach(({ site, ops, head: siteHead }) => {
        const push = (moved: readonly CardsMoved[]): void => {
            for (let i = 0; i < moved.length; i++) {
                out.push({ ...moved[i], site });
            }
        };
        ops.forEach((op) => {
            if (op.op !== "forEach" || op.select.set !== "players") return;
            const body: EffectOp[] = [];
            childOpArrays(op).forEach((child) => flattenOps(child, body));
            push(sacrificesChosenBy(body, (f) => refOf(f.player) === "$each"));
        });
        const asked = anyPlayerOf(fields(siteHead));
        if (asked !== null) {
            push(
                sacrificesChosenBy(ops, (f) => fields(f.player).ref === asked)
            );
        }
    });
    return out;
}

/** How a trigger's script names the player its event is about, when the head
 *  fires for every player alike (the one whose step begins, who casts a
 *  spell, whose creature died); `null` for any other head. */
export function anyPlayerOf(
    head: Readonly<Record<string, unknown>>
): string | null {
    if (head.kind === "phase" && head.scope === "each") {
        return "$event.activePlayerId";
    }
    if (head.kind === "spell-cast" && head.scope === "any") {
        return "$event.caster";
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

/** Each sacrifice that is the cost of an activated ability `def` grants to a
 *  permanent (CR 613.1f — Lunarch Mantle). */
export function grantedSacrificeCostsOf(def: CardDefinition): CardsMoved[] {
    const out: CardsMoved[] = [];
    const grants = def.grantTemplates ?? [];
    for (let i = 0; i < grants.length; i++) {
        const { cost } = grants[i];
        if (cost.sacrificeFilter === undefined) continue;
        out.push({
            filter: cost.sacrificeFilter,
            cards: cost.sacrificeFilterCount ?? 1,
            chosen: true,
        });
    }
    return out;
}

/** Each optional sacrifice a site offers to the controller of a permanent it
 *  targets, when that can be its own controller: they pick a permanent of
 *  theirs and take the offer (Chain of Vapor). */
export function offeredSacrificesOf(site: ScriptedSite): CardsMoved[] {
    const bound = new Set<string>();
    for (let i = 0; i < site.ops.length; i++) {
        const f = fields(site.ops[i]);
        const target = targetAt(site, site.ops[i], targetIndexOf(f.target));
        const mayBeOwn =
            target !== undefined && target.controller === undefined;
        if (mayBeOwn && typeof f.bind === "string") bound.add(f.bind);
    }
    const out: CardsMoved[] = [];
    for (let i = 0; i < site.ops.length; i++) {
        const f = fields(site.ops[i]);
        if (f.op !== "mayPay") continue;
        const player = fields(f.player).ref;
        if (typeof player !== "string" || !player.endsWith(".controller")) {
            continue;
        }
        const filter = sacrificeLeg(f.cost);
        if (filter !== undefined && bound.has(refOf(f.player) ?? "")) {
            out.push({
                filter,
                cards: sacrificeLegCount(f.cost),
                chosen: true,
            });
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

/** Each requirement of a cost leg that discards cards from hand (`hand: {
 *  action: "discard" }`), its filter `{}` for any card; its payer chooses
 *  the cards. */
function discardLeg(cost: unknown): CardsMoved[] {
    const hand = fields(fields(cost).hand);
    if (hand.action !== "discard") return [];
    return asList(hand.requirements as unknown).map((r) => ({
        filter: fields(r).filter ?? {},
        cards: literalCount(fields(r).count),
        chosen: true,
    }));
}

/** One discard of the controller's own cards: what it accepts (`{}` for any
 *  card), how many and whether they choose them, and where the card has to
 *  be to make it. */
export interface OwnDiscard extends CardsMoved {
    readonly from: SupplyZone;
    /** The site making it: an ability, `spell`, `entersWith`, or
     *  `grantTemplates[i]`. */
    readonly site: string;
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
    const push = (
        site: string,
        from: SupplyZone,
        moved: readonly CardsMoved[]
    ): void => {
        for (let i = 0; i < moved.length; i++) {
            out.push({ ...moved[i], from, site });
        }
    };
    const siteZone = (site: string): SupplyZone =>
        sites.find((s) => s.site === site)?.suppliesFrom ?? "battlefield";
    (def.activatedAbilities ?? []).forEach(({ cost }, i) => {
        const site = `activatedAbilities[${i}]`;
        push(site, siteZone(site), costDiscardsOf(cost));
    });
    (def.grantTemplates ?? []).forEach(({ cost }, i) =>
        push(`grantTemplates[${i}]`, "battlefield", costDiscardsOf(cost))
    );
    // An additional cost, alone or one of a choice; a flashback cost.
    const additional = fields(def.additionalCosts);
    push("spell", "hand", costDiscardsOf(additional));
    asList(additional.oneOf as unknown).forEach((cost) =>
        push("spell", "hand", costDiscardsOf(cost))
    );
    push("spell", "graveyard", costDiscardsOf(def.flashback));
    (def.alternativeCosts ?? []).forEach((cost) =>
        push("spell", "hand", discardLeg(cost))
    );
    (def.kickers ?? []).forEach((cost) =>
        push("spell", "hand", discardLeg(cost))
    );
    (def.entersWith?.asEnters ?? []).forEach((entry) => {
        const f = fields(entry);
        if (f.kind === "discard") {
            push("entersWith", "hand", [
                { filter: f.filter ?? {}, cards: 1, chosen: true },
            ]);
        }
    });
    const scripted = [...sites, ...grantedAbilitySitesOf(def)];
    for (let s = 0; s < scripted.length; s++) {
        const { site, suppliesFrom } = scripted[s];
        push(site, suppliesFrom, [
            ...scriptDiscardsOf(scripted[s]),
            ...tokenDiscardsOf(scripted[s].ops),
        ]);
    }
    return out;
}

/** What a cost's discard accepts: cards of its controller's choice, cards at
 *  random, the last drawn. On an ability of its own or one it grants
 *  (CR 613.1f), or a cost to cast the card ("discard X cards": computed). */
function costDiscardsOf(cost: unknown): CardsMoved[] {
    const c = fields(cost);
    const out: CardsMoved[] = [];
    if (c.discardFilter !== undefined) {
        const chosen = fields(c.discardFilter);
        out.push({
            filter: chosen.filter ?? {},
            cards: literalCount(chosen.count),
            chosen: true,
        });
    }
    if (c.discardAtRandom !== undefined) {
        // `DISCARD_HAND_COUNT` is the whole hand: how many is the hand's.
        const random = c.discardAtRandom;
        out.push({
            filter: {},
            cards:
                typeof random === "number" && random >= DISCARD_HAND_COUNT
                    ? null
                    : literalCount(random),
            chosen: false,
        });
    }
    if (c.discardLastDrawn === true) {
        out.push({ filter: {}, cards: 1, chosen: false });
    }
    if (c.discard !== undefined) {
        const chosen = fields(c.discard);
        out.push({
            filter: chosen.filter ?? {},
            cards: literalCount(chosen.count),
            chosen: true,
        });
    }
    return out;
}

/** What each ability of a token the script makes for its controller discards as
 *  its cost (a Blood token). */
function tokenDiscardsOf(ops: readonly EffectOp[]): CardsMoved[] {
    const out: CardsMoved[] = [];
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        if (f.op !== "createToken" || f.controller !== "controller") continue;
        const abilities = asList(fields(f.token).activatedAbilities as unknown);
        for (let a = 0; a < abilities.length; a++) {
            out.push(...costDiscardsOf(fields(abilities[a]).cost));
        }
    }
    return out;
}

/** What each discard a script asks of its controller takes: a whole hand
 *  (how many is computed in play) and cards at random are not chosen. A
 *  target player who also draws by the same script may be its controller
 *  (Dack Fayden), and so may one who may copy the spell (Chain of Smog); one
 *  only made to discard is an opponent. */
function scriptDiscardsOf(site: ScriptedSite): CardsMoved[] {
    const { ops } = site;
    const out: CardsMoved[] = [];
    // By the requirement, not its place: each mode has a target 0 of its own.
    const looting = new Set<unknown>();
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        const gains = f.op === "draw" || f.op === "copyResolvingSpell";
        const index = gains ? targetIndexOf(f.player) : null;
        if (index !== null && millsOwn(site, ops[i], f.player)) {
            looting.add(targetAt(site, ops[i], index));
        }
    }
    const own = (op: EffectOp): boolean => {
        const { player } = fields(op);
        const index = targetIndexOf(player);
        return (
            namesOwnPlayer(site, player) ||
            (index !== null && looting.has(targetAt(site, op, index)))
        );
    };
    const discarded = new Set<string>();
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        // Whose hand: a card chosen from another player's is theirs.
        const ref = f.op === "discard" && own(ops[i]) ? refOf(f.cards) : null;
        if (ref !== null) discarded.add(ref);
    }
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        if (!own(ops[i])) continue;
        if (f.op === "mayPay") out.push(...discardLeg(f.cost));
        // All of it but what is kept (Noxious Vapors).
        const sweep = fields(f.sweep);
        if (f.op === "chooseCategorized" && sweep.action === "discard") {
            out.push({
                filter: sweep.filter ?? {},
                cards: null,
                chosen: false,
            });
        }
        // A discard that names no cards takes the whole hand; one at
        // random can take any card of it.
        if (f.op === "discard" && f.cards === undefined) {
            out.push({ filter: f.filter ?? {}, cards: null, chosen: false });
        }
        if (f.op === "discardAtRandom") {
            out.push({
                filter: f.filter ?? {},
                cards: literalCount(f.count),
                chosen: false,
            });
        }
        if (
            f.op === "choice" &&
            f.zone === "hand" &&
            typeof f.bind === "string" &&
            discarded.has(f.bind)
        ) {
            out.push({
                filter: f.filter ?? {},
                cards: choiceCount(f.count),
                chosen: true,
            });
        }
    }
    return out;
}

/** Each search of its controller's library whose found cards go to the
 *  graveyard, all of them (Entomb) or those a player then picks among them
 *  (Gifts Ungiven), with its site: what it accepts (`{}` for any card) and
 *  how many go there, of its controller's choice or not. */
export function graveyardSearchesOf(
    sites: readonly ScriptedSite[]
): (CardsMoved & { readonly site: string })[] {
    const out: (CardsMoved & { readonly site: string })[] = [];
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
            const buried = (bind: unknown): boolean =>
                ops.some((op) => {
                    const moved = fields(op);
                    return (
                        moved.op === "moveZone" &&
                        moved.to === "graveyard" &&
                        refOf(moved.cards) === bind
                    );
                });
            const split = ops
                .map(fields)
                .find(
                    (then) =>
                        then.op === "choice" &&
                        typeof then.bind === "string" &&
                        asList(then.candidates as unknown).some(
                            (candidate) => refOf(candidate) === f.bind
                        ) &&
                        buried(then.bind)
                );
            if (!buried(f.bind) && split === undefined) continue;
            const picked = buried(f.bind) ? f : split!;
            out.push({
                filter: f.filter ?? {},
                cards: choiceCount(picked.count),
                chosen: picked.player === "controller",
                site: sites[s].site,
            });
        }
    }
    return out;
}

/** The unchosen cards each Op of a site puts from the top of its
 *  controller's library into their graveyard (CR 701.17a) — their own library,
 *  every player's, or a target player's when they may be the target: what they
 *  can be (`{}` for any card) and how many, a literal or null when computed in
 *  play. A look or a dig whose rest goes to the graveyard leaves there what was
 *  not kept (Satyr Wayfinder). */
export function ownMillsOf(site: ScriptedSite): CardsMoved[] {
    const out: CardsMoved[] = [];
    for (let i = 0; i < site.ops.length; i++) {
        const mill = millOf(site, site.ops[i]);
        if (mill === null) continue;
        if (!millsOwn(site, site.ops[i], mill.player)) continue;
        out.push({ filter: mill.filter, cards: mill.cards, chosen: false });
    }
    return out;
}

/** What one Op puts from the top of a library into a graveyard, or null for an
 *  Op that puts none there: a mill (of X, or repeated while a condition holds:
 *  computed), a surveil of up to so many (CR 701.25a),
 *  an explore of a nonland card (CR 701.44a),
 *  a manifest dread, the one of two not manifested (CR 701.62a),
 *  the rest of a look, a dig or a reveal, a pile. */
function millOf(
    site: ScriptedSite,
    op: EffectOp
): { player: unknown; filter: unknown; cards: number | null } | null {
    const f = fields(op);
    const any = (cards: number | null, player: unknown = f.player) => ({
        player,
        filter: {},
        cards,
    });
    switch (f.op) {
        case "mill":
            return any(
                f.repeatWhile === undefined ? literalCount(f.count) : null
            );
        case "scryReorder":
            return f.destination === "graveyard"
                ? any(literalCount(f.count))
                : null;
        case "explore":
            return {
                player: "controller",
                filter: { excludeType: "Land" },
                cards: 1,
            };
        case "manifestDread":
            return any(1, f.player ?? "controller");
        case "revealUntilMatch":
            return f.rest === "graveyard" ? any(null) : null;
        case "revealTopAndRoute": {
            const buries =
                f.fallback === "graveyard" ||
                asList(f.routes as unknown).some(
                    (route) => fields(route).to === "graveyard"
                );
            return buries ? any(literalCount(f.count ?? 1)) : null;
        }
        case "digMatchingToHand": {
            // One that takes every card it reveals (Dark Confidant) leaves
            // none behind.
            const keepsAll = Object.keys(fields(f.filter)).length === 0;
            return f.destination === "graveyard" && !keepsAll
                ? any(literalCount(f.look))
                : null;
        }
        case "lookDistribute": {
            if (f.destination !== "graveyard") return null;
            const look = literalCount(f.look);
            const take = literalCount(f.take ?? 1);
            return any(
                look === null || take === null ? null : Math.max(0, look - take)
            );
        }
        case "divideIntoPiles": {
            const { set, player } = fields(f.objects);
            const piles = [f.chosenBind, f.otherBind];
            const buried = site.ops.some((inner) => {
                const move = fields(inner);
                return (
                    move.op === "moveZone" &&
                    move.to === "graveyard" &&
                    piles.includes(refOf(move.cards))
                );
            });
            return set === "library-top" && buried ? any(null, player) : null;
        }
        default:
            return null;
    }
}

/** Whether `player` is the script's controller, every player in turn, or the
 *  one a trigger firing for every player is about (Oath of Druids). */
function namesOwnPlayer(site: ScriptedSite, player: unknown): boolean {
    if (player === "controller") return true;
    // The whole reference: a trigger's player is a field of its event.
    const { ref } = fields(player);
    return (
        typeof ref === "string" &&
        (ref === EACH || ref === anyPlayerOf(fields(site.head)))
    );
}

/** Whether a mill of `player`'s library can be its controller's own. */
function millsOwn(site: ScriptedSite, op: EffectOp, player: unknown): boolean {
    if (namesOwnPlayer(site, player)) return true;
    const target = targetAt(site, op, targetIndexOf(player));
    return (
        target !== undefined &&
        asList(target.type as string | string[]).includes("player") &&
        target.controller === undefined
    );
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
