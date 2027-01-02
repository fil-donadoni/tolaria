// The verdict quiz, from the box to the mutation (issue #3405, PRD #3397).
//
// Driven through the SURFACE a tester uses: the decision ring the driver
// pushes into, the box that renders it, the buttons, and the Convex mutation
// mocked at the client boundary — nothing hand-built in between. The positions
// are real (the blade builder), and they reach the store the way they reach it
// in play: as the WIRE PROJECTION (`projectPublicState`), because that is all
// the main thread ever holds and a quiz built from a hand-made `GameState`
// would prove nothing about the path that exists.
//
// Two decisions, because PRD #3397 names both: an ordinary main-phase pass and
// a combat declaration.

import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import {
    render,
    cleanup,
    screen,
    fireEvent,
    waitFor,
    within,
} from "@testing-library/react";

const submitVerdict = vi.fn(async () => "verdict-1");
let currentUser: {
    nickname: string;
    isAdmin?: boolean;
    isTester?: boolean;
} | null = { nickname: "Tessa", isTester: true };

vi.mock("convex/react", () => ({
    useMutation: () => submitVerdict,
    useQuery: () => currentUser,
}));
vi.mock("@convex/_generated/api", () => ({
    api: {
        users: { currentUser: "users:currentUser" },
        verdicts: { submit: "verdicts:submit" },
        gameReads: { getJoinInfo: "gameReads:getJoinInfo" },
    },
}));
vi.mock("~/lib/session", () => ({
    getStoredSession: () => ({ gameId: "game-7", playerId: "p1" }),
}));

import { buildBladeState } from "@convex/gre/ai/blade/runner";
import { candidateMoves } from "@convex/gre/ai/verdicts/candidates";
import { describeMove } from "@convex/gre/describeMove";
import { projectPublicState } from "@convex/gameProjections";
import type { ScenarioSpec } from "@convex/debugScenarioSpec";
import type {
    CandidateTrace,
    DecisionTrace,
    EvalTerms,
    Move,
} from "@convex/gre";
import type { GameState } from "@convex/gre/state";
import { verdictIdOf } from "@convex/gre/ai/verdicts/identity";
import { pushAiTrace, clearAiTraces } from "~/lib/ai/trace-store";
import { QUIZ_REFUSALS } from "~/lib/ai/verdict-quiz";
import AiDecisionTrace from "../ai-decision-trace";
import {
    findQuizQuestion,
    WARM_VERDICT_QUIZ_MS,
    warmVerdictQuiz,
} from "./verdict-quiz-warmup.fixture";
import {
    chooseOption,
    cleanUpSelectLeftovers,
} from "@/components/ui/__tests__/select-field.helper";

cleanUpSelectLeftovers();

const SEQ = 4242;

const ZERO_TERMS: EvalTerms = {
    life: 0,
    hand: 0,
    creatures: 0,
    permanents: 0,
    mana: 0,
    finiteManaUses: 0,
    manaDevelopment: 0,
    colorCoverage: 0,
    flexibility: 0,
    combatReserve: 0,
    landTempo: 0,
    library: 0,
    poison: 0,
    energy: 0,
    graveyard: 0,
    graveyardReach: 0,
    manaSet: 0,
    generated: 0,
};

