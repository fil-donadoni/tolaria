// Share/invite affordance stays reachable after the event starts (issue
// #1578): previously gated to `status === "open"`, so a participant who
// left the page (or received the link secondhand) had no in-app way to
// re-copy it once the event was underway. Drives the SURFACE assertion
// through the real `LimitedEventDetail` render, mirroring
// `limited-vs-ai-panel.test.tsx`'s mocking discipline.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
    render,
    cleanup,
    screen,
    fireEvent,
    waitFor,
} from "@testing-library/react";
import {
    projectLimitedEvent,
    type LimitedEventRow,
} from "@convex/limited/eventProjection";
import type { LimitedEventView } from "~/hooks/useLimitedEvent";
import LimitedEventDetail from "../limited-event-detail";

// `motion/react`'s `useReducedMotion` reads `matchMedia`, which happy-dom
// does not provide by default. The pick screen itself moved out of this page
// in issue #2587, but the stub stays: other panels on the page animate too,
// and a missing `matchMedia` is a crash, not a degraded render.
vi.mock("motion/react", () => ({
    useReducedMotion: () => false,
}));

const navigateMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
    useNavigate: () => navigateMock,
    Link: ({
        children,
        to,
        params,
        ...rest
    }: {
        children: React.ReactNode;
        to: string;
        params?: Record<string, string>;
    } & Record<string, unknown>) => (
        <a
            href={Object.entries(params ?? {}).reduce(
                (path, [key, value]) => path.replace(`$${key}`, value),
                to
            )}
            {...rest}
        >
            {children}
        </a>
    ),
}));

vi.mock("~/hooks/useCurrentUser", () => ({
    useCurrentUser: () => ({ _id: "user-1", nickname: "Alice" }),
}));

// `LimitedVsAiPanel` renders for any started+pool-final event with a viewer
// seat — pull in its own mocking discipline (`limited-vs-ai-panel.test.tsx`)
// so a STARTED-status fixture here doesn't crash on a missing ConvexProvider.
let activeGameMock: unknown = null;
vi.mock("convex/react", () => ({
    useMutation: () => vi.fn(),
    useQuery: () => activeGameMock,
}));

vi.mock("@convex/_generated/api", () => {
    const apiProxy: unknown = new Proxy({}, { get: () => apiProxy });
    return { api: apiProxy };
});

// Mutable so the challenge-panel-visibility tests below can give the viewer
// a legal deck for the event (`LimitedChallengePanel` renders nothing at all
// without one) without disturbing every other test in this file, which relies
// on the empty default (mirrors `limited-round-action.test.tsx`'s
// `userDecksMock` idiom).
let userDecksMock: unknown[] | undefined = [];

vi.mock("~/hooks/useUserDecks", () => ({
    useUserDecks: () => userDecksMock,
}));

const eventMock = vi.fn();
const startMock = vi.fn();

vi.mock("~/hooks/useLimitedEvent", () => ({
    useLimitedEvent: () => eventMock(),
    usePackSources: () => [],
    useLimitedEventMutations: () => ({
        join: vi.fn(),
        start: (...args: unknown[]) => startMock(...args),
    }),
}));

beforeEach(() => {
    vi.clearAllMocks();
    userDecksMock = [];
    activeGameMock = null;
    // `useDraftRoomRedirect` / `useAutoOpenLimitedBuilder` are one-shot per
    // tab via `sessionStorage`; a marker left by an earlier test would make
    // the next one's redirect silently disappear.
    sessionStorage.clear();
});

afterEach(() => {
    cleanup();
});

function makeEvent(overrides: Partial<LimitedEventView>): LimitedEventView {
    return {
        _id: "event-1",
        createdBy: "admin-1",
        type: "sealed",
        status: "open",
        completed: false,
        seatCount: 2,
        seatsWithDeck: 0,
        viewerIncomingChallenges: [],
        viewerOutgoingChallenge: null,
        packSlots: ["lea"],
        seats: [
            {
                seatIndex: 0,
                userId: "user-1",
                nickname: "Alice",
                isBot: false,
                isViewer: true,
                poolCount: null,
                pool: null,
                currentPack: null,
                packQueueCount: null,
                pickDeadline: null,
                autoBuiltDeck: null,
            },
        ],
        createdAt: 0,
        updatedAt: 0,
        ...overrides,
    } as unknown as LimitedEventView;
}

