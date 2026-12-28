// `removal` (ADR 0192 Amendment I, point 4): one role only — the card answers
// a card of the other deck, and no card of its own deck is paid by it. Read
// on the enabler side; its variant is WHAT it answers and WHERE:
//
// - a permanent taken off the battlefield or hurt (CR 701.8 destroy, CR 701.13
//   exile, a return to hand or library, CR 120 damage, CR 701.21 a sacrifice
//   its controller is made to make): one target the card may aim at an
//   opponent's permanent, every permanent a sweep takes that is not only its
//   controller's own, or the permanent an opponent picks to sacrifice. By
//   the types it can take: `creature` (damage to any target included: it
//   answers a creature), `land`, else `permanent`. The same by the other
//   ways to take or hurt it: toughness lowered (CR 704.5f), a creature made
//   to fight (CR 701.14a), a control change (CR 613.1b), an exile until it
//   leaves; over the permanents a vote picks, or the targets an
//   overloaded spell sweeps (CR 702.96a); and by an ability the card grants
//   (CR 613.1f), which a permanent of its controller's uses. A -1/-1 counter
//   lowers toughness (CR 122.1a); each player made to sacrifice, by a walk
//   of the players or by the player whose step begins, is an opponent made
//   to; the creature across the combat from the card's own (CR 509.1h) is
//   an opponent's; a static -N/-N or a granted ability that takes its
//   bearer, on every creature, is read by its compiled filter or by probing
//   its closure (`staticProbe.ts`);
// - an Aura that takes the permanent it enchants (CR 303.4, a control
//   change), stops it attacking, lowers its toughness, or keeps it from
//   untapping (CR 502.3) or taps it each turn — unless it hands it an
//   ability that untaps it: by the types it can enchant; a static that keeps
//   a group of creatures from untapping is a creature removal;
// - a target spell countered (CR 701.6a): `spell` — never ward's counter of
//   what targets its own permanent;
// - a card an opponent discards (CR 701.9), or one taken from their hand:
//   `hand` — a discard of its controller's own is `discard`'s.
//
// Not removal: a target its controller can only aim at their own permanents,
// a card in a graveyard (graveyard hate), damage to a player.

import { namesOnlyYours } from "../../../targetFilters";
import { familyVariantFilters } from "../../../../cards/capabilityRegistry";
import {
    compiledStaticOf,
    type CompiledStaticEffect,
} from "../../../../cards/compiledStatics";
import type {
    EffectOp,
    ExpandedCardDefinition,
    StaticEffect,
    TargetRequirement,
} from "../../../../cards/types";
import { childOpArrays } from "../../effectOpChildren";
import { namedSweepsOf, readAsSweep } from "../../namedSweep";
import type { CapabilityRule, FamilyMeetsReading } from "../types";
import {
    anyPlayerOf,
    asList,
    fields,
    hasType,
    landCanAnswer,
    refOf,
    type Fields,
} from "./reads";
import {
    effectSitesOf,
    flattenOps,
    grantedAbilitySitesOf,
    grantedSitesOf,
    scriptedSitesOf,
    targetAt,
    type ScriptedSite,
} from "./sites";
import { reachesOpponentCreature } from "./staticProbe";

const FAMILY = "removal";

/** What a removal answers: a variant of the `removal` family. */
export type RemovalAnswer =
    | "creature"
    | "land"
    | "permanent"
    | "spell"
    | "hand";

/** The family's variants, in declaration order. */
const VARIANTS: readonly string[] = familyVariantFilters(FAMILY).map(
    ([variant]) => variant
);

/** The target words that name no card type: a player, any target (damage),
 *  a spell, a card in another zone. */
const NON_TYPE_TARGETS: ReadonlySet<string> = new Set([
    "player",
    "any",
    "spell",
    "spell-or-permanent",
    "card",
]);

/** The card types a creature removal may take beside creatures: what can be
 *  dealt damage (CR 120.3) — "destroy target creature or planeswalker". */
const DAMAGEABLE: ReadonlySet<string> = new Set([
    "Creature",
    "Planeswalker",
    "Battle",
]);

