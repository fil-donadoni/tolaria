// The swap itself (PRD #2162, issue #2169): a Manual Game mounts the SHARED
// board skeleton.
//
// Two assertions, and the negative one is the load-bearing half. The four zone
// bands and both pile rails must render for BOTH seats — that is the inherited
// surface the whole ticket is about. And the priority indicator, the stack and
// the mana pool must NOT mount: each is a GRE concept, each reads the inert
// context this container synthesises, and each would render a confident,
// meaningless cue if it slipped through.
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    render,
    cleanup,
    fireEvent,
    screen,
    within,
} from "@testing-library/react";
import {
    manualCard,
    manualSeat,
    manualState,
} from "~/lib/__tests__/manual-test-fixtures";

// Named manual mutations (mirrors `manual-drag-lifecycle.test.tsx`), so a
// test can assert WHICH manual verb a click/drag dispatched — issue #2347's
// hand verb menu needs this to prove `Play to battlefield` et al. reach
// `manualMoveCard` and never a GRE mutation.
const MUTATIONS: Record<string, ReturnType<typeof vi.fn>> = {};
const MANUAL_MUTATION_NAMES = [
    "manualMoveCard",
    "manualSetTapped",
    "manualUntapAll",
    "manualAdjustLife",
    "manualAdjustCounter",
    "manualSetFaceDown",
    "manualSetLane",
    "manualAttach",
    "manualSetArrow",
    "manualClearArrow",
    "manualDraw",
    "manualMill",
    "manualExileTop",
    "manualPeek",
    "manualShuffle",
    "manualSetNote",
    "manualSetPhase",
    "manualReveal",
    "manualRevealHand",
    "manualEndTurn",
    "manualConcedeMatch",
];
for (const n of MANUAL_MUTATION_NAMES) MUTATIONS[n] = vi.fn();

// The offer sync talks to the server; a manual board has no shortcut.
vi.mock("~/components/board/shortcut-offer-sync", () => ({
    default: () => null,
}));
vi.mock("convex/react", () => ({
    useMutation: (ref?: { _name?: string }) =>
        (ref?._name ? MUTATIONS[ref._name] : undefined) ?? vi.fn(),
    useQuery: () => undefined,
    // `ManualLogSurface` mounts `ManualLog`'s `usePaginatedQuery` subscription
    // once opened (issue #2172) — a bare object with no `manualLog` methods
    // isn't a paginated query result, so this stands in for it.
    usePaginatedQuery: () => ({
        results: [],
        status: "Exhausted",
        loadMore: vi.fn(),
    }),
}));
vi.mock("@convex/_generated/api", () => {
    const game: Record<string, { _name: string }> = {};
    for (const n of MANUAL_MUTATION_NAMES) game[n] = { _name: n };
    return {
        api: {
            game: {},
            gameManual: game,
            gameReads: { getManualState: { _name: "getManualState" } },
            manualLog: {},
        },
    };
});
import {
    mockInstanceManaCost,
    type ManaCostSource,
} from "~/lib/testing/convex-cards-mock";
vi.mock("@convex/cards", () => ({
    getInstanceManaCost: (c: ManaCostSource) => mockInstanceManaCost(c),
    tryGetDefinition: () => undefined,
    // Issue #2347 / PR #2359 review: `handInteractive={true}` now mounts the
    // real `BoardHandCard` for the manual hand, but its manual branch
    // (`ManualHandCard`) calls no GRE hook and never resolves a
    // `CardDefinition` — so `getDefinition` is deliberately left UNSTUBBED
    // here, throwing the same "Card not found" a real Full Catalogue print id
    // would. If a future change reintroduces an unconditional
    // `getDefinition` read on the manual hand path, this whole suite goes
    // red instead of silently green (the bug PR #2359 fixed).
    getDefinition: (id: string) => {
        throw new Error(`Card not found: ${id}`);
    },
    FACE_DOWN_CARD_ID: "__faceDownDef",
    isFaceDownSentinelId: (id: string | undefined) => id === "__faceDownDef",
}));
// The Full Catalogue is a ~34k-row lazy asset; the row classifier's documented
// fail-safe is "unresolvable → back row", which is exactly this state.
// Mutable so a test can hand the catalogue over AFTER first paint (#2348).
const catalogue = vi.hoisted(() => ({
    rows: undefined as
        | import("~/lib/fullCatalogue").FullCatalogueRow[]
        | undefined,
}));
vi.mock("~/lib/fullCatalogue", () => ({
    useFullCatalogue: () => ({ rows: catalogue.rows, error: null }),
}));
// Spy on the back-row split the REAL battlefield hands its layout (#2348):
// happy-dom has no geometry, but the land / other counts are what the
// classifier decides.
const backSplits = vi.hoisted(() => [] as { left: number; right: number }[]);
vi.mock("~/lib/board-layout", async (importOriginal) => {
    const actual = await importOriginal<typeof import("~/lib/board-layout")>();
    return {
        ...actual,
        bandedRowsLayout: (
            opts: Parameters<typeof actual.bandedRowsLayout>[0]
        ) => {
            for (const b of opts.bands) {
                if ("split" in b && b.split) backSplits.push({ ...b.split });
            }
            return actual.bandedRowsLayout(opts);
        },
    };
});
vi.mock("~/hooks/useIsPortrait", () => ({ useIsPortrait: () => false }));
vi.mock("~/hooks/useViewportMode", () => ({
    useViewportMode: () => "desktop",
}));
vi.mock("~/hooks/useViewportHeight", () => ({
    useViewportHeight: () => 900,
}));
vi.mock("../hotkeys-legend", () => ({ default: () => <div /> }));
// Forwards `onOpen` so the pause-menu tests (issue #2353) exercise the board's
// real `onOpenMenu` wiring through the shared controller.
vi.mock("../pause-menu-button", () => ({
    default: ({ onOpen }: { onOpen: () => void }) => (
        <button aria-label="Open game menu" onClick={onOpen} />
    ),
}));
vi.mock("../controller-phase-panel", () => ({ default: () => <div /> }));

