// What ONE card definition declares, counted once (issue #10853).
//
// A definition does not change between two positions, so what the generated
// vector reads off it — its Ops by carrier, its printed cost, the legs of its
// activation costs — is counted the first time the card is met and kept. The
// generator then only ADDS a card's profile into the columns of the zone and
// side the card is in: one call costs the board's size, never the size of the
// scripts on it.
//
// Kept per definition OBJECT, not per card id: a test that swaps a definition
// in (`withTemporaryDefinition`) gets a profile of what it swapped in.
//
// WHAT A PROFILE READS, AND WHAT IT DOES NOT. A site's script is its real
// `effects[]`, else the `aiEffects` shadow a closure card carries for the Bot
// (PRD issue #1423), else its modes' scripts — the same choice the per-Op
// value model makes. An imperative body with no shadow yields no Op column at
// all (ADR 0186: "a trigger behind an opaque closure yields no column"). Not
// read here: the back face of a double-faced card, a split card's halves, an
// Adventure, and the scripts a token is created with — those belong to other
// objects than the card in the zone.

import type {
    CardDefinition,
    ExpandedCardDefinition,
    ActivatedAbility,
    EffectOp,
    ManaCost,
} from "../../../cards/types";
import { manaValue } from "../../constants";
import { childOpArrays } from "../effectOpChildren";
import { phaseHeadOf } from "../triggerHead";
import {
    CARRIERS,
    MANA_SYMBOLS,
    columnLayout,
    type Carrier,
    type ColumnLayout,
} from "./columns";

/** Counts keyed by a position on some axis, as `[position, count, …]` — flat,
 *  so adding a profile into a vector allocates nothing. */
export type AxisCounts = readonly number[];

export type DefinitionProfile = {
    /** Keyed by `opPosition * CARRIERS.length + carrierPosition`. */
    readonly ops: AxisCounts;
    /** Keyed by position in `MANA_SYMBOLS`. */
    readonly manaSymbols: AxisCounts;
    readonly manaValue: number;
    /** Keyed by position on the `cost.activation` leg axis. */
    readonly costLegs: AxisCounts;
    /** The most life the card's step triggers take from its controller, one
     *  firing each (`selfHarmOf`). */
    readonly selfHarm: SelfHarm;
};

/** Damage, then life loss — the first two of `SELF_HARM_MEASURES`. */
export type SelfHarm = readonly [damage: number, lifeLoss: number];

const NO_HARM: SelfHarm = [0, 0];

/** A script-bearing site: the card itself (its spell effect), an activated
 *  ability, a triggered ability, or one mode of any of them. */
type ScriptSite = {
    effects?: readonly EffectOp[];
    aiEffects?: readonly EffectOp[];
    modes?: readonly ScriptSite[];
};

function flatten(counts: Map<number, number>): number[] {
    const keys = [...counts.keys()].sort((a, b) => a - b);
    const out: number[] = [];
    for (let i = 0; i < keys.length; i++) {
        out.push(keys[i], counts.get(keys[i]) as number);
    }
    return out;
}

function bump(counts: Map<number, number>, key: number, by: number): void {
    counts.set(key, (counts.get(key) ?? 0) + by);
}

/** Count every Op of `script`, at any nesting depth, under `carrier`. The
 *  nesting constructs are enumerated by `childOpArrays`, the one authority on
 *  which fields of an Op hold a script. A node naming no registered Op counts
 *  nothing: it has no column, and the census is what reds on that. */
function countScript(
    script: readonly EffectOp[],
    carrier: number,
    layout: ColumnLayout,
    into: Map<number, number>
): void {
    for (let i = 0; i < script.length; i++) {
        const op = script[i];
        const position = layout.opIndex.get(op.op);
        if (position !== undefined) {
            bump(into, position * CARRIERS.length + carrier, 1);
        }
        const children = childOpArrays(op);
        for (let c = 0; c < children.length; c++) {
            countScript(children[c], carrier, layout, into);
        }
    }
}

/** A site's script: real, else shadow, else each mode's. */
function countSite(
    site: ScriptSite,
    carrier: number,
    layout: ColumnLayout,
    into: Map<number, number>
): void {
    if (site.effects && site.effects.length > 0) {
        countScript(site.effects, carrier, layout, into);
        return;
    }
    if (site.aiEffects && site.aiEffects.length > 0) {
        countScript(site.aiEffects, carrier, layout, into);
        return;
    }
    const modes = site.modes ?? [];
    for (let i = 0; i < modes.length; i++) {
        countSite(modes[i], carrier, layout, into);
    }
}

const CARRIER_POSITION: Record<Carrier, number> = {
    spell: CARRIERS.indexOf("spell"),
    activated: CARRIERS.indexOf("activated"),
    triggered: CARRIERS.indexOf("triggered"),
};

/** An activated ability's scripts: the ability's own, and the script a mana
 *  ability runs beside the mana it adds (`manaAbilityEffects`). */