const MAIN_PHASE: ScenarioSpec = {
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

const DECLARE_ATTACKERS: ScenarioSpec = {
    cards: [
        { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
        { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
    ],
    phase: "DECLARE_ATTACKERS",
    turn: 5,
    landCount: 0,
    libraryCount: 20,
};

function candidateTrace(label: string, move: Move): CandidateTrace {
    return {
        label,
        move,
        visits: 10,
        meanReward: 0.5,
        score: 0.5,
        meanMargin: 0,
        avail: 10,
        eval: {
            self: ZERO_TERMS,
            opp: ZERO_TERMS,
            margin: 0,
            danger: 0,
            total: 0,
        },
    };
}

/** Push one decision on a real position, exactly as the driver does: the trace
 *  plus the consult's own inputs. Returns what the decision was, in words. */
function pushDecision(
    spec: ScenarioSpec,
    pick: (moves: Move[]) => Move
): { state: GameState; botId: string; chosen: string } {
    const state = buildBladeState({
        label: "verdict-quiz surface fixture",
        spec,
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    const botId = state.players[0].id;
    const moves = candidateMoves(state, botId);
    const chosenMove = pick(moves);
    const chosen = describeMove(chosenMove, state);
    const trace: DecisionTrace = {
        botId,
        chosen,
        iterationsCompleted: 10,
        iterationsRequested: 10,
        elapsedMs: 5,
        stoppedBy: "iterations",
        mechanism: "mean-reward",
        candidates: moves.map((move) =>
            candidateTrace(describeMove(move, state), move)
        ),
    };
    pushAiTrace(trace, "worker", {
        state: projectPublicState(state, SEQ, botId),
        botId,
    });
    return { state, botId, chosen };
}

async function openQuiz() {
    fireEvent.click(screen.getByRole("button", { name: "Judge this move" }));
    await findQuizQuestion();
}

function lastSubmission() {
    const call = submitVerdict.mock.calls.at(-1) as unknown as [
        {
            spec: ScenarioSpec;
            seat: string;
            candidates: { key: string; description: string }[];
            answer: { kind: string; rightIndexes: number[] };
            botPickIndex: number;
            gameId?: string;
            seq?: number;
        },
    ];
    return call[0];
}

const writeText = vi.fn<(text: string) => Promise<void>>(async () => {});

// The quiz's on-demand loads, paid before its first open (issue #8781).
beforeAll(warmVerdictQuiz, WARM_VERDICT_QUIZ_MS);

beforeEach(() => {
    cleanup();
    clearAiTraces();
    submitVerdict.mockClear();
    writeText.mockClear();
    currentUser = { nickname: "Tessa", isTester: true };
    // happy-dom has no clipboard; the Copy on a refusal is asserted through
    // the one the component actually reads.
    Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
        writable: true,
    });
});

describe("the verdict quiz, from the decision box (issue #3405)", () => {
    it("submits a pass decision as a Verdict naming the Bot's own candidate", async () => {
        const { chosen } = pushDecision(
            MAIN_PHASE,
            (moves) => moves.find((m) => m.kind === "pass") ?? moves[0]
        );
        expect(chosen).toBe("pass");
        render(<AiDecisionTrace />);
        await openQuiz();

        fireEvent.click(
            screen.getByRole("button", { name: "The Bot was right" })
        );
        await waitFor(() => expect(submitVerdict).toHaveBeenCalledTimes(1));

        const args = lastSubmission();
        expect(args.seat).toBe("me");
        expect(args.answer.kind).toBe("right");
        // The index names the move that was played — through the candidate
        // list as SUBMITTED, which is the only list the fit will ever see.
        expect(args.answer.rightIndexes).toEqual([args.botPickIndex]);
        expect(args.candidates[args.botPickIndex].description).toBe(chosen);
        expect(args.candidates.length).toBeGreaterThan(1);
        // Provenance: the game it was given in and the version it was given at.
        expect(args.gameId).toBe("game-7");
        expect(args.seq).toBe(SEQ);
        expect(args.spec.cards.length).toBeGreaterThan(0);
    });

    it("submits a declare-attackers decision the same way", async () => {
        const { chosen } = pushDecision(
            DECLARE_ATTACKERS,
            (moves) =>
                moves.find(
                    (m) =>
                        m.kind === "declare-attackers" &&
                        m.attackerIds.length > 0
                ) ?? moves[0]
        );
        render(<AiDecisionTrace />);
        await openQuiz();

        fireEvent.click(
            screen.getByRole("button", { name: "The Bot was right" })
        );
        await waitFor(() => expect(submitVerdict).toHaveBeenCalledTimes(1));

        const args = lastSubmission();
        expect(args.candidates[args.botPickIndex].description).toBe(chosen);
        expect(args.answer.rightIndexes).toEqual([args.botPickIndex]);
    });

    it("submits ANOTHER candidate as the right move, keeping the Bot's pick beside it", async () => {
        pushDecision(
            MAIN_PHASE,
            (moves) => moves.find((m) => m.kind === "pass") ?? moves[0]
        );
        render(<AiDecisionTrace />);
        await openQuiz();

        // The tester picks a move the Bot did not play, then submits it.
        const rows = screen
            .getAllByRole("button")
            .filter((button) => button.getAttribute("aria-pressed") !== null);
        const other = rows.find(
            (button) => !button.textContent?.startsWith("pass")
        );
        expect(other).toBeDefined();
        const otherText = other!.textContent?.replace("Bot played this", "");
        fireEvent.click(other!);
        fireEvent.click(
            screen.getByRole("button", { name: "Submit as the right move" })
        );
        await waitFor(() => expect(submitVerdict).toHaveBeenCalledTimes(1));

        const args = lastSubmission();
        const rightIndex = args.answer.rightIndexes[0];
        expect(rightIndex).not.toBe(args.botPickIndex);
        expect(args.candidates[rightIndex].description).toBe(otherText);
        // The Bot's own answer still travels: a pair needs both sides.
        expect(args.candidates[args.botPickIndex].description).toBe("pass");
    });

    it("marks the decision judged, and names the judge for an admin", async () => {
        currentUser = { nickname: "Ada", isAdmin: true };
        pushDecision(
            MAIN_PHASE,
            (moves) => moves.find((m) => m.kind === "pass") ?? moves[0]
        );
        render(<AiDecisionTrace />);
        await openQuiz();
        fireEvent.click(
            screen.getByRole("button", { name: "The Bot was right" })
        );

        // The judged state is the box's own receipt: the quiz closes and the
        // decision stops offering to be judged for the rest of the session.
        await screen.findByText("Judged by Ada");
        expect(screen.queryByRole("button", { name: "Judge this move" })).toBe(
            null
        );
    });

    describe("the position being judged (issue #3577, ADR 0128 §12)", () => {
        // Both hands hold a card whose NAME appears nowhere else on the board,
        // so "the name is on screen" can only mean "the hand was shown".
        const HANDS: ScenarioSpec = {
            cards: [
                { name: "Mountain", owner: "me", zone: "battlefield" },
                { name: "Mountain", owner: "me", zone: "hand" },
                { name: "Counterspell", owner: "me", zone: "hand" },
                { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
                { name: "Llanowar Elves", owner: "opp", zone: "hand" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            landCount: 0,
            libraryCount: 20,
        };

        async function openHandsQuiz() {
            pushDecision(
                HANDS,
                (moves) => moves.find((m) => m.kind === "pass") ?? moves[0]
            );
            render(<AiDecisionTrace />);
            await openQuiz();
            return screen.getByTestId("scenario-board");
        }

        function revealToggle() {
            return screen.getByRole("checkbox", {
                name: /Reveal the Bot's hand/,
            });
        }

        it("shows the board of the position, both seats", async () => {
            await openHandsQuiz();
            expect(
                within(screen.getByTestId("scenario-board-seat-opp")).getByText(
                    "Grizzly Bears"
                )
            ).toBeTruthy();
            expect(
                within(screen.getByTestId("scenario-board-seat-me")).getByText(
                    "Mountain"
                )
            ).toBeTruthy();
        });

        it("hides the deciding seat's hand until the toggle reveals it", async () => {
            const board = await openHandsQuiz();
            const hand = screen.getByTestId("scenario-board-hand-me");
            expect(hand.getAttribute("data-hand")).toBe("count");
            expect(hand.textContent).toContain("2 cards");
            expect(within(board).queryByText("Counterspell")).toBe(null);

            fireEvent.click(revealToggle());

            expect(
                screen
                    .getByTestId("scenario-board-hand-me")
                    .getAttribute("data-hand")
            ).toBe("cards");
            expect(within(board).getByText("Counterspell")).toBeTruthy();
        });

        it("names the reveal's cost beside the toggle", async () => {
            await openHandsQuiz();
            const describedBy = revealToggle().getAttribute("aria-describedby");
            expect(describedBy).toBeTruthy();
            expect(document.getElementById(describedBy!)?.textContent).toMatch(
                /turns the match into a debugging session/
            );
        });

        it("keeps the opponent's hand a count, reveal or not", async () => {
            const board = await openHandsQuiz();
            fireEvent.click(revealToggle());
            const hand = screen.getByTestId("scenario-board-hand-opp");
            expect(hand.getAttribute("data-hand")).toBe("count");
            expect(hand.textContent).toContain("1 card");
            expect(board.textContent).not.toContain("Llanowar Elves");
        });

        it("reminds the tester that their own hand is not the Bot's information", async () => {
            await openHandsQuiz();
            expect(
                screen.getByText(
                    /^Your own hand is information the Bot did not have\./
                )
            ).toBeTruthy();
        });
    });

    it("refuses, TITLED and copyable, a decision whose position it cannot hold", async () => {
        // Pushed WITHOUT the consult's inputs — the shape of an entry from
        // before the position travelled, and of any pusher that has none.
        pushAiTrace(
            {
                botId: "p1",
                chosen: "pass",
                iterationsCompleted: 1,
                iterationsRequested: 1,
                elapsedMs: 1,
                stoppedBy: "iterations",
                mechanism: "mean-reward",
                candidates: [candidateTrace("pass", { kind: "pass" })],
            },
            "worker"
        );
        render(<AiDecisionTrace />);
        fireEvent.click(
            screen.getByRole("button", { name: "Judge this move" })
        );

        // The kind reaches the panel as a TITLE, through the real surface — a
        // refusal record built in a test would not prove the wiring (issue
        // #3457).
        const title = await screen.findByTestId("quiz-refusal-title");
        expect(title.getAttribute("data-refusal-kind")).toBe(
            "position-not-held"
        );
        expect(title.textContent).toBe(
            QUIZ_REFUSALS["position-not-held"].title
        );
        await screen.findByText(
            /^the position this decision was taken on is no longer held/
        );

        // And it is reportable without re-typing it off the screen.
        fireEvent.click(screen.getByRole("button", { name: "Copy refusal" }));
        expect(writeText).toHaveBeenCalledTimes(1);
        expect(writeText.mock.calls[0][0]).toContain(
            "verdict quiz refusal: position-not-held"
        );

        expect(submitVerdict).not.toHaveBeenCalled();
    });
});

// Ruling a move wrong: always or now, the Discriminant, the right-hand half
// (issue #4800, PRD #4792, ADR 0148). Driven through the same surface and the
// same mocked mutation as above; the right-hand positions are built by the real
// engine, so a refused `sequence` pair is the derivation's own refusal.
describe("ruling a move wrong (issue #4800, ADR 0148)", () => {
    type Submitted = {
        spec: ScenarioSpec;
        setup?: unknown[];
        seat: "me" | "opp";
        candidates: { key: string; description: string }[];
        answer: { kind: string } & Record<string, number[]>;
        classification?: {
            kind: string;
            discriminant?: { kind: string; detail: string };
        };
        pairOf?: {
            anchorId: string;
            discriminant: { kind: string; detail: string };
        };
        gameId?: string;
        seq?: number;
    };
    const submissions = () =>
        submitVerdict.mock.calls.map(
            (call) => (call as unknown as [Submitted])[0]
        );

    /** Open the quiz on the main-phase decision and rule "pass" wrong. */
    async function rulePassWrong() {
        pushDecision(
            MAIN_PHASE,
            (moves) => moves.find((m) => m.kind === "pass") ?? moves[0]
        );
        render(<AiDecisionTrace />);
        await openQuiz();
        const pass = screen
            .getAllByRole("button")
            .find(
                (button) =>
                    button.getAttribute("aria-pressed") !== null &&
                    button.textContent?.startsWith("pass")
            );
        fireEvent.click(pass!);
        fireEvent.click(
            screen.getByRole("button", { name: "Rule this move wrong" })
        );
        await screen.findByRole("button", { name: "Wrong now" });
    }

    const wrongNow = () =>
        fireEvent.click(screen.getByRole("button", { name: "Wrong now" }));

    it("stores an Absolute Verdict: a forbidden answer, classified absolute, no pair", async () => {
        await rulePassWrong();
        fireEvent.click(screen.getByRole("button", { name: "Wrong always" }));
        await waitFor(() => expect(submitVerdict).toHaveBeenCalledTimes(1));

        const [anchor] = submissions();
        expect(anchor.answer.kind).toBe("forbidden");
        expect(anchor.classification).toEqual({ kind: "absolute" });
        expect(anchor.pairOf).toBeUndefined();
        expect(anchor.gameId).toBe("game-7");
        expect(anchor.seq).toBe(SEQ);
    });

    it("stores a confirmed Conditional Verdict as two judgements, the half linked to its anchor by id", async () => {
        await rulePassWrong();
        wrongNow();
        fireEvent.click(screen.getByRole("button", { name: "A life total" }));
        await chooseOption(
            screen.getByRole("combobox", { name: /^Seat/ }),
            "Opponent"
        );
        fireEvent.change(screen.getByLabelText("Life total"), {
            target: { value: "5" },
        });
        fireEvent.click(
            screen.getByRole("button", { name: "Show the right-hand position" })
        );

        // The prefilled position is shown, with the Discriminant it was
        // derived from, before anything is stored.
        await screen.findByText("The same position, with one thing changed");
        expect(screen.getByTestId("pair-discriminant").textContent).toBe(
            "life: opp life 5"
        );
        expect(submitVerdict).not.toHaveBeenCalled();

        const confirm = screen.getByRole("button", {
            name: "The move is right here",
        });
        await waitFor(() =>
            expect((confirm as HTMLButtonElement).disabled).toBe(false)
        );
        fireEvent.click(confirm);
        await waitFor(() => expect(submitVerdict).toHaveBeenCalledTimes(2));

        const [anchor, half] = submissions();
        const discriminant = { kind: "life", detail: "opp life 5" };
        expect(anchor.answer.kind).toBe("forbidden");
        expect(anchor.classification).toEqual({
            kind: "conditional",
            discriminant,
        });

        // The half: the same move, right, on the copied position with ONLY the
        // life total changed — and a link naming the id `submit` will stamp
        // on the anchor.
        expect(half.answer.kind).toBe("right");
        expect(half.classification).toBeUndefined();
        expect(half.spec.life?.opp).toBe(5);
        expect(half.spec.cards).toEqual(anchor.spec.cards);
        const moved = half.candidates[half.answer.rightIndexes[0]];
        expect(moved.description).toBe("pass");
        expect(half.pairOf).toEqual({
            anchorId: verdictIdOf({
                spec: anchor.spec,
                seat: anchor.seat,
                candidates: anchor.candidates,
                answer: anchor.answer as never,
                classification: anchor.classification as never,
            }),
            discriminant,
        });
    });

    it("retries a failed half without storing the anchor twice, and locks the judgement meanwhile", async () => {
        await rulePassWrong();
        wrongNow();
        fireEvent.click(screen.getByRole("button", { name: "A life total" }));
        fireEvent.change(screen.getByLabelText("Life total"), {
            target: { value: "5" },
        });
        fireEvent.click(
            screen.getByRole("button", { name: "Show the right-hand position" })
        );
        const confirm = await screen.findByRole("button", {
            name: "The move is right here",
        });
        await waitFor(() =>
            expect((confirm as HTMLButtonElement).disabled).toBe(false)
        );
        // The anchor stores, then the half is refused by the server.
        submitVerdict
            .mockImplementationOnce(async () => "anchor")
            .mockImplementationOnce(async () => {
                throw new Error("unknown card name(s) in the position: Nope");
            });
        fireEvent.click(confirm);
        await screen.findByText(/unknown card name\(s\) in the position/);
        expect(submitVerdict).toHaveBeenCalledTimes(2);

        // The anchor is stored: it can no longer be re-classified, because a
        // second anchor is a second verdict id at the same position key.
        expect(screen.queryByRole("button", { name: "Back" })).toBe(null);
        fireEvent.click(
            screen.getByRole("button", { name: "The move is right here" })
        );
        await waitFor(() => expect(submitVerdict).toHaveBeenCalledTimes(3));
        const sent = submissions();
        expect(sent.map((s) => s.pairOf !== undefined)).toEqual([
            false,
            true,
            true,
        ]);
    });

    it("stores only the Conditional Verdict when the half is deferred", async () => {
        await rulePassWrong();
        wrongNow();
        fireEvent.click(screen.getByRole("button", { name: "The step" }));
        fireEvent.click(
            screen.getByRole("button", { name: "Defer the right-hand half" })
        );
        await waitFor(() => expect(submitVerdict).toHaveBeenCalledTimes(1));

        const [anchor] = submissions();
        expect(anchor.answer.kind).toBe("forbidden");
        expect(anchor.classification?.kind).toBe("conditional");
        expect(anchor.classification?.discriminant?.kind).toBe("step");
        expect(anchor.pairOf).toBeUndefined();
    });

    it("asks for the judge's own words under `other`, and refuses the bare copy as the half", async () => {
        await rulePassWrong();
        wrongNow();
        fireEvent.click(screen.getByRole("button", { name: "Other" }));
        fireEvent.click(
            screen.getByRole("button", { name: "Show the right-hand position" })
        );
        await screen.findByText("Say in your own words what changes");
        expect(submitVerdict).not.toHaveBeenCalled();

        fireEvent.change(
            screen.getByLabelText("In your words: what changes?"),
            {
                target: { value: "the opponent holds a counterspell" },
            }
        );
        fireEvent.click(
            screen.getByRole("button", { name: "Show the right-hand position" })
        );

        // Nothing realises an `other` Discriminant by itself: the prefill is
        // the anchor's own position, which is a Contested Position and not a
        // pair — so the half cannot be confirmed as it stands.
        const refusal = await screen.findByTestId("pair-refusal");
        expect(refusal.getAttribute("data-refusal-reason")).toBe("no-change");
        expect(
            (
                screen.getByRole("button", {
                    name: "The move is right here",
                }) as HTMLButtonElement
            ).disabled
        ).toBe(true);

        fireEvent.click(
            screen.getByRole("button", { name: "Defer the right-hand half" })
        );
        await waitFor(() => expect(submitVerdict).toHaveBeenCalledTimes(1));
        expect(submissions()[0].classification).toEqual({
            kind: "conditional",
            discriminant: {
                kind: "other",
                detail: "the opponent holds a counterspell",
            },
        });
    });

    it("shows the reason a `sequence` pair is refused, and stores nothing", async () => {
        await rulePassWrong();
        wrongNow();
        fireEvent.click(
            screen.getByRole("button", { name: "A move already made" })
        );
        fireEvent.change(
            screen.getByLabelText(
                "The earlier move, as setup steps (JSON array)"
            ),
            {
                target: {
                    value: '[{"kind":"know-library-top","count":1,"of":"opp"}]',
                },
            }
        );
        fireEvent.change(screen.getByLabelText(/^Detail/), {
            target: { value: "looked at the top of the opponent's library" },
        });
        fireEvent.click(
            screen.getByRole("button", { name: "Show the right-hand position" })
        );

        const refusal = await screen.findByTestId("pair-refusal");
        expect(refusal.getAttribute("data-refusal-reason")).toBe("no-trace");
        await screen.findByText(/leaves no trace on the board/);
        expect(
            (
                screen.getByRole("button", {
                    name: "The move is right here",
                }) as HTMLButtonElement
            ).disabled
        ).toBe(true);
        expect(submitVerdict).not.toHaveBeenCalled();
    });
});