/** What a removal answers, by the target words or card types it can take;
 *  null when it can take no permanent. */
export function answerOfTypes(types: readonly string[]): RemovalAnswer | null {
    if (types.includes("any")) return "creature";
    if (types.includes("spell-or-permanent")) return "permanent";
    const cardTypes = types.filter((type) => !NON_TYPE_TARGETS.has(type));
    if (cardTypes.length === 0) return null;
    if (cardTypes.every((type) => type === "Land")) return "land";
    if (
        cardTypes.includes("Creature") &&
        cardTypes.every((type) => DAMAGEABLE.has(type))
    ) {
        return "creature";
    }
    return "permanent";
}

/** What a filter over permanents answers: by its card types, every permanent
 *  when it names none. */
function answerOfFilter(filter: unknown): RemovalAnswer | null {
    const types = asList(fields(filter).type as string | string[] | undefined);
    return types.length === 0 ? "permanent" : answerOfTypes(types);
}

/** What one removal can take: the card types or target words its target
 *  names, or the filter of the permanents it sweeps or a choice picks. */
export type RemovalReach =
    | {
          readonly types: readonly string[];
          readonly excluded: readonly string[];
          /** The target must have a colour: never a land, which has none
           *  (CR 105.2c). */
          readonly colored: boolean;
      }
    | SweepReach;

/** What a sweep can take: the filter of the permanents it takes. */
export type SweepReach = { readonly filter: unknown };

/** What a target requirement reaches: its types, less the ones it excludes
 *  ("target nonland permanent"). */
function reachOfTarget(req: TargetRequirement): RemovalReach {
    return {
        types: asList(req.type),
        excluded: asList(req.excludeTypes),
        colored:
            req.colorFilter !== undefined ||
            req.colorFilterAny !== undefined ||
            (req.colorCountFilter?.min ?? 0) > 0,
    };
}

/** What a reach answers (`answerOfTypes`, `answerOfFilter`). */
function answerOfReach(reach: RemovalReach): RemovalAnswer | null {
    return "types" in reach
        ? answerOfTypes(reach.types)
        : answerOfFilter(reach.filter);
}

/** Whether a removal of `reach` can take a land: a target that may be one
 *  (Pillage's "artifact or land", Vindicate's any permanent; never a
 *  "nonland permanent"), or a filter a land passes (Jokulhaups' artifacts,
 *  creatures and lands). */
export function reachesLand(reach: RemovalReach): boolean {
    return "types" in reach
        ? !reach.colored &&
              !reach.excluded.includes("Land") &&
              (reach.types.includes("Land") ||
                  reach.types.includes("spell-or-permanent"))
        : landCanAnswer(reach.filter);
}

/** Whether a target requirement can be aimed at a permanent an opponent
 *  controls. */
export function aimsAtOpponents(req: TargetRequirement): boolean {
    return !namesOnlyYours(req) && req.zone !== "graveyard";
}

/** The operand of a removal Op naming the permanent it takes or hurts; null
 *  for any other Op. */
export function victimOf(f: Fields): unknown {
    switch (f.op) {
        case "destroy":
        case "exile":
        case "exileWithAttachments":
        case "gainControl":
            return f.target;
        case "fight":
            return f.other;
        case "pump":
            return lowersToughness(f.toughness) ? f.target : null;
        case "counters":
            return f.action === "add" && f.counter === "-1/-1"
                ? f.target
                : null;
        case "dealDamage":
            return f.to;
        case "sacrifice":
            return f.permanents ?? f.target;
        case "moveZone":
            return f.to === "battlefield" ? null : (f.target ?? f.cards);
        default:
            return null;
    }
}

/** Whether a toughness change lowers it: a negative number, or an amount
 *  negated (`-X`). */
function lowersToughness(amount: unknown): boolean {
    if (typeof amount === "number") return amount < 0;
    return fields(amount).negate !== undefined;
}

/** The players a script names who are not its controller: an opponent, or
 *  a target player the card may aim at one. */