describe("LimitedEventDetail — share/invite reachable post-start (issue #1578)", () => {
    it("shows the share/invite button for an OPEN event", () => {
        eventMock.mockReturnValue(makeEvent({ status: "open" }));

        render(<LimitedEventDetail eventId={"event-1" as never} />);
        fireEvent.click(screen.getByLabelText("Event actions"));

        expect(screen.getByText("Share invite link")).toBeTruthy();
    });

    it("still shows the link button once the event has STARTED — as a plain event link, not an invite", () => {
        eventMock.mockReturnValue(makeEvent({ status: "started" }));

        render(<LimitedEventDetail eventId={"event-1" as never} />);
        fireEvent.click(screen.getByLabelText("Event actions"));

        expect(screen.getByText("Copy event link")).toBeTruthy();
        expect(screen.queryByText("Share invite link")).toBe(null);
    });

    it("still shows the link button once the event is COMPLETED", () => {
        eventMock.mockReturnValue(
            makeEvent({ status: "started", completed: true })
        );

        render(<LimitedEventDetail eventId={"event-1" as never} />);
        fireEvent.click(screen.getByLabelText("Event actions"));

        expect(screen.getByText("Copy event link")).toBeTruthy();
    });
});

describe("LimitedEventDetail — start hint follows the Start button", () => {
    const HINT = /You can start the event at any time/;

    it("shows the hint to the creator while the event is still open", () => {
        eventMock.mockReturnValue(
            makeEvent({ status: "open", createdBy: "user-1" })
        );

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.getByText(HINT)).toBeTruthy();
    });

    it("hides the hint for a non-creator (no Start button to explain)", () => {
        eventMock.mockReturnValue(
            makeEvent({ status: "open", createdBy: "someone-else" })
        );

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.queryByText(HINT)).toBe(null);
    });

    it("hides the hint once the event has started", () => {
        eventMock.mockReturnValue(
            makeEvent({ status: "started", createdBy: "user-1" })
        );

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.queryByText(HINT)).toBe(null);
    });
});

describe("LimitedEventDetail — unseated creator Start (issue #5665)", () => {
    const unseated = () =>
        makeEvent({
            status: "open",
            createdBy: "user-1",
            seats: [],
        });

    it("shows the join-first hint and confirms before starting unseated", async () => {
        eventMock.mockReturnValue(unseated());
        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.getByText(/Join a seat first, then start/)).toBeTruthy();
        fireEvent.click(
            document.querySelector('[data-hero-secondary="start"]')!
        );

        expect(screen.getByText("Start without playing?")).toBeTruthy();
        expect(startMock).not.toHaveBeenCalled();
    });

    it("cancel (Join first) does not start", () => {
        eventMock.mockReturnValue(unseated());
        render(<LimitedEventDetail eventId={"event-1" as never} />);
        fireEvent.click(
            document.querySelector('[data-hero-secondary="start"]')!
        );
        fireEvent.click(screen.getByText("Join first"));

        expect(startMock).not.toHaveBeenCalled();
    });

    it("confirm starts the event", async () => {
        eventMock.mockReturnValue(unseated());
        render(<LimitedEventDetail eventId={"event-1" as never} />);
        fireEvent.click(
            document.querySelector('[data-hero-secondary="start"]')!
        );
        fireEvent.click(screen.getByText("Start without playing"));

        await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
    });

    it("a start that times out shows a readable message, not Convex's envelope (issue #15050)", async () => {
        startMock.mockRejectedValueOnce(
            new Error(
                "[CONVEX M(limitedEvents:startLimitedEvent)] [Request ID: 1] Server Error Function execution timed out (maximum duration: 1s) Called by client"
            )
        );
        const consoleError = vi
            .spyOn(console, "error")
            .mockImplementation(() => {});
        eventMock.mockReturnValue(
            makeEvent({ status: "open", createdBy: "user-1" })
        );
        render(<LimitedEventDetail eventId={"event-1" as never} />);
        fireEvent.click(document.querySelector('[data-hero-cta="start"]')!);

        expect(
            await screen.findByText(/The server took too long/)
        ).toBeTruthy();
        expect(screen.queryByText(/CONVEX/)).toBeNull();
        consoleError.mockRestore();
    });

    it("a seated creator starts immediately, no dialog", async () => {
        eventMock.mockReturnValue(
            makeEvent({ status: "open", createdBy: "user-1" })
        );
        render(<LimitedEventDetail eventId={"event-1" as never} />);
        fireEvent.click(document.querySelector('[data-hero-cta="start"]')!);

        await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
        expect(screen.queryByText("Start without playing?")).toBe(null);
    });
});

