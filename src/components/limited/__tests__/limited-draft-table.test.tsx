// Draft pick gestures through the REAL projection (ADR 0060, issue #1248,
// seam 3; re-worked for the desktop card-context-menu regime by issue #2861).
// Drives `LimitedDraftTable` from a `limitedEvents` row through
// `projectLimitedEvent` — the same wire the client actually receives (per
// `.claude/rules/gre-development.md`'s "Frontend wiring analysis": a
// hand-built view masks a dropped field).
//
// `layout` decides the GESTURE regime independently of `useViewportMode()`
// (`stubViewport` below, which only affects the Peek Panel reserve AXIS on
// the phone path): the default (`"stacked"`, omitted) is the DESKTOP regime
// issue #2861 introduces — a card context menu, no Peek rail at all; passing
// `layout: "phone-portrait"` / `"phone-landscape"` reaches the PHONE regime,
// which issue #2861 leaves unchanged (the strip CTA row, the Pool/Sideboard
// `DeckZonePeek`).
import {
    describe,
    it,
    expect,
    vi,
    beforeAll,
    beforeEach,
    afterEach,
} from "vitest";
import {
    render,
    fireEvent,
    waitFor,
    cleanup,
    act,
} from "@testing-library/react";
import { DragDropManager } from "@dnd-kit/dom";
import {
    PEEK_PANEL_RAIL_WIDTH,
    PEEK_PANEL_SHEET_RESERVE,
} from "~/components/editing/usePeekPanelLayout";
import {
    projectLimitedEvent,
    type LimitedEventRow,
} from "@convex/limited/eventProjection";
import {
    dragOnto,
    installDndJsdomShims,
} from "~/components/deckbuilder/__tests__/dragHarness";
import { paneOf } from "~/components/deckbuilder/__tests__/zoneQueries";
import LimitedDraftTable from "../limited-draft-table";
import { getByHint } from "~/lib/__tests__/hint-queries";

const flyDraftPickMock = vi.hoisted(() => vi.fn());
vi.mock("../draft-room/draftPickFly", () => ({
    flyDraftPick: flyDraftPickMock,
}));

// A real dnd-kit drag (`dragOnto`, driven through the REAL droppable
// registry rather than synthetic pointer coordinates — jsdom has no layout)
// needs a few browser APIs jsdom does not implement. Installed once: it only
// sets fallbacks (`matches: false` when nothing else stubs `matchMedia`,
// `elementFromPoint`, `getAnimations`), so it changes nothing for every other
// test in this file, which already runs with no `matchMedia` at all
// (`useViewportMode` falls back to `"desktop"` either way — see
// `stubViewport`'s own doc comment above).
beforeAll(() => installDndJsdomShims());

// LimitedDraftTable mounts LimitedDraftTimer (issue #2238), which reads
// `useReducedMotion` from `motion/react` — jsdom has no `matchMedia`, so
// every test here needs the same stub the timer's own test file uses.
vi.mock("motion/react", () => ({
    useReducedMotion: () => false,
}));

const BOLT_ID = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a"; // Lightning Bolt
const PLAINS_ID = "b1623d57-4729-4796-b3f7-f1837a05c6ed"; // Plains (land)

/** `useViewportMode` reads two media queries and happy-dom has no
 *  `matchMedia` at all, so every test in this file runs in whichever regime
 *  the fallback happens to pick — which is `"desktop"`, i.e. the RAIL. That is
 *  exactly how a reserve once shipped on the wrong axis: a test named
 *  "reserves room for the sheet" ran in the configuration where it did
 *  nothing (issue #2583 review). Stub the queries so both branches are
 *  reachable. Module-scoped (not a per-`describe` helper) so every describe
 *  block below can reach the phone/sheet regime. */
function stubViewport(mode: "portrait" | "landscape") {
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches:
            mode === "portrait"
                ? query.includes("orientation: portrait")
                : query.includes("max-height: 500px"),
        addEventListener() {},
        removeEventListener() {},
    }));
}

const submitPickMock = vi.fn().mockResolvedValue(null);
const setPoolArrangementEntryMock = vi.fn().mockResolvedValue(null);
const selectDraftPickMock = vi.fn().mockResolvedValue(null);
const useMutationMock = vi.fn();

vi.mock("convex/react", () => ({
    useMutation: (...args: unknown[]) => useMutationMock(...args),
}));

vi.mock("@convex/_generated/api", () => ({
    api: {
        limitedEvents: {
            createLimitedEvent: "createLimitedEvent",
            joinLimitedEvent: "joinLimitedEvent",
            startLimitedEvent: "startLimitedEvent",
            submitPick: "submitPick",
            setPoolArrangementEntry: "setPoolArrangementEntry",
            selectDraftPick: "selectDraftPick",
        },
    },
}));

beforeEach(() => {
    vi.clearAllMocks();
    submitPickMock.mockResolvedValue(null);
    setPoolArrangementEntryMock.mockResolvedValue(null);
    selectDraftPickMock.mockResolvedValue(null);
    useMutationMock.mockImplementation((ref: string) => {
        switch (ref) {
            case "submitPick":
                return submitPickMock;
            case "setPoolArrangementEntry":
                return setPoolArrangementEntryMock;
            case "selectDraftPick":
                return selectDraftPickMock;
            default:
                return vi.fn().mockResolvedValue(null);
        }
    });
});

afterEach(() => {
    cleanup();
    // `stubViewport` (module-scoped, used by several describe blocks below)
    // stubs `matchMedia` globally — a no-op here when nothing was stubbed,
    // and otherwise what stops one test's viewport regime leaking into the
    // next.
    vi.unstubAllGlobals();
    // A couple of describe blocks use fake timers for the Pool/Sideboard
    // menu's own open delay (issue #2861) — always restore real ones so a
    // forgotten `vi.useRealTimers()` in one test can never leak into the next.
    vi.useRealTimers();
});