export function namesOpponent(
    site: ScriptedSite,
    op: EffectOp,
    player: unknown
): boolean {
    if (player === "opponent") return true;
    const index = fields(player).target;
    if (typeof index !== "number") return false;
    const req = targetAt(site, op, index);
    return (
        req !== undefined &&
        asList(req.type).includes("player") &&
        req.controller !== "you"
    );
}

/** Whether a player value may be an opponent of the site's controller: an
 *  opponent, a target player not only its controller, each player in a walk
 *  of the players (`$each`), or the player a trigger's event names when its
 *  head fires for every player alike (`anyPlayerOf`: the one whose step
 *  begins). */
export function mayBeOpponent(
    site: ScriptedSite,
    op: EffectOp,
    player: unknown
): boolean {
    if (refOf(player) === "$each") return true;
    const ref = fields(player).ref;
    if (ref !== undefined && ref === anyPlayerOf(fields(site.head))) {
        return true;
    }
    return namesOpponent(site, op, player);
}

/** The `$event` fields that name the creature across the combat from the
 *  card's own (CR 509.1h), by the side of the block its head fires on: the
 *  pair's complement, or the other side's id. */
const COMBAT_PARTNER_REFS: Readonly<Record<string, ReadonlySet<string>>> = {
    blocks: new Set(["$event.otherCombatant", "$event.attackerId"]),
    "becomes-blocked": new Set(["$event.otherCombatant", "$event.blockerId"]),
    "blocks-or-becomes-blocked": new Set([
        "$event.otherCombatant",
        "$event.attackerId",
        "$event.blockerId",
    ]),
};

/** Whether `ref` names the creature across the combat from the card itself,
 *  in a trigger on its own block: always a creature of an opponent's. */
function namesCombatPartner(site: ScriptedSite, victim: unknown): boolean {
    const ref = fields(victim).ref;
    if (typeof ref !== "string") return false;
    const head = fields(site.head);
    if (head.scope !== undefined && head.scope !== "self") return false;
    const refs = COMBAT_PARTNER_REFS[head.kind as string];
    return refs !== undefined && refs.has(ref);
}

/** Whether a counter is aimed at a target spell (CR 701.6a) — not ward's
 *  counter of what targeted its permanent, a protection and no answer. */
function countersTargetSpell(
    site: ScriptedSite,
    op: EffectOp,
    victim: unknown
): boolean {
    const index = fields(victim).target;
    if (typeof index !== "number") return false;
    const req = targetAt(site, op, index);
    if (req === undefined || req.spellTargetsSelfSource === true) return false;
    const types = asList(req.type);
    return types.includes("spell") || types.includes("spell-or-permanent");
}

/** The choices of a script, by the name they bind; a vote is read as the
 *  choice of a permanent among its candidates, a division into piles as the
 *  choice of either pile among the permanents divided (Bend or Break: an
 *  opponent's lands), a delayed trigger's capture of a creature's combat
 *  partners as a choice among the creatures across the combat from the
 *  creature it names (CR 508.1a, 509.1a: the active player attacks, the
 *  defending player blocks) — an opponent's, unless that creature can only
 *  be an opponent's, whose partners are its controller's own. */
function choicesByBind(site: ScriptedSite): Map<string, Fields> {
    const ops = site.ops;
    const out = new Map<string, Fields>();
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
        if (f.op === "divideIntoPiles") {
            const objects = fields(f.objects);
            if (objects.set !== "permanents") continue;
            const pile = {
                op: "choice",
                zone: "battlefield",
                filter: {
                    ...fields(objects.filter),
                    controller: objects.controller,
                },
            };
            if (typeof f.chosenBind === "string") out.set(f.chosenBind, pile);
            if (typeof f.otherBind === "string") out.set(f.otherBind, pile);
            continue;
        }
        if (f.op === "delayedTrigger") {
            const capture = fields(f.capture);
            Object.keys(capture).forEach((bind) => {
                const select = fields(fields(capture[bind]).select);
                if (select.set !== "combatPartners") return;
                const index = fields(select.of).target;
                const named = targetAt(
                    site,
                    ops[i],
                    typeof index === "number" ? index : null
                );
                out.set(bind, {
                    op: "choice",
                    zone: "battlefield",
                    filter: {
                        type: "Creature",
                        controller:
                            named?.controller === "opponent"
                                ? "controller"
                                : "opponent",
                    },
                });
            });
            continue;
        }
        if (typeof f.bind !== "string") continue;
        if (f.op === "choice") out.set(f.bind, f);
        if (f.op === "vote") {
            const candidates = fields(f.candidates);
            out.set(f.bind, {
                op: "choice",
                zone: candidates.zone,
                filter: {
                    ...fields(candidates.filter),
                    controller: candidates.controller,
                },
            });
        }
    }
    return out;
}