const { default: ManualBoardView } = await import("../manual-board-view");

function renderBoard() {
    const state = manualState([
        manualSeat("me", {
            battlefield: [manualCard("perm1")],
            hand: [manualCard("hand1", { zone: "hand" })],
            graveyard: [manualCard("gy1", { zone: "graveyard" })],
        }),
        manualSeat("opp", { hand: [null] }),
    ]);
    return render(
        <ManualBoardView
            gameId={"game-id" as never}
            viewerId="me"
            state={state}
        />
    );
}

beforeEach(cleanup);
beforeEach(() => {
    catalogue.rows = undefined;
    backSplits.length = 0;
});
beforeEach(() => {
    for (const m of Object.values(MUTATIONS)) m.mockClear();
});

describe("the Manual Board on the shared board shell (#2169)", () => {
    it("renders the four zone bands and both pile rails", () => {
        renderBoard();
        for (const zone of [
            "zone-opponent-hand",
            "zone-opponent-battlefield",
            "zone-player-battlefield",
            "zone-player-hand",
        ]) {
            expect(screen.getByTestId(zone)).toBeTruthy();
        }
        expect(screen.getByTestId("piles-player")).toBeTruthy();
        expect(screen.getByTestId("piles-opponent")).toBeTruthy();
    });

    // ONE of these three clauses guards something this PR introduced; the other
    // two are INHERITED guarantees, recorded here because the criterion is
    // "these do not mount", not "these were opted out of":
    //  - priority indicator: THE load-bearing clause. It is suppressed by the
    //    new `showPriorityIndicator={false}`, and it is the only one that goes
    //    red if that opt-out is dropped. Its positive counterpart — the GRE
    //    board DOES mount it by default — is in
    //    `board-surface-gre-defaults.test.tsx`, so the pair is falsifiable from
    //    both sides.
    //  - stack: suppressed by `BoardSurface`'s PRE-EXISTING
    //    `!isPortrait && stackItems.length > 0` gate, since a Manual Game has an
    //    empty stack. It would hold with no opt-out at all.
    //  - mana pool: suppressed by `player-mana-pool.tsx`'s own `return null` on
    //    an empty pool. Also pre-existing — though live, not vacuous: removing
    //    that early return turns this clause red.
    it("does NOT mount the priority indicator, the stack or the mana pool", () => {
        renderBoard();
        expect(screen.queryByTestId("priority-indicator")).toBeNull();
        expect(screen.queryByTestId("game-stack")).toBeNull();
        expect(screen.queryByTestId("mana-pool")).toBeNull();
    });

    it("offers the manual controller descriptors and no Pass / Attack all", () => {
        renderBoard();
        expect(screen.getByText("End Turn")).toBeTruthy();
        expect(screen.getByText("Untap all")).toBeTruthy();
        expect(screen.queryByText("Pass")).toBeNull();
        expect(screen.queryByText("Attack all")).toBeNull();
    });

    // Issue #2172 — the log used to be a `w-80` rail sibling of the board's
    // own flex row, subtracting its width permanently. It is now collapsed by
    // default (nothing rendered at all — see `manual-log-surface.test.tsx`
    // for that half) and opens as an overlay SIBLING of `<main>`, never a
    // descendant: `useManualDrag`'s `isOverBoard` check walks
    // `.closest("[data-manual-board]")`, so nesting the surface inside `main`
    // would make a drop released on the log itself misread as "over the
    // board". Proof-of-failure: nesting `<ManualLogSurface>` inside `<main>`
    // in `manual-board-view.tsx` turns this red (`board().contains(...)`
    // flips to `true`) — confirmed and reverted for the PR.
    it("opens the log as a sibling overlay, never nested inside the board, and never touches the board's own layout classes (#2172)", () => {
        renderBoard();
        const board = () =>
            document.querySelector<HTMLElement>("[data-manual-board]")!;
        const classNameBefore = board().className;
        expect(document.querySelector("[data-manual-log-surface]")).toBeNull();

        fireEvent.click(screen.getByText("Log"));

        const logSurface = document.querySelector("[data-manual-log-surface]");
        expect(logSurface).not.toBeNull();
        expect(board().contains(logSurface)).toBe(false);
        // Opening the log never mutates the board's own class list — the
        // board is full width whether the log is open or closed (AC2).
        expect(board().className).toBe(classNameBefore);
    });
});