type EventRowOverrides = {
    selectedPickId?: string;
    defaultPickId?: string;
    poolLength?: number;
    pickDeadline?: number;
    /** Explicit Pool, overriding the auto-generated all-Bolt one — the
     *  Pool/Sideboard tests need a SECOND distinct card (a land) so Grouping
     *  `mv`'s default view produces more than one Column to "Move to…"
     *  between. */
    pool?: { scryfallId: string; cardId: string; cardName: string }[];
    poolArrangement?: LimitedEventRow["seats"][number]["poolArrangement"];
};

function eventRow(overrides: EventRowOverrides): LimitedEventRow {
    const poolLength = overrides.poolLength ?? 0;
    const pool =
        overrides.pool ??
        Array.from({ length: poolLength }, (_, i) => ({
            scryfallId: `s-existing-${i}`,
            cardId: BOLT_ID,
            cardName: "Lightning Bolt",
        }));
    return {
        _id: "event-1",
        createdBy: "admin1",
        type: "draft",
        status: "started",
        seatCount: 2,
        packSlots: ["lea", "lea", "lea"],
        seats: [
            {
                seatIndex: 0,
                userId: "user1",
                nickname: "Alice",
                pool,
                currentPack: [
                    {
                        scryfallId: "s1",
                        cardId: BOLT_ID,
                        cardName: "Lightning Bolt",
                        pickId: "r0-p0-c0",
                    },
                    {
                        scryfallId: "s2",
                        cardId: BOLT_ID,
                        cardName: "Lightning Bolt",
                        pickId: "r0-p0-c1",
                    },
                ],
                selectedPickId: overrides.selectedPickId,
                defaultPickId: overrides.defaultPickId,
                pickDeadline: overrides.pickDeadline,
                poolArrangement: overrides.poolArrangement,
            },
            { seatIndex: 1, isBot: true },
        ],
        createdAt: 0,
        updatedAt: 0,
    };
}

function renderTable(
    overrides: EventRowOverrides,
    manager?: DragDropManager,
    layout?: "stacked" | "phone-portrait" | "phone-landscape"
) {
    const view = projectLimitedEvent(eventRow(overrides), "user1");
    const seat = view.seats.find((s) => s.seatIndex === 0)!;
    // `projectLimitedEvent`'s pure return type has no `autoBuiltDeck` — that
    // field is zipped in separately by `projectEventForViewer`
    // (`convex/limitedEvents.ts`) and only exists on the real wire type
    // (`LimitedEventSeatView`, from the generated query). Stub it so the
    // fixture satisfies `LimitedDraftTable`'s prop type without pulling in
    // the whole Convex query machinery just for this seam-3 test.
    const seatView = { ...seat, autoBuiltDeck: null };
    return render(
        <LimitedDraftTable
            eventId={"event-1" as never}
            seat={seatView}
            round={0}
            // `manager` is only ever supplied by a test that needs to drive a
            // REAL drag (`dragOnto`) — omitted, `LimitedDraftTable` mints its
            // own private one, exactly as the app does.
            manager={manager}
            layout={layout}
        />
    );
}

const menu = () => document.querySelector('[role="menu"]');
const menuItems = () =>
    [...document.querySelectorAll('[role="menuitem"]')] as HTMLElement[];