function countActivated(
    ability: ActivatedAbility,
    layout: ColumnLayout,
    into: Map<number, number>
): void {
    countSite(ability, CARRIER_POSITION.activated, layout, into);
    if (ability.manaAbilityEffects) {
        countScript(
            ability.manaAbilityEffects,
            CARRIER_POSITION.activated,
            layout,
            into
        );
    }
}

/** The Ops of ONE ability — what a stack object that is an ability, not a
 *  card, contributes. Kept per carrier: the key is the ability object, and
 *  nothing here assumes an object is only ever asked under one. */
const siteCaches: Record<Carrier, WeakMap<object, AxisCounts>> = {
    spell: new WeakMap(),
    activated: new WeakMap(),
    triggered: new WeakMap(),
};
export function siteOpCounts(
    site: object,
    carrier: "activated" | "triggered"
): AxisCounts {
    const cache = siteCaches[carrier];
    let counts = cache.get(site);
    if (!counts) {
        const into = new Map<number, number>();
        if (carrier === "activated") {
            countActivated(site as ActivatedAbility, columnLayout(), into);
        } else {
            countSite(
                site as ScriptSite,
                CARRIER_POSITION.triggered,
                columnLayout(),
                into
            );
        }
        counts = flatten(into);
        cache.set(site, counts);
    }
    return counts;
}

/** The Ops of ONE mode of a modal spell or ability (CR 700.2), under the
 *  carrier its owner sits on — what a stack object whose modes were chosen
 *  will do, as against everything it prints. */
export function modeOpCounts(mode: object, carrier: Carrier): AxisCounts {
    const cache = siteCaches[carrier];
    let counts = cache.get(mode);
    if (!counts) {
        const into = new Map<number, number>();
        countSite(
            mode as ScriptSite,
            CARRIER_POSITION[carrier],
            columnLayout(),
            into
        );
        counts = flatten(into);
        cache.set(mode, counts);
    }
    return counts;
}

const SYMBOL_POSITION = new Map<string, number>(
    MANA_SYMBOLS.map((symbol, i) => [symbol, i])
);

/** A printed mana cost, symbol by symbol. A numeric `X` is the cost's generic
 *  part (`ManaCost`'s own encoding); a variable `{X}` counts once per printed
 *  pip (`xFactor`). Hybrid and Phyrexian pips are in the mana value but under
 *  no symbol: which one they are is decided as the cost is paid. */
function countManaSymbols(cost: ManaCost | undefined): number[] {
    if (!cost) return [];
    const into = new Map<number, number>();
    const add = (symbol: string, n: number | undefined): void => {
        if (n) bump(into, SYMBOL_POSITION.get(symbol) as number, n);
    };
    add("W", cost.W);
    add("U", cost.U);
    add("B", cost.B);
    add("R", cost.R);
    add("G", cost.G);
    add("C", cost.C);
    add(
        "generic",
        (typeof cost.X === "number" ? cost.X : 0) + (cost.generic ?? 0)
    );
    if (typeof cost.X === "string") add("X", cost.xFactor ?? 1);
    return flatten(into);
}

/** One count per activated ability asking for each leg. A leg set to `false`
 *  or `0` is not asked for. */
function countCostLegs(
    abilities: readonly ActivatedAbility[],
    layout: ColumnLayout
): number[] {
    const into = new Map<number, number>();
    for (let i = 0; i < abilities.length; i++) {
        const cost = abilities[i].cost as Record<string, unknown>;
        const legs = Object.keys(cost);
        for (let k = 0; k < legs.length; k++) {
            const value = cost[legs[k]];
            if (value === undefined || value === false || value === 0) continue;
            const position = layout.costLegIndex.get(legs[k]);
            if (position !== undefined) bump(into, position, 1);
        }
    }
    return flatten(into);
}

/** Whether `player` names the controller of a step trigger on its own
 *  turn: `controller`, or the player whose step it is
 *  (`$event.activePlayerId`, "that player" of "at the beginning of each
 *  player's upkeep") — on the controller's own step, that player is the
 *  controller. */
function namesController(player: unknown): boolean {
    if (player === "controller") return true;
    return (
        typeof player === "object" &&
        player !== null &&
        (player as { ref?: unknown }).ref === "$event.activePlayerId"
    );
}

/** What ONE Op of a step trigger takes from its controller on the
 *  controller's own turn: a `dealDamage` or `loseLife` with a numeric amount
 *  aimed at the controller (`namesController`). An amount the position
 *  decides (an `EffectValue` that is not a number) reads nothing: how much it
 *  is cannot be said from the card alone. */
function ownHarm(op: EffectOp): SelfHarm {
    if (op.op === "dealDamage") {
        const to = op.to as { player?: unknown };
        if (namesController(to.player) && typeof op.amount === "number") {
            return [op.amount, 0];
        }
    } else if (op.op === "loseLife") {
        if (namesController(op.player) && typeof op.amount === "number") {
            return [0, op.amount];
        }
    }
    return NO_HARM;
}

