// `ramp` (ADR 0192 Amendment I, point 4): more mana than the land drops give.
// Its enabler states the goal, as a cheat's does: a mana creature asks for
// something to cast with the mana it adds.
//
// ENABLER — a card that keeps giving more mana than the land drops do:
//
// - a permanent that is not a land with a mana ability that works on the
//   battlefield (CR 605.1a: a creature, an artifact), or a triggered mana
//   ability (CR 605.1b: an Aura that makes a land tap for more), never one
//   that spends the card itself to add its mana (CR 602.1a: a cost that
//   sacrifices or exiles it — Lotus Petal) nor one that works from hand
//   (Simian Spirit Guide). A land is a land drop: CR 305.2 caps those;
//
// - the same mana by any other ability that stays: an activated ability
//   that is no mana ability (a loyalty ability or one that targets, CR
//   605.1a), a trigger that fires again while the card is in play (a
//   landfall, a phase) — never one that fires as it leaves; a land of its
//   controller's untapped, to tap again; an ability it grants that adds
//   mana (CR 613.1f), unless an Aura grants it to a land, which taps once
//   all the same; a token it makes that keeps a mana ability (a
//   Powerstone, not a Treasure that sacrifices itself);
//
// - an enabler of `land-enters` that nets a land: one more land drop, or a
//   land card put onto the battlefield. A land that pays for its own entry
//   by sacrificing itself (a fetch land) nets none.
//
// A spell that adds mana once and is gone (a ritual) gives no more mana than
// the turn it is cast: no enabler. It asks for a payoff in hand, to cast.
//
// PAYOFF — a nonland card of mana value `RAMP_PAYOFF_MANA_VALUE` or more,
// the mana value its magnitude (CR 202.3), or one with a variable {X} in its
// mana cost, whatever its mana value: X is chosen as it is cast (CR 107.3a),
// so the more mana, the bigger it is. Its magnitude is never under the bar.
// The few cards that want a small X (Chalice of the Void) are the Playbook's.

import { RAMP_PAYOFF_MANA_VALUE } from "../../../../cards/capabilityRegistry";
import type {
    ActivatedAbility,
    EffectOp,
    ExpandedCardDefinition,
} from "../../../../cards/types";
import {
    functionsOnBattlefield,
    isManaAbilityForRules,
} from "../../../constants";
import type {
    CapabilityRule,
    FamilyMeetsReading,
    FamilyNeedsReading,
    NeedHome,
} from "../types";
import { LAND_ENTERS_RULES } from "./landEnters";
import {
    asList,
    costSpendsItself,
    fields,
    hasType,
    manaValueOf,
} from "./reads";
import {
    flattenOps,
    grantedSitesOf,
    scriptedSitesOf,
    targetAt,
    type ScriptedSite,
} from "./sites";

const FAMILY = "ramp";

/** The reading of what makes a land enter, the `land-enters` enabler's. */
const LAND_ENTERS_MEETS = LAND_ENTERS_RULES.find(
    (rule) => rule.role === "meets"
)!;

/** Whether an activated mana ability keeps adding mana from the battlefield:
 *  it works there, and its cost does not spend the card itself. */
function lastingManaAbility(ability: ActivatedAbility): boolean {
    return (
        isManaAbilityForRules(ability) &&
        functionsOnBattlefield(ability) &&
        ability.cost.sacrifice !== true &&
        ability.cost.exileThis !== true
    );
}

/** Whether a script adds mana, at any nesting depth. */
function addsMana(script: readonly EffectOp[] | undefined): boolean {
    if (script === undefined) return false;
    const ops: EffectOp[] = [];
    flattenOps(script, ops);
    return ops.some((op) => op.op === "addMana");
}

/** Whether an activated ability that is no mana ability (a loyalty ability
 *  or one that targets, CR 605.1a) adds mana again and again: it works
 *  on the battlefield, its cost does not spend the card, its script adds
 *  mana. */
function lastingManaScript(ability: ActivatedAbility): boolean {
    return (
        functionsOnBattlefield(ability) &&
        ability.cost.sacrifice !== true &&
        ability.cost.exileThis !== true &&
        addsMana(ability.effects)
    );
}

/** The heads of a trigger on its own card that fires once — as it is cast,
 *  leaves play, turns or grows — no mana again. */
const ONE_TIME_HEADS: ReadonlySet<string> = new Set([
    "spell-cast",
    "became-monstrous",
    "class-level-gained",
    "died",
    "dies",
    "leaves",
    "left",
    "left-to-graveyard",
    "leaves-without-dying",
    "sacrificed",
    "enters-or-leaves",
    "enters-or-sacrificed",
    "cycled",
    "turned-face-up",
    "transforms",
]);

/** Whether a triggered site fires again while the card stays in play: it
 *  works there — or its other half does, past its arrival ("enters or
 *  attacks") — its head is no one-time event, and it is no Saga chapter,
 *  which fires as its lore counters cross its number (CR 714.2b). A trigger
 *  with no head is not read. */
function repeatsInPlay(site: ScriptedSite): boolean {
    const head = site.head;
    if (
        head === undefined ||
        (site.home !== "battlefield" && site.suppliesFrom !== "battlefield")
    ) {
        return false;
    }
    if (head.kind === "counter-added" && head.counterType === "lore") {
        return false;
    }
    const scope = fields(head).scope;
    return !(
        (scope === undefined || scope === "self") &&
        ONE_TIME_HEADS.has(head.kind)
    );
}

/** Whether an Op of `site` untaps a land its controller controls: a target
 *  land its controller may choose among their own, or every land of
 *  theirs. An untap of any permanent is no untapper of lands. */