describe("LimitedDraftTable Booster gestures — desktop regime (default, issue #2861)", () => {
    it("a single click SELECTS the card and opens no menu (issue #11658)", () => {
        vi.useFakeTimers();
        const { getAllByRole } = renderTable({});
        const cards = getAllByRole("button", { name: /Draft pick/ });
        fireEvent.pointerDown(cards[0], { pointerType: "mouse" });
        fireEvent.click(cards[0], { detail: 1 });
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        vi.useRealTimers();
        expect(selectDraftPickMock).toHaveBeenCalledWith({
            eventId: "event-1",
            pickId: "r0-p0-c0",
        });
        expect(submitPickMock).not.toHaveBeenCalled();
        expect(menu()).toBeNull();
    });

    it("the pool header's confirm slot is quiet with nothing selected", () => {
        renderTable({});
        const slot = document.querySelector("[data-slot=draft-pick-confirm]")!;
        expect(slot).toBeTruthy();
        expect(
            [...slot.querySelectorAll("button")].every((b) => b.disabled)
        ).toBe(true);
    });

    it("a double click on a Booster card commits the Pick (issue #2894, restoring it on desktop)", async () => {
        const { getAllByRole } = renderTable({});
        const cards = getAllByRole("button", { name: /Draft pick/ });
        fireEvent.doubleClick(cards[0]);
        await waitFor(() =>
            expect(submitPickMock).toHaveBeenCalledWith({
                eventId: "event-1",
                pickId: "r0-p0-c0",
            })
        );
    });

    it.each([
        ["a Pick", /^Pick .+/],
        ["a Pick to Sideboard", "To sideboard"],
    ])(
        "%s the server fails shows a readable message, not Convex's envelope (issue #15050)",
        async (_label, name) => {
            const raw =
                "[CONVEX M(limitedEvents:submitPick)] [Request ID: 992101d326ef259f] Server Error Called by client";
            submitPickMock.mockRejectedValueOnce(new Error(raw));
            const consoleError = vi
                .spyOn(console, "error")
                .mockImplementation(() => {});
            const { getByRole, findByText, queryByText } = renderTable({
                selectedPickId: "r0-p0-c0",
            });
            fireEvent.click(getByRole("button", { name }));
            expect(
                await findByText(/Your action was not applied — try again/)
            ).toBeTruthy();
            expect(queryByText(/CONVEX/)).toBeNull();
            consoleError.mockRestore();
        }
    );

    it('with a selection, the header button reads "Pick <card>" and commits it', async () => {
        const { getByRole } = renderTable({ selectedPickId: "r0-p0-c0" });
        const btn = getByRole("button", { name: /^Pick .+/ });
        expect(btn.closest("[data-slot=draft-pick-confirm]")).toBeTruthy();
        fireEvent.click(btn);
        await waitFor(() =>
            expect(submitPickMock).toHaveBeenCalledWith({
                eventId: "event-1",
                pickId: "r0-p0-c0",
            })
        );
    });

    it('the header\'s "To sideboard" commits the Pick AND sideboards the new Pool card at the resolved poolIndex', async () => {
        // The seat already has 3 Pool cards — the new pick lands at index 3.
        const { getByRole } = renderTable({
            poolLength: 3,
            selectedPickId: "r0-p0-c0",
        });
        fireEvent.click(getByRole("button", { name: "To sideboard" }));
        await waitFor(() =>
            expect(submitPickMock).toHaveBeenCalledWith({
                eventId: "event-1",
                pickId: "r0-p0-c0",
            })
        );
        await waitFor(() =>
            expect(setPoolArrangementEntryMock).toHaveBeenCalledWith({
                eventId: "event-1",
                poolIndex: 3,
                sideboard: true,
            })
        );
    });

    // Issue #2889 reverts the desktop right-click-opens-Inspect-Overlay
    // behavior issue #2861 added: a real right-click means the app's
    // ordinary anchored card preview everywhere else, and the Draft Room
    // does not get to be a special case.
    it("a right click opens neither the menu nor the Inspect Overlay", () => {
        const { getAllByRole } = renderTable({});
        const cards = getAllByRole("button", { name: /Draft pick/ });
        fireEvent.contextMenu(cards[0]);
        expect(menu()).toBeNull();
        expect(document.querySelector("[data-inspect-panel]")).toBeNull();
    });

    it("the seat's selectedPickId (through the real projection) renders that exact card highlighted", () => {
        const { getAllByRole } = renderTable({ selectedPickId: "r0-p0-c1" });
        const cards = getAllByRole("button", { name: /Draft pick/ });
        const pressedStates = cards.map((c) => c.getAttribute("aria-pressed"));
        expect(pressedStates.filter((p) => p === "true")).toHaveLength(1);
    });

    // Issue #2238: the Pick Timer used to render inline in the meta row and
    // this suite never exercised a non-null `pickDeadline` at all. Assert it
    // mounts (through the real projection, seam 3) once the seat carries one.
    it("mounts the Pick Timer above the Booster when the seat has a pickDeadline", () => {
        const { getByRole } = renderTable({ pickDeadline: Date.now() + 5000 });
        expect(getByRole("timer").textContent).toMatch(/left|Auto-picking/);
    });

    // Issue #2861's whole point: no reserved-space toggle, ever, on this
    // regime — no `[data-peek-panel]` and no padding change on select.
    it("reserves nothing for a selection — no Peek rail mounts in the desktop regime", () => {
        const { container, getAllByRole } = renderTable({});
        const surface = () =>
            container.querySelector("[data-slot=draft-surface]") as HTMLElement;
        expect(surface().style.paddingRight).toBe("");
        expect(surface().style.paddingBottom).toBe("");

        const cards = getAllByRole("button", { name: /Draft pick/ });
        fireEvent.click(cards[0]);
        expect(surface().style.paddingRight).toBe("");
        expect(surface().style.paddingBottom).toBe("");
        expect(document.querySelector("[data-peek-panel]")).toBeNull();
    });
});

describe("LimitedDraftTable — 'Show autopick' toggle (ADR 0095, issue #2271)", () => {
    beforeEach(() => window.localStorage.clear());
    afterEach(() => window.localStorage.clear());

    it("shows no Default Pick ring by default (toggle off) even though a Default Pick is stamped", () => {
        const { getByRole, queryAllByTestId } = renderTable({
            defaultPickId: "r0-p0-c0",
        });
        expect(
            getByRole("button", { name: "Show autopick" }).getAttribute(
                "aria-pressed"
            )
        ).toBe("false");
        expect(queryAllByTestId("default-pick-ring")).toHaveLength(0);
    });

    it("reveals exactly one Default Pick ring, on a real Booster tile, once toggled on", () => {
        const { getByRole, getByTestId } = renderTable({
            defaultPickId: "r0-p0-c0",
        });
        fireEvent.click(getByRole("button", { name: "Show autopick" }));

        const ring = getByTestId("default-pick-ring"); // throws if 0 or >1
        const ringedCard = ring.closest('[role="button"]');
        expect(ringedCard?.getAttribute("aria-label")).toBe(
            "Draft pick: Lightning Bolt"
        );
    });

    it("toggling back off hides the ring again — no stale state left behind", () => {
        const { getByRole, queryAllByTestId } = renderTable({
            defaultPickId: "r0-p0-c0",
        });
        const toggle = getByRole("button", { name: "Show autopick" });
        fireEvent.click(toggle); // on
        expect(queryAllByTestId("default-pick-ring")).toHaveLength(1);
        fireEvent.click(toggle); // off
        expect(queryAllByTestId("default-pick-ring")).toHaveLength(0);
    });

    it("renders BOTH rings at once, on their own distinct cards, when a Selected Card and a Default Pick differ", () => {
        const { getByRole, getByTestId } = renderTable({
            selectedPickId: "r0-p0-c1",
            defaultPickId: "r0-p0-c0",
        });
        fireEvent.click(getByRole("button", { name: "Show autopick" }));

        const defaultRing = getByTestId("default-pick-ring");
        const selectionRing = getByTestId("selection-ring");
        // Two separate overlay elements, on two separate tiles.
        expect(defaultRing.closest('[role="button"]')).not.toBe(
            selectionRing.closest('[role="button"]')
        );
    });
});