describe("LimitedEventDetail — header (format name + phase chip)", () => {
    it("titles the page with the event's format name, not the raw type/packSlots", () => {
        eventMock.mockReturnValue(
            makeEvent({
                type: "draft",
                status: "started",
                packSlots: ["vintage-cube", "vintage-cube", "vintage-cube"],
            })
        );

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.getByText("Vintage Cube Draft")).toBeTruthy();
        expect(screen.queryByText(/VINTAGE-CUBE, VINTAGE-CUBE/)).toBe(null);
    });

    it("shows the PHASE (drafting) rather than the raw DB status (started)", () => {
        eventMock.mockReturnValue(
            makeEvent({ type: "draft", status: "started", packSlots: ["lea"] })
        );

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(
            screen
                .getByTestId("event-stepper")
                .querySelector("[aria-current='step']")
                ?.getAttribute("data-step")
        ).toBe("draft");
        expect(screen.queryByText(/started/)).toBe(null);
    });
});

describe("LimitedEventDetail — standings table (PRD #1628 stories 22-24, issue #1643)", () => {
    it("does not render the standings table before the play phase starts", () => {
        eventMock.mockReturnValue(
            makeEvent({
                status: "started",
                rounds: [],
                standings: [
                    {
                        seatIndex: 0,
                        points: 0,
                        matchWins: 0,
                        matchLosses: 0,
                        matchDraws: 0,
                        gameWins: 0,
                        gameLosses: 0,
                        gameWinPct: 0,
                        opponentMatchWinPct: 0,
                    },
                ],
            })
        );

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.queryByText("Standings")).toBe(null);
    });

    it("renders the standings table, with the viewer's own seat highlighted, once rounds are running", () => {
        eventMock.mockReturnValue(
            makeEvent({
                status: "playing",
                currentRound: 1,
                rounds: [
                    {
                        roundNumber: 1,
                        startedAt: 0,
                        pairings: [
                            {
                                seatA: 0,
                                seatB: 1,
                                result: {
                                    winsA: 2,
                                    winsB: 0,
                                    source: "played",
                                },
                            },
                        ],
                    },
                ],
                standings: [
                    {
                        seatIndex: 0,
                        points: 3,
                        matchWins: 1,
                        matchLosses: 0,
                        matchDraws: 0,
                        gameWins: 2,
                        gameLosses: 0,
                        gameWinPct: 1,
                        opponentMatchWinPct: 0,
                    },
                    {
                        seatIndex: 1,
                        points: 0,
                        matchWins: 0,
                        matchLosses: 1,
                        matchDraws: 0,
                        gameWins: 0,
                        gameLosses: 2,
                        gameWinPct: 0,
                        opponentMatchWinPct: 0,
                    },
                ],
                seats: [
                    {
                        seatIndex: 0,
                        userId: "user-1",
                        nickname: "Alice",
                        isBot: false,
                        isDropped: false,
                        isViewer: true,
                        poolCount: 40,
                        pool: null,
                        humanDeck: null,
                        deckSummary: null,
                        currentPack: null,
                        packQueueCount: null,
                        pickDeadline: null,
                        poolArrangement: null,
                        selectedPickId: null,
                        defaultPickId: null,
                        unattendedPickIndices: null,
                        hasDeck: false,
                        autoBuiltDeck: null,
                    },
                    {
                        seatIndex: 1,
                        isBot: true,
                        isDropped: false,
                        nickname: "Bot 2",
                        isViewer: false,
                        poolCount: 40,
                        pool: null,
                        humanDeck: null,
                        deckSummary: null,
                        currentPack: null,
                        packQueueCount: null,
                        pickDeadline: null,
                        poolArrangement: null,
                        selectedPickId: null,
                        defaultPickId: null,
                        unattendedPickIndices: null,
                        hasDeck: false,
                        autoBuiltDeck: null,
                    },
                ],
            })
        );

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.getByText("Standings")).toBeTruthy();
        const viewerRow = document.querySelector('[data-seat-index="0"]')!;
        expect(viewerRow.getAttribute("data-is-viewer")).toBe("true");
        expect(viewerRow.textContent).toContain("Alice");
    });
});