// Issue #2353 — the controller's menu button used to be handed an inert
// callback and no pause-menu dialog was mounted, so a Manual Game could only be
// ended from the lobby banner. `Escape` was unwired too.
describe("pause menu on the Manual Board (issue #2353)", () => {
    const menuDialog = () =>
        document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
    const pressEscape = () => fireEvent.keyDown(window, { key: "Escape" });

    it("the menu button opens the menu, and a confirmed Concede dispatches manualConcedeMatch for the viewer's seat", () => {
        renderBoard();
        expect(screen.queryAllByText("Game Menu")).toHaveLength(0);

        fireEvent.click(screen.getByRole("button", { name: "Open game menu" }));
        expect(screen.getAllByText("Game Menu").length).toBeGreaterThan(0);

        // Scoped to the dialog: the controller carries its own "Concede".
        fireEvent.click(
            within(menuDialog()!).getByRole("button", { name: "Concede" })
        );
        fireEvent.click(
            within(menuDialog()!).getByRole("button", { name: "Yes" })
        );
        expect(MUTATIONS.manualConcedeMatch).toHaveBeenCalledWith({
            gameId: "game-id",
            playerId: "me",
        });
    });

    it("Escape opens the same menu", () => {
        renderBoard();
        pressEscape();
        expect(screen.getAllByText("Game Menu").length).toBeGreaterThan(0);
    });

    it("Space and Enter do not step the turn behind the open menu", () => {
        renderBoard();
        pressEscape();
        expect(screen.getAllByText("Game Menu").length).toBeGreaterThan(0);

        fireEvent.keyDown(window, { key: " " });
        fireEvent.keyDown(window, { key: "Enter" });

        expect(MUTATIONS.manualSetPhase).not.toHaveBeenCalled();
        expect(MUTATIONS.manualEndTurn).not.toHaveBeenCalled();
    });

    it("Escape closes the open log instead of opening the menu behind it", () => {
        renderBoard();
        fireEvent.click(screen.getByText("Log"));
        expect(
            document.querySelector("[data-manual-log-surface]")
        ).not.toBeNull();

        pressEscape();

        expect(document.querySelector("[data-manual-log-surface]")).toBeNull();
        expect(screen.queryAllByText("Game Menu")).toHaveLength(0);
    });

    it("Escape does not open the menu while a verb menu is open", () => {
        renderBoard();
        fireEvent.click(
            document.querySelector<HTMLElement>(
                '[data-board-hand-card="hand1"]'
            )!
        );
        expect(screen.getByText("Play to battlefield")).toBeTruthy();

        pressEscape();

        expect(screen.queryAllByText("Game Menu")).toHaveLength(0);
    });
});