/** The most `script` can take from its controller: its Ops in sequence add
 *  up, and the scripts an Op nests are alternatives — the two sides of a
 *  coin flip (CR 705), an `if`'s branches, a choice's options — of which the
 *  largest is read. A body run more than once (`forEach`, `repeat`) is read
 *  once: an under-count, never an over-count. */
function scriptHarm(script: readonly EffectOp[]): SelfHarm {
    let damage = 0;
    let lifeLoss = 0;
    for (let i = 0; i < script.length; i++) {
        const own = ownHarm(script[i]);
        let branchDamage = 0;
        let branchLoss = 0;
        const children = childOpArrays(script[i]);
        for (let c = 0; c < children.length; c++) {
            const branch = scriptHarm(children[c]);
            branchDamage = Math.max(branchDamage, branch[0]);
            branchLoss = Math.max(branchLoss, branch[1]);
        }
        damage += own[0] + branchDamage;
        lifeLoss += own[1] + branchLoss;
    }
    return [damage, lifeLoss];
}

/** A site's harm: its real script, else its shadow, else its largest mode —
 *  the same choice `countSite` makes. */
function siteHarm(site: ScriptSite): SelfHarm {
    if (site.effects && site.effects.length > 0)
        return scriptHarm(site.effects);
    if (site.aiEffects && site.aiEffects.length > 0) {
        return scriptHarm(site.aiEffects);
    }
    let damage = 0;
    let lifeLoss = 0;
    const modes = site.modes ?? [];
    for (let i = 0; i < modes.length; i++) {
        const mode = siteHarm(modes[i]);
        damage = Math.max(damage, mode[0]);
        lifeLoss = Math.max(lifeLoss, mode[1]);
    }
    return [damage, lifeLoss];
}

/** Issue #13881 — the most life `def`'s "at the beginning of your / each
 *  player's <step>" abilities (CR 603.2b) take from its controller, one
 *  firing each, summed over its abilities: a trigger that fires on the
 *  controller's own turn every turn, whatever else happens. An
 *  intervening-if (CR 603.4) is read as met, since the column is the most a
 *  turn can take. Triggers on any other event — and step triggers scoped to
 *  an opponent's turn only — read nothing. */
function selfHarmOf(def: ExpandedCardDefinition): SelfHarm {
    let damage = 0;
    let lifeLoss = 0;
    const triggered = def.triggeredAbilities ?? [];
    for (let i = 0; i < triggered.length; i++) {
        const head = phaseHeadOf(triggered[i]);
        if (head === undefined) continue;
        if (head.scope !== "your" && head.scope !== "each") continue;
        const harm = siteHarm(triggered[i]);
        damage += harm[0];
        lifeLoss += harm[1];
    }
    return damage === 0 && lifeLoss === 0 ? NO_HARM : [damage, lifeLoss];
}

/** Issue #13882 — the life a stack object's script is SURE to take from its
 *  own controller when it resolves (CR 608.2c): the Ops of the script itself,
 *  aimed at `controller` with a numeric amount, damage and life loss
 *  together. Ops nested in an Op (a coin flip's sides, an `if`'s branches, a
 *  choice's options) may not happen, and modes depend on the choice made:
 *  neither is read. Nor is an `aiEffects` shadow: it says what a closure is
 *  worth, not what it is sure to do. Where `selfHarmOf` reads the most a trigger can take, this
 *  reads the least, because the column it feeds says the game IS lost. */
export function certainSelfHarm(site: object): number {
    const script = (site as ScriptSite).effects ?? [];
    let life = 0;
    for (let i = 0; i < script.length; i++) {
        const op = script[i];
        const aim =
            op.op === "dealDamage"
                ? (op.to as { player?: unknown }).player
                : op.op === "loseLife"
                  ? op.player
                  : undefined;
        if (aim !== "controller") continue;
        const harm = ownHarm(op);
        life += harm[0] + harm[1];
    }
    return life;
}

const profileCache = new WeakMap<CardDefinition, DefinitionProfile>();

/** Everything the generated vector reads off `def`. */
export function profileOf(def: ExpandedCardDefinition): DefinitionProfile {
    let profile = profileCache.get(def);
    if (!profile) {
        const layout = columnLayout();
        const ops = new Map<number, number>();
        countSite(def, CARRIER_POSITION.spell, layout, ops);
        const activated = def.activatedAbilities ?? [];
        for (let i = 0; i < activated.length; i++) {
            countActivated(activated[i], layout, ops);
        }
        const triggered = def.triggeredAbilities ?? [];
        for (let i = 0; i < triggered.length; i++) {
            countSite(triggered[i], CARRIER_POSITION.triggered, layout, ops);
        }
        profile = {
            ops: flatten(ops),
            manaSymbols: countManaSymbols(def.manaCost),
            manaValue: manaValue(def.manaCost),
            costLegs: countCostLegs(activated, layout),
            selfHarm: selfHarmOf(def),
        };
        profileCache.set(def, profile);
    }
    return profile;
}
