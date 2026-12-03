// A designated player's every decision reaches the Playbook intake (issue
// #11342, ADR 0187 Decision 5) — and nobody else's does.
//
// Driven through the board's real mount (`VerdictProposalCapture`), the real
// capture store and the real lowering; only the Convex client and the Bot's
// busy signal are faked. Pinned:
//   - an account that stands `capturing` sends one record per human-seat
//     decision, naming the game, the seat, the `seq`, every legal move and
//     the one made;
//   - an account that is not designated — a tester included — sends none;
//   - an account owed the notice is shown it and sends none until it
//     answers; its answer goes to the server.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";

const h = vi.hoisted(() => ({
    tick: { gameOver: true } as Record<string, unknown> | null,
    /** Every mutation the client sent: `[reference, args]`. */
    mutation: vi.fn<
        (ref: string, args: Record<string, unknown>) => Promise<null>
    >(() => Promise.resolve(null)),
    /** The signed-in account. */
    user: { nickname: "Dana" } as Record<string, unknown>,
    /** What `playbookCapture.status` answers. */
    standing: "not-designated" as string,
}));

vi.mock("~/lib/ai/brain-client", () => ({
    consultBrain: vi.fn(),
    calibrateBrain: vi.fn(() => Promise.resolve(null)),
    warmBrain: vi.fn(),
    primeBrain: vi.fn(),
    disposeBrain: vi.fn(),
    isBrainBusy: vi.fn(() => false),
    onBrainBusyChange: vi.fn(() => () => {}),
}));
vi.mock("convex/react", () => {
    const client = { mutation: h.mutation, action: vi.fn() };
    return {
        useConvex: () => client,
        useQuery: () => h.user,
        useMutation: (ref: string) => (args: Record<string, unknown>) =>
            h.mutation(ref, args),
    };
});
vi.mock("@convex/_generated/api", () => ({
    api: {
        users: { currentUser: "users:currentUser" },
        playbookCapture: {
            status: "playbookCapture:status",
            answerNotice: "playbookCapture:answerNotice",
            submitDecision: "playbookCapture:submitDecision",
        },
        game: { getPublicState: "game:getPublicState" },
        gameReads: {
            getGameTick: "gameReads:getGameTick",
            getSeatDeckKnowledge: "gameReads:getSeatDeckKnowledge",
            getSeatDeck: "gameReads:getSeatDeck",
            getDefinitionManifest: "gameReads:getDefinitionManifest",
        },
    },
}));
vi.mock("~/hooks/useResilientQuery", () => ({
    useResilientQuery: (ref: string, args: unknown) => ({
        data:
            args === "skip"
                ? undefined
                : ref === "gameReads:getGameTick"
                  ? h.tick
                  : ref === "playbookCapture:status"
                    ? h.standing
                    : undefined,
    }),
}));

import { buildBladeState } from "@convex/gre/ai/blade/runner";
import { getCardByName } from "@convex/cards";
import { projectPublicState } from "@convex/gameProjections";
import type { ScenarioSpec } from "@convex/debugScenarioSpec";
import type { Id } from "@convex/_generated/dataModel";
import {
    captureHumanDecision,
    clearHumanCapture,
    humanCaptureReady,
    recordHumanCall,
    startHumanCapture,
} from "~/lib/ai/human-decision-capture";
import { clearVerdictProposals } from "~/lib/ai/verdict-proposal-store";
import {
    setProposalStorageForTest,
    type ProposalStorage,
    type ProposalStoreName,
} from "~/lib/ai/verdict-proposal-persistence";
import { VERDICT_PROPOSAL_CONFIG } from "~/lib/ai/verdict-proposal-config";
import { JUDGE_IDLE_GRACE_MS } from "~/lib/ai/judge-scheduler";
import VerdictProposalCapture from "~/components/board/verdict-proposal-capture";

const GAME = "game-11342";

/** The IndexedDB seam, in memory: clones on write and on read. */
function memoryStorage(): ProposalStorage {
    const rows = new Map<ProposalStoreName, Map<string, unknown>>([
        ["capture", new Map()],
        ["judged", new Map()],
        ["proposals", new Map()],
    ]);
    return {
        readAll: async (store) =>
            structuredClone(Object.fromEntries(rows.get(store)!)),
        write: async (store, entries, clear) => {
            const s = rows.get(store)!;
            if (clear) s.clear();
            for (const [k, v] of Object.entries(entries)) {
                s.set(k, structuredClone(v));
            }
        },
    };
}

