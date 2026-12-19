// What a permanent is worth once it is on the battlefield (ADR 0192,
// Amendment III), for the payoff of a cheat: its body at its printed size,
// its keywords, what it does on entering (Snapcaster Mage) and what it can do
// after. Never its mana value: a cost is no measure of worth (issue #11450).
//
// The currency is the Bot's own (`creatureValueRaw`, the script valuers), in
// units of the reference body the registry names, so that 1 is that body. The
// valuers run on the base weights and not on the fitted ones: a refit must
// not move a card in or out of a Capability.
//
// What it leaves out, by design: an upkeep or another standing drawback (the
// deck's to judge) and a mana ability. A card that can spend itself (Kami of
// Ancient Law, Mindslaver) is worth the better of staying and being spent,
// never both. Each part is capped as the hand reading caps it: a card that
// wins the game (Epic Struggle) would drown every other in a sum.
// Flash adds nothing: it is a way to cast the card, and this one is not cast.
//
// A fixed bonus a creature's static ability gives, to itself (Kird Ape) or to
// others (a lord), is read once, as its own. An Aura or Equipment gives its
// bonus to a host and is worth nothing without one.
//
// What it cannot read makes the reading partial (`whole: false`): a size
// counted in play or copied, any other static ability, an ability no value is
// known for, and a noncreature permanent whose script, less what it does only
// once or from hand, is not complete. A partial reading is no evidence that
// the card is weak.

import { WORTH_CHEATING_BODY } from "../../../../cards/capabilityRegistry";
import type {
    ActivatedAbility,
    ExpandedCardDefinition,
    StaticEffect,
} from "../../../../cards/types";
import {
    entryCounterPtDelta,
    MAX_LATENT_SCRIPT_VALUE,
} from "../../../cardValue";
import { isManaAbilityDefinition } from "../../../constants";
import { creatureValueRaw } from "../../../creatureBody";
import {
    dslEtbAbilityScriptValue,
    dslRealizedAbilityScriptValue,
    dslStandingAbilityInPlayValue,
    etbSelfSacrificeWeight,
    isCompleteScript,
} from "../../cardScriptValue";
import { FIT_BASE_EVAL_WEIGHTS } from "../../evalWeights";
import { contextFreeGrounding } from "../../grounding";
import { isEtbAbility } from "../../triggerHead";
import { fields, hasType } from "./reads";

/** How strong a permanent is in play. */
export interface StrengthReading {
    /** In reference bodies; what could be read of it, when not `whole`. */
    readonly points: number;
    /** Whether everything the card does could be read. */
    readonly whole: boolean;
}

/** Static abilities that only say how the creature itself fights: they leave
 *  its worth where its body puts it. */
const COMBAT_STATICS: ReadonlySet<string> = new Set([
    "attack-requirement",
    "attack-restriction",
    "block-restriction",
]);

/** Static abilities of an Aura or Equipment that only change how its host
 *  fights. */
const HOST_STATICS: ReadonlySet<string> = new Set([
    ...COMBAT_STATICS,
    "keyword-grant",
    "pt-buff",
]);

/** What a creature's static ability gives, when the text fixes it: a size
 *  bonus (never a malus, which falls on others) or a keyword. Null when it is
 *  neither, or is computed in play. */
function fixedBonus(
    effect: StaticEffect
): { power: number; toughness: number; keyword?: string } | null {
    const { kind, power, toughness, keyword } = fields(effect);
    if (COMBAT_STATICS.has(kind as string)) return { power: 0, toughness: 0 };
    if (kind === "keyword-grant" && typeof keyword === "string") {
        return { power: 0, toughness: 0, keyword };
    }
    if (
        kind !== "pt-buff" ||
        typeof power !== "number" ||
        typeof toughness !== "number"
    ) {
        return null;
    }
    return { power: Math.max(0, power), toughness: Math.max(0, toughness) };
}

/** Subtypes of a permanent that works on the one it is attached to. */
const ATTACHMENTS: ReadonlySet<string> = new Set(["Aura", "Equipment"]);

/** As-enters choices that give the permanent its size. */
const SIZING_CHOICES: ReadonlySet<string> = new Set(["body", "copy"]);

/** Whether the printed size is not the one the creature has in play: counted
 *  there (CR 604.3), chosen as it enters or copied (CR 614.1c). */
export function sizedInPlay(def: ExpandedCardDefinition): boolean {
    return (
        (def.staticEffects ?? []).some(({ kind }) => kind === "pt-cda") ||
        (def.entersWith?.asEnters ?? []).some(({ kind }) =>
            SIZING_CHOICES.has(kind)
        )
    );
}

/** A creature's size and keywords once in play. */
export interface BodyInPlay {
    readonly power: number;
    readonly toughness: number;
    readonly keywords: readonly string[];
}

/** The creature's size and keywords in play: its printed size, with the
 *  counters it enters with and the fixed bonuses of its static abilities
 *  (Kird Ape); the reference body's size when its own is settled in play
 *  (`sizedInPlay`). */
export function bodyInPlay(def: ExpandedCardDefinition): BodyInPlay {
    const entry = entryCounterPtDelta(def);
    const printed = sizedInPlay(def)
        ? WORTH_CHEATING_BODY
        : {
              power: (def.power ?? 0) + entry.power,
              toughness: (def.toughness ?? 0) + entry.toughness,
          };
    let power = Math.max(0, printed.power);
    let toughness = Math.max(0, printed.toughness);
    const keywords = [...(def.staticAbilities ?? [])];
    (def.staticEffects ?? []).forEach((effect) => {
        const bonus = fixedBonus(effect);
        if (bonus === null) return;
        power += bonus.power;
        toughness += bonus.toughness;
        if (bonus.keyword !== undefined && !keywords.includes(bonus.keyword)) {
            keywords.push(bonus.keyword);
        }
    });
    return { power, toughness, keywords };
}

