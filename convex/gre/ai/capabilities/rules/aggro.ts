// `aggro` (a family of ADR 0192 Amendment I, point 4, with no variants; the
// owner's ruling of 2026-12-19, issue #13549): winning early by attacking.
// Apart from `go-wide`: many aggro decks attack with a few large creatures,
// not with many small ones. One side only, as `removal` (`oneRole`): the
// owner stated no payoff. Its hate is `hate.ts`'s, shared with `go-wide`.
//
// ENABLER — a card that pressures early through attacks. The owner's ruling
// of 2026-12-20 (issue #13718): mana value alone is not the point, it is
// mana value against power and combat abilities, up to mana value 5.
//
// A creature, by its ATTACK SCORE: its power in play (CR 208.1; printed,
// with the counters it enters with and its fixed bonuses, as the cheat
// strength reads its body, `bodyInPlay`), +1 for each combat keyword it has
// (`SCORED_KEYWORDS`: haste, evasion, trample, first strike, deathtouch),
// its power once more for double strike (CR 702.4b), +1 for riot (CR
// 702.136a, haste or a counter, its controller's choice), and for each
// trigger that rewards its OWN attack (CR 508.3a) or its own combat damage
// to a player (CR 510.1b) what the trigger pumps its power by, else +1; +1
// for a keyword that triggers on an attack (exalted, battle cry); +1
// when it attacks each combat if able (CR 508.1d). It meets the goal when
// the score is above its mana value (CR 202.3), at a mana value no higher
// than `AGGRO_SCORE_MANA_VALUE`, with a power of 1 or more. A size counted
// in play or chosen as it enters scores no power and is reported unread.
//
// A creature, whatever its score:
//
// - a 1-drop (mana value `AGGRO_ONE_DROP_MANA_VALUE` or less) with power 1
//   or more, never a mana creature (CR 605.1a: Llanowar Elves ramps);
// - a cheap creature (mana value `AGGRO_CHEAP_MANA_VALUE` or less) that
//   grows: a power counted in play (CR 604.3), a trigger or an activated
//   ability that raises its own power (a pump — prowess's, CR 702.108a —
//   a +1/+1 counter, a larger base power);
// - a lord, at the cheap bar: a static ability raising the power of OTHER
//   creatures its controller controls (CR 613.4c), attacking ones included,
//   or a trigger rewarding any of their attacks, its own or one it grants
//   them (Battlesong Berserker, Rafiq of the Many, Thorncaster Sliver: a
//   reward for the team scores no point of its own body);
// - a creature that grants haste to others (CR 702.10b): a static grant
//   reaching another creature of its controller's, a script that grants it,
//   a token it makes with haste or entering attacking (CR 508.4).
//
// A card that is no creature: an anthem at the cheap bar, a grant of haste,
// a forced attack, a trigger rewarding an attack or combat damage to a
// player, its own or one it grants (Umezawa's Jitte, Bear Umbra) — whatever
// it costs. A trigger with no Trigger Head, the card's or a token's it makes
// (Fable of the Mirror-Breaker), is reported unread. A trigger on ANY
// player's attack punishes it (Total War).
//
// A Vehicle (CR 301.7b) or a Spacecraft (CR 721.2b) is read as a creature:
// crewed or stationed, it attacks with its printed power and keywords. Haste
// a script grants the card itself (unearth) is a point of its score, never a
// grant to others. Never a creature with defender, which cannot attack
// (CR 702.3b).

import {
    AGGRO_CHEAP_MANA_VALUE,
    AGGRO_ONE_DROP_MANA_VALUE,
    AGGRO_SCORE_MANA_VALUE,
} from "../../../../cards/capabilityRegistry";
import type {
    EffectOp,
    ExpandedCardDefinition,
    PermanentView,
    TriggeredAbility,
} from "../../../../cards/types";
import { isManaAbilityDefinition } from "../../../constants";
import { STATIC_EFFECT_CTX } from "../../../layers";
import { childOpArrays } from "../../effectOpChildren";
import type { CapabilityRule, FamilyMeetsReading, UnreadShape } from "../types";
import { headlessOn, keywordTriggersOn, onOwnAttack } from "./cheats";
import {
    actsOnSource,
    fields,
    hasKeyword,
    hasType,
    manaValueOf,
    refOf,
    scriptGivesKeyword,
    tokenTriggersOf,
} from "./reads";
import {
    effectSitesOf,
    scriptedSitesOf,
    triggersOn,
    type ScriptedSite,
} from "./sites";
import { bodyInPlay, sizedInPlay } from "./strength";

