// Whether a keyword is purely PROTECTIVE — the one predicate the Evaluation's
// quiet-grant correction (`defensiveGrants.ts`) and the leaf valuer of a
// keyword grant (`opValuers.ts`) share. A leaf module: the valuer cannot import
// `defensiveGrants.ts`, whose imports reach back into it.

import { isProtectionAbility } from "../protection";
import { isHexproofFromAbility } from "../hexproofQuality";

/** Whether `keyword`'s worth is purely PROTECTIVE — it does nothing except
 *  answer something the opponent is doing.
 *
 *  Indestructible is CR 702.12.
 *  Shroud is CR 702.18.
 *  Hexproof is CR 702.11.
 *  Protection is CR 702.16, matched by prefix the way `protection.ts` parses it
 *  everywhere else — the keyword string is "protection from <quality>", never
 *  one literal.
 *
 *  Evasion, combat amplifiers and utility keywords are NOT here: their value is
 *  unconditional, and the issue's "non-defensive grants are unaffected" is that
 *  exclusion. */
export function isDefensiveKeyword(keyword: string): boolean {
    switch (keyword) {
        case "indestructible":
        case "shroud":
        case "hexproof":
            return true;
        default:
            // CR 702.11d — a "hexproof from [quality]" ability is a hexproof
            // ability, purely protective like the plain keyword.
            return (
                isProtectionAbility(keyword) || isHexproofFromAbility(keyword)
            );
    }
}
