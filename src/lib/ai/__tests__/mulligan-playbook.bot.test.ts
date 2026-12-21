// At the opening hand the Brain asks the Playbook before it decides (ADR 0187,
// issue #12022): with an entry near enough and a non-zero weight it follows
// the entry — a keep, a mulligan and a bottoming the present rule answers
// otherwise — and with the absent Playbook, the shipped weight of 0, or an
// answer that does not fit the hand, it keeps, mulligans and bottoms exactly
// as today.
//
// The reply is the one the page would hand the decision: the real question
// the Brain Worker asks of the real wire projection (`playbookQuestionOf`),
// answered by the contract's reference answer over an in-memory store — the
// answer a remote Playbook must reproduce.
//
// CR 103.5 — the London mulligan: declare, then bottom one card per mulligan.

import { describe, expect, it, vi } from "vitest";
import { getCardByName } from "@convex/cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { projectPublicState } from "@convex/gameProjections";
import type { Phase } from "@convex/gre";
import type { GameState, MulliganState } from "@convex/gre/state";
import { DEFAULT_EVAL_WEIGHTS } from "@convex/gre/ai/evalWeights";
import { playbookCurveOfStore } from "@convex/gre/ai/playbook/calibration";
import {
    playbookReferenceAnswer,
    type PlaybookAnswer,
} from "@convex/gre/ai/playbook/contract";
import { playbookEntryOf } from "@convex/gre/ai/playbook/entry";
import {
    mulliganPosition,
    mulliganSpotOfState,
    mulliganVerdictCandidates,
} from "@convex/gre/ai/playbook/mulligan";
import { playbookQuestionOf } from "@convex/gre/ai/playbook/question";
import type { PlaybookReply } from "@convex/gre/ai/playbook/remote";
import type { PlaybookEntry } from "@convex/gre/ai/playbook/types";
import { fullPullCalibration } from "@convex/gre/ai/playbook/__tests__/playbook.fixture";
import {
    decideBotAction,
    mulliganPlaybookAction,
    type BotAction,
    type BotView,
} from "../brain";
import { buildBotView } from "../bot-view";
import type { MoveMutations } from "../executor";
import { realiseBotAction, type RealisationContext } from "../realise";

const HUMAN = "u1-p1";
const BOT = "u1-p2";
const STEER = 1;

/** A MULLIGAN window owed to the bot, its hand `hand` (names) with ids
 *  `bot-<i>`; `bottomCount` opens the bottoming window. */
function liveWindow(hand: string[], bottomCount?: number): GameState {
    const bottoming = bottomCount !== undefined;
    const mulligan: MulliganState = {
        mulligansTaken: [0, bottomCount ?? 0],
        declarations: [null, null],
        locked: [true, bottoming],
        declaringPlayerId: bottoming ? "" : BOT,
        bottoming,
    };
    const state = makeState({
        players: [
            makePlayer(HUMAN, { hand: [], library: [] }),
            makePlayer(BOT, {
                hand: hand.map((name, i) =>
                    makeInstance(getCardByName(name).id, {
                        id: `bot-${i}`,
                        controllerId: BOT,
                        ownerId: BOT,
                        zone: "hand",
                    })
                ),
                library: [],
            }),
        ],
        phase: "MULLIGAN" as Phase,
        activePlayerId: HUMAN,
        priorityPlayerId: BOT,
        mulligan,
    });
    if (bottoming) {
        state.pendingChoices = [
            {
                id: "mull-bottom",
                kind: "mulligan-bottom",
                playerId: BOT,
                count: bottomCount,
            } as never,
        ];
    }
    return state;
}

/** An entry judging `state`'s own spot: the candidate keyed `rightKey` is
 *  right. */
function entryAt(state: GameState, rightKey: string): PlaybookEntry {
    const hand = state.players[1].hand.map((c) => c.card.id as string);
    const spot = mulliganSpotOfState(state, BOT, [
        { playerId: BOT, cardIds: hand },
    ]);
    if (!spot) throw new Error("no spot");
    const candidates = mulliganVerdictCandidates(spot);
    const right = candidates.findIndex((c) => c.key === rightKey);
    if (right < 0) throw new Error(`no candidate ${rightKey}`);
    const lowered = playbookEntryOf(
        {
            id: `mulligan-${rightKey}`,
            ...mulliganPosition(spot),
            candidates,
            answer: { kind: "right", rightIndexes: [right] },
            author: "test",
            createdAt: "2026-12-09",
            source: "authored",
        },
        { source: { id: "owner", kind: "owner" }, catalogueVersion: "test" }
    );
    if (!("entry" in lowered)) throw new Error(lowered.refused);
    return lowered.entry;
}

/** The Policy's reading (contract 7, issue #13809) agreeing with the
 *  likeness reading of `answer`: its proposal scores 1, every other
 *  candidate 0, under a steep margin curve — the proposal pulls about the
 *  whole weight. No likeness proposal: no Policy reading either. */