/** Whether a `forEach` body takes or hurts each object it walks. */
export function takesEach(op: EffectOp): boolean {
    const body: EffectOp[] = [];
    childOpArrays(op).forEach((ops) => flattenOps(ops, body));
    return body.some((inner) => refOf(victimOf(fields(inner))) === "$each");
}

/** What every target `op` may name can be: an Op that acts on all of them,
 *  as damage divided among them (CR 601.2d) or an overloaded sweep. */
function reachesOfTargets(
    site: ScriptedSite,
    op: EffectOp,
    out: RemovalReach[]
): void {
    const targets = site.targetsByOp.get(op) ?? [];
    for (let t = 0; t < targets.length; t++) {
        if (!aimsAtOpponents(targets[t])) continue;
        out.push(reachOfTarget(targets[t]));
    }
}

/** What a `forEach` over a site's own targets, or over the permanents a
 *  choice or a vote bound, can take when it takes each: the targets an
 *  overloaded spell sweeps (CR 702.96a), the permanents with the most votes. */
function reachesOfWalk(
    site: ScriptedSite,
    op: EffectOp,
    choices: ReadonlyMap<string, Fields>,
    out: RemovalReach[]
): void {
    const f = fields(op);
    if (f.op !== "forEach" || !takesEach(op)) return;
    const select = fields(f.select);
    if (select.set === "targets") {
        reachesOfTargets(site, op, out);
        return;
    }
    const reach = reachOfVictim(site, op, select, choices);
    if (reach !== null) out.push(reach);
}

/** Whether a move takes a card from an opponent's hand: the player whose
 *  hand it leaves is not its controller. */
function takesFromHand(site: ScriptedSite, op: EffectOp, f: Fields): boolean {
    return (
        f.op === "moveZone" &&
        f.from === "hand" &&
        f.to !== "battlefield" &&
        namesOpponent(site, op, f.player)
    );
}

/** What one removal Op of a site can take, from the permanent it names: a
 *  target, the creature across the combat from the card's own, or a
 *  permanent a choice on the battlefield picked — by a player who may be an
 *  opponent (an edict), among an opponent's permanents, or among every
 *  player's (Sundering Titan's land of each basic land type). */
function reachOfVictim(
    site: ScriptedSite,
    op: EffectOp,
    victim: unknown,
    choices: ReadonlyMap<string, Fields>
): RemovalReach | null {
    const index = fields(victim).target;
    if (typeof index === "number") {
        const req = targetAt(site, op, index);
        if (req === undefined || !aimsAtOpponents(req)) return null;
        return reachOfTarget(req);
    }
    if (namesCombatPartner(site, victim)) {
        return { filter: { type: "Creature", controller: "opponent" } };
    }
    const ref = refOf(victim);
    const choice = ref === null ? undefined : choices.get(ref);
    if (choice === undefined || choice.zone !== "battlefield") return null;
    const filter = fields(choice.filter);
    const opponents =
        mayBeOpponent(site, op, choice.player) ||
        choice.allControllers === true ||
        filter.controller === "opponent" ||
        filter.controllerRelation === "opponents";
    return opponents ? { filter: choice.filter } : null;
}

/** What a sweep can take: a `forEach` over every player's permanents, or an
 *  opponent's, that takes or hurts each one — the filter of the permanents
 *  it walks. */
function reachOfSweep(op: EffectOp): SweepReach | null {
    const f = fields(op);
    if (f.op !== "forEach") return null;
    const select = fields(f.select);
    if (select.set !== "permanents" || select.controller === "controller") {
        return null;
    }
    return takesEach(op) ? { filter: select.filter } : null;
}

