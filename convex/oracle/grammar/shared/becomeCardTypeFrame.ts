/**
 * The `becomeCardType` Verb Frame's reader — the source's card types REPLACED
 * by one noncreature type: "This permanent becomes an enchantment.", "Until
 * your next turn, {self} becomes a land and gains \"{T}: Add {U}.\"".
 *
 * CR 205.1a — the new card type replaces the existing ones, so the source
 * stops being a creature and its creature types go; CR 611.2a — the change
 * lasts for the printed duration, or for good when none is printed; CR 113.1a —
 * the quoted ability is granted for as long.
 *
 * Fail-closed: another type, another duration, a keyword or a quoted ability
 * that is not a mana ability is refused; "in addition to its other types"
 * (CR 205.1b) never opens the frame.
 */

import { durationRule, type DurationIR } from "./duration";
import { readQuotedAbilityOf } from "./quotedAbilityReader";
import type { QuotedAbilityIR } from "./staticClause";
import type { ParseContext } from "../../types";
import type { FrameIR } from "./verbFrames";

/** What a timed replacement carries beside the type. */
export interface TimedCardTypeIR {
    readonly duration: DurationIR;
    readonly quoted: {
        readonly text: string;
        readonly ability: QuotedAbilityIR;
    };
}

const SOURCE = String.raw`(?:\{self\}|this permanent)`;

/** The frame's opener (`VERB_FRAMES`): the source by its marker or its noun. */
export const BECOMES_CARD_TYPE = new RegExp(
    `^(?:${SOURCE} becomes an enchantment|until your next turn, ${SOURCE} becomes a land and gains ".+")$`,
    "i"
);

const BECOMES_LAND =
    /^(until your next turn), .+? becomes a land and gains "([^"]+)"$/i;

export function readBecomeCardTypeFrame(
    member: string,
    ctx: unknown
): Extract<FrameIR, { frame: "becomeCardType" }> | { refused: string } {
    if (member.endsWith(" becomes an enchantment"))
        return { frame: "becomeCardType", type: "Enchantment" };
    const land = member.match(BECOMES_LAND);
    if (land === null)
        return { refused: `"${member}" — one quoted ability is read here` };
    const duration = durationRule.run(land[1]!, ctx);
    if (!duration.ok)
        return { refused: `"${land[1]}" is not a duration this grammar knows` };
    // The full stop sits inside the marks when the quote ends the sentence.
    const text = land[2]!.endsWith(".") ? land[2]! : `${land[2]!}.`;
    const ability = readQuotedAbilityOf(text, ctx as ParseContext);
    if (!ability.ok)
        return {
            refused: `"${text}" is not an ability the quoted-ability reader reads`,
        };
    if (ability.value.kind !== "mana-ability")
        return { refused: "what the new land gains is a mana ability" };
    return {
        frame: "becomeCardType",
        type: "Land",
        timed: {
            duration: duration.value,
            quoted: { text, ability: ability.value },
        },
    };
}