const FAMILY = "aggro";

const HASTE = "haste";

/** Combat keywords worth one point of the attack score each: haste (CR
 *  702.10), the evasions (flying CR 702.9, menace CR 702.111, shadow CR
 *  702.28, horsemanship CR 702.31, fear CR 702.36, intimidate CR 702.13,
 *  skulk CR 702.118, landwalk CR 702.14, "can't be blocked"), trample (CR
 *  702.19), first strike (CR 702.7) and deathtouch (CR 702.2). Double strike
 *  counts the power instead. */
const SCORED_KEYWORDS: ReadonlySet<string> = new Set([
    HASTE,
    "flying",
    "menace",
    "shadow",
    "horsemanship",
    "fear",
    "intimidate",
    "skulk",
    "unblockable",
    "trample",
    "first strike",
    "deathtouch",
]);

/** Landwalk in each of its forms (CR 702.14, the Mechanics Registry's
 *  binding pattern). */
const LANDWALK =
    /^(snow )?(plains|island|swamp|mountain|forest|desert)walk$|^legendary landwalk$/;

function scoredKeyword(keyword: string): boolean {
    return SCORED_KEYWORDS.has(keyword) || LANDWALK.test(keyword);
}

// --- scripts that raise the creature's own power ---------------------------

/** Every Op of a script, nested ones included. */
function opsDeep(ops: readonly EffectOp[]): EffectOp[] {
    return ops.flatMap((op) => [
        op,
        ...childOpArrays(op).flatMap((child) => opsDeep(child)),
    ]);
}

const SOURCE = "$source";

/** How much an Op raises the power of the card itself: a pump (CR 613.4c),
 *  a +1/+1 counter (CR 122.1a), a base power set above its own (CR
 *  613.4b). Zero when it raises none. */
function ownPowerRaise(op: EffectOp, printedPower: number): number {
    const f = fields(op);
    if (refOf(f.target) !== SOURCE) return 0;
    if (f.op === "pump" && typeof f.power === "number" && f.power > 0) {
        return f.power;
    }
    if (f.op === "counters" && f.action === "add" && f.counter === "+1/+1") {
        return typeof f.count === "number" ? f.count : 1;
    }
    if (
        f.op === "setBasePT" &&
        typeof f.power === "number" &&
        f.power > printedPower
    ) {
        return f.power - printedPower;
    }
    return 0;
}

function raisesOwnPower(
    ops: readonly EffectOp[] | undefined,
    printedPower: number
): number {
    return opsDeep(ops ?? []).reduce(
        (sum, op) => sum + ownPowerRaise(op, printedPower),
        0
    );
}

// --- statics that reach the controller's other creatures -------------------

const PROBE_PLAYER = "aggro-probe-controller";

/** The card as a permanent, and another creature of its controller's that
 *  shares its subtypes and colours and is attacking: what a static ability reaching the
 *  controller's team applies to (a lord names its own creature type). */
function probeViews(def: ExpandedCardDefinition): {
    source: PermanentView;
    ally: PermanentView;
} {
    const base = {
        controllerId: PROBE_PLAYER,
        ownerId: PROBE_PLAYER,
        subtypes: [...(def.subtypes ?? [])],
        isTapped: false,
        // The card's own mana cost, and no identity: a colour anthem
        // (Crusade, Bad Moon) reads the probe's colours from it (CR 202.2).
        card: { manaCost: def.manaCost },
    };
    return {
        source: {
            ...base,
            id: "aggro-probe-source",
            types: [...def.types],
            power: def.power,
            toughness: def.toughness,
        } as unknown as PermanentView,
        ally: {
            ...base,
            id: "aggro-probe-ally",
            types: ["Creature"],
            power: 1,
            toughness: 1,
            isAttacking: true,
            hasAttackedThisTurn: true,
        } as unknown as PermanentView,
    };
}

/** Whether a static effect reaches another creature of its controller's.
 *  An `applies` closure that cannot be evaluated off the board reaches
 *  none. */
