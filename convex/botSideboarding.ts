// The Bot's Sideboarding (PRD issue #12020): between the Games of a vs-AI
// best-of-three, the Bot's seat names the opponent's deck from the cards it
// has been shown, asks the Playbook service for the Sideboarding Plan for
// that pair, exchanges it through the validation a player's exchange passes,
// and readies.
//
// THE FLOW. The Game-over save that routes a vs-AI Match to Sideboarding
// (`game.ts` § `finalizeGameOver`) reads the cards the human's seat showed the
// Bot in that Game (`shownCardIds`, the Bot's own view of the full state) and
// schedules `run`. The action adds the Match's earlier evidence
// (`stepContext`), recognises the deck against the registered Modern lists,
// asks the service (`remoteSideboardingPlans`, bounded by its timeout), and
// hands the answer to `applyStep`, which decides, saves the deck copy, readies
// the Bot's seat and records the step (`convex/botSideboardingRecord.ts`).
//
// THE DECISION is pure (`decideBotSideboarding`): the plan goes through
// `sideboardingSubmissionOf` (refused WHOLE when it does not fit) and then
// through `applySideboard`, the same validation `gameTable.submitSideboard`
// runs. No recognition, no answer, no plan, or a refusal: the deck stays as it
// stands. A plan names cards out of the Maindeck the Bot registered with, so
// a deck that already carries the plan of an earlier step keeps it when the
// answer is the same (`kept`) and has it undone before a different one is
// applied: two plans never stack.
//
// NEVER A STALL. The human's `setReady` still readies the Bot's seat with it
// (`game.ts`), so the Match never waits on this action: an answer arriving
// after the step closed changes nothing and is recorded `late`. A service
// that is down, slow or unconfigured costs the step its plan, never its turn.
//
// CONVEX I/O. Per Bot Sideboarding step (at most two per vs-AI Bo3): the
// Game-over mutation adds one scheduled job and no read. `stepContext` reads
// the Match row and the Match's `botSideboardings` rows (at most two, ~1 KB
// each). `applyStep` reads the Match row, those rows and the Bot's one
// `matchDecks` row, then writes the Match row ONCE (the ready flag, with the
// deck identity when the deck changed), the Bot's `matchDecks` row only when
// the plan was applied, and inserts one `botSideboardings` row nothing
// subscribes to. Fan-out: the human's open `getMatch` re-runs once per
// written row it reads (the Match row, and in vs-AI — a solo Match — the
// Bot's deck row).