describe("LimitedDraftTable — last-5-seconds Auto-Pick cue (issue #9165)", () => {
    beforeEach(() => window.localStorage.clear());
    afterEach(() => window.localStorage.clear());

    const badgeHost = (el: HTMLElement) => el.closest('[role="button"]');

    it("badges the Selected Card at 5 s, toggle off", () => {
        const { getByTestId } = renderTable({
            selectedPickId: "r0-p0-c1",
            defaultPickId: "r0-p0-c0",
            pickDeadline: Date.now() + 5000,
        });
        const badge = getByTestId("autopick-badge");
        expect(badge.textContent).toBe("AUTO-PICK IN 5s");
        expect(badgeHost(badge)?.getAttribute("data-pick-id")).toBe("r0-p0-c1");
        expect(getByTestId("autopick-ring")).toBeTruthy();
    });

    it("falls back to the Default Pick when nothing is selected", () => {
        const { getByTestId } = renderTable({
            defaultPickId: "r0-p0-c0",
            pickDeadline: Date.now() + 5000,
        });
        expect(
            badgeHost(getByTestId("autopick-badge"))?.getAttribute(
                "data-pick-id"
            )
        ).toBe("r0-p0-c0");
    });

    it("renders nothing at 6 s", () => {
        const { queryByTestId } = renderTable({
            selectedPickId: "r0-p0-c1",
            pickDeadline: Date.now() + 6000,
        });
        expect(queryByTestId("autopick-badge")).toBeNull();
        expect(queryByTestId("autopick-ring")).toBeNull();
    });

    it("appears when the clock crosses into the last 5 s", () => {
        vi.useFakeTimers();
        const { queryByTestId } = renderTable({
            selectedPickId: "r0-p0-c1",
            pickDeadline: Date.now() + 6000,
        });
        expect(queryByTestId("autopick-badge")).toBeNull();
        act(() => {
            vi.advanceTimersByTime(1500);
        });
        expect(queryByTestId("autopick-badge")?.textContent).toBe(
            "AUTO-PICK IN 5s"
        );
    });

    it("marks nothing when there is no Selected Card and no Default Pick", () => {
        const { queryByTestId } = renderTable({
            pickDeadline: Date.now() + 3000,
        });
        expect(queryByTestId("autopick-badge")).toBeNull();
    });

    it("also paints on the phone regime", () => {
        const { getByTestId } = renderTable(
            { selectedPickId: "r0-p0-c0", pickDeadline: Date.now() + 2000 },
            undefined,
            "phone-portrait"
        );
        expect(getByTestId("autopick-badge").textContent).toBe(
            "AUTO-PICK IN 2s"
        );
    });
});

describe("LimitedDraftTable Booster gestures — phone regime (unchanged, ADR 0060/#2588)", () => {
    it("a single click on a Booster card SELECTS it and never commits", () => {
        const { getAllByRole } = renderTable({}, undefined, "phone-portrait");
        const cards = getAllByRole("button", { name: /Draft pick/ });
        fireEvent.click(cards[0]);
        expect(selectDraftPickMock).toHaveBeenCalledWith({
            eventId: "event-1",
            pickId: "r0-p0-c0",
        });
        expect(submitPickMock).not.toHaveBeenCalled();
        expect(menu()).toBeNull();
    });

    it("a double click on a Booster card commits the Pick", async () => {
        const { getAllByRole } = renderTable({}, undefined, "phone-portrait");
        const cards = getAllByRole("button", { name: /Draft pick/ });
        fireEvent.doubleClick(cards[0]);
        await waitFor(() =>
            expect(submitPickMock).toHaveBeenCalledWith({
                eventId: "event-1",
                pickId: "r0-p0-c0",
            })
        );
    });

    it('the context menu\'s "Pick" commits the Pick', async () => {
        const { getAllByRole, getByRole } = renderTable(
            {},
            undefined,
            "phone-portrait"
        );
        const cards = getAllByRole("button", { name: /Draft pick/ });
        fireEvent.contextMenu(cards[0]);
        fireEvent.click(getByRole("menuitem", { name: "Pick" }));
        await waitFor(() =>
            expect(submitPickMock).toHaveBeenCalledWith({
                eventId: "event-1",
                pickId: "r0-p0-c0",
            })
        );
    });

    it('the context menu\'s "Pick to sideboard" commits the Pick AND sideboards the new Pool card at the resolved poolIndex', async () => {
        const { getAllByRole, getByRole } = renderTable(
            { poolLength: 3 },
            undefined,
            "phone-portrait"
        );
        const cards = getAllByRole("button", { name: /Draft pick/ });
        fireEvent.contextMenu(cards[0]);
        fireEvent.click(getByRole("menuitem", { name: "Pick to sideboard" }));

        await waitFor(() =>
            expect(submitPickMock).toHaveBeenCalledWith({
                eventId: "event-1",
                pickId: "r0-p0-c0",
            })
        );
        await waitFor(() =>
            expect(setPoolArrangementEntryMock).toHaveBeenCalledWith({
                eventId: "event-1",
                poolIndex: 3,
                sideboard: true,
            })
        );
    });

    it("a right click never selects or commits by itself — only opens the menu", () => {
        const { getAllByRole } = renderTable({}, undefined, "phone-portrait");
        const cards = getAllByRole("button", { name: /Draft pick/ });
        fireEvent.contextMenu(cards[0]);
        expect(selectDraftPickMock).not.toHaveBeenCalled();
        expect(submitPickMock).not.toHaveBeenCalled();
    });
});