/** What one Op sweeps, not only of its controller's: a `forEach` over the
 *  permanents that takes or hurts each (`reachOfSweep`), or damage dealt to
 *  each creature (CR 120.3) — the reading `go-wide` hate and `mass-removal`
 *  share. Null for any other Op. */
export function sweepReachOf(op: EffectOp): SweepReach | null {
    const f = fields(op);
    if (f.op !== "dealDamageToEach") return reachOfSweep(op);
    if (f.creatures === undefined || f.creatures === false) return null;
    const creatures = fields(f.creatures);
    if (creatures.controller === "controller") return null;
    return { filter: { ...creatures, type: "Creature" } };
}

/** What a division into piles sweeps (CR 700.3): the permanents divided,
 *  not only its controller's, when the script of a pile takes each one —
 *  Do or Die's destroy, Liliana of the Veil's sacrifice. */
function reachOfPiles(op: EffectOp): SweepReach | null {
    const f = fields(op);
    if (f.op !== "divideIntoPiles") return null;
    const objects = fields(f.objects);
    if (objects.set !== "permanents" || objects.controller === "controller") {
        return null;
    }
    const piles = new Set([f.chosenBind, f.otherBind]);
    const body: EffectOp[] = [];
    childOpArrays(op).forEach((ops) => flattenOps(ops, body));
    const takesPile = body.some((inner) => {
        const select = fields(fields(inner).select);
        return (
            select.set === "bound" && piles.has(select.ref) && takesEach(inner)
        );
    });
    return takesPile ? { filter: objects.filter } : null;
}

/** What a player's keep sweeps (CR 701.21a): each permanent they control
 *  that they do not keep, sacrificed — a player not only the controller,
 *  as each player in turn (Cataclysm, Global Ruin). The filter of the
 *  permanents swept. */
function reachOfKeep(op: EffectOp): SweepReach | null {
    const f = fields(op);
    if (
        f.op !== "chooseCategorized" ||
        f.zone !== "battlefield" ||
        f.onPicked !== "keep" ||
        f.player === undefined ||
        f.player === "controller"
    ) {
        return null;
    }
    const sweep = fields(f.sweep);
    return sweep.action === "sacrifice" ? { filter: sweep.filter } : null;
}

/** What a compiled static descriptor reaches as a group: its filter, when
 *  it reaches permanents not only its controller's. Null for a descriptor
 *  scoped to the card itself, what it is attached to, or a chosen creature
 *  type (`appliesTo`, no filter). */
function reachOfScope(descriptor: CompiledStaticEffect): SweepReach | null {
    const d = fields(descriptor);
    if (d.filter === undefined) return null;
    const filter = fields(d.filter);
    if (
        filter.controllerRelation === "you" ||
        filter.controllerRelation === "self"
    ) {
        return null;
    }
    return { filter: { type: filter.types, excludeType: filter.excludeTypes } };
}

/** What a static effect sweeps by lowering toughness (CR 613.4c, 704.5f):
 *  a `pt-buff` rebuilt from a compiled descriptor whose filter reaches
 *  permanents not only its controller's (`reachOfScope`) — "White
 *  creatures get -1/-1", "Creatures your opponents control get -2/-2".
 *  Null for a hand-written effect, whose reach is a closure (`applies`). */
function staticShrinkReachOf(effect: StaticEffect): SweepReach | null {
    const descriptor = compiledStaticOf(effect);
    if (descriptor === undefined || descriptor.kind !== "pt-buff") return null;
    const toughness = fields(descriptor).toughness;
    if (typeof toughness !== "number" || toughness >= 0) return null;
    return reachOfScope(descriptor);
}

/** Whether a granted ability's script takes the permanent bearing it
 *  (`$source`): "destroy this creature unless you pay {1}". */
function takesBearer(site: ScriptedSite): boolean {
    return site.ops.some((op) => refOf(victimOf(fields(op))) === "$source");
}

/** The grants of `def` whose ability takes the permanent bearing it, each
 *  with the static effect that grants it (CR 613.1f) — The Tabernacle at
 *  Pendrell Vale's upkeep destroy, Magus of the Tabernacle's sacrifice. A
 *  grant is paired with the abilities of its kind, triggered or activated,
 *  never by the ability's id: a rule reads structure only. */