/** The creature's body: the reference one's size when its own is settled in
 *  play, nothing when it sacrifices itself on entering (Uro, Titan of
 *  Nature's Wrath). */
function bodyOf(def: ExpandedCardDefinition): number {
    if (!hasType(def, "Creature") || etbSelfSacrificeWeight(def) === 1) {
        return 0;
    }
    const { power, toughness, keywords } = bodyInPlay(def);
    return creatureValueRaw(power, toughness, [...keywords]);
}

/** Whether an ability of the creature, read alone, comes out worth nothing:
 *  no script, or one the valuers have no price for (a library search). */
function hasUnpricedAbility(def: ExpandedCardDefinition): boolean {
    const bare = {
        ...def,
        activatedAbilities: undefined,
        triggeredAbilities: undefined,
        delayedTriggers: undefined,
    };
    const ctx = contextFreeGrounding(FIT_BASE_EVAL_WEIGHTS.latent);
    const unpriced = (alone: ExpandedCardDefinition) =>
        dslRealizedAbilityScriptValue(alone, ctx) === 0 &&
        dslEtbAbilityScriptValue(alone, ctx) === 0;
    return (
        (def.triggeredAbilities ?? []).some((ability) =>
            unpriced({ ...bare, triggeredAbilities: [ability] })
        ) ||
        (def.activatedAbilities ?? []).some(
            (ability) =>
                !isManaAbilityDefinition(ability) &&
                unpriced({ ...bare, activatedAbilities: [ability] })
        )
    );
}

/** Whether an activated ability spends the card itself from play. */
function spendsItself({ cost, activateFromHand }: ActivatedAbility): boolean {
    return (
        activateFromHand !== true &&
        (cost.sacrifice === true || cost.exileThis === true)
    );
}

/** Whether an activated ability says nothing of what the card does by staying
 *  in play: it makes mana, spends the card, or works from hand. */
function leavesNoTrace(ability: ActivatedAbility): boolean {
    return (
        isManaAbilityDefinition(ability) ||
        ability.activateFromHand === true ||
        ability.cost.discardThis === true ||
        spendsItself(ability)
    );
}

/** The card with its abilities that spend it and make no mana, and no
 *  other. */
function onlySpending(def: ExpandedCardDefinition): ExpandedCardDefinition {
    return {
        ...def,
        triggeredAbilities: undefined,
        delayedTriggers: undefined,
        activatedAbilities: (def.activatedAbilities ?? []).filter(
            (ability) =>
                spendsItself(ability) && !isManaAbilityDefinition(ability)
        ),
    };
}

/** Whether a noncreature permanent could be read: an attachment by what it
 *  gives its host, any other by what it does while it stays (nothing, for
 *  Sol Ring). */
function noncreatureReadWhole(def: ExpandedCardDefinition): boolean {
    const statics = def.staticEffects ?? [];
    const attaches = (def.subtypes ?? []).some((s) => ATTACHMENTS.has(s));
    const standing = {
        ...def,
        activatedAbilities: (def.activatedAbilities ?? []).filter(
            (ability) => !leavesNoTrace(ability)
        ),
        ...(attaches ? { staticEffects: undefined } : {}),
    };
    if (attaches) {
        // A trigger pays off as often as its host fights (Umezawa's Jitte).
        return (
            (def.triggeredAbilities ?? []).every(isEtbAbility) &&
            statics.every(({ kind }) => HOST_STATICS.has(kind)) &&
            !hasUnpricedAbility(standing)
        );
    }
    // What it does by being spent has to have a price too (Jester's Cap has
    // none).
    if (hasUnpricedAbility(onlySpending(def))) return false;
    return (
        isCompleteScript(standing) ||
        (standing.activatedAbilities.length === 0 &&
            (def.triggeredAbilities ?? []).length === 0 &&
            statics.length === 0 &&
            (def.replacementEffects ?? []).length === 0)
    );
}

function readWhole(def: ExpandedCardDefinition): boolean {
    if (!hasType(def, "Creature")) return noncreatureReadWhole(def);
    return (
        !sizedInPlay(def) &&
        (def.staticEffects ?? []).every(
            (effect) => fixedBonus(effect) !== null
        ) &&
        (def.replacementEffects ?? []).length === 0 &&
        !hasUnpricedAbility(def)
    );
}

export function strengthInPlay(def: ExpandedCardDefinition): StrengthReading {
    const ctx = contextFreeGrounding(FIT_BASE_EVAL_WEIGHTS.latent);
    const capped = (points: number) =>
        Math.min(Math.max(0, points), MAX_LATENT_SCRIPT_VALUE);
    const staying =
        bodyOf(def) + capped(dslStandingAbilityInPlayValue(def, ctx) ?? 0);
    const spent = capped(dslRealizedAbilityScriptValue(onlySpending(def), ctx));
    const entering = dslEtbAbilityScriptValue(def, ctx);
    const worth =
        Math.min(entering, MAX_LATENT_SCRIPT_VALUE) + Math.max(staying, spent);
    const reference = creatureValueRaw(
        WORTH_CHEATING_BODY.power,
        WORTH_CHEATING_BODY.toughness,
        []
    );
    return { points: worth / reference, whole: readWhole(def) };
}