// The phone strip's CTA row (PRD #2405 D16, issue #2583/#2588) — unchanged by
// issue #2861, which only retires the DESKTOP arm of this same selection.
describe("LimitedDraftTable phone strip CTA row (PRD #2405 D16, issue #2583/#2588)", () => {
    const actionEls = () =>
        [
            ...document.querySelectorAll("[data-editing-action]"),
        ] as HTMLElement[];
    const overlayActionEls = () =>
        [
            ...document.querySelectorAll(
                "[data-inspect-panel] [data-editing-action]"
            ),
        ] as HTMLElement[];

    it("a selected card's CTA row carries Pick / → Side / Inspect", () => {
        renderTable(
            { selectedPickId: "r0-p0-c1" },
            undefined,
            "phone-portrait"
        );
        expect(actionEls().map((el) => el.dataset.editingAction)).toEqual([
            "Pick",
            "→ Side",
            "Inspect",
        ]);
    });

    it("the row's primary CTA commits the SELECTED pick", async () => {
        renderTable(
            { selectedPickId: "r0-p0-c1" },
            undefined,
            "phone-portrait"
        );
        fireEvent.click(actionEls()[0]);
        await waitFor(() =>
            expect(submitPickMock).toHaveBeenCalledWith({
                eventId: "event-1",
                pickId: "r0-p0-c1",
            })
        );
    });

    it('the row\'s "Inspect" CTA opens the Inspect Overlay', () => {
        renderTable(
            { selectedPickId: "r0-p0-c0" },
            undefined,
            "phone-portrait"
        );
        expect(document.querySelector("[data-inspect-overlay]")).toBeNull();
        fireEvent.click(actionEls()[2]);
        const overlay = document.querySelector("[data-inspect-panel]");
        expect(overlay).toBeTruthy();
        expect((overlay as HTMLElement).style.maxHeight).toBe(
            "calc(100dvh - 1.5rem)"
        );
    });

    it("the Inspect Overlay drops the Inspect CTA and closes after the primary fires", async () => {
        renderTable(
            { selectedPickId: "r0-p0-c0" },
            undefined,
            "phone-portrait"
        );
        fireEvent.click(actionEls()[2]); // "Inspect"
        expect(document.querySelector("[data-inspect-panel]")).toBeTruthy();
        expect(
            overlayActionEls().map((el) => el.dataset.editingAction)
        ).toEqual(["Pick", "→ Side"]);

        fireEvent.click(overlayActionEls()[0]);
        await waitFor(() =>
            expect(submitPickMock).toHaveBeenCalledWith({
                eventId: "event-1",
                pickId: "r0-p0-c0",
            })
        );
        expect(document.querySelector("[data-inspect-panel]")).toBeNull();
    });
});

