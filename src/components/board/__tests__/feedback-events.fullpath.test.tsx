// Feedback Events, the whole path (PRD #11621 § A, issue #11641):
//
//   GRE     — a Lightning Bolt resolves through the real interpreter and the
//             lethal-damage state-based action (CR 704.5g) kills its target;
//   game.ts — both passes are REGISTERED mutations on the shared stub ctx, so
//             the save seam seals the declared events and `getPublicState`
//             serves them;
//   UI      — `FeedbackEventPlayer`, fed the served snapshot, requests the
//             animations in declared order and on the agreed rhythm — once,
//             and never for the snapshot it mounted on.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "@convex/cards/__tests__/setup.helper";
import { getCardByName } from "@convex/cards";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Row,
} from "@convex/__tests__/gameMutationHarness.fixture";
import { getPublicState, passPriority } from "@convex/game";
import type { PublicGameState } from "@convex/gameProjections";
import { withBoardContext } from "~/lib/testing/board-context";
import { feedbackGap } from "~/lib/feedback-sequence";
import FeedbackEventPlayer from "../feedback-event-player";

const played = vi.hoisted(() => [] as { kind: string; at: number }[]);
vi.mock("~/lib/feedback-fx", async (importOriginal) => {
    const real = await importOriginal<typeof import("~/lib/feedback-fx")>();
    return {
        ...real,
        playFeedbackEvent: (event: { kind: string }) => {
            played.push({ kind: event.kind, at: Date.now() });
        },
    };
});

beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    played.length = 0;
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const BOLT = getCardByName("Lightning Bolt").id;
const BEARS = getCardByName("Grizzly Bears").id;

type Ctx = Parameters<typeof runMutation>[1];
const pass = (ctx: Ctx, playerId: string) =>
    runMutation(passPriority, ctx, { gameId: "game-1", playerId });
const view = (ctx: Ctx, playerId: string) =>
    runMutation<Row, PublicGameState>(getPublicState, ctx, {
        gameId: "game-1",
        playerId,
    });

function seed() {
    const state = makeState({
        players: [
            makePlayer("alice"),
            makePlayer("bob", {
                battlefield: [
                    makeInstance(BEARS, {
                        id: "bear",
                        controllerId: "bob",
                        ownerId: "bob",
                    }),
                ],
            }),
        ],
        activePlayerId: "alice",
        priorityPlayerId: "alice",
        phase: "PRECOMBAT_MAIN",
        turn: 3,
    });
    pushSpell(state, BOLT, "alice", [{ type: "permanent", id: "bear" }]);
    return makeMutationCtx("alice", [
        {
            _id: "game-1",
            __table: "games",
            name: "Game",
            status: "playing",
            players: [{ id: "alice" }, { id: "bob" }],
            createdAt: 0,
            updatedAt: 0,
        },
        gameStateSeed(state),
    ]);
}

const player = (snapshot: PublicGameState) =>
    withBoardContext(<FeedbackEventPlayer />, {
        ctx: {
            feedback: {
                seq: snapshot.seq,
                events: snapshot.feedbackEvents,
            },
        },
    });

describe("Feedback Events — GRE → game.ts → UI", () => {
    it("a lethal Bolt plays its damage, then the death, once, on the agreed rhythm", async () => {
        const stub = seed();
        const before = await view(stub.ctx, "alice");
        const { rerender } = render(player(before));

        await pass(stub.ctx, "alice");
        await pass(stub.asUser("bob"), "bob");
        const after = await view(stub.ctx, "alice");
        expect(after.seq).toBeGreaterThan(before.seq);
        expect(after.feedbackEvents?.map((e) => e.kind)).toEqual([
            "damage",
            "left-battlefield",
        ]);

        rerender(player(after));
        act(() => {
            vi.runAllTimers();
        });
        expect(played).toEqual([
            { kind: "damage", at: 0 },
            { kind: "left-battlefield", at: Math.round(feedbackGap(2)) },
        ]);
        expect(feedbackGap(2)).toBeCloseTo(250 / 0.75);

        // The same snapshot again (a re-render) plays nothing more.
        rerender(player({ ...after }));
        act(() => {
            vi.runAllTimers();
        });
        expect(played).toHaveLength(2);
    });

    it("a reload on that snapshot plays nothing", async () => {
        const stub = seed();
        await pass(stub.ctx, "alice");
        await pass(stub.asUser("bob"), "bob");
        const after = await view(stub.ctx, "bob");
        expect(after.feedbackEvents).toHaveLength(2);

        render(player(after));
        act(() => {
            vi.runAllTimers();
        });
        expect(played).toEqual([]);
    });
});