function agreeingPolicy(answer: PlaybookAnswer): PlaybookAnswer["policy"] {
    if (answer.proposal === null) return null;
    return {
        scores: answer.candidates.map((_, i) =>
            i === answer.proposal ? 1 : 0
        ),
        proposal: answer.proposal,
        curve: { intercept: 0, slope: 30, candidatesSlope: 0 },
    };
}

/** The reply the page hands the decision for `state`, from a store holding
 *  `entries` read at full pull, its Policy proposing what they do. With
 *  `likenessOnly`, the answer of a service holding no Policy. */
function replyFor(
    state: GameState,
    entries: PlaybookEntry[],
    likenessOnly = false
): PlaybookReply {
    const hand = state.players[1].hand.map((c) => c.card.id as string);
    const question = playbookQuestionOf({
        state: projectPublicState(state, 1, BOT),
        botId: BOT,
        deckKnowledge: [{ playerId: BOT, cardIds: hand }],
    });
    if (!question) throw new Error("no question");
    const answer = playbookReferenceAnswer(
        question.request,
        entries,
        playbookCurveOfStore(fullPullCalibration(entries), entries)
    );
    return {
        answered: true,
        keys: question.keys,
        answer: likenessOnly
            ? answer
            : { ...answer, policy: agreeingPolicy(answer) },
        ms: 0,
    };
}

const viewOf = (state: GameState): BotView =>
    buildBotView(projectPublicState(state, 1, BOT), BOT);

const KEEP = JSON.stringify({ kind: "mulligan", decision: "keep" });
const MULL = JSON.stringify({ kind: "mulligan", decision: "mull" });
const bottomKey = (...cards: string[]) =>
    JSON.stringify({ kind: "mulligan-bottom", cards });

const SEVEN_LANDS = Array.from({ length: 7 }, () => "Forest");
const THREE_FOUR = [
    "Forest",
    "Forest",
    "Forest",
    "Grizzly Bears",
    "Grizzly Bears",
    "Grizzly Bears",
    "Grizzly Bears",
];
const ONE_SIX = ["Forest", ...Array.from({ length: 6 }, () => "Grizzly Bears")];
const FOUR_THREE = [
    "Forest",
    "Forest",
    "Forest",
    "Forest",
    "Grizzly Bears",
    "Grizzly Bears",
    "Grizzly Bears",
];

describe("the Brain follows a near Playbook entry at the opening hand (issue #12022)", () => {
    it("keeps a hand the present rule mulligans", () => {
        const state = liveWindow(SEVEN_LANDS);
        const view = viewOf(state);
        expect(decideBotAction(view)).toEqual({ kind: "mull" });
        const reply = replyFor(state, [entryAt(state, KEEP)]);
        expect(mulliganPlaybookAction(view, reply, STEER)).toEqual({
            kind: "keep",
        });
    });

    it("keeps a one-land seven the land-count band mulligans (issue #13665)", () => {
        const state = liveWindow(ONE_SIX);
        const view = viewOf(state);
        expect(decideBotAction(view)).toEqual({ kind: "mull" });
        const reply = replyFor(state, [entryAt(state, KEEP)]);
        expect(mulliganPlaybookAction(view, reply, STEER)).toEqual({
            kind: "keep",
        });
    });

    it("mulligans a hand the present rule keeps", () => {
        const state = liveWindow(THREE_FOUR);
        const view = viewOf(state);
        expect(decideBotAction(view)).toEqual({ kind: "keep" });
        const reply = replyFor(state, [entryAt(state, MULL)]);
        expect(mulliganPlaybookAction(view, reply, STEER)).toEqual({
            kind: "mull",
        });
    });

    it("bottoms the card the entry names, not the present rule's", () => {
        const state = liveWindow(FOUR_THREE, 1);
        const view = viewOf(state);
        // The present rule sheds an excess land.
        const present = decideBotAction(view);
        expect(present).toEqual({
            kind: "mulligan-bottom",
            cardInstanceIds: ["bot-3"],
        });
        const reply = replyFor(state, [
            entryAt(state, bottomKey("Grizzly Bears")),
        ]);
        expect(mulliganPlaybookAction(view, reply, STEER)).toEqual({
            kind: "mulligan-bottom",
            cardInstanceIds: ["bot-4"],
        });
    });
});

