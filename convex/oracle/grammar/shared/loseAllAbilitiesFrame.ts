/**
 * The `loseAllAbilities` Verb Frame's reader — the ability strip until end of
 * turn, with the base power and toughness, the colour and the creature type the
 * same sentence may set for as long: "Target creature loses all abilities until
 * end of turn.", "… and has base power and toughness 0/1 until end of turn.",
 * "Until end of turn, target creature loses all abilities and becomes a blue
 * Frog with base power and toughness 1/1."
 *
 * CR 613.1f — the strip is a layer-6 effect; CR 611.2a — it lasts for the
 * printed duration, at the head of the sentence or at its tail.
 *
 * Fail-closed: the indefinite strip ("loses all abilities." and Oko's "… and
 * becomes a green Elk creature with …"), another duration, a type line with a
 * card type and a verb whose number disagrees with its subject never read here.
 */

import type { RuleResult } from "../../rule";
import {
    capitalise,
    counterSweep,
    groupSubject,
    readColoredSubtype,
    signedModifier,
    sweepableSubject,
    uncapitalise,
    type SubjectIR,
} from "./effectClause";
import type { FrameIR } from "./verbFrames";

type LoseAllAbilitiesFrame = Extract<FrameIR, { frame: "loseAllAbilities" }>;

const STRIP = String.raw`(.+) (loses|lose) all abilities(?: and (?:(has|have)|(becomes|become) an? ([A-Za-z ]+?) with) base power and toughness (\d+)\/(\d+))?`;
const TAIL_FORM = new RegExp(`^${STRIP} until end of turn$`);
const LED_FORM = new RegExp(`^[Uu]ntil end of turn, ${STRIP}$`);

/** The frame's opener (`VERB_FRAMES`): the whole printed shape, so every other
 *  "loses all abilities" keeps the sentence table's gap key. */
export const LOSES_ALL_ABILITIES = new RegExp(
    `${TAIL_FORM.source}|${LED_FORM.source}`
);

export function readLoseAllAbilitiesFrame(
    member: string,
    ctx: unknown
):
    | LoseAllAbilitiesFrame
    | { readonly refused: string; readonly failure?: RuleResult<never> } {
    const [, named, verb, has, becomes, line, power, toughness] =
        member.match(LED_FORM) ?? member.match(TAIL_FORM)!;
    const plural = verb === "lose";
    if (
        (has !== undefined && (has === "have") !== plural) ||
        (becomes !== undefined && (becomes === "become") !== plural)
    )
        return { refused: "the second verb's number is the first verb's" };
    const phrase = capitalise(named!);
    const subject: RuleResult<SubjectIR> = plural
        ? groupSubject(phrase, ctx)
        : (counterSweep(uncapitalise(phrase), ctx) ??
          sweepableSubject(phrase, ctx));
    if (!subject.ok) return { refused: subject.reason, failure: subject };
    if (!plural && subject.value.kind === "that-group")
        return { refused: "a group takes the plural verb" };
    const replaced =
        line === undefined ? null : readColoredSubtype(line, member);
    if (replaced !== null && !replaced.ok)
        return { refused: replaced.reason, failure: replaced };
    return {
        frame: "loseAllAbilities",
        subject: subject.value,
        ...(replaced === null ? {} : replaced.value),
        ...(power === undefined
            ? {}
            : {
                  basePT: {
                      power: signedModifier(power),
                      toughness: signedModifier(toughness!),
                  },
              }),
    };
}