// Free challenges / Play-vs-Bots are hidden while the event's rounds are
// running and reappear, labelled as unrecorded, once it's finished (PRD
// #1628 stories 36-38, issue #1648). PR #1676 already wired the hide/reappear
// mechanic (`!showRoundPanel`, off `areRoundsRunning`/`isEventConcluded`);
// this pins the part #1648 actually adds — the "unrecorded" label — and
// exercises the reappear path end to end, which had no test before.
function makePoolFinalEvent(
    status: "started" | "playing" | "finished"
): LimitedEventView {
    return makeEvent({
        status,
        standings: [],
        seats: [
            {
                seatIndex: 0,
                userId: "user-1",
                nickname: "Alice",
                isBot: false,
                isViewer: true,
                poolCount: 40,
                pool: null,
                currentPack: null,
                packQueueCount: null,
                pickDeadline: null,
                autoBuiltDeck: null,
            },
            {
                seatIndex: 1,
                isBot: true,
                nickname: "Bot 2",
                isViewer: false,
                poolCount: 40,
                pool: null,
                currentPack: null,
                packQueueCount: null,
                pickDeadline: null,
                autoBuiltDeck: {
                    cards: [{ cardId: "c1", cardName: "Mountain" }],
                    sideboard: [],
                    colors: ["R"],
                },
            },
        ],
    } as unknown as Partial<LimitedEventView>);
}

describe("free challenges / Play-vs-Bots hide during rounds, reappear labelled at finish (issue #1648)", () => {
    it("hides Play-vs-Bots and the unrecorded label while the event's rounds are running", () => {
        eventMock.mockReturnValue(makePoolFinalEvent("playing"));

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.queryByText("Play vs Bots")).toBeNull();
        expect(screen.queryByText(/unrecorded playtesting/i)).toBeNull();
    });

    it("shows Play-vs-Bots with no unrecorded label during draft/deckbuild (unaffected, AC)", () => {
        eventMock.mockReturnValue(makePoolFinalEvent("started"));

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.getByText("Play vs Bots")).toBeTruthy();
        expect(screen.queryByText(/unrecorded playtesting/i)).toBeNull();
    });

    it("brings Play-vs-Bots back, labelled unrecorded, once the event is finished", () => {
        eventMock.mockReturnValue(makePoolFinalEvent("finished"));

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.getByText("Play vs Bots")).toBeTruthy();
        expect(screen.getByText(/unrecorded playtesting/i)).toBeTruthy();
    });
});

// `LimitedChallengePanel` visibility across the play-phase lifecycle
// (finding 2, PR #1681 review, issue #1648): `makePoolFinalEvent` above seats
// only a BOT opponent, so `LimitedChallengePanel` — which only ever pairs two
// HUMANS — returns null in EVERY status above, and nothing in this file
// actually asserted "the free challenge panel hides while rounds run /
// reappears once finished". This fixture gives the viewer a second HUMAN
// opponent seat and a legal saved deck of their own (both required for the
// panel to render anything at all), and drives the view through the REAL
// `projectLimitedEvent` reducer — never a hand-built view (CLAUDE.md §
// Frontend wiring analysis) — so a projection drop of `hasDeck`/`userId`
// would surface here too.
const CHALLENGE_LEGAL_DECK = {
    kind: "user" as const,
    userDeckId: "userdeck-1",
    presetId: "userdeck-1",
    name: "Alice's Sealed Deck",
    format: "limited" as const,
    colors: ["R"],
    cards: [{ cardId: "card-a", cardName: "Mountain" }],
    sideboard: [],
    featuredCardId: null,
    isLegal: true,
    reasons: [],
    limitedEventId: "event-1",
    limitedSeatId: "0",
};