// Issue #2861: the desktop Pool/Sideboard menu — a click opens it on a short
// delay (the double-click window), a double click cancels that and moves the
// card instead. Issue #2889 reverts the "a real right-click opens the
// Inspect Overlay directly" part — right-click is untouched on this regime.
describe("LimitedDraftTable Pool/Sideboard desktop menu (issue #2861)", () => {
    const boltInPool = [
        { scryfallId: "s1", cardId: BOLT_ID, cardName: "Lightning Bolt" },
    ];

    beforeEach(() => vi.useFakeTimers());

    it("a click opens the menu after the double-click window, with → Side / Move to… / Inspect for a Pool card", () => {
        renderTable({ pool: boltInPool });
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        expect(menu()).toBeNull(); // not yet — still inside the delay window
        act(() => {
            vi.advanceTimersByTime(200);
        });
        expect(menu()).toBeTruthy();
        expect(menu()!.getAttribute("aria-label")).toBe("Pool card actions");
        expect(menuItems().map((el) => el.textContent)).toEqual([
            "→ Side",
            "Move to…",
            "Inspect",
        ]);
    });

    it('the same holds for a Sideboard card, minus "Move to…" (the Sideboard has no Columns to pin into)', () => {
        renderTable({
            pool: boltInPool,
            poolArrangement: [{ poolIndex: 0, sideboard: true }],
        });
        fireEvent.click(getByHint(document.body, /to Maindeck/));
        act(() => {
            vi.advanceTimersByTime(200);
        });
        expect(menu()!.getAttribute("aria-label")).toBe(
            "Sideboard card actions"
        );
        expect(menuItems().map((el) => el.textContent)).toEqual([
            "→ Pool",
            "Inspect",
        ]);
    });

    it('the menu\'s "→ Side" moves the card to the Sideboard', () => {
        renderTable({ pool: boltInPool });
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        act(() => {
            vi.advanceTimersByTime(200);
        });
        fireEvent.click(menuItems().find((el) => el.textContent === "→ Side")!);
        expect(setPoolArrangementEntryMock).toHaveBeenCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            sideboard: true,
        });
        expect(menu()).toBeNull();
    });

    it('the menu\'s "Move to…" opens an ActionSheet of Column destinations, and choosing one pins the card', () => {
        const { getByRole } = renderTable({
            pool: [
                ...boltInPool,
                { scryfallId: "s2", cardId: PLAINS_ID, cardName: "Plains" },
            ],
        });
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        act(() => {
            vi.advanceTimersByTime(200);
        });
        fireEvent.click(
            menuItems().find((el) => el.textContent === "Move to…")!
        );
        expect(menu()).toBeNull();
        // The Bolt defaults into "MV 1" (`mv:1`); moving it into the OTHER
        // generated Column this pool has (`mv:lands`, the Plains' own) is
        // what proves the Pin actually names a DIFFERENT Column.
        fireEvent.click(getByRole("button", { name: "Lands" }));
        expect(setPoolArrangementEntryMock).toHaveBeenCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            column: "mv:lands",
        });
    });

    it('the menu\'s "Inspect" opens the Inspect Overlay with the zone-move CTA', () => {
        renderTable({ pool: boltInPool });
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        act(() => {
            vi.advanceTimersByTime(200);
        });
        fireEvent.click(
            menuItems().find((el) => el.textContent === "Inspect")!
        );
        expect(menu()).toBeNull();
        const overlayActionEls = () =>
            [
                ...document.querySelectorAll(
                    "[data-inspect-panel] [data-editing-action]"
                ),
            ] as HTMLElement[];
        expect(document.querySelector("[data-inspect-panel]")).toBeTruthy();
        expect(
            overlayActionEls().map((el) => el.dataset.editingAction)
        ).toEqual(["→ Side"]);
    });

    // Issue #2889: a real right-click on a Pool/Sideboard tile is untouched
    // by this surface — it falls through to the ordinary `CardPreview` pin,
    // same as everywhere else in the app.
    it("a real right click opens neither the menu nor the Inspect Overlay", () => {
        renderTable({ pool: boltInPool });
        fireEvent.contextMenu(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        expect(menu()).toBeNull();
        expect(document.querySelector("[data-inspect-panel]")).toBeNull();
    });

    // The load-bearing regression this AC calls out by name: a browser fires
    // click, click, dblclick — so a naive "open on click" would flash the
    // menu open before the move ever lands. A double click must cancel the
    // pending open outright.
    it("a double click moves the card immediately and never leaves the menu open", () => {
        renderTable({ pool: boltInPool });
        const tile = getByHint(
            document.body,
            /^Move Lightning Bolt to Sideboard/
        );
        fireEvent.click(tile);
        fireEvent.doubleClick(tile);
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(menu()).toBeNull();
        expect(setPoolArrangementEntryMock).toHaveBeenCalledTimes(1);
        expect(setPoolArrangementEntryMock).toHaveBeenCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            sideboard: true,
        });
    });

    it("a double click on a Sideboard card moves it back to the Pool with no Card Pin", () => {
        renderTable({
            pool: boltInPool,
            poolArrangement: [{ poolIndex: 0, sideboard: true }],
        });
        const tile = getByHint(document.body, /to Maindeck/);
        fireEvent.click(tile);
        fireEvent.doubleClick(tile);
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(menu()).toBeNull();
        expect(setPoolArrangementEntryMock).toHaveBeenCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            sideboard: false,
        });
        // No `column` field at all — the move must never assert a Pin.
        const [args] = setPoolArrangementEntryMock.mock.calls.at(-1)!;
        expect(args).not.toHaveProperty("column");
    });

    // The unmount-mid-timer hazard `deck-card-tile.tsx`'s own doc comment
    // warns about (PR #2641): a pending action owned by a component that
    // unmounts must not throw or leak a `setState` after unmount.
    it("unmounting with a pending menu-open timer does not throw", () => {
        const { unmount } = renderTable({ pool: boltInPool });
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        expect(() => unmount()).not.toThrow();
        expect(() => act(() => vi.advanceTimersByTime(1000))).not.toThrow();
    });

    // Review finding (PR #2881): a click on a Pool tile starts the delayed
    // open; without cancelling it, clicking a DIFFERENT surface's menu open
    // inside that same 200ms window left the Pool's timer running, and it
    // fired afterwards and silently replaced whatever the player had already
    // moved on to.
    it("clicking a Booster card while a Pool menu-open is still pending cancels the stale Pool timer — the Pool menu does not open over the selection", () => {
        const { getAllByRole } = renderTable({
            pool: boltInPool,
        });
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );

        const boosterCards = getAllByRole("button", { name: /Draft pick/ });
        fireEvent.click(boosterCards[0]);
        act(() => {
            vi.advanceTimersByTime(1000);
        });
        expect(menu()).toBeNull();
    });
});