// Issue #2347 — the hand card verb menu, end to end through the real board:
// GRE `handInteractive` used to be one flag for two opt-outs ("no cast
// dispatch" and "no ability menu"); the manual board now flips it to `true`
// but injects `ManualCardInteractionProvider` so `BoardHandCard` shows ONLY
// the manual verb menu, never the GRE cast pipeline that flag used to guard.
describe("hand card manual verb menu (issue #2347)", () => {
    function handCardEl() {
        return document.querySelector<HTMLElement>(
            '[data-board-hand-card="hand1"]'
        )!;
    }

    it("a left click on the viewer's own hand card opens the verb menu, Play to battlefield first", () => {
        renderBoard();
        fireEvent.click(handCardEl());
        expect(screen.getByText("Play to battlefield")).toBeTruthy();
        expect(screen.getByText("Move to graveyard")).toBeTruthy();
        expect(screen.getByText("Move to exile")).toBeTruthy();
        expect(screen.getByText("Move to library (top)")).toBeTruthy();
        expect(screen.getByText("Turn face down")).toBeTruthy();
        expect(screen.getByText("Set note…")).toBeTruthy();
    });

    it("Play to battlefield dispatches manualMoveCard to the battlefield zone — never a GRE cast/play mutation", () => {
        renderBoard();
        fireEvent.click(handCardEl());
        fireEvent.click(screen.getByText("Play to battlefield"));
        expect(MUTATIONS.manualMoveCard).toHaveBeenCalledWith({
            gameId: "game-id",
            instanceId: "hand1",
            toZone: "battlefield",
        });
    });

    it("Turn face down dispatches manualSetFaceDown — a second verb, proving the whole list is wired, not just the first", () => {
        renderBoard();
        fireEvent.click(handCardEl());
        fireEvent.click(screen.getByText("Turn face down"));
        expect(MUTATIONS.manualSetFaceDown).toHaveBeenCalledWith({
            gameId: "game-id",
            instanceId: "hand1",
            faceDown: true,
        });
    });

    it("the opponent's hidden hand slot exposes no menu (projects as null — no card object to open a menu on)", () => {
        renderBoard();
        const oppHand = screen.getByTestId("zone-opponent-hand");
        expect(oppHand.querySelector("[data-board-hand-card]")).toBeNull();
    });

    it("dragging the hand card still resolves the zone-move drop, unchanged — never BoardHandCard's own drag-to-cast", () => {
        renderBoard();
        const target = handCardEl();
        const battlefieldBand = () =>
            document.querySelector<HTMLElement>(
                '[data-zone-drop="battlefield"][data-zone-owner="me"]'
            );
        (
            document as unknown as {
                elementFromPoint: (x: number, y: number) => Element | null;
            }
        ).elementFromPoint = () => battlefieldBand();

        fireEvent.pointerDown(target, {
            button: 0,
            clientX: 100,
            clientY: 600,
        });
        fireEvent.pointerMove(window, { clientX: 100, clientY: 400 });
        fireEvent.pointerUp(window, { clientX: 100, clientY: 400 });

        expect(MUTATIONS.manualMoveCard).toHaveBeenCalledWith({
            gameId: "game-id",
            instanceId: "hand1",
            toZone: "battlefield",
        });
    });
});

