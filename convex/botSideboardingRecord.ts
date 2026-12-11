// The `botSideboardings` row (PRD issue #12020): one per Bot Sideboarding
// step, insert only and read by nothing on a hot path — which cards the Bot
// had seen, the deck it recognised (or why none), and the plan its Maindeck
// carries afterwards with the outcome that put it there. What the owner reads
// to tell a bad plan from a bad recognition. Its `shown` is also the Match's
// evidence the next step starts from, since a Game's state holds only that
// Game. Rows outlive their Match on purpose: the cleanup cron drops a finished
// Match after a day, the owner's reading comes later.
//
// Validators only, so `schema.ts` imports nothing else through it; the
// decision and the Convex functions are `convex/botSideboarding.ts`.

import { v, type Infer } from "convex/values";

const vPlanCards = v.array(v.object({ cardId: v.string(), count: v.number() }));

/** The plan a Maindeck carries: the pair's opponent and its two sides. */
export const vPlanInEffect = v.object({
    opponentDeck: v.string(),
    out: vPlanCards,
    in: vPlanCards,
});
export type PlanInEffect = Infer<typeof vPlanInEffect>;

export const vDeckRecognition = v.union(
    v.object({
        kind: v.literal("recognised"),
        slug: v.string(),
        confidence: v.number(),
    }),
    v.object({
        kind: v.literal("unknown"),
        reason: v.union(v.literal("no-near-list"), v.literal("too-close")),
        confidence: v.number(),
    })
);

/** What one step did to the Bot's Maindeck. */
export const BOT_SIDEBOARDING_OUTCOMES = [
    /** The plan for the recognised pair was exchanged in. */
    "applied",
    /** The deck already carried that same plan. */
    "kept",
    /** No registered list was recognised: the service is not asked. */
    "unknown-deck",
    /** The service answered: no approved plan for the pair. */
    "no-plan",
    /** The plan did not fit the deck copy; refused whole. */
    "refused",
    /** No answer: unconfigured, timed out or failed. */
    "absent",
    /** The step closed (every seat ready) before the answer arrived. */
    "late",
] as const;
export type BotSideboardingOutcome = (typeof BOT_SIDEBOARDING_OUTCOMES)[number];

export const botSideboardingFields = {
    matchId: v.id("matches"),
    /** The Game that has just ended: the step sits before Game N + 1. */
    gameNumber: v.number(),
    /** The Bot's deck id, as its Match deck copy names it. */
    deck: v.string(),
    /** Distinct card ids the opponent has shown the Bot in the Match so far. */
    shown: v.array(v.string()),
    recognition: vDeckRecognition,
    outcome: v.union(...BOT_SIDEBOARDING_OUTCOMES.map((o) => v.literal(o))),
    /** The refusal, or the kind of absence. */
    detail: v.optional(v.string()),
    /** The plan the Maindeck carries after this step, if any. */
    planInEffect: v.optional(vPlanInEffect),
    createdAt: v.number(),
};