// Issue #2667 (unchanged by issue #2861, which only retires the DESKTOP arm
// of this selection): the Pool/Sideboard half of the PHONE selection model,
// reusing `DeckZonePeek` byte-for-byte from the deckbuilder.
describe("LimitedDraftTable Pool/Sideboard phone Peek Panel (issue #2667)", () => {
    const panels = () =>
        [...document.querySelectorAll("[data-peek-panel]")] as HTMLElement[];
    const actionEls = () =>
        [
            ...document.querySelectorAll("[data-editing-action]"),
        ] as HTMLElement[];
    const boltInPool = [
        { scryfallId: "s1", cardId: BOLT_ID, cardName: "Lightning Bolt" },
    ];

    it("tapping a Pool card opens the Peek Panel targeted at that card, with Inspect in its CTA row", () => {
        renderTable({ pool: boltInPool }, undefined, "phone-portrait");
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        expect(panels()).toHaveLength(1);
        expect(panels()[0].getAttribute("aria-label")).toBe(
            "Selected card: Lightning Bolt"
        );
        expect(actionEls().map((el) => el.dataset.editingAction)).toContain(
            "Inspect"
        );
    });

    it("the same holds for a card in the Sideboard", () => {
        renderTable(
            {
                pool: boltInPool,
                poolArrangement: [{ poolIndex: 0, sideboard: true }],
            },
            undefined,
            "phone-portrait"
        );
        fireEvent.click(getByHint(document.body, /to Maindeck/));
        expect(panels()).toHaveLength(1);
        expect(panels()[0].getAttribute("aria-label")).toBe(
            "Selected card: Lightning Bolt"
        );
        expect(actionEls().map((el) => el.dataset.editingAction)).toEqual([
            "→ Pool",
            "Inspect",
        ]);
    });

    it("Inspect from a Pool selection opens the full card read; closing it returns to the Draft Room with the selection intact", () => {
        renderTable({ pool: boltInPool }, undefined, "phone-portrait");
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        fireEvent.click(
            actionEls().find((el) => el.dataset.editingAction === "Inspect")!
        );
        expect(document.querySelector("[data-inspect-panel]")).toBeTruthy();

        fireEvent.click(
            document.querySelector('[aria-label="Close inspect overlay"]')!
        );
        expect(document.querySelector("[data-inspect-panel]")).toBeNull();
        // The selection survives closing the OVERLAY — the panel underneath
        // is still showing the same card.
        expect(panels()).toHaveLength(1);
        expect(panels()[0].getAttribute("aria-label")).toBe(
            "Selected card: Lightning Bolt"
        );
    });

    // On PHONE the Booster's own selection never gets a fixed panel at all
    // (it inlines into the strip, unchanged) — so the only panel that can
    // ever mount here is the Pool's. This still proves the cross-clearing
    // this describe block is named for: a Pool selection clears the
    // Booster's SERVER-side selection, and picking a Booster card clears the
    // Pool's own local one.
    it("selecting a Pool card while a pack card is selected clears the pack's server-side selection, and picking a Booster card closes the Pool panel", () => {
        const { getAllByRole } = renderTable(
            {
                selectedPickId: "r0-p0-c0", // pack: "Lightning Bolt"
                pool: [
                    { scryfallId: "s1", cardId: PLAINS_ID, cardName: "Plains" },
                ],
            },
            undefined,
            "phone-portrait"
        );
        expect(panels()).toHaveLength(0);

        fireEvent.click(getByHint(document.body, /^Move Plains to Sideboard/));
        expect(panels()).toHaveLength(1);
        expect(panels()[0].getAttribute("aria-label")).toBe(
            "Selected card: Plains"
        );
        // The pack's own server-side selection is cleared, not merely hidden.
        expect(selectDraftPickMock).toHaveBeenCalledWith({
            eventId: "event-1",
            pickId: null,
        });

        // …and back the other way: picking a Booster card closes the Pool
        // panel — the Pool's own local selection is cleared.
        const boosterCards = getAllByRole("button", { name: /Draft pick/ });
        fireEvent.click(boosterCards[0]);
        expect(panels()).toHaveLength(0);
    });

    it("moving a Pool card to a specific Column from the panel persists the same Pool Arrangement entry a long-press drag onto that Column persists, without asserting the Zone", () => {
        const { getByRole } = renderTable(
            {
                pool: [
                    ...boltInPool,
                    { scryfallId: "s2", cardId: PLAINS_ID, cardName: "Plains" },
                ],
            },
            undefined,
            "phone-portrait"
        );
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        fireEvent.click(
            actionEls().find((el) => el.dataset.editingAction === "Move to…")!
        );
        fireEvent.click(getByRole("button", { name: "Lands" }));
        expect(setPoolArrangementEntryMock).toHaveBeenCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            column: "mv:lands",
        });
    });

    it("zone moves (Pool <-> Sideboard) from the panel persist and are reflected in the Main / Sideboard counts", () => {
        renderTable({ pool: boltInPool }, undefined, "phone-portrait");
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        fireEvent.click(
            actionEls().find((el) => el.dataset.editingAction === "→ Side")!
        );
        expect(setPoolArrangementEntryMock).toHaveBeenCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            sideboard: true,
        });
    });

    it("→ Side clears the Pool selection so the panel cannot be walked into the stale-selection trap", () => {
        renderTable(
            {
                pool: [
                    ...boltInPool,
                    { scryfallId: "s2", cardId: PLAINS_ID, cardName: "Plains" },
                ],
            },
            undefined,
            "phone-portrait"
        );
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        expect(panels()).toHaveLength(1);

        fireEvent.click(
            actionEls().find((el) => el.dataset.editingAction === "→ Side")!
        );
        expect(setPoolArrangementEntryMock).toHaveBeenLastCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            sideboard: true,
        });

        expect(panels()).toHaveLength(0);
        expect(
            actionEls().find((el) => el.dataset.editingAction === "Move to…")
        ).toBeUndefined();
        expect(setPoolArrangementEntryMock).toHaveBeenCalledTimes(1);
    });

    it("a DRAG to the Sideboard, with the panel still open, does not let a follow-up 'Move to…' pin pull the card back out of the Sideboard", async () => {
        const manager = new DragDropManager();
        const { container, getByRole } = renderTable(
            {
                pool: [
                    ...boltInPool,
                    { scryfallId: "s2", cardId: PLAINS_ID, cardName: "Plains" },
                ],
            },
            manager,
            "phone-portrait"
        );

        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        expect(panels()).toHaveLength(1);

        const pool = paneOf(container, /^Pool 2/);
        const sideboardPane = paneOf(container, /^Sideboard 0/);
        await dragOnto(
            manager,
            getByHint(pool, /^Move Lightning Bolt to Sideboard/),
            sideboardPane
        );
        expect(setPoolArrangementEntryMock).toHaveBeenLastCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            sideboard: true,
        });

        expect(panels()).toHaveLength(1);
        const moveTo = actionEls().find(
            (el) => el.dataset.editingAction === "Move to…"
        );
        expect(moveTo).toBeTruthy();
        fireEvent.click(moveTo!);
        fireEvent.click(getByRole("button", { name: "Lands" }));

        for (const [args] of setPoolArrangementEntryMock.mock.calls) {
            expect((args as { sideboard?: boolean }).sideboard).not.toBe(false);
        }
        expect(setPoolArrangementEntryMock).toHaveBeenLastCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            column: "mv:lands",
        });
    });

    it("reserves the rail's WIDTH for the Pool's panel in landscape", () => {
        stubViewport("landscape");
        // `layout="phone-portrait"` (not `"phone-landscape"`) so the actual
        // `LimitedDraftPool` tiles are reachable at all — the landscape ARM
        // renders a compact sneak-peek strip instead of the full Pool grid.
        // `useViewportMode()` (which `stubViewport` controls, and which
        // decides the reserve AXIS below) is a media query wholly independent
        // of this `layout` prop, so this combination still exercises the
        // rail axis honestly.
        const { container } = renderTable(
            { pool: boltInPool },
            undefined,
            "phone-portrait"
        );
        const surface = () =>
            container.querySelector("[data-slot=draft-surface]") as HTMLElement;
        expect(surface().style.paddingRight).toBe("");
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        expect(surface().style.paddingRight).toBe(PEEK_PANEL_RAIL_WIDTH);
    });

    it("reserves the sheet's HEIGHT for the Pool's panel in portrait", () => {
        stubViewport("portrait");
        const { container } = renderTable(
            { pool: boltInPool },
            undefined,
            "phone-portrait"
        );
        const surface = () =>
            container.querySelector("[data-slot=draft-surface]") as HTMLElement;
        expect(surface().style.paddingBottom).toBe("");
        fireEvent.click(
            getByHint(document.body, /^Move Lightning Bolt to Sideboard/)
        );
        expect(surface().style.paddingBottom).toBe(PEEK_PANEL_SHEET_RESERVE);
        expect(surface().style.paddingRight).toBe("");
    });
});