// Manual-mode QA round 3 — five verbs that were unreachable, unwired or
// invisible on the real board. Every assertion here goes through the SHARED
// board surface (the reducers + the injected seams), never a hand-built view:
// each of these bugs was precisely a seam that existed server-side and had no
// surface.
describe("manual-mode QA round 3 — reveal, life steps, notes, hotkeys, peek", () => {
    function nameplate(playerId: string) {
        return document.querySelector<HTMLElement>(
            `[data-arrow-anchor-player="${playerId}"]`
        )!;
    }

    // Item 6 — `manualSetNote` and `ManualCardInstance.note` both shipped with
    // the mode; nothing rendered the note, so setting one changed nothing a
    // player could see.
    it("renders a card's note on the battlefield permanent that carries it", () => {
        render(
            <ManualBoardView
                gameId={"game-id" as never}
                viewerId="me"
                state={manualState([
                    manualSeat("me", {
                        battlefield: [
                            manualCard("perm1", { note: "Copied from GY" }),
                        ],
                    }),
                    manualSeat("opp"),
                ])}
            />
        );
        expect(screen.getByText("Copied from GY")).toBeTruthy();
    });

    it("renders no note chrome at all on a card without one", () => {
        renderBoard();
        expect(document.querySelector("[data-manual-note]")).toBeNull();
    });

    // Item 4 — the life total had a wheel gesture and a click-to-type editor.
    // Neither exists on touch, and neither advertises itself.
    it("the − / + buttons flanking a life total dispatch manualAdjustLife", () => {
        renderBoard();
        fireEvent.click(
            nameplate("me").querySelector<HTMLElement>(
                '[data-life-step="me:+"]'
            )!
        );
        expect(MUTATIONS.manualAdjustLife).toHaveBeenCalledWith({
            gameId: "game-id",
            playerId: "me",
            delta: 1,
        });

        fireEvent.click(
            nameplate("me").querySelector<HTMLElement>(
                '[data-life-step="me:-"]'
            )!
        );
        expect(MUTATIONS.manualAdjustLife).toHaveBeenCalledWith({
            gameId: "game-id",
            playerId: "me",
            delta: -1,
        });
    });

    it("clicking the life NUMBER still opens the inline editor rather than the nameplate menu", () => {
        renderBoard();
        fireEvent.click(
            nameplate("me").querySelector<HTMLElement>(
                '[data-life-editable="me"]'
            )!
        );
        expect(screen.getByLabelText("Life total")).toBeTruthy();
        expect(screen.queryByText("Reveal hand")).toBeNull();
    });

    // Item 3 — "show me your hand" had no surface anywhere.
    it("the nameplate menu reveals a whole hand to the other seat", () => {
        renderBoard();
        fireEvent.click(nameplate("me"));
        fireEvent.click(screen.getByText("Reveal hand"));
        expect(MUTATIONS.manualRevealHand).toHaveBeenCalledWith({
            gameId: "game-id",
            playerId: "me",
            toPlayerIds: ["opp"],
        });
    });

    it("a hand card's own Reveal verb opens just that card, to the other seat", () => {
        renderBoard();
        fireEvent.click(
            document.querySelector<HTMLElement>(
                '[data-board-hand-card="hand1"]'
            )!
        );
        fireEvent.click(screen.getByText("Reveal to opponent"));
        expect(MUTATIONS.manualReveal).toHaveBeenCalledWith({
            gameId: "game-id",
            instanceId: "hand1",
            toPlayerIds: ["opp"],
        });
    });

    // Item 5 — the phase marker's mutation had no caller at all, and neither
    // key was bound: the manual board mounts no `useControllerActions`, so a
    // descriptor's `shortcut` is display-only there.
    it("Space steps the phase marker and Enter ends the turn", () => {
        renderBoard();
        fireEvent.keyDown(window, { key: " " });
        expect(MUTATIONS.manualSetPhase).toHaveBeenCalledWith({
            gameId: "game-id",
            phase: "BEGINNING_OF_COMBAT",
        });

        fireEvent.keyDown(window, { key: "Enter" });
        expect(MUTATIONS.manualEndTurn).toHaveBeenCalledWith({
            gameId: "game-id",
            playerId: "me",
        });
    });

    it("neither hotkey fires while a text field has focus", () => {
        renderBoard();
        const input = document.createElement("input");
        document.body.appendChild(input);
        input.focus();
        fireEvent.keyDown(input, { key: " " });
        fireEvent.keyDown(input, { key: "Enter" });
        expect(MUTATIONS.manualSetPhase).not.toHaveBeenCalled();
        expect(MUTATIONS.manualEndTurn).not.toHaveBeenCalled();
        input.remove();
    });
});