export function bearerTakingGrantsOf(
    def: ExpandedCardDefinition
): { readonly index: number; readonly effect: StaticEffect }[] {
    const takes: Readonly<Record<string, boolean>> = {
        "triggered-grant": grantedSitesOf(def).some(takesBearer),
        "activated-grant": grantedAbilitySitesOf(def).some(takesBearer),
    };
    const out: { index: number; effect: StaticEffect }[] = [];
    (def.staticEffects ?? []).forEach((effect, index) => {
        if (takes[fields(effect).kind as string] === true) {
            out.push({ index, effect });
        }
    });
    return out;
}

/** What a grant sweeps: a grant rebuilt from a compiled descriptor whose
 *  filter reaches permanents not only its controller's (`reachOfScope`), of
 *  an ability that takes the permanent bearing it (`bearerTakingGrantsOf`)
 *  — Magus of the Tabernacle's "All creatures have …". Null for a
 *  hand-written grant, whose reach is a closure (`applies`), and for an
 *  Aura's, which reaches the one permanent it enchants. */
function grantSweepReachOf(effect: StaticEffect): SweepReach | null {
    const descriptor = compiledStaticOf(effect);
    return descriptor === undefined ? null : reachOfScope(descriptor);
}

/** Every sweep `def` makes, not only of its controller's permanents, at any
 *  site it works at (`effectSitesOf`): a sweep Op (`sweepReachOf`), a
 *  division into piles (`reachOfPiles`), a keep (`reachOfKeep`), an
 *  overload (`overloadReachesOf`), a static toughness loss
 *  (`staticShrinkReachOf`) and a grant that takes each permanent bearing it
 *  (`grantSweepReachOf`). A static's or a grant's reach keeps only the
 *  card types of its filter, never a colour or a token limit: enough to
 *  ask whether it can take a creature, not what it answers. `go-wide` and
 *  `aggro` hate and `mass-removal` read it whole. */
export function sweepReachesOf(def: ExpandedCardDefinition): RemovalReach[] {
    const reaches: RemovalReach[] = [];
    const sites = effectSitesOf(def);
    for (let s = 0; s < sites.length; s++) {
        const ops = sites[s].ops;
        const named = namedSweepsOf(ops);
        for (let i = 0; i < ops.length; i++) {
            const reach =
                sweepReachOf(readAsSweep(ops[i], named)) ??
                reachOfPiles(ops[i]) ??
                reachOfKeep(ops[i]);
            if (reach !== null) reaches.push(reach);
        }
    }
    reaches.push(...overloadReachesOf(def));
    (def.staticEffects ?? []).forEach((effect) => {
        const reach = staticShrinkReachOf(effect);
        if (reach !== null) reaches.push(reach);
    });
    bearerTakingGrantsOf(def).forEach(({ effect }) => {
        const reach = grantSweepReachOf(effect);
        if (reach !== null) reaches.push(reach);
    });
    return reaches;
}

/** What an overloaded spell sweeps (CR 702.96a: its text's "target" becomes
 *  "each"): the targets its spell's `forEach` walks and takes each of, when
 *  they may be an opponent's. Empty for a card with no overload. */
export function overloadReachesOf(def: ExpandedCardDefinition): RemovalReach[] {
    const reaches: RemovalReach[] = [];
    if (def.overload === undefined) return reaches;
    const spell = scriptedSitesOf(def).find((site) => site.site === "spell");
    if (spell === undefined) return reaches;
    for (let i = 0; i < spell.ops.length; i++) {
        const op = spell.ops[i];
        const f = fields(op);
        if (f.op !== "forEach" || fields(f.select).set !== "targets") continue;
        if (takesEach(op)) reachesOfTargets(spell, op, reaches);
    }
    return reaches;
}

/** Every answer one site's script gives: a spell or a hand card in `out`,
 *  each permanent removal as what it can take in `reaches` — its sweeps
 *  aside, which `sweepReachesOf` reads. */
