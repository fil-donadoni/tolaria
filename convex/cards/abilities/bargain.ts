// Bargain — CR 702.166.
//
// CR 702.166a: "Bargain" means "As an additional cost to cast this spell, you
// may sacrifice an artifact, enchantment, or token." It is the additional-cost
// family's cost entry (`kickers[]`, ADR 0085) with one permanent leg; the
// `bargain` row of `ADDITIONAL_COST_KEYWORDS` (`gre/kicker.ts`) states how it
// differs from the family's original member.
//
// CR 702.166d: a part that has its effect only if the spell was bargained
// chooses its targets only then — the row's `gatesTargets`.
//
// CR 702.166b/c: the linked abilities ask "if this spell was bargained", which
// reads this entry's own payment record: `{ additionalCostPaid: "bargain" }`.
import type { KickerCost } from "../types";

/** The keyword as it appears in `staticAbilities`. */
export const BARGAIN_KEYWORD = "bargain";

/** The cost entry's id, and the key `{ additionalCostPaid }` reads. */
export const BARGAIN_COST_ID = BARGAIN_KEYWORD;

/** CR 702.166a — the cost half: sacrifice ONE permanent that is an artifact,
 *  an enchantment, or a token (each disjunct its own filter). */
export function bargainCost(): KickerCost {
    return {
        id: BARGAIN_COST_ID,
        keyword: "bargain",
        description:
            "Bargain (You may sacrifice an artifact, enchantment, or token as you cast this spell.)",
        permanent: {
            action: "sacrifice",
            filter: {
                any: [
                    { types: ["Artifact"] },
                    { types: ["Enchantment"] },
                    { isToken: true },
                ],
            },
            count: 1,
        },
    };
}