// Issue #2348: a land dealt from a decklist sits in the lands half of the back
// row, and cards re-classify when the Full Catalogue arrives after first paint.
// Root cause: an id mismatch — the catalogue keeps one representative printing
// per card while a deck holds any printing, so the print-id lookup missed and
// the fail-safe ranked the land "other" (fixed by the NAME fallback in
// `makeCatalogueRowLookup`).
describe("the manual back row split through the real battlefield (#2348)", () => {
    const catalogueRow = (name: string, typeLine: string) => ({
        name,
        printId: "00000000-0000-0000-0000-00000000000f",
        typeLine,
        manaCost: "",
        cmc: 0,
        colourIdentity: "",
        set: "lea",
        rarity: "common",
        nameFold: name.toLowerCase(),
        available: true,
    });

    function board() {
        const state = manualState([
            manualSeat("me", {
                battlefield: [
                    manualCard("swamp", { name: "Swamp" }),
                    manualCard("relic", { name: "Sol Ring" }),
                ],
            }),
            manualSeat("opp", { hand: [null] }),
        ]);
        return (
            <ManualBoardView
                gameId={"game-id" as never}
                viewerId="me"
                state={state}
            />
        );
    }

    const lastSplit = () =>
        backSplits.filter((s) => s.left + s.right > 0).at(-1);

    it("moves a land from the noncreature half to the lands half once the catalogue loads", () => {
        const { rerender } = render(board());
        expect(lastSplit()).toEqual({ left: 0, right: 2 });

        // The land's print id is NOT the catalogue's representative printing.
        catalogue.rows = [
            catalogueRow("Swamp", "Basic Land — Swamp"),
            catalogueRow("Sol Ring", "Artifact"),
        ];
        rerender(board());
        expect(lastSplit()).toEqual({ left: 1, right: 1 });
    });
});

