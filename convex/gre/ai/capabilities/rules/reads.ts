// The structural readers the Capability rules share (ADR 0192): what a
// filter's card types are, what a script puts onto the battlefield and from
// where, whether it takes that card away again, what it counts, the tokens it
// makes and the permanents its controller sacrifices to it. Every reader
// reads structured definition fields only — never a card's name, id or
// Oracle text (`__tests__/ruleSource.bot.test.ts`).

import type {
    CardDefinition,
    EffectOp,
    TargetRequirement,
} from "../../../../cards/types";
import { LAND_TYPES, manaValue } from "../../../constants";
import type { RequirerHome } from "../types";
import type { ScriptedSite } from "./sites";

/** A loosely-read object: the readers walk definition data whose exact Op
 *  shape varies by Op. */
type Fields = Readonly<Record<string, unknown>>;

function fields(value: unknown): Fields {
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

/** The card types a filter excludes (`excludeTypes`). */
export function excludedTypes(filter: unknown): readonly string[] {
    return asList(fields(filter).excludeTypes as string | string[]);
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

/** CR 110.4 — the card types a permanent can have; a land among them has no
 *  mana cost to cheat (CR 202.1b). */
export const NONLAND_PERMANENT_TYPES: readonly string[] = [
    "Artifact",
    "Battle",
    "Creature",
    "Enchantment",
    "Planeswalker",
];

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
function refOf(value: unknown): string | null {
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

/** Whether a site's script puts a card it chose into a graveyard — from
 *  hand (a discard of the controller's own choosing) or from library (a
 *  search whose destination is the graveyard). */
export function choosesIntoGraveyard(site: ScriptedSite): boolean {
    const chosen = new Set<string>();
    for (let i = 0; i < site.ops.length; i++) {
        const f = fields(site.ops[i]);
        if (
            f.op === "choice" &&
            typeof f.bind === "string" &&
            (f.zone === "hand" || f.zone === "library") &&
            (f.player === "controller" || f.player === undefined)
        ) {
            chosen.add(f.bind);
        }
    }
    return site.ops.some((op) => {
        const f = fields(op);
        const ref = refOf(f.cards);
        if (ref === null || !chosen.has(ref)) return false;
        if (f.op === "discard") return f.player === "controller";
        return f.op === "moveZone" && f.to === "graveyard";
    });
}

/** Ops that take a permanent off the battlefield again. */
const REMOVING_OPS: ReadonlySet<string> = new Set([
    "sacrifice",
    "exile",
    "destroy",
    "moveZone",
]);

/** Whether the site's script later takes the placed card away again — a
 *  sacrifice at the next end step, an exile, a return to hand: it touches the
 *  battlefield for a moment, not for good. */
export function removedAgain(
    site: ScriptedSite,
    placement: Placement
): boolean {
    if (placement.refs.size === 0) return false;
    const aliases = captureAliases(site.ops);
    const names = (ref: string): boolean =>
        placement.refs.has(ref) || placement.refs.has(aliases.get(ref) ?? "");
    return site.ops.some((op) => {
        const f = fields(op);
        if (!REMOVING_OPS.has(f.op as string)) return false;
        if (f.op === "moveZone" && f.to === "battlefield") return false;
        return operands(op).some((v) => {
            const ref = refOf(v);
            return ref !== null && names(ref);
        });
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

/** A permanent its controller sacrifices to a card, other than the card
 *  itself: where, and what the cost accepts. */
export interface OwnSacrifice {
    readonly site: string;
    readonly home: RequirerHome;
    readonly filter: unknown;
}

/** Every sacrifice of the controller's own OTHER permanents a card asks for:
 *  an activation cost (CR 602.1), an additional or alternative cost to cast
 *  it (CR 601.2b), or a script whose controller chooses what to sacrifice. */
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
        const permanent = fields(fields(alternative).permanent);
        if (permanent.action === "sacrifice") {
            out.push({ site: "spell", home: "hand", filter: permanent.filter });
        }
    }
    for (let s = 0; s < sites.length; s++) {
        const ops = sites[s].ops;
        for (let i = 0; i < ops.length; i++) {
            const f = fields(ops[i]);
            if (
                f.op === "choice" &&
                f.kind === "sacrifice-permanents" &&
                f.player === "controller"
            ) {
                out.push({
                    site: sites[s].site,
                    home: sites[s].home,
                    filter: f.filter,
                });
            }
        }
    }
    return out;
}

/** Whether a land sacrifices itself to an ability of its own (a fetch land,
 *  Wasteland): it goes to its owner's graveyard as a cost. */
export function landSacrificesItself(def: CardDefinition): boolean {
    return (
        hasType(def, "Land") &&
        (def.activatedAbilities ?? []).some((a) => a.cost.sacrifice === true)
    );
}
