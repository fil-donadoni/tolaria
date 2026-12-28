/**
 * Shared sub-grammar: HOW THE OBJECT GOT HERE (CR 400.7d) — the clause that
 * asks about the spell a permanent was.
 *
 *     "you cast it[ from your hand]"      "it was cast"
 *     "you didn't cast it from your hand" "it wasn't cast"
 *
 * Read once, behind three positions: a trigger's intervening "if" (CR 603.4,
 * `condition.ts`), the tail of an "enters with counters" replacement
 * (CR 614.1c, `staticClause.ts`) and a later sentence of an enters trigger
 * (CR 608.2c, `castProvenanceGateRule` in `verbFrames.ts`). Each position
 * brings its own words around the clause and checks that "it" is the permanent
 * that entered.
 *
 * "You cast it" and "it was cast" are two questions: a permanent spell whose
 * control changed on the stack was cast, but not by the player it enters
 * under (CR 112.2).
 *
 * Fail-closed: another zone ("from your graveyard", "from anywhere other than
 * your hand"), a time ("during your main phase"), a means ("using
 * web-slinging") or a second clause is another question, refused here.
 */

import { fail, ok, rule, type Rule } from "../../rule";
import type { CastProvenanceTest } from "../../../cards/castProvenance";

export const CAST_PROVENANCE = "cast provenance";

/** "You" is the caster. The bare "you didn't cast it" is no printed form. */
const YOU_CAST = /^you (cast|didn't cast) (?:it|him|her)( from your hand)?$/;

/** The passive names no caster: anybody cast it. */
const WAS_CAST = /^(?:it|he|she) (was|wasn't) cast$/;

/** The clause alone, without the word that introduces it. */
export const castProvenanceRule: Rule<CastProvenanceTest> = rule(
    CAST_PROVENANCE,
    (span) => {
        const passive = span.match(WAS_CAST);
        if (passive !== null)
            return ok(
                passive[1] === "wasn't" ? { negated: true as const } : {}
            );
        const active = span.match(YOU_CAST);
        if (active === null)
            return fail("not a question about this permanent's cast", span);
        const negated = active[1] === "didn't cast";
        const fromHand = active[2] !== undefined;
        if (negated && !fromHand)
            return fail('"you didn\'t cast it" names no zone', span);
        return ok({
            by: "you" as const,
            ...(fromHand ? { from: "your-hand" as const } : {}),
            ...(negated ? { negated: true as const } : {}),
        });
    }
);

/** Whether a clause is one of this sub-grammar's, for a caller that must
 *  choose its reader before it runs one. */
export function opensCastProvenance(clause: string): boolean {
    return YOU_CAST.test(clause) || WAS_CAST.test(clause);
}
