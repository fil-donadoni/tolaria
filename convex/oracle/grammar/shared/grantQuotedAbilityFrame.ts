/**
 * The `grantQuotedAbility` Verb Frame's reader — a quoted ability granted to
 * one target creature until end of turn, with the keyword, the pump and the
 * colour the same sentence may give it for as long: "Until end of turn, target
 * creature gains "{T}: Return target nonland permanent to its owner's hand."",
 * "… gains haste and "{0}: Untap this creature. Activate only once."",
 * "Until end of turn, target creature becomes black, gets +1/-1, and gains
 * "{B}: Regenerate this creature."", "target creature gains flying and
 * "Whenever this creature deals combat damage to a player, draw that many
 * cards" until end of turn".
 *
 * CR 113.1a — the quoted ability is exactly what it would be if it were
 * printed on the creature, so the quote is read by the slots that read a
 * printed line, on a creature host; CR 613.1f — the grant is a layer-6
 * effect; CR 611.2a — it lasts for the printed duration, at the head of the
 * sentence or at its tail.
 *
 * Fail-closed: another duration or none, a plural subject, a subject that is
 * not one announced creature target, two quoted abilities, a quoted mana
 * ability, a colour with no pump beside it and a quote the slots refuse never
 * read here.
 */

import type { RuleResult } from "../../rule";
import type { ParseContext } from "../../types";
import type { Color } from "../../../cards/types";
import {
    capitalise,
    grantedKeywordList,
    signedModifier,
    subjectRule,
    type SubjectIR,
} from "./effectClause";
import { readQuotedAbilityOf } from "./quotedAbilityReader";
import { COLOR_WORDS } from "./targetFilter";
import type { FrameIR } from "./verbFrames";

type GrantQuotedAbilityFrame = Extract<
    FrameIR,
    { frame: "grantQuotedAbility" }
>;

/**
 * The subject, then what it becomes and gets, then what it gains. The colour
 * is printed only before a pump, with the serial comma ("becomes black, gets
 * +1/-1, and gains"); a pump alone joins with a bare " and ".
 */
const GRANT = String.raw`(.+?) (?:becomes (white|blue|black|red|green), gets ([+-]\d+)\/([+-]\d+), and |gets ([+-]\d+)\/([+-]\d+) and )?gains (?:([a-z ]+?) and )?"([^"]+)"`;
const TAIL_FORM = new RegExp(`^${GRANT} until end of turn$`);
const LED_FORM = new RegExp(`^[Uu]ntil end of turn, ${GRANT}$`);

/** The frame's opener (`VERB_FRAMES`): the whole printed shape, so every other
 *  "gains" keeps the sentence table's gap key. */
export const GAINS_QUOTED_ABILITY = new RegExp(
    `${TAIL_FORM.source}|${LED_FORM.source}`
);

export function readGrantQuotedAbilityFrame(
    member: string,
    ctx: unknown
):
    | GrantQuotedAbilityFrame
    | { readonly refused: string; readonly failure?: RuleResult<never> } {
    const [
        ,
        named,
        colorWord,
        coloredPower,
        coloredToughness,
        power = coloredPower,
        toughness = coloredToughness,
        keywords,
        quote,
    ] = member.match(LED_FORM) ?? member.match(TAIL_FORM)!;
    const subject: RuleResult<SubjectIR> = subjectRule.run(
        capitalise(named!),
        ctx
    );
    if (!subject.ok) return { refused: subject.reason, failure: subject };
    // CR 113.1a — the quote is read on a creature host ("this creature"), so
    // the one object it is granted to is an announced creature.
    if (
        subject.value.kind !== "target" ||
        subject.value.requirement.type !== "Creature"
    )
        return {
            refused: "a quoted ability is granted here to one target creature",
        };
    const grants =
        keywords === undefined ? undefined : grantedKeywordList(keywords);
    if (keywords !== undefined && grants === undefined)
        return {
            refused: `"${keywords}" is not a Mechanics Registry keyword or a list of them`,
        };
    // The full stop sits inside the marks when the quote ends the sentence.
    const text = quote!.endsWith(".") ? quote! : `${quote!}.`;
    const ability = readQuotedAbilityOf(text, ctx as ParseContext);
    if (!ability.ok)
        return {
            refused: `"${text}" is not an ability the quoted-ability reader reads`,
            failure: ability,
        };
    if (ability.value.kind === "mana-ability")
        return {
            refused:
                "a quoted mana ability is not granted until end of turn here",
        };
    const color: Color | undefined =
        colorWord === undefined ? undefined : COLOR_WORDS.get(colorWord);
    return {
        frame: "grantQuotedAbility",
        subject: subject.value,
        ...(color !== undefined ? { color } : {}),
        ...(power !== undefined
            ? {
                  pump: {
                      power: signedModifier(power),
                      toughness: signedModifier(toughness!),
                  },
              }
            : {}),
        ...(grants !== undefined ? { grants } : {}),
        quoted: { text, ability: ability.value },
    };
}