/** The human ("me") on their own main phase, a land in hand. */
const HUMAN_MAIN_PHASE: ScenarioSpec = {
    cards: [
        { name: "Mountain", owner: "me", zone: "battlefield" },
        { name: "Mountain", owner: "me", zone: "hand" },
        { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
    ],
    phase: "PRECOMBAT_MAIN",
    turn: 3,
    landCount: 0,
    libraryCount: 20,
};

/** One real land drop of the human seat, captured as play records it. */
async function captureLandDrop(): Promise<{ human: string }> {
    const state = buildBladeState({
        label: "playbook designated capture fixture",
        spec: HUMAN_MAIN_PHASE,
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    const human = state.players[0].id;
    const land = state.players[0].hand.find(
        (c) => c.card.id === getCardByName("Mountain").id
    )!;
    startHumanCapture(GAME, human, {
        limit: VERDICT_PROPOSAL_CONFIG.captureLimit,
        seed: VERDICT_PROPOSAL_CONFIG.seed,
    });
    await humanCaptureReady(GAME);
    captureHumanDecision(GAME, {
        state: projectPublicState(state, 314, human),
        botId: human,
    });
    recordHumanCall(GAME, {
        name: "game:playCard",
        args: { gameId: GAME, playerId: human, cardInstanceId: land.id },
    });
    return { human };
}

function board(human: string) {
    return (
        <VerdictProposalCapture
            gameId={GAME as Id<"games">}
            seatIds={[human]}
            viewerId={human}
            seq={undefined}
            vsAi
        />
    );
}

function mount(human: string) {
    return render(board(human));
}

const submitted = () =>
    h.mutation.mock.calls
        .filter(([ref]) => ref === "playbookCapture:submitDecision")
        .map(([, args]) => args);

/** Long enough for the forward's idle grace and the lazy lowering. */
async function settle(): Promise<void> {
    await new Promise((r) => setTimeout(r, JUDGE_IDLE_GRACE_MS + 50));
}

beforeEach(() => {
    setProposalStorageForTest(memoryStorage());
    h.tick = { gameOver: true };
    h.user = { nickname: "Dana" };
    h.standing = "not-designated";
    h.mutation.mockClear();
});

afterEach(() => {
    cleanup();
    clearHumanCapture();
    clearVerdictProposals();
    setProposalStorageForTest(undefined);
});

describe("a designated player's decisions (issue #11342, ADR 0187 Decision 5)", () => {
    it("a capturing account sends one record per human-seat decision, with its game", async () => {
        h.standing = "capturing";
        const { human } = await captureLandDrop();
        mount(human);
        await waitFor(() => expect(submitted()).toHaveLength(1), {
            timeout: 5000,
        });
        await settle();
        const [args] = submitted();
        expect(submitted()).toHaveLength(1);
        expect(args).toMatchObject({ gameId: GAME, seatId: human, seq: 314 });
        const candidates = args.candidates as { description: string }[];
        expect(candidates.length).toBeGreaterThan(1);
        expect(candidates[args.playedIndex as number].description).toMatch(
            /Mountain/
        );
    });

    it("an account nobody designated sends nothing — a tester included", async () => {
        h.user = { nickname: "Tessa", isTester: true };
        h.standing = "not-designated";
        const { human } = await captureLandDrop();
        mount(human);
        await settle();
        await settle();
        expect(submitted()).toEqual([]);
    });

    it("a notice accepted mid-game captures from the next game, never the one it was shown in", async () => {
        h.standing = "notice-owed";
        const { human } = await captureLandDrop();
        const { rerender } = mount(human);
        await settle();
        h.standing = "capturing";
        rerender(board(human));
        await settle();
        await settle();
        expect(submitted()).toEqual([]);
    });

    it("an account owed the notice sees it, sends nothing, and its answer reaches the server", async () => {
        h.standing = "notice-owed";
        const { human } = await captureLandDrop();
        mount(human);
        await settle();
        expect(screen.getByTestId("playbook-capture-notice")).toBeTruthy();
        expect(submitted()).toEqual([]);
        fireEvent.click(screen.getByText("Decline"));
        await waitFor(() =>
            expect(h.mutation).toHaveBeenCalledWith(
                "playbookCapture:answerNotice",
                { answer: "declined" }
            )
        );
        expect(submitted()).toEqual([]);
    });
});