function reachesAlly(def: ExpandedCardDefinition, effect: unknown): boolean {
    const applies = (effect as { applies?: unknown }).applies;
    if (typeof applies !== "function") return false;
    const { source, ally } = probeViews(def);
    try {
        return (
            (
                applies as (
                    target: PermanentView,
                    source: PermanentView,
                    ctx: typeof STATIC_EFFECT_CTX
                ) => unknown
            )(ally, source, STATIC_EFFECT_CTX) === true
        );
    } catch {
        return false;
    }
}

/** Whether a static ability raises the power of the controller's other
 *  creatures (CR 613.4c): an anthem, a lord. */
function pumpsTeam(def: ExpandedCardDefinition): boolean {
    return (def.staticEffects ?? []).some((effect) => {
        const f = fields(effect);
        return (
            f.kind === "pt-buff" &&
            typeof f.power === "number" &&
            f.power > 0 &&
            reachesAlly(def, effect)
        );
    });
}

/** Whether a static ability grants haste (CR 613.1f). */
function grantsHaste(effect: unknown): boolean {
    const f = fields(effect);
    return f.kind === "keyword-grant" && f.keyword === HASTE;
}

/** Whether a site's script makes its controller a token that enters
 *  attacking (CR 508.4). */
function tokenEntersAttacking(site: ScriptedSite): boolean {
    return site.ops.some((op) => {
        const f = fields(op);
        return (
            f.op === "createToken" &&
            f.controller === "controller" &&
            fields(f.token).entersAttacking === true
        );
    });
}

/** The names the card itself goes by in a site's script: `$source`, and
 *  what an Op acting on it binds (unearth's `moveZone` binds the card it
 *  returns). */
function selfRefs(site: ScriptedSite): ReadonlySet<string> {
    const refs = new Set<string>([SOURCE]);
    site.ops.forEach((op) => {
        const bind = fields(op).bind;
        if (typeof bind === "string" && actsOnSource(op)) refs.add(bind);
    });
    return refs;
}

/** Whether a site's script grants the card itself haste (CR 613.1f): an
 *  unearthed creature (CR 702.84a), a self-haste activation. */
function grantsOwnHaste(site: ScriptedSite): boolean {
    const self = selfRefs(site);
    return site.ops.some((op) => {
        const f = fields(op);
        const ref = refOf(f.target);
        return (
            f.op === "grantAbility" &&
            f.ability === HASTE &&
            ref !== null &&
            self.has(ref)
        );
    });
}

/** Whether a script grants haste to something other than the card itself,
 *  or makes a hasty or attacking token. */
function scriptHastes(def: ExpandedCardDefinition): boolean {
    return effectSitesOf(def).some(
        (site) =>
            (scriptGivesKeyword(site, HASTE) && !grantsOwnHaste(site)) ||
            tokenEntersAttacking(site)
    );
}

/** Whether a script grants the creature itself haste: a point of its
 *  score, as a printed haste is. */
function scriptHastesItself(def: ExpandedCardDefinition): boolean {
    return scriptedSitesOf(def).some(grantsOwnHaste);
}

/** Whether the card's creatures attack each combat if able (CR 508.1d). */
function forcesAttacks(def: ExpandedCardDefinition): boolean {
    return (def.staticEffects ?? []).some(
        (effect) => fields(effect).kind === "attack-requirement"
    );
}

// --- triggers that reward an attack ----------------------------------------

/** Attack heads, whose scope says whose attack fires them. */
const ATTACK_KINDS: ReadonlySet<string> = new Set([
    "attacks",
    "attacks-unblocked",
    "attacks-or-blocks",
]);

/** Who receives damage a player can be dealt by an attack (CR 510.1b). */
const PLAYER_RECIPIENTS: ReadonlySet<unknown> = new Set([
    "any",
    "opponent",
    "player",
    "player-or-planeswalker",
]);

/** The sources of combat damage that are the creature itself or its host. */
const OWN_SOURCES: ReadonlySet<unknown> = new Set(["self", "host"]);

/** Whether a trigger pays its controller for attacking: its own attack or
 *  its controller's creature's (CR 508.3a), or combat damage dealt to a
 *  player (CR 510.1b). A creature's own damage to a player is combat damage
 *  whatever its head says (Hypnotic Specter); a source of its controller's
 *  counts only in combat, or it pays a burn spell. */