function siteAnswers(
    site: ScriptedSite,
    out: Set<RemovalAnswer>,
    reaches: RemovalReach[]
): void {
    const choices = choicesByBind(site);
    for (let i = 0; i < site.ops.length; i++) {
        const op = site.ops[i];
        const f = fields(op);
        if (f.op === "counter") {
            if (countersTargetSpell(site, op, f.target)) out.add("spell");
            continue;
        }
        if (f.op === "discard" || f.op === "discardAtRandom") {
            if (namesOpponent(site, op, f.player)) out.add("hand");
            continue;
        }
        if (takesFromHand(site, op, f)) {
            out.add("hand");
            continue;
        }
        if (f.op === "dealDamageDividedAsChosen") {
            reachesOfTargets(site, op, reaches);
            continue;
        }
        reachesOfWalk(site, op, choices, reaches);
        const victim = victimOf(f);
        if (victim === null || victim === undefined) continue;
        const reach = reachOfVictim(site, op, victim, choices);
        if (reach !== null) reaches.push(reach);
    }
}

/** The static effects of an Aura that answer what it enchants: it takes
 *  control of it, or stops it attacking. */
const AURA_ANSWERS: ReadonlySet<unknown> = new Set([
    "control-change",
    "attack-restriction",
]);

/** Whether a static effect keeps every permanent it reaches from untapping
 *  (CR 502.3): the `does-not-untap` keyword granted, or an untap cap of
 *  none. */
function keepsTapped(effect: StaticEffect): boolean {
    const f = fields(effect);
    if (f.kind === "keyword-grant") return f.keyword === "does-not-untap";
    return f.kind === "untap-restriction" && f.maxUntap === 0;
}

/** Whether an ability the card grants untaps the permanent bearing it
 *  (`$source`): the lock its controller may lift. */
function grantsUntap(def: ExpandedCardDefinition): boolean {
    return grantedAbilitySitesOf(def).some((site) =>
        site.ops.some((op) => {
            const f = fields(op);
            return (
                f.op === "tapUntap" &&
                f.action === "untap" &&
                refOf(f.target) === "$source"
            );
        })
    );
}

/** Whether one of the Aura's statics grows what it enchants (CR 613.4c): a
 *  power or toughness raised — an untap lock beside it is the price of a
 *  pump, never an answer. */
function growsHost(def: ExpandedCardDefinition): boolean {
    return (def.staticEffects ?? []).some((effect) => {
        const f = fields(effect);
        if (f.kind !== "pt-buff") return false;
        return (
            (typeof f.power === "number" && f.power > 0) ||
            (typeof f.toughness === "number" && f.toughness > 0)
        );
    });
}

/** Whether one of the Aura's statics answers what it enchants: takes it,
 *  stops it attacking, lowers its toughness (CR 613.4c, 704.5f), or keeps it
 *  from untapping. */
function auraStaticAnswers(effect: StaticEffect, untapLock: boolean): boolean {
    const f = fields(effect);
    if (AURA_ANSWERS.has(f.kind)) return true;
    if (f.kind === "pt-buff") return lowersToughness(f.toughness);
    return untapLock && keepsTapped(effect);
}

/** Whether one of the Aura's triggered abilities taps what it enchants at
 *  the beginning of a step: each turn, a creature it can never use. */
function tapsHostEachTurn(def: ExpandedCardDefinition): boolean {
    return (def.triggeredAbilities ?? []).some(
        (ability) =>
            ability.head?.kind === "phase" &&
            (ability.effects ?? []).some((op) => {
                const f = fields(op);
                return (
                    f.op === "tapUntap" &&
                    f.action === "tap" &&
                    refOf(f.target) === "$host"
                );
            })
    );
}

/** What an Aura answers: the permanent it enchants, when one of its static
 *  effects takes it, stops it attacking, shrinks it or keeps it tapped, or a
 *  trigger taps it each turn (CR 303.4) — a lock it hands no untap to
 *  (`grantsUntap`) and pays with no growth (`growsHost`). */