describe("with no deciding answer the present rule decides (issue #12022)", () => {
    const state = liveWindow(SEVEN_LANDS);
    const view = viewOf(state);
    const reply = replyFor(state, [entryAt(state, KEEP)]);

    it("at the shipped weight", () => {
        expect(
            mulliganPlaybookAction(
                view,
                reply,
                DEFAULT_EVAL_WEIGHTS.playbookRootWeight
            )
        ).toBeNull();
    });

    it("with nothing asked, or an absence", () => {
        expect(mulliganPlaybookAction(view, null, STEER)).toBeNull();
        expect(
            mulliganPlaybookAction(
                view,
                { answered: false, absence: "timeout", ms: 800 },
                STEER
            )
        ).toBeNull();
    });

    // Issue #13809 — the Policy holds the proposal slot: the likeness
    // reading alone, however near its entry, decides nothing.
    it("when the answer carries no Policy reading", () => {
        const likeness = replyFor(state, [entryAt(state, KEEP)], true);
        expect(likeness.answered && likeness.answer.proposal).not.toBeNull();
        expect(mulliganPlaybookAction(view, likeness, STEER)).toBeNull();
    });

    it("when the answer was asked about another hand", () => {
        const other = liveWindow(FOUR_THREE, 1);
        const otherReply = replyFor(other, [
            entryAt(other, bottomKey("Grizzly Bears")),
        ]);
        expect(mulliganPlaybookAction(view, otherReply, STEER)).toBeNull();
    });

    it("when the store holds no entry of the kind", () => {
        const bottoming = liveWindow(FOUR_THREE, 1);
        const uncovered = replyFor(bottoming, [entryAt(state, KEEP)]);
        expect(uncovered.answered && uncovered.answer.uncovered).toEqual([
            "mulligan-bottom",
        ]);
        expect(
            mulliganPlaybookAction(viewOf(bottoming), uncovered, STEER)
        ).toBeNull();
    });
});

/** A mutation surface recording what the realisation submits. */
function recordingContext(
    state: GameState,
    mulliganPlaybook?: RealisationContext["mulliganPlaybook"]
): { ctx: RealisationContext; calls: [string, unknown][] } {
    const calls: [string, unknown][] = [];
    const mutations = new Proxy(
        {},
        {
            get: (_, name: string) => async (args: unknown) => {
                calls.push([name, args]);
            },
        }
    ) as MoveMutations;
    return {
        calls,
        ctx: {
            gameId: "g" as never,
            botId: BOT,
            botState: projectPublicState(state, 1, BOT),
            mutations,
            owedPayment: {} as never,
            decline: {} as never,
            direct: {} as never,
            ...(mulliganPlaybook ? { mulliganPlaybook } : {}),
        },
    };
}

async function submitted(
    state: GameState,
    action: BotAction,
    mulliganPlaybook?: RealisationContext["mulliganPlaybook"]
): Promise<[string, unknown][]> {
    const { ctx, calls } = recordingContext(state, mulliganPlaybook);
    const runner = realiseBotAction(action, ctx);
    if (!runner) throw new Error("nothing realised");
    await runner();
    return calls;
}

describe("the realisation puts the opening hand to the Playbook (issue #12022)", () => {
    const HANDS: [string[], number | undefined][] = [
        [SEVEN_LANDS, undefined],
        [THREE_FOUR, undefined],
        [FOUR_THREE, undefined],
        [FOUR_THREE, 1],
        [THREE_FOUR, 2],
    ];

    it("submits exactly today's answer, asking nothing, with the absent Playbook and at the shipped weight", async () => {
        for (const [hand, bottomCount] of HANDS) {
            const state = liveWindow(hand, bottomCount);
            const action = decideBotAction(viewOf(state));
            const today = await submitted(state, action);
            const ask = vi.fn(async () =>
                replyFor(state, [entryAt(state, KEEP)])
            );
            const shipped = await submitted(state, action, {
                ask,
                weight: DEFAULT_EVAL_WEIGHTS.playbookRootWeight,
            });
            expect(shipped).toEqual(today);
            expect(ask).not.toHaveBeenCalled();
        }
    });

    it("submits the entry's answer at a non-zero weight", async () => {
        const state = liveWindow(SEVEN_LANDS);
        const action = decideBotAction(viewOf(state));
        expect(action).toEqual({ kind: "mull" });
        const calls = await submitted(state, action, {
            ask: async () => replyFor(state, [entryAt(state, KEEP)]),
            weight: STEER,
        });
        expect(calls).toEqual([
            [
                "declareMulligan",
                { gameId: "g", playerId: BOT, decision: "keep" },
            ],
        ]);
    });

    it("submits today's answer when the Playbook fails, answers late or is absent", async () => {
        const state = liveWindow(SEVEN_LANDS);
        const action = decideBotAction(viewOf(state));
        const today = await submitted(state, action);
        const asks: (() => Promise<PlaybookReply | null>)[] = [
            async () => {
                throw new Error("unreachable service");
            },
            async () => ({ answered: false, absence: "timeout", ms: 800 }),
            async () => ({ answered: false, absence: "failed", ms: 3 }),
            async () => null,
        ];
        for (const ask of asks) {
            expect(
                await submitted(state, action, { ask, weight: STEER })
            ).toEqual(today);
        }
    });
});