function rewardsAttack(ability: TriggeredAbility): boolean {
    return rewardsOwnAttack(ability) || rewardsTeamAttack(ability);
}

/** Whether a trigger pays for the attack, or the combat damage to a player,
 *  of the creature itself or of the one its Aura or Equipment is attached
 *  to. */
function rewardsOwnAttack(ability: TriggeredAbility): boolean {
    if (onOwnAttack(ability)) return true;
    const head = fields(ability.head);
    if (ATTACK_KINDS.has(head.kind as string)) return head.scope === "host";
    if (head.kind === "combat-damage-to-player") return true;
    return (
        head.kind === "damage-dealt" &&
        PLAYER_RECIPIENTS.has(head.recipient) &&
        OWN_SOURCES.has(head.source)
    );
}

/** Whether a trigger pays for an attack, or combat damage to a player, by
 *  any creature of its controller's (Battlesong Berserker, Rafiq of the
 *  Many): a reward for the team, read as a lord is. */
function rewardsTeamAttack(ability: TriggeredAbility): boolean {
    const head = fields(ability.head);
    if (ATTACK_KINDS.has(head.kind as string)) {
        return head.scope === "yours" || head.scope === "another-yours";
    }
    return (
        head.kind === "damage-dealt" &&
        PLAYER_RECIPIENTS.has(head.recipient) &&
        head.source === "yours" &&
        head.combat === true
    );
}

/** Whether a trigger of the card's, one it grants (CR 613.1f) or a keyword
 *  of its rewards an attack: what a card that is no creature is read by. */
function rewardsAttacks(def: ExpandedCardDefinition): boolean {
    return (
        [
            ...(def.triggeredAbilities ?? []),
            ...(def.triggeredGrantTemplates ?? []),
        ].some(rewardsAttack) || keywordTriggersOn(def, "attacks")
    );
}

/** Whether a creature rewards its team's attacks: a trigger on any of its
 *  controller's creatures attacking, or one it grants them. */
function rewardsTeamAttacks(def: ExpandedCardDefinition): boolean {
    return (
        (def.triggeredAbilities ?? []).some(rewardsTeamAttack) ||
        (def.triggeredGrantTemplates ?? []).some(rewardsAttack)
    );
}

/** What the creature's own attack rewards add to its attack score: for
 *  each trigger, what it pumps the creature's own power by, else 1; 1 for a
 *  keyword that triggers on an attack (battle cry, exalted). */
function attackRewardScore(
    def: ExpandedCardDefinition,
    printedPower: number
): number {
    const triggers = (def.triggeredAbilities ?? [])
        .filter(rewardsOwnAttack)
        .reduce(
            (sum, trigger) =>
                sum +
                Math.max(
                    1,
                    raisesOwnPower(
                        trigger.effects as readonly EffectOp[] | undefined,
                        printedPower
                    )
                ),
            0
        );
    return triggers + (keywordTriggersOn(def, "attacks") ? 1 : 0);
}

// --- the creature's score and its other ways in ----------------------------

/** The creature's attack score, and whether its power is read at all. */
function attackScore(def: ExpandedCardDefinition): {
    score: number;
    power: number;
} {
    const sized = sizedInPlay(def);
    const body = bodyInPlay(def);
    const power = sized ? 0 : body.power;
    const keywords = new Set(body.keywords);
    let score = power;
    keywords.forEach((keyword) => {
        if (scoredKeyword(keyword)) score += 1;
    });
    if (keywords.has("double strike")) score += power;
    if (keywords.has("riot")) score += 1;
    if (!keywords.has(HASTE) && scriptHastesItself(def)) score += 1;
    if (forcesAttacks(def)) score += 1;
    score += attackRewardScore(def, def.power ?? 0);
    return { score, power };
}

/** Whether a scripted site of the card's own (a trigger, an activated
 *  ability) raises its own power. */
function growsBySite(def: ExpandedCardDefinition): boolean {
    const printedPower = def.power ?? 0;
    return scriptedSitesOf(def).some(
        (site) => raisesOwnPower(site.ops, printedPower) > 0
    );
}

/** Whether the creature's power can rise once in play: a power counted
 *  there (CR 604.3), a script raising it — prowess among them, a trigger
 *  that pumps the creature itself (CR 702.108a). */