// Issue #2351 — the game-wide Manual Stack, end to end through the real board:
// projected `state.stack` → `adaptManualStack` → the shared `GameStack` column →
// `StackRow` (no registry definition behind the card) → verb menu / drag →
// `manualMoveCard`.
describe("the Manual Stack on the shared stack column (issue #2351)", () => {
    function renderWithStack(stack = [spell("spell1", "opp")]) {
        const state = manualState(
            [
                manualSeat("me", {
                    hand: [manualCard("hand1", { zone: "hand" })],
                }),
                manualSeat("opp", { hand: [null] }),
            ],
            { stack }
        );
        return render(
            <ManualBoardView
                gameId={"game-id" as never}
                viewerId="me"
                state={state}
            />
        );
    }
    function spell(id: string, owner: string) {
        return manualCard(id, {
            zone: "stack",
            controllerId: owner,
            ownerId: owner,
            name: "Counterspell",
        });
    }
    function stackRow(id: string) {
        return document.querySelector<HTMLElement>(`[data-flight-id="${id}"]`)!;
    }

    it("mounts the shared stack column with the row's printed name, never the raw print id", () => {
        renderWithStack();
        expect(screen.getByTestId("game-stack")).toBeTruthy();
        const row = stackRow("spell1");
        expect(within(row).getByText("Counterspell")).toBeTruthy();
        expect(row.textContent).not.toContain("def-spell1");
    });

    it("lists both seats' spells in one order, top first", () => {
        renderWithStack([spell("a", "me"), spell("b", "opp")]);
        const ids = [
            ...screen
                .getByTestId("game-stack")
                .querySelectorAll("[data-flight-id]"),
        ].map((el) => el.getAttribute("data-flight-id"));
        expect(ids).toEqual(["b", "a"]);
    });

    it("the column is the stack drop zone, and an empty stack keeps a drop target", () => {
        const { unmount } = renderWithStack();
        expect(
            screen
                .getByTestId("game-stack")
                .closest('[data-zone-drop="stack"]') ??
                screen
                    .getByTestId("game-stack")
                    .querySelector('[data-zone-drop="stack"]')
        ).not.toBeNull();
        unmount();
        renderWithStack([]);
        expect(screen.queryByTestId("game-stack")).toBeNull();
        expect(screen.getByTestId("manual-stack-drop-zone")).toBeTruthy();
    });

    it("a hand card's menu offers Move to stack and dispatches manualMoveCard to the stack", () => {
        renderWithStack([]);
        fireEvent.click(
            document.querySelector<HTMLElement>(
                '[data-board-hand-card="hand1"]'
            )!
        );
        fireEvent.click(screen.getByText("Move to stack"));
        expect(MUTATIONS.manualMoveCard).toHaveBeenCalledWith({
            gameId: "game-id",
            instanceId: "hand1",
            toZone: "stack",
        });
    });

    it("a stack row opens the full destination menu and sends the card on", () => {
        renderWithStack();
        fireEvent.click(
            within(stackRow("spell1")).getByRole("button", {
                name: /Counterspell/,
            })
        );
        for (const label of [
            "Put onto battlefield",
            "Move to hand",
            "Move to graveyard",
            "Move to exile",
            "Move to library (top)",
        ]) {
            expect(screen.getByText(label)).toBeTruthy();
        }
        expect(screen.queryByText("Move to stack")).toBeNull();
        fireEvent.click(screen.getByText("Move to graveyard"));
        expect(MUTATIONS.manualMoveCard).toHaveBeenCalledWith({
            gameId: "game-id",
            instanceId: "spell1",
            toZone: "graveyard",
        });
    });

    it("dragging a stack row onto a zone moves it there", () => {
        renderWithStack();
        const band = document.querySelector<HTMLElement>(
            '[data-zone-drop="battlefield"][data-zone-owner="opp"]'
        );
        (
            document as unknown as {
                elementFromPoint: () => Element | null;
            }
        ).elementFromPoint = () => band;
        fireEvent.pointerDown(stackRow("spell1"), {
            button: 0,
            clientX: 900,
            clientY: 300,
        });
        fireEvent.pointerMove(window, { clientX: 700, clientY: 300 });
        fireEvent.pointerUp(window, { clientX: 700, clientY: 300 });
        expect(MUTATIONS.manualMoveCard).toHaveBeenCalledWith({
            gameId: "game-id",
            instanceId: "spell1",
            toZone: "battlefield",
        });
    });

    it("dragging a hand card onto the stack column moves it to the stack, whoever owns the zone", () => {
        renderWithStack();
        const zone = document.querySelector<HTMLElement>(
            '[data-zone-drop="stack"]'
        );
        (
            document as unknown as {
                elementFromPoint: () => Element | null;
            }
        ).elementFromPoint = () => zone;
        fireEvent.pointerDown(
            document.querySelector<HTMLElement>(
                '[data-board-hand-card="hand1"]'
            )!,
            { button: 0, clientX: 100, clientY: 600 }
        );
        fireEvent.pointerMove(window, { clientX: 900, clientY: 300 });
        fireEvent.pointerUp(window, { clientX: 900, clientY: 300 });
        expect(MUTATIONS.manualMoveCard).toHaveBeenCalledWith({
            gameId: "game-id",
            instanceId: "hand1",
            toZone: "stack",
        });
    });
});
