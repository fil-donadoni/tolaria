// Stored shapes of the admin Users page (issue #15571), shared by the schema,
// the store and the page. `convex/values` only: the schema imports it.
import { v, type Infer } from "convex/values";

/** Who sat opposite: another User, the Bot, or the same User (solo). */
export const matchOpponentKindValidator = v.union(
    v.literal("human"),
    v.literal("bot"),
    v.literal("solo")
);
export type MatchOpponentKind = Infer<typeof matchOpponentKindValidator>;

/** From the User's side; `none` for a solo Match, which has no winner. */
export const matchResultValidator = v.union(
    v.literal("win"),
    v.literal("loss"),
    v.literal("draw"),
    v.literal("none")
);
export type MatchResult = Infer<typeof matchResultValidator>;

/** How the Match's last Game ended: `fault` is the Bot conceding because the
 *  engine could not advance it (ADR 0178). */
export const matchEndingValidator = v.union(
    v.literal("played"),
    v.literal("conceded"),
    v.literal("timeout"),
    v.literal("fault")
);
export type MatchEnding = Infer<typeof matchEndingValidator>;

export const matchTallyValidator = v.object({
    win: v.number(),
    loss: v.number(),
    draw: v.number(),
});
