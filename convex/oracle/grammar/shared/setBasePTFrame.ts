/**
 * The `setBasePT` Verb Frame's reader — the base power and toughness set until
 * end of turn, with the keywords and the creature type the same sentence may
 * give for as long: "Target creature has base power and toughness 4/4 until end
 * of turn.", "Until end of turn, target creature you control has base power and
 * toughness 4/4 and gains flying and hexproof.", "Until end of turn, each Elf
 * creature you control has base power and toughness 5/5 and becomes a Dinosaur
 * in addition to its other creature types."
 *
 * CR 613.4b — the set is a layer-7b effect; CR 205.1b — "in addition to" keeps
 * the types the object had; CR 611.2a — it all lasts for the printed duration,
 * at the head of the sentence or at its tail.
 *
 * Fail-closed: X, another duration or none, a quoted ability, a type that is no
 * creature type and a verb whose number disagrees with its subject never read.
 * A strip in front ("loses all abilities and has …") is `loseAllAbilities`.
 */

import type { RuleResult } from "../../rule";
import {
    capitalise,
    counterSweep,
    grantedKeywordList,
    groupSubject,
    signedModifier,
    sweepableSubject,
    uncapitalise,
    type SubjectIR,
} from "./effectClause";
import { CREATURE_SUBTYPES } from "./subtypes";
import type { FrameIR } from "./verbFrames";

type SetBasePTFrame = Extract<FrameIR, { frame: "setBasePT" }>;

const SET = String.raw`((?:(?! loses? ).)+?) (has|have) base power and toughness (\d+)\/(\d+)(?: and (gains?) ([a-z ,]+?)| and (becomes?) an? ([A-Z][A-Za-z'-]*) in addition to (its|their) other (?:creature )?types)?`;
const TAIL_FORM = new RegExp(`^${SET} until end of turn$`);
const LED_FORM = new RegExp(`^[Uu]ntil end of turn, ${SET}$`);

/** The frame's opener (`VERB_FRAMES`): the whole printed shape, so every other
 *  "has base power and toughness" keeps the sentence table's gap key. */
export const SETS_BASE_PT = new RegExp(
    `${TAIL_FORM.source}|${LED_FORM.source}`
);

export function readSetBasePTFrame(
    member: string,
    ctx: unknown
):
    | SetBasePTFrame
    | { readonly refused: string; readonly failure?: RuleResult<never> } {
    const [
        ,
        named,
        has,
        power,
        toughness,
        gains,
        keywords,
        becomes,
        subtype,
        whose,
    ] = member.match(LED_FORM) ?? member.match(TAIL_FORM)!;
    const plural = has === "have";
    if (
        (gains !== undefined && (gains === "gain") !== plural) ||
        (becomes !== undefined &&
            ((becomes === "become") !== plural ||
                (whose === "their") !== plural))
    )
        return { refused: "the second verb's number is the first verb's" };
    const phrase = capitalise(named!);
    const subject: RuleResult<SubjectIR> = plural
        ? groupSubject(phrase, ctx)
        : (counterSweep(uncapitalise(phrase), ctx) ??
          sweepableSubject(phrase, ctx));
    if (!subject.ok) return { refused: subject.reason, failure: subject };
    if (subject.value.kind === "that-group")
        return { refused: "a group named back is not read here" };
    const grants =
        keywords === undefined ? undefined : grantedKeywordList(keywords);
    if (keywords !== undefined && grants === undefined)
        return {
            refused: `"${keywords}" is not a Mechanics Registry keyword or a list of them`,
        };
    if (subtype !== undefined && !CREATURE_SUBTYPES.has(subtype))
        return { refused: `"${subtype}" is not a creature type (CR 205.3m)` };
    return {
        frame: "setBasePT",
        subject: subject.value,
        power: signedModifier(power!),
        toughness: signedModifier(toughness!),
        ...(grants !== undefined ? { grants } : {}),
        ...(subtype !== undefined ? { addedSubtype: subtype } : {}),
    };
}