import { v, type Infer } from "convex/values";
import {
    internalAction,
    internalMutation,
    internalQuery,
    type ActionCtx,
    type MutationCtx,
    type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { applySideboard, botSeatId, type MatchDeck } from "./matches";
import { loadMatchSeatDecks, saveMatchSeatDeck } from "./deckStore";
import {
    recogniseDeck,
    shownCardIds,
    type DeckRecognition,
    type RegisteredDeckList,
} from "./gre/ai/opponentDeck";
import {
    isSideboardingDeckId,
    sideboardingPlanRequestOf,
    sideboardingSubmissionOf,
    type SideboardingPlan,
    type SideboardingPlanAbsence,
    type SideboardingPlanCard,
    type SideboardingPlanSource,
} from "./gre/ai/playbook/sideboardingPlan";
import type { GameState } from "./gre/state";
import {
    playbookServiceConfig,
    remoteSideboardingPlans,
} from "./playbookService";
import { registeredModernDeckLists } from "./registeredDeckLists";
import {
    vDeckRecognition,
    type BotSideboardingOutcome,
    type PlanInEffect,
} from "./botSideboardingRecord";

/** What the service said for the step's pair, or why it was not asked. */
export type BotSideboardingAnswer =
    | { kind: "unknown-deck" }
    | { kind: "late" }
    | { kind: "absent"; absence: SideboardingPlanAbsence }
    | { kind: "answered"; plan: SideboardingPlan | null };

/** The step's verdict: the outcome, the plan in effect afterwards, and — only
 *  when it changed — the deck copy to save. */
export type BotSideboardingDecision = {
    outcome: BotSideboardingOutcome;
    detail?: string;
    planInEffect: PlanInEffect | null;
    nextDeck: MatchDeck | null;
};

function cardsKey(cards: readonly SideboardingPlanCard[]): string {
    return JSON.stringify(
        cards
            .map(({ cardId, count }) => [cardId, count] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    );
}

function samePlan(a: PlanInEffect, b: SideboardingPlan): boolean {
    return (
        a.opponentDeck === b.opponentDeck &&
        cardsKey(a.out) === cardsKey(b.out) &&
        cardsKey(a.in) === cardsKey(b.in)
    );
}

function planInEffectOf(plan: SideboardingPlan): PlanInEffect {
    return {
        opponentDeck: plan.opponentDeck,
        out: plan.out.map(({ cardId, count }) => ({ cardId, count })),
        in: plan.in.map(({ cardId, count }) => ({ cardId, count })),
    };
}

/** The Maindeck `answer` makes of `deck`, which carries `inEffect`. */
export function decideBotSideboarding(
    deck: MatchDeck,
    inEffect: PlanInEffect | null,
    answer: BotSideboardingAnswer
): BotSideboardingDecision {
    const unchanged = (
        outcome: BotSideboardingOutcome,
        detail?: string
    ): BotSideboardingDecision => ({
        outcome,
        ...(detail !== undefined ? { detail } : {}),
        planInEffect: inEffect,
        nextDeck: null,
    });
    if (answer.kind === "unknown-deck") return unchanged("unknown-deck");
    if (answer.kind === "late") return unchanged("late");
    if (answer.kind === "absent") return unchanged("absent", answer.absence);
    const { plan } = answer;
    if (plan === null) return unchanged("no-plan");
    if (inEffect && samePlan(inEffect, plan)) return unchanged("kept");

    // The registered Maindeck: the earlier plan, if any, undone.
    let base: MatchDeck = deck;
    if (inEffect) {
        const undone = sideboardingSubmissionOf(
            {
                deck: plan.deck,
                opponentDeck: inEffect.opponentDeck,
                out: inEffect.in,
                in: inEffect.out,
            },
            deck
        );
        if ("refused" in undone) {
            return unchanged(
                "refused",
                `undoing the plan in effect: ${undone.refused}`
            );
        }
        base = { ...deck, ...undone };
    }
    const submission = sideboardingSubmissionOf(plan, base);
    if ("refused" in submission)
        return unchanged("refused", submission.refused);
    let nextDeck: MatchDeck;
    try {
        nextDeck = applySideboard(deck, submission);
    } catch (err) {
        return unchanged("refused", (err as Error).message);
    }
    return { outcome: "applied", planInEffect: planInEffectOf(plan), nextDeck };
}

/** The recognition as the record stores it. */
export function recognitionRecord(
    recognition: DeckRecognition
): Infer<typeof vDeckRecognition> {
    return recognition.kind === "recognised"
        ? {
              kind: "recognised",
              slug: recognition.slug,
              confidence: recognition.confidence,
          }
        : {
              kind: "unknown",
              reason: recognition.reason,
              confidence: recognition.confidence,
          };
}

// ---------------------------------------------------------------------------
// The Convex half.
// ---------------------------------------------------------------------------

const vPlanCards = v.array(v.object({ cardId: v.string(), count: v.number() }));

const vAnswer = v.union(
    v.object({ kind: v.literal("unknown-deck") }),
    v.object({ kind: v.literal("late") }),
    v.object({
        kind: v.literal("absent"),
        absence: v.union(
            v.literal("unconfigured"),
            v.literal("timeout"),
            v.literal("failed")
        ),
    }),
    v.object({
        kind: v.literal("answered"),
        plan: v.union(
            v.null(),
            v.object({
                deck: v.string(),
                opponentDeck: v.string(),
                out: vPlanCards,
                in: vPlanCards,
            })
        ),
    })
);

/** The step's rows so far: at most one per Game of a Bo3. */
async function stepRecords(
    ctx: Pick<QueryCtx, "db">,
    matchId: Id<"matches">
): Promise<Doc<"botSideboardings">[]> {
    return ctx.db
        .query("botSideboardings")
        .withIndex("by_match", (q) => q.eq("matchId", matchId))
        .take(8);
}

/** The latest step before Game `gameNumber`'s, or `null`. */
function previousStep(
    records: readonly Doc<"botSideboardings">[],
    gameNumber: number
): Doc<"botSideboardings"> | null {
    let best: Doc<"botSideboardings"> | null = null;
    for (const r of records) {
        if (r.gameNumber >= gameNumber) continue;
        if (!best || r.gameNumber > best.gameNumber) best = r;
    }
    return best;
}

/** Called by the Game-over save: a vs-AI Match just routed to Sideboarding
 *  schedules the Bot's step, with the cards the human's seat showed the Bot
 *  in the Game that ended. Nothing for any other Match. Never throws: it runs
 *  in the transaction that records the Game's result, which a failure here
 *  must not roll back — without the step the human's ready still readies the
 *  Bot with its Maindeck. */
export async function scheduleBotSideboarding(
    ctx: Pick<MutationCtx, "scheduler">,
    match: Doc<"matches">,
    nextStatus: Doc<"matches">["status"] | undefined,
    state: GameState
): Promise<void> {
    if (nextStatus !== "sideboarding") return;
    const bot = botSeatId(match);
    if (!bot) return;
    const opponent = match.players.find((p) => p.id !== bot)?.id;
    if (!opponent) return;
    try {
        await ctx.scheduler.runAfter(0, internal.botSideboarding.run, {
            matchId: match._id,
            gameNumber: match.currentGameNumber,
            shown: shownCardIds(state, opponent, bot),
        });
    } catch (err) {
        console.error(
            `botSideboarding: match ${match._id} after Game ${match.currentGameNumber}: the step was not scheduled`,
            err
        );
    }
}

/** What the action needs before it asks: the Bot's deck id, the Match's
 *  earlier evidence, and whether the step is still open. */
export const stepContext = internalQuery({
    args: { matchId: v.id("matches"), gameNumber: v.number() },
    returns: v.union(
        v.null(),
        v.object({
            deck: v.string(),
            earlierShown: v.array(v.string()),
            open: v.boolean(),
        })
    ),
    handler: async (ctx, { matchId, gameNumber }) => {
        const match = await ctx.db.get(matchId);
        if (!match) return null;
        const bot = botSeatId(match);
        const seat = match.players.find((p) => p.id === bot);
        if (!seat) return null;
        const previous = previousStep(
            await stepRecords(ctx, matchId),
            gameNumber
        );
        return {
            deck: seat.deck.id,
            earlierShown: previous?.shown ?? [],
            open:
                match.status === "sideboarding" &&
                match.currentGameNumber === gameNumber,
        };
    },
});

/** Decide, save, ready the Bot's seat and record the step — once per step. */
export const applyStep = internalMutation({
    args: {
        matchId: v.id("matches"),
        gameNumber: v.number(),
        shown: v.array(v.string()),
        recognition: vDeckRecognition,
        answer: vAnswer,
    },
    returns: v.null(),
    handler: async (ctx, args): Promise<null> => {
        const match = await ctx.db.get(args.matchId);
        if (!match) return null;
        const bot = botSeatId(match);
        const seat = match.players.find((p) => p.id === bot);
        if (!bot || !seat) return null;
        const records = await stepRecords(ctx, args.matchId);
        if (records.some((r) => r.gameNumber === args.gameNumber)) return null;
        const inEffect =
            previousStep(records, args.gameNumber)?.planInEffect ?? null;
        const now = Date.now();

        const open =
            match.status === "sideboarding" &&
            match.currentGameNumber === args.gameNumber;
        let decision: BotSideboardingDecision = {
            outcome: "late",
            planInEffect: inEffect,
            nextDeck: null,
        };
        if (open) {
            const deck = (await loadMatchSeatDecks(ctx, match, [bot])).get(bot);
            if (deck)
                decision = decideBotSideboarding(deck, inEffect, args.answer);
            // Ready the seat whatever the answer: the Match never waits on it.
            const readied = {
                ...match,
                players: match.players.map((p) =>
                    p.id === bot ? { ...p, ready: true } : p
                ),
            };
            if (decision.nextDeck) {
                await saveMatchSeatDeck(ctx, readied, bot, decision.nextDeck, {
                    updatedAt: now,
                });
            } else {
                await ctx.db.patch(match._id, {
                    players: readied.players,
                    updatedAt: now,
                });
            }
        }

        await ctx.db.insert("botSideboardings", {
            matchId: args.matchId,
            gameNumber: args.gameNumber,
            deck: seat.deck.id,
            shown: args.shown,
            recognition: args.recognition,
            outcome: decision.outcome,
            ...(decision.detail !== undefined
                ? { detail: decision.detail }
                : {}),
            ...(decision.planInEffect
                ? { planInEffect: decision.planInEffect }
                : {}),
            createdAt: now,
        });
        console.log(
            `botSideboarding: match ${args.matchId} after Game ${args.gameNumber}: ` +
                `${args.recognition.kind === "recognised" ? args.recognition.slug : `unknown (${args.recognition.reason})`}, ` +
                `${decision.outcome}${decision.detail ? ` (${decision.detail})` : ""}`
        );
        return null;
    },
});

/** What one step reads and asks with: the registered lists and the plans. */
export type BotSideboardingDeps = {
    lists: readonly RegisteredDeckList[];
    plans: SideboardingPlanSource;
};

/** The action's body, with its two dependencies given — the tests' entry. */
export async function runBotSideboardingStep(
    ctx: Pick<ActionCtx, "runQuery" | "runMutation">,
    args: { matchId: Id<"matches">; gameNumber: number; shown: string[] },
    deps: BotSideboardingDeps
): Promise<void> {
    const context = await ctx.runQuery(internal.botSideboarding.stepContext, {
        matchId: args.matchId,
        gameNumber: args.gameNumber,
    });
    if (!context) return;
    const shown = [...new Set([...context.earlierShown, ...args.shown])].sort();
    const recognition = recogniseDeck(shown, deps.lists);
    const answer = await answerFor(context, recognition, deps.plans);
    await ctx.runMutation(internal.botSideboarding.applyStep, {
        matchId: args.matchId,
        gameNumber: args.gameNumber,
        shown,
        recognition: recognitionRecord(recognition),
        answer,
    });
}

async function answerFor(
    context: { deck: string; open: boolean },
    recognition: DeckRecognition,
    plans: SideboardingPlanSource
): Promise<BotSideboardingAnswer> {
    if (!context.open) return { kind: "late" };
    if (recognition.kind !== "recognised") return { kind: "unknown-deck" };
    if (!isSideboardingDeckId(context.deck)) {
        return { kind: "absent", absence: "failed" };
    }
    try {
        const asked = await plans.ask(
            sideboardingPlanRequestOf(context.deck, recognition.slug)
        );
        return asked.answered
            ? { kind: "answered", plan: asked.answer.plan }
            : { kind: "absent", absence: asked.absence };
    } catch {
        return { kind: "absent", absence: "failed" };
    }
}

/** The Bot's Sideboarding step, scheduled by the Game-over save. */
export const run = internalAction({
    args: {
        matchId: v.id("matches"),
        gameNumber: v.number(),
        shown: v.array(v.string()),
    },
    returns: v.null(),
    handler: async (ctx, args): Promise<null> => {
        await runBotSideboardingStep(ctx, args, {
            lists: registeredModernDeckLists(),
            plans: remoteSideboardingPlans(
                fetch,
                playbookServiceConfig(process.env)
            ),
        });
        return null;
    },
});