function untapsOwnLand(site: ScriptedSite): boolean {
    return site.ops.some((op) => {
        const f = fields(op);
        if (f.op === "forEach") {
            const select = fields(f.select);
            const filter = fields(select.filter);
            if (
                select.set !== "permanents" ||
                select.controller !== "controller" ||
                !asList(filter.type as string | string[] | undefined).includes(
                    "Land"
                )
            ) {
                return false;
            }
            const body: EffectOp[] = [];
            flattenOps(f.effects as EffectOp[], body);
            return body.some((inner) => {
                const g = fields(inner);
                return g.op === "tapUntap" && g.action === "untap";
            });
        }
        if (f.op !== "tapUntap" || f.action !== "untap") return false;
        const index = fields(f.target).target;
        if (typeof index !== "number") return false;
        const req = targetAt(site, op, index);
        const types = asList(req?.type);
        return (
            req !== undefined &&
            types.length > 0 &&
            types.every((type) => type === "Land") &&
            req.controller !== "opponent"
        );
    });
}

/** Whether a site works again and again in play: an activated ability that
 *  does not spend the card, or a trigger that repeats. */
function worksAgainInPlay(
    site: ScriptedSite,
    def: ExpandedCardDefinition
): boolean {
    const match = /^activatedAbilities\[(\d+)\]$/.exec(site.site);
    if (match !== null) {
        const ability = (def.activatedAbilities ?? [])[Number(match[1])];
        return (
            ability !== undefined &&
            functionsOnBattlefield(ability) &&
            ability.cost.sacrifice !== true &&
            ability.cost.exileThis !== true
        );
    }
    return site.site.startsWith("triggeredAbilities[") && repeatsInPlay(site);
}

/** Whether an ability `def` grants adds mana where it gives more (CR
 *  613.1f): not to the land an Aura enchants, which taps once all the
 *  same. */
function grantsMana(def: ExpandedCardDefinition): boolean {
    const toLand =
        (def.subtypes ?? []).includes("Aura") &&
        asList(def.targetRequirement?.type).includes("Land");
    if (toLand) return false;
    return (
        (def.grantTemplates ?? []).some(
            (ability) =>
                lastingManaAbility(ability) || lastingManaScript(ability)
        ) ||
        grantedSitesOf(def).some(
            (site) =>
                repeatsInPlay(site) &&
                site.ops.some((op) => op.op === "addMana")
        )
    );
}

/** Whether a site makes, for its controller, a token that keeps a mana
 *  ability: it stays, unlike a Treasure that sacrifices itself. */
function makesManaToken(site: ScriptedSite): boolean {
    return site.ops.some((op) => {
        const f = fields(op);
        if (f.op !== "createToken" || f.controller !== "controller") {
            return false;
        }
        const abilities = fields(f.token).activatedAbilities as
            | readonly ActivatedAbility[]
            | undefined;
        return (abilities ?? []).some(
            (ability) =>
                lastingManaAbility(ability) || lastingManaScript(ability)
        );
    });
}

/** Whether a card that is no land adds mana of its own while it stays: a
 *  mana ability, activated or triggered (CR 605.1), or any other ability
 *  that stays and adds or frees mana; or a token it makes, even as a spell,
 *  that does. */
function addsManaInPlay(def: ExpandedCardDefinition): boolean {
    if (hasType(def, "Land")) return false;
    if (
        (def.activatedAbilities ?? []).some(
            (ability) =>
                lastingManaAbility(ability) || lastingManaScript(ability)
        ) ||
        (def.triggeredAbilities ?? []).some(
            (ability) => ability.manaAbility === true
        ) ||
        grantsMana(def)
    ) {
        return true;
    }
    const sites = scriptedSitesOf(def);
    return (
        sites.some(
            (site) =>
                worksAgainInPlay(site, def) &&
                (site.ops.some((op) => op.op === "addMana") ||
                    untapsOwnLand(site))
        ) ||
        grantedSitesOf(def).some(
            (site) => repeatsInPlay(site) && untapsOwnLand(site)
        ) ||
        sites.some(makesManaToken)
    );
}

/** Where a card that makes a land enter does it from — or null when it
 *  makes none enter, or is a land that spends itself to (it nets none). */
function netsLandFrom(def: ExpandedCardDefinition): NeedHome | null {
    const reading = LAND_ENTERS_MEETS.read(def);
    if (!reading.fires) return null;
    if (hasType(def, "Land") && costSpendsItself(def)) return null;
    return reading.worksFrom === "battlefield" ? "battlefield" : "hand";
}

function readNeeds(def: ExpandedCardDefinition): FamilyNeedsReading {
    const from: NeedHome | null = addsManaInPlay(def)
        ? "battlefield"
        : netsLandFrom(def);
    return from === null
        ? { needs: [], unread: [] }
        : {
              needs: [{ variant: null, asks: { from, suppliedIn: "hand" } }],
              unread: [],
          };
}

function readMeets(def: ExpandedCardDefinition): FamilyMeetsReading {
    const manaValue = manaValueOf(def);
    if (hasType(def, "Land")) return { variants: [], unread: [] };
    if (asksForX(def)) {
        return {
            variants: [null],
            magnitude: Math.max(manaValue, RAMP_PAYOFF_MANA_VALUE),
            unread: [],
        };
    }
    if (manaValue < RAMP_PAYOFF_MANA_VALUE) {
        return { variants: [], unread: [] };
    }
    return { variants: [null], magnitude: manaValue, unread: [] };
}

/** Whether the card's mana cost holds a variable {X}, its value chosen as it
 *  is cast (CR 107.3a). */
function asksForX(def: ExpandedCardDefinition): boolean {
    return def.manaCost?.X === "X";
}

export const RAMP_RULES: readonly CapabilityRule[] = [
    { family: FAMILY, role: "meets", read: readMeets },
    { family: FAMILY, role: "needs", read: readNeeds },
];