function projectedChallengeableEvent(
    status: "started" | "playing" | "finished"
): LimitedEventView {
    const row: LimitedEventRow = {
        _id: "event-1",
        createdBy: "user-1",
        type: "sealed",
        status,
        seatCount: 2,
        packSlots: ["lea"],
        sealedBoosterCount: 6,
        gamesFormat: "bo3",
        seats: [
            {
                seatIndex: 0,
                userId: "user-1",
                nickname: "Alice",
                poolCount: 40,
            },
            { seatIndex: 1, userId: "user-2", nickname: "Bob", poolCount: 40 },
        ],
        createdAt: 0,
        updatedAt: 0,
    };
    const projected = projectLimitedEvent(
        row,
        "user-1",
        false,
        2,
        new Map(),
        // Both seats have a submitted deck — the real `hasDeck` flag
        // `LimitedChallengePanel`'s opponent filter reads.
        new Set([0, 1])
    ) as unknown as LimitedEventView;
    return {
        // The query shell zips the viewer's challenges onto the pure
        // projection — mirror that here rather than replacing the
        // projection itself (`limited-round-action.test.tsx`'s idiom). Not
        // exercised by this fixture: the panel renders off `myDeck` +
        // `opponentSeats`, not `viewerIncomingChallenges`.
        ...projected,
        viewerIncomingChallenges: [],
        viewerOutgoingChallenge: null,
    };
}

// Issue #2587 supersedes issue #2515. That issue folded this page's chrome
// away on a compact viewport so the Booster underneath it could fit; the
// Booster is not underneath it any more — it is the Draft Room, on its own
// immersive route — so the fold is gone and what this page owes a drafting
// seat is a REDIRECT plus a way back in.
//
// The `matchMedia` stub the #2515 suite needed is gone with it: nothing on
// this page branches on the viewport now, which is the point.
describe("the event page hands a drafting seat to the Draft Room (issue #2587)", () => {
    function draftingEvent() {
        return makeEvent({
            type: "draft",
            status: "started",
            createdBy: "user-1",
            packSlots: ["vintage-cube", "vintage-cube", "vintage-cube"],
        });
    }

    afterEach(() => {
        sessionStorage.clear();
    });

    it("redirects to /limited/$eventId/draft while a Pick is pending", () => {
        eventMock.mockReturnValue(draftingEvent());

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(navigateMock).toHaveBeenCalledWith({
            to: "/limited/$eventId/draft",
            params: { eventId: "event-1" },
        });
    });

    it("does NOT redirect a second time in the same tab — leaving the room has to stick", () => {
        // The room's overflow leaves to this page. A standing redirect would
        // bounce the player straight back in and make the event page
        // unreachable for the whole draft; the one-shot marker is what stops
        // that, and it is set by the redirect itself.
        eventMock.mockReturnValue(draftingEvent());
        const first = render(
            <LimitedEventDetail eventId={"event-1" as never} />
        );
        expect(navigateMock).toHaveBeenCalledTimes(1);
        first.unmount();
        navigateMock.mockClear();

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(navigateMock).not.toHaveBeenCalled();
        // ...and the way back in is on the page, not lost.
        expect(screen.getByText(/Enter the Draft Room/)).toBeTruthy();
    });

    it("never mounts the pick screen in the page any more, at any viewport", () => {
        eventMock.mockReturnValue(draftingEvent());

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(
            document.querySelector("[role=button][aria-label^='Draft pick:']")
        ).toBeNull();
        // The chrome the #2515 fold used to hide renders unconditionally
        // again: the page is a page, not a cramped host for the Booster.
        expect(screen.getByText("Vintage Cube Draft")).toBeTruthy();
        fireEvent.click(screen.getByLabelText("Event actions"));
        expect(screen.getByText("Close Event")).toBeTruthy();
        expect(
            screen.queryByRole("button", { name: /Event Details/ })
        ).toBeNull();
    });

    it("leaves a NON-drafting event alone — no redirect, no room link", () => {
        eventMock.mockReturnValue(
            makeEvent({ type: "sealed", status: "open", createdBy: "user-1" })
        );

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(navigateMock).not.toHaveBeenCalled();
        expect(screen.queryByText(/Enter the Draft Room/)).toBeNull();
    });
});

