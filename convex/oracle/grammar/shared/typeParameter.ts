/**
 * The type parameter of a keyword line — the noun "[Type]cycling" (CR
 * 702.29e) and "Affinity for [text]" (CR 702.41a) both carry.
 *
 * One reader for both keywords, so a noun one of them accepts the other reads
 * the same way. It rides the shared descriptor and keeps three shapes, each a
 * property the engine filters on directly:
 *
 *  - one card type ("artifacts", "artifact");
 *  - one subtype ("Islands", "Plains", "Wizard");
 *  - "basic land": the Basic supertype on a land (CR 205.4a).
 *
 * Refused: anything else the descriptor reads — two card types ("artifact
 * land"), another supertype ("snow lands"), "tokens", a colour, a clause —
 * and a noun in the wrong number (the affinity line prints its noun plural,
 * the typecycling word singular).
 */

import type { KeywordTypeParameter } from "../../../cards/types";
import { fail, ok, type RuleContext, type RuleResult } from "../../rule";
import { descriptorRule } from "./targetFilter";

export function readTypeParameter(
    noun: string,
    number: "singular" | "plural",
    ctx: RuleContext
): RuleResult<KeywordTypeParameter> {
    const descriptor = descriptorRule.run(noun, ctx);
    if (!descriptor.ok) return descriptor;
    const { types, subtypes, supertypes, plural, ...rest } = descriptor.value;
    if ((plural === true) !== (number === "plural"))
        return fail(`a type parameter here is printed ${number}`, noun);
    if (Object.keys(rest).length > 0)
        return fail("a type parameter is a bare type noun", noun);
    const type = types?.length === 1 ? types[0]! : undefined;
    const subtype = subtypes?.length === 1 ? subtypes[0]! : undefined;
    const typeCount = types?.length ?? 0;
    const subtypeCount = subtypes?.length ?? 0;
    const supertypeCount = supertypes?.length ?? 0;
    // CR 205.4a — "basic land": the one supertype-and-type pair printed.
    if (
        supertypeCount === 1 &&
        supertypes![0] === "Basic" &&
        type === "Land" &&
        typeCount === 1 &&
        subtypeCount === 0
    )
        return ok({ type: "Land", supertype: "Basic" });
    if (supertypeCount === 0 && typeCount === 1 && subtypeCount === 0)
        return ok({ type: type! });
    if (supertypeCount === 0 && typeCount === 0 && subtypeCount === 1)
        return ok({ subtype: subtype! });
    return fail(
        'a type parameter is one card type, one subtype, or "basic land"',
        noun
    );
}