// Keyboard picking (ADR 0101 §6, issue #2587). The point of these is not that
// a key does something — it is that the key goes through the SAME handlers
// the click, the context menu, the Peek Panel CTA row and the drag use, so
// there is exactly one definition of what a pick is. Asserting on the
// MUTATIONS (rather than on a local highlight) is what makes that structural.
describe("LimitedDraftTable keyboard picking (issue #2587)", () => {
    it("arrows move the SERVER-side selection, starting at the first card", () => {
        renderTable({});

        fireEvent.keyDown(window, { key: "ArrowRight" });

        expect(selectDraftPickMock).toHaveBeenCalledWith({
            eventId: "event-1",
            pickId: "r0-p0-c0",
        });
        expect(submitPickMock).not.toHaveBeenCalled();
    });

    it("arrows wrap around the pack rather than stopping at its ends", () => {
        renderTable({ selectedPickId: "r0-p0-c0" });

        fireEvent.keyDown(window, { key: "ArrowLeft" });

        expect(selectDraftPickMock).toHaveBeenCalledWith({
            eventId: "event-1",
            pickId: "r0-p0-c1",
        });
    });

    it("Enter commits the Selected Card through submitPick", async () => {
        renderTable({ selectedPickId: "r0-p0-c1" });

        fireEvent.keyDown(window, { key: "Enter" });

        await waitFor(() =>
            expect(submitPickMock).toHaveBeenCalledWith({
                eventId: "event-1",
                pickId: "r0-p0-c1",
            })
        );
    });

    it("S commits it to the sideboard — the same pick plus the arrangement write", async () => {
        renderTable({ selectedPickId: "r0-p0-c1", poolLength: 2 });

        fireEvent.keyDown(window, { key: "s" });

        await waitFor(() =>
            expect(submitPickMock).toHaveBeenCalledWith({
                eventId: "event-1",
                pickId: "r0-p0-c1",
            })
        );
        await waitFor(() =>
            expect(setPoolArrangementEntryMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    eventId: "event-1",
                    poolIndex: 2,
                    sideboard: true,
                })
            )
        );
    });

    it("ignores a keystroke typed into a field, and Enter with nothing selected", () => {
        const { container } = renderTable({});
        const input = document.createElement("input");
        container.appendChild(input);

        fireEvent.keyDown(input, { key: "ArrowRight" });
        fireEvent.keyDown(window, { key: "Enter" });

        expect(selectDraftPickMock).not.toHaveBeenCalled();
        expect(submitPickMock).not.toHaveBeenCalled();
    });
});

describe("LimitedDraftTable pick fly (issue #5397)", () => {
    it("the pick is submitted at once, with the flight started beforehand and never gating it", async () => {
        const { getAllByRole } = renderTable({ poolLength: 3 });
        const tile = getAllByRole("button", { name: /Draft pick/ })[0];
        expect(tile.getAttribute("data-pick-id")).toBe("r0-p0-c0");
        fireEvent.doubleClick(tile);
        expect(flyDraftPickMock).toHaveBeenCalledWith(
            "r0-p0-c0",
            "maindeck",
            3
        );
        await waitFor(() =>
            expect(submitPickMock).toHaveBeenCalledWith({
                eventId: "event-1",
                pickId: "r0-p0-c0",
            })
        );
    });

    it('"→ Side" flies to the Sideboard, a distinct destination from the Pool', async () => {
        const { getByRole } = renderTable({
            poolLength: 3,
            selectedPickId: "r0-p0-c0",
        });
        fireEvent.click(getByRole("button", { name: "To sideboard" }));
        expect(flyDraftPickMock).toHaveBeenCalledWith(
            "r0-p0-c0",
            "sideboard",
            3
        );
        await waitFor(() =>
            expect(setPoolArrangementEntryMock).toHaveBeenCalled()
        );
    });
});