describe("LimitedChallengePanel hides during rounds, reappears at finish (finding 2, issue #1648 review)", () => {
    it("hides the challenge panel while the event's rounds are running", () => {
        userDecksMock = [CHALLENGE_LEGAL_DECK];
        eventMock.mockReturnValue(projectedChallengeableEvent("playing"));

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.queryByText("Challenge a Player")).toBeNull();
    });

    it("shows the challenge panel during draft/deckbuild (unaffected, AC)", () => {
        userDecksMock = [CHALLENGE_LEGAL_DECK];
        eventMock.mockReturnValue(projectedChallengeableEvent("started"));

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.getByText("Challenge a Player")).toBeTruthy();
    });

    it("brings the challenge panel back once the event is finished", () => {
        userDecksMock = [CHALLENGE_LEGAL_DECK];
        eventMock.mockReturnValue(projectedChallengeableEvent("finished"));

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.getByText("Challenge a Player")).toBeTruthy();
    });
});

describe("LimitedEventDetail — Open Decklists warning before Join (issue #5386)", () => {
    /** An open event the viewer (user-1) is NOT seated at — Join is offered. */
    function joinable(openDecklists: boolean) {
        return makeEvent({
            status: "open",
            openDecklists,
            seats: [
                {
                    seatIndex: 0,
                    userId: "user-2",
                    nickname: "Bob",
                    isBot: false,
                    isViewer: false,
                    poolCount: null,
                    pool: null,
                    currentPack: null,
                    packQueueCount: null,
                    pickDeadline: null,
                    autoBuiltDeck: null,
                },
                {
                    seatIndex: 1,
                    isBot: false,
                    isViewer: false,
                    poolCount: null,
                    pool: null,
                    currentPack: null,
                    packQueueCount: null,
                    pickDeadline: null,
                    autoBuiltDeck: null,
                },
            ] as LimitedEventView["seats"],
        });
    }

    it("warns beside Join Event when the event has Open Decklists", () => {
        eventMock.mockReturnValue(joinable(true));
        const { container } = render(
            <LimitedEventDetail eventId={"event-1" as never} />
        );
        expect(screen.getByText("Join this event")).toBeTruthy();
        expect(
            container.querySelector(
                '[data-slot="open-decklists-join-warning"]'
            )!.textContent
        ).toContain("your deck and pick order will be visible");
    });

    it("says nothing when the event does not have it", () => {
        eventMock.mockReturnValue(joinable(false));
        const { container } = render(
            <LimitedEventDetail eventId={"event-1" as never} />
        );
        expect(screen.getByText("Join this event")).toBeTruthy();
        expect(
            container.querySelector('[data-slot="open-decklists-join-warning"]')
        ).toBeNull();
    });
});

