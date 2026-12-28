// The abilities a created token carries (CR 111.3), lowered from the quotes its
// description prints.
//
// `lowerEffects.ts` lowers "create a token", and a token's quoted ability is
// lowered by the functions a printed line is (`lowerActivated.ts`,
// `lowerTriggered.ts`), which import `lowerEffects.ts` themselves.
// `lowerTokenAbilities.ts` therefore registers its lowering here once, and
// `lowerEffects.ts` reaches it at call time: the lowering half of the seam
// `grammar/shared/quotedAbilityReader.ts` is for the grammar. Unregistered, the
// quote is refused (ADR 0105 § 2).

import type { EffectTokenSpec } from "../cards/types";
import type { AbilityOnHostIR } from "./grammar/shared/quotedAbilityReader";

/** The token-spec fields a quoted ability can fill. */
export type TokenAbilityFields = Pick<
    EffectTokenSpec,
    | "staticAbilities"
    | "staticEffectKeys"
    | "activatedAbilities"
    | "triggeredAbilities"
>;

export type LowerTokenAbilityResult =
    | { readonly ok: true; readonly value: TokenAbilityFields }
    | { readonly ok: false; readonly reason: string };

type TokenAbilityLowerer = (
    quoted: AbilityOnHostIR,
    id: string
) => LowerTokenAbilityResult;

let lowerer: TokenAbilityLowerer | null = null;

export function registerTokenAbilityLowerer(lower: TokenAbilityLowerer): void {
    lowerer = lower;
}

/** Lowers one quoted ability of a token; `id` is the ability's own. */
export function lowerTokenAbilityOf(
    quoted: AbilityOnHostIR,
    id: string
): LowerTokenAbilityResult {
    return lowerer === null
        ? { ok: false, reason: "no token-ability lowering registered" }
        : lowerer(quoted, id);
}