describe("Feedback Events — an opponent's draw (issue #11642)", () => {
    it("plays the draw for the viewer with no card identity on the wire", async () => {
        const state = makeState({
            players: [
                makePlayer("alice", {
                    library: [
                        makeInstance(BEARS, {
                            id: "secret-1",
                            ownerId: "alice",
                        }),
                        makeInstance(BEARS, {
                            id: "secret-2",
                            ownerId: "alice",
                        }),
                        makeInstance(BEARS, {
                            id: "secret-3",
                            ownerId: "alice",
                        }),
                    ],
                }),
                makePlayer("bob"),
            ],
            activePlayerId: "alice",
            priorityPlayerId: "alice",
            phase: "PRECOMBAT_MAIN",
            turn: 3,
        });
        pushSpell(state, getCardByName("Ancestral Recall").id, "alice", [
            { type: "player", id: "alice" },
        ]);
        const stub = makeMutationCtx("alice", [
            {
                _id: "game-1",
                __table: "games",
                name: "Game",
                status: "playing",
                players: [{ id: "alice" }, { id: "bob" }],
                createdAt: 0,
                updatedAt: 0,
            },
            gameStateSeed(state),
        ]);
        const before = await view(stub.ctx, "bob");
        const { rerender } = render(player(before));

        await pass(stub.ctx, "alice");
        await pass(stub.asUser("bob"), "bob");
        const after = await view(stub.ctx, "bob");
        expect(after.feedbackEvents?.map((e) => e.kind)).toEqual([
            "draw",
            "draw",
            "draw",
        ]);
        expect(JSON.stringify(after.feedbackEvents)).not.toContain("secret");

        rerender(player(after));
        act(() => {
            vi.runAllTimers();
        });
        expect(played.map((p) => p.kind)).toEqual(["draw", "draw", "draw"]);
    });
});

describe("Feedback Events — an Aura attaching (issue #11643)", () => {
    it("a resolving Aura plays `aura-attached` for the opponent, naming only ids", async () => {
        const state = makeState({
            players: [
                makePlayer("alice"),
                makePlayer("bob", {
                    battlefield: [
                        makeInstance(BEARS, {
                            id: "bear",
                            controllerId: "bob",
                            ownerId: "bob",
                        }),
                    ],
                }),
            ],
            activePlayerId: "alice",
            priorityPlayerId: "alice",
            phase: "PRECOMBAT_MAIN",
            turn: 3,
        });
        pushSpell(state, getCardByName("Pacifism").id, "alice", [
            { type: "permanent", id: "bear" },
        ]);
        const stub = makeMutationCtx("alice", [
            {
                _id: "game-1",
                __table: "games",
                name: "Game",
                status: "playing",
                players: [{ id: "alice" }, { id: "bob" }],
                createdAt: 0,
                updatedAt: 0,
            },
            gameStateSeed(state),
        ]);
        const before = await view(stub.ctx, "bob");
        const { rerender } = render(player(before));

        await pass(stub.ctx, "alice");
        await pass(stub.asUser("bob"), "bob");
        const after = await view(stub.ctx, "bob");
        expect(after.feedbackEvents).toEqual([
            {
                kind: "aura-attached",
                attachmentId: expect.any(String),
                host: { type: "permanent", id: "bear" },
            },
        ]);

        rerender(player(after));
        act(() => {
            vi.runAllTimers();
        });
        expect(played.map((p) => p.kind)).toEqual(["aura-attached"]);
    });
});
