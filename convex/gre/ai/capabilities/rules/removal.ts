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
//   (CR 613.1f), which a permanent of its controller's uses;
// - an Aura that takes the permanent it enchants (CR 303.4, a control
//   change) or stops it attacking: by the types it can enchant;
// - a target spell countered (CR 701.6a): `spell` — never ward's counter of
//   what targets its own permanent;
// - a card an opponent discards (CR 701.9), or one taken from their hand:
//   `hand` — a discard of its controller's own is `discard`'s.
//
// Not removal: a target its controller can only aim at their own permanents,
// a card in a graveyard (graveyard hate), damage to a player.

import { familyVariantFilters } from "../../../../cards/capabilityRegistry";
import type {
    EffectOp,
    ExpandedCardDefinition,
    TargetRequirement,
} from "../../../../cards/types";
import { childOpArrays } from "../../effectOpChildren";
import type { CapabilityRule, FamilyMeetsReading } from "../types";
import { asList, fields, hasType, refOf, type Fields } from "./reads";
import {
    flattenOps,
    grantedAbilitySitesOf,
    grantedSitesOf,
    scriptedSitesOf,
    targetAt,
    type ScriptedSite,
} from "./sites";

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

/** Whether a target requirement can be aimed at a permanent an opponent
 *  controls. */
function aimsAtOpponents(req: TargetRequirement): boolean {
    return req.controller !== "you" && req.zone !== "graveyard";
}

/** The operand of a removal Op naming the permanent it takes or hurts; null
 *  for any other Op. */
function victimOf(f: Fields): unknown {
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
function namesOpponent(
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
 *  choice of a permanent among its candidates. */
function choicesByBind(ops: readonly EffectOp[]): Map<string, Fields> {
    const out = new Map<string, Fields>();
    for (let i = 0; i < ops.length; i++) {
        const f = fields(ops[i]);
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
function takesEach(op: EffectOp): boolean {
    const body: EffectOp[] = [];
    childOpArrays(op).forEach((ops) => flattenOps(ops, body));
    return body.some((inner) => refOf(victimOf(fields(inner))) === "$each");
}

/** What every target `op` may name answers: an Op that acts on all of
 *  them, as damage divided among them (CR 601.2d) or an overloaded sweep. */
function answersOfTargets(
    site: ScriptedSite,
    op: EffectOp,
    out: Set<RemovalAnswer>
): void {
    const targets = site.targetsByOp.get(op) ?? [];
    for (let t = 0; t < targets.length; t++) {
        if (!aimsAtOpponents(targets[t])) continue;
        const answer = answerOfTypes(asList(targets[t].type));
        if (answer !== null) out.add(answer);
    }
}

/** What a `forEach` over a site's own targets, or over the permanents a
 *  choice or a vote bound, answers when it takes each: the targets an
 *  overloaded spell sweeps (CR 702.96a), the permanents with the most votes. */
function answersOfWalk(
    site: ScriptedSite,
    op: EffectOp,
    choices: ReadonlyMap<string, Fields>,
    out: Set<RemovalAnswer>
): void {
    const f = fields(op);
    if (f.op !== "forEach" || !takesEach(op)) return;
    const select = fields(f.select);
    if (select.set === "targets") {
        answersOfTargets(site, op, out);
        return;
    }
    const answer = answerOfVictim(site, op, select, choices);
    if (answer !== null) out.add(answer);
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

/** What one removal Op of a site answers, from the permanent it names: a
 *  target, or a permanent a choice on the battlefield picked — by an
 *  opponent (an edict) or among an opponent's permanents. */
function answerOfVictim(
    site: ScriptedSite,
    op: EffectOp,
    victim: unknown,
    choices: ReadonlyMap<string, Fields>
): RemovalAnswer | null {
    const index = fields(victim).target;
    if (typeof index === "number") {
        const req = targetAt(site, op, index);
        if (req === undefined || !aimsAtOpponents(req)) return null;
        return answerOfTypes(asList(req.type));
    }
    const ref = refOf(victim);
    const choice = ref === null ? undefined : choices.get(ref);
    if (choice === undefined || choice.zone !== "battlefield") return null;
    const filter = fields(choice.filter);
    const opponents =
        namesOpponent(site, op, choice.player) ||
        filter.controller === "opponent" ||
        filter.controllerRelation === "opponents";
    return opponents ? answerOfFilter(choice.filter) : null;
}

/** What a sweep answers: a `forEach` over every player's permanents, or an
 *  opponent's, that takes or hurts each one. */
export function answerOfSweep(op: EffectOp): RemovalAnswer | null {
    const f = fields(op);
    if (f.op !== "forEach") return null;
    const select = fields(f.select);
    if (select.set !== "permanents" || select.controller === "controller") {
        return null;
    }
    return takesEach(op) ? answerOfFilter(select.filter) : null;
}

/** Every answer one site's script gives. */
function siteAnswers(site: ScriptedSite, out: Set<RemovalAnswer>): void {
    const choices = choicesByBind(site.ops);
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
            answersOfTargets(site, op, out);
            continue;
        }
        const sweep = answerOfSweep(op);
        if (sweep !== null) out.add(sweep);
        else answersOfWalk(site, op, choices, out);
        const victim = victimOf(f);
        if (victim === null || victim === undefined) continue;
        const answer = answerOfVictim(site, op, victim, choices);
        if (answer !== null) out.add(answer);
    }
}

/** The static effects of an Aura that answer what it enchants: it takes
 *  control of it, or stops it attacking. */
const AURA_ANSWERS: ReadonlySet<unknown> = new Set([
    "control-change",
    "attack-restriction",
]);

/** What an Aura answers: the permanent it enchants, when one of its static
 *  effects takes it or stops it attacking (CR 303.4). */
function auraAnswer(def: ExpandedCardDefinition): RemovalAnswer | null {
    const req = def.targetRequirement;
    if (
        !(def.subtypes ?? []).includes("Aura") ||
        req === undefined ||
        !aimsAtOpponents(req)
    ) {
        return null;
    }
    const holds = (def.staticEffects ?? []).some((effect) =>
        AURA_ANSWERS.has(fields(effect).kind)
    );
    return holds ? answerOfTypes(asList(req.type)) : null;
}

/** Every answer `def` gives, in no order. */
export function removalAnswersOf(
    def: ExpandedCardDefinition
): ReadonlySet<RemovalAnswer> {
    const out = new Set<RemovalAnswer>();
    const sites = [
        ...scriptedSitesOf(def),
        ...grantedAbilitySitesOf(def),
        ...grantedSitesOf(def),
    ];
    for (let s = 0; s < sites.length; s++) siteAnswers(sites[s], out);
    if (hasType(def, "Enchantment")) {
        const aura = auraAnswer(def);
        if (aura !== null) out.add(aura);
    }
    return out;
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