function grows(def: ExpandedCardDefinition): boolean {
    return (
        (def.staticEffects ?? []).some(({ kind }) => kind === "pt-cda") ||
        growsBySite(def)
    );
}

/** Whether the creature has a mana ability (CR 605.1a): a mana creature
 *  (Llanowar Elves) is a 1-drop that ramps, not one that attacks (the
 *  owner's ruling of 2026-12-20). */
function makesMana(def: ExpandedCardDefinition): boolean {
    return (def.activatedAbilities ?? []).some(isManaAbilityDefinition);
}

/** Whether the creature grants haste to its controller's other creatures. */
function grantsHasteToOthers(def: ExpandedCardDefinition): boolean {
    return (
        (def.staticEffects ?? []).some(
            (effect) => grantsHaste(effect) && reachesAlly(def, effect)
        ) || scriptHastes(def)
    );
}

function creatureMeets(def: ExpandedCardDefinition): boolean {
    const manaValue = manaValueOf(def);
    const { score, power } = attackScore(def);
    const cheap = manaValue <= AGGRO_CHEAP_MANA_VALUE;
    return (
        (manaValue <= AGGRO_SCORE_MANA_VALUE &&
            power >= 1 &&
            score > manaValue) ||
        (manaValue <= AGGRO_ONE_DROP_MANA_VALUE &&
            power >= 1 &&
            !makesMana(def)) ||
        (cheap && (grows(def) || pumpsTeam(def) || rewardsTeamAttacks(def))) ||
        grantsHasteToOthers(def)
    );
}

function noncreatureMeets(def: ExpandedCardDefinition): boolean {
    return (
        (manaValueOf(def) <= AGGRO_CHEAP_MANA_VALUE && pumpsTeam(def)) ||
        (def.staticEffects ?? []).some(grantsHaste) ||
        scriptHastes(def) ||
        forcesAttacks(def) ||
        rewardsAttacks(def)
    );
}

// --- what cannot be read ---------------------------------------------------

const HEADLESS_ATTACK =
    "an ATTACKERS_DECLARED trigger with no Trigger Head: whose attack fires it is decided by a closure";

/** The attack triggers with no Trigger Head of the tokens the card makes for
 *  its controller (Fable of the Mirror-Breaker's Goblin Shaman): no catalogue
 *  token carries a head on one. */
function headlessTokenAttacks(def: ExpandedCardDefinition): UnreadShape[] {
    const sites = new Set<string>();
    const all = effectSitesOf(def);
    for (let i = 0; i < all.length; i++) {
        const headless = tokenTriggersOf(all[i]).some((trigger) => {
            const t = trigger as TriggeredAbility;
            return (
                !t.head && !t.headless && triggersOn(t, "ATTACKERS_DECLARED")
            );
        });
        if (headless) sites.add(`${all[i].site} token`);
    }
    return [...sites].map((site) => ({ site, reason: HEADLESS_ATTACK }));
}

/** Whether the card attacks with a body of its own: a creature, a Vehicle,
 *  which becomes one when crewed (CR 301.7b) and attacks with its printed
 *  power and keywords, or a Spacecraft, one once stationed (CR 721.2b): never
 *  read by the clauses of a card that is no creature, which take no mana
 *  value bar. */
function attacksAsCreature(def: ExpandedCardDefinition): boolean {
    const subtypes = def.subtypes ?? [];
    return (
        hasType(def, "Creature") ||
        subtypes.includes("Vehicle") ||
        subtypes.includes("Spacecraft")
    );
}

function readMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const unread: UnreadShape[] = [
        ...headlessOn(def, "ATTACKERS_DECLARED", HEADLESS_ATTACK),
        ...headlessTokenAttacks(def),
    ];
    const creature = attacksAsCreature(def);
    if (creature && hasKeyword(def, "defender")) {
        return { variants: [], unread };
    }
    if (
        creature &&
        sizedInPlay(def) &&
        manaValueOf(def) <= AGGRO_SCORE_MANA_VALUE
    ) {
        unread.push({
            site: "power",
            reason: "a size counted in play or chosen as it enters: how hard it hits for its cost is not read",
        });
    }
    const fires = creature ? creatureMeets(def) : noncreatureMeets(def);
    return { variants: fires ? [null] : [], unread };
}

/** One side only: the card that meets the goal; no card needs it. */
export const AGGRO_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: readMeets },
];