function auraReach(def: ExpandedCardDefinition): RemovalReach | null {
    const req = def.targetRequirement;
    if (
        !(def.subtypes ?? []).includes("Aura") ||
        req === undefined ||
        !aimsAtOpponents(req)
    ) {
        return null;
    }
    const untapLock = !grantsUntap(def) && !growsHost(def);
    const holds =
        (def.staticEffects ?? []).some((effect) =>
            auraStaticAnswers(effect, untapLock)
        ) ||
        (untapLock && tapsHostEachTurn(def));
    return holds ? reachOfTarget(req) : null;
}

/** What a static keeps from untapping (CR 502.3) as a group: the creatures
 *  of its filter, when it reaches every player's and no creature of theirs
 *  untaps (Meekstone). Null for an Aura's or the card's own, and for a
 *  filter naming any type but creatures (Stasis' every permanent is a lock,
 *  not an answer). */
function untapLockReachOf(effect: StaticEffect): SweepReach | null {
    const f = fields(effect);
    if (
        f.kind !== "untap-restriction" ||
        !keepsTapped(effect) ||
        f.appliesToHost === true ||
        f.appliesToSelf === true
    ) {
        return null;
    }
    const filter = fields(f.filter);
    const types = asList(filter.types as string | string[] | undefined);
    if (types.length !== 1 || types[0] !== "Creature") return null;
    if (
        filter.controllerRelation === "you" ||
        filter.controllerRelation === "self"
    ) {
        return null;
    }
    return { filter: { type: "Creature" } };
}

/** Whether a hand-written static of `def` takes creatures an opponent
 *  controls, by probing its closure (`reachesOpponentCreature`): a static
 *  -N/-N (CR 613.4c) or an ability granted (CR 613.1f) that takes the
 *  creature bearing it (`bearerTakingGrantsOf`). An Aura's or an
 *  Equipment's static reaches only what it is attached to, and the probe's
 *  creature is attached to nothing. */
export function takesOpponentCreaturesStatically(
    def: ExpandedCardDefinition
): boolean {
    const shrinks = (def.staticEffects ?? []).some((effect) => {
        const f = fields(effect);
        return (
            f.kind === "pt-buff" &&
            typeof f.toughness === "number" &&
            f.toughness < 0 &&
            reachesOpponentCreature(def, effect)
        );
    });
    return (
        shrinks ||
        bearerTakingGrantsOf(def).some(({ effect }) =>
            reachesOpponentCreature(def, effect)
        )
    );
}

/** Every answer `def` gives, in no order, and what each of its permanent
 *  removals can take. */
export function removalOf(def: ExpandedCardDefinition): {
    readonly answers: ReadonlySet<RemovalAnswer>;
    readonly reaches: readonly RemovalReach[];
} {
    const answers = new Set<RemovalAnswer>();
    const reaches: RemovalReach[] = [];
    // A token the card makes for its controller removes what its own
    // abilities remove (Weapons Manufacturing's Munitions).
    const sites = effectSitesOf(def);
    for (let s = 0; s < sites.length; s++) {
        siteAnswers(sites[s], answers, reaches);
    }
    reaches.push(...sweepReachesOf(def));
    if (hasType(def, "Enchantment")) {
        const aura = auraReach(def);
        if (aura !== null) reaches.push(aura);
    }
    (def.staticEffects ?? []).forEach((effect) => {
        const reach = untapLockReachOf(effect);
        if (reach !== null) reaches.push(reach);
    });
    if (takesOpponentCreaturesStatically(def)) {
        reaches.push({ filter: { type: "Creature" } });
    }
    for (let r = 0; r < reaches.length; r++) {
        const answer = answerOfReach(reaches[r]);
        if (answer !== null) answers.add(answer);
    }
    return { answers, reaches };
}

/** Every answer `def` gives, in no order. */
export function removalAnswersOf(
    def: ExpandedCardDefinition
): ReadonlySet<RemovalAnswer> {
    return removalOf(def).answers;
}

function readMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const answers = removalAnswersOf(def);
    return {
        variants: VARIANTS.filter((variant) =>
            answers.has(variant as RemovalAnswer)
        ),
        unread: [],
    };
}

/** One role only: the card that meets the goal; no card needs it. */
export const REMOVAL_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: readMeets },
];