describe("Games phase leads with Standings + Deck preview, table last (issue #6919)", () => {
    const withStandings = (e: LimitedEventView): LimitedEventView =>
        ({
            ...e,
            standings: [0, 1].map((seatIndex) => ({
                seatIndex,
                points: 0,
                matchWins: 0,
                matchLosses: 0,
                matchDraws: 0,
                gameWins: 0,
                gameLosses: 0,
                gameWinPct: 0,
                opponentMatchWinPct: 0,
            })),
        }) as LimitedEventView;
    const positions = (container: HTMLElement) => {
        const lead = container.querySelector('[data-slot="games-lead"]');
        const table = container.querySelector('[data-slot="event-table"]');
        return { lead, table };
    };

    it("orders lead block (standings + deck preview) before the table", () => {
        userDecksMock = [
            { ...CHALLENGE_LEGAL_DECK, limitedEventId: "event-1" },
        ];
        eventMock.mockReturnValue(withStandings(makePoolFinalEvent("playing")));
        const { container } = render(
            <LimitedEventDetail eventId={"event-1" as never} />
        );
        const { lead, table } = positions(container);
        expect(lead).not.toBeNull();
        expect(table).not.toBeNull();
        expect(
            lead!.compareDocumentPosition(table!) &
                Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
        expect(
            lead!.querySelector('[data-slot="deck-preview"]')
        ).not.toBeNull();
        expect(lead!.textContent).toContain("Standings");
        expect(lead!.textContent).toContain("Your deck · 1 cards");
        // The table is the last block of the tab.
        expect(table!.parentElement!.lastElementChild).toBe(table);
        fireEvent.click(screen.getByText("Edit Deck"));
        expect(navigateMock).toHaveBeenCalledWith({
            to: "/limited/$eventId/build",
            params: { eventId: "event-1" },
        });
    });

    it("shows the first rejection reason of an illegal deck", () => {
        userDecksMock = [
            {
                ...CHALLENGE_LEGAL_DECK,
                isLegal: false,
                reasons: [{ message: "Needs 40 cards" }],
            },
        ];
        eventMock.mockReturnValue(withStandings(makePoolFinalEvent("playing")));
        render(<LimitedEventDetail eventId={"event-1" as never} />);
        expect(screen.getByText("Needs 40 cards")).toBeTruthy();
    });

    it("an unseated viewer gets Standings without a Deck preview, table last", () => {
        const base = withStandings(makePoolFinalEvent("playing"));
        eventMock.mockReturnValue({
            ...base,
            seats: base.seats.map((s) => ({
                ...s,
                userId: "other",
                isViewer: false,
            })),
        } as LimitedEventView);
        const { container } = render(
            <LimitedEventDetail eventId={"event-1" as never} />
        );
        const { lead, table } = positions(container);
        expect(lead!.querySelector('[data-slot="deck-preview"]')).toBeNull();
        expect(lead!.textContent).toContain("Standings");
        expect(
            lead!.compareDocumentPosition(table!) &
                Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
    });

    it("keeps the table first outside the Games phase", () => {
        eventMock.mockReturnValue(makePoolFinalEvent("started"));
        const { container } = render(
            <LimitedEventDetail eventId={"event-1" as never} />
        );
        expect(container.querySelector('[data-slot="games-lead"]')).toBeNull();
        expect(
            container.querySelector('[data-slot="event-table"]')
        ).not.toBeNull();
    });
});

// The active game that blocks every Start (issue #14912): the page shows the
// lobby's `ActiveGameNotice` and disables each action that starts or joins a
// Match, instead of leaving a Start that answers only with a server error.
describe("LimitedEventDetail — active game banner (issue #14912)", () => {
    const ACTIVE_GAME = {
        gameId: "game-9",
        matchId: "match-9",
        name: "Elsewhere",
        status: "playing",
        matchStatus: "active",
        solo: false,
        vsAi: false,
        mode: null,
    };

    it("shows Resume and Concede Match, and disables Play vs Bots", () => {
        activeGameMock = ACTIVE_GAME;
        userDecksMock = [CHALLENGE_LEGAL_DECK];
        eventMock.mockReturnValue(makePoolFinalEvent("started"));

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.getByText("Resume")).toBeTruthy();
        expect(screen.getByText("Concede Match")).toBeTruthy();
        const play = screen.getByRole("button", { name: /Play/ });
        expect((play as HTMLButtonElement).disabled).toBe(true);
    });

    it("offers Leave, not Concede Match, for a game still waiting", () => {
        activeGameMock = { ...ACTIVE_GAME, status: "waiting" };
        eventMock.mockReturnValue(makePoolFinalEvent("started"));

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.getByText("Leave")).toBeTruthy();
        expect(screen.queryByText("Concede Match")).toBeNull();
    });

    it("disables the free Challenge tile", () => {
        activeGameMock = ACTIVE_GAME;
        userDecksMock = [CHALLENGE_LEGAL_DECK];
        eventMock.mockReturnValue(projectedChallengeableEvent("started"));

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        const challenge = screen.getByRole("button", { name: /Challenge/ });
        expect((challenge as HTMLButtonElement).disabled).toBe(true);
    });

    it("shows no banner and leaves the actions live with no active game", () => {
        userDecksMock = [CHALLENGE_LEGAL_DECK];
        eventMock.mockReturnValue(projectedChallengeableEvent("started"));

        render(<LimitedEventDetail eventId={"event-1" as never} />);

        expect(screen.queryByText("Concede Match")).toBeNull();
        const challenge = screen.getByRole("button", { name: /Challenge/ });
        expect((challenge as HTMLButtonElement).disabled).toBe(false);
    });
});
