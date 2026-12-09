// ONE user flow, asserted once per wrapper (issue #1623 AC: "the mounted-shell
// test asserts the same user flow once per wrapper").
//
// This is the test the slice exists for. `DeckBuilderShell` guarantees the two
// deckbuilders are the same screen BY CONSTRUCTION — but "by construction" is
// a claim about the code, and the thing a user notices is the rendered screen.
// So the flow body below is written ONCE and driven twice, through the REAL
// `DeckBuilder` (Constructed) and the REAL `PoolDeckBuilderForm` (Limited),
// each mounted exactly as its route mounts it. Two copies of the assertions
// would have let the surfaces drift again the moment one copy was edited; a
// shared body cannot.
//
// Everything the flow touches is real: the real wrappers, the real shell, the
// real Column Layout engine, the real drag resolution through dnd-kit's own
// manager (`dragHarness`). Only the transport is mocked — the router and the
// two Convex entry points — exactly as the pre-existing per-builder mount
// tests mock them.
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { DragDropManager } from "@dnd-kit/dom";
import { dragOnto, installDndJsdomShims } from "./dragHarness";

// Auto-Build's one-shot query (issue #9976) needs `useConvex`, which this file's
// `convex/react` mock does not carry; the hook is not what these tests drive.
vi.mock("~/hooks/useAutoBuildMyDeck", () => ({
    useAutoBuildMyDeck: () => ({
        run: async () => null,
        pending: false,
        error: null,
    }),
}));

vi.mock("~/lib/useEarliestPrintFetcher", () => ({
    useEarliestPrintFetcher: () => async () => new Map(),
}));
vi.mock("~/lib/useCardPrintings", async () => ({
    useCardPrintings: (
        await import("~/components/deckbuilder/__tests__/basicLandPrintRows")
    ).useCardPrintingsStub,
}));
vi.mock("~/lib/useScryfallSetNames", async () => ({
    useScryfallSetNames: (
        await import("~/components/deckbuilder/__tests__/basicLandPrintRows")
    ).useScryfallSetNamesStub,
}));
vi.mock("~/lib/useBasicLandPreferenceRows", async () => ({
    useBasicLandPreferenceRows: (
        await import("~/components/deckbuilder/__tests__/basicLandPrintRows")
    ).useBasicLandPreferenceRowsStub,
}));

// The search index is a generated asset fetched by its own module (issue
// #4861); stubbed as never loaded so no test reaches the network (issue #3422).
vi.mock("~/lib/searchIndex", () => ({
    useSearchIndex: () => ({ rows: undefined, error: null }),
}));
vi.mock("@tanstack/react-router", () => ({
    useNavigate: () => vi.fn(),
    useSearch: () => ({}),
}));

vi.mock("convex/react", () => ({
    // `undefined` is the real "still loading" value of the builder's only
    // queries (`useBanlistOverride`, `DeckBanlistPanel`); both treat it as
    // "no override".
    useQuery: () => undefined,
    useMutation: () => vi.fn().mockResolvedValue("deck-1"),
}));

vi.mock("@convex/_generated/api", () => {
    const apiProxy: unknown = new Proxy({}, { get: () => apiProxy });
    return { api: apiProxy };
});

import DeckBuilder from "~/components/lobby/deck-builder/deck-builder";
import PoolDeckBuilderForm from "../pool-deck-builder-form";
import type { LobbyDeck } from "~/lib/deckTypes";
import { getByHint } from "~/lib/__tests__/hint-queries";

// Real registry ids — every column below is the Column Layout engine's real
// answer for the real card, not a fixture's.
const BOLT = {
    cardId: "d573ef03-4730-45aa-93dd-e45ac1dbaf4a",
    cardName: "Lightning Bolt",
}; // MV 1
const PLAINS = {
    cardId: "b1623d57-4729-4796-b3f7-f1837a05c6ed",
    cardName: "Plains",
}; // land

/** One deckbuilder variant, mounted the way its own route mounts it. */
interface Wrapper {
    name: string;
    /** Matches the Sideboard pane's header line. */
    sidePane: RegExp;
    /** A Lightning Bolt tile's tooltip in each zone (issue #9993: it names the
     *  click's real effect, which differs per variant). */
    mainTile: RegExp;
    sideTile: RegExp;
    /** The `localStorage` split key this variant must persist under — the two
     *  are distinct on purpose (issue #1622); a shared key would silently
     *  merge two independent saved layouts. */
    splitKey: string;
    /** Maindeck = [Lightning Bolt], Sideboard = [Plains]. */
    render: (manager?: DragDropManager) => ReturnType<typeof render>;
}

const constructed: Wrapper = {
    name: "Constructed (DeckBuilder)",
    sidePane: /^Sideboard /,
    mainTile: /Remove Lightning Bolt/,
    sideTile: /Remove Lightning Bolt from the Sideboard/,
    splitKey: "tolaria:deckbuilderSplit:deckbuilder",
    render: (manager) =>
        render(
            <DeckBuilder
                kind="user"
                initialDeck={
                    {
                        id: "deck-1",
                        name: "Test Deck",
                        format: "freeform",
                        colors: [],
                        cards: [BOLT],
                        sideboard: [PLAINS],
                    } as unknown as LobbyDeck
                }
                initialIdentity="deck-1"
                initialDeckList={[]}
                sinks={
                    {
                        user: {
                            create: vi.fn().mockResolvedValue("deck-1"),
                            update: vi.fn().mockResolvedValue(undefined),
                        },
                        preset: {
                            create: vi.fn().mockResolvedValue("slug"),
                            update: vi.fn().mockResolvedValue(undefined),
                        },
                    } as never
                }
                onClose={() => {}}
                manager={manager}
            />
        ),
};

const limited: Wrapper = {
    name: "Limited (PoolDeckBuilderForm)",
    sidePane: /^Pool \(Sideboard\) /,
    mainTile: /Move Lightning Bolt to Sideboard/,
    sideTile: /Add Lightning Bolt to Maindeck/,
    splitKey: "tolaria:deckbuilderSplit:pool",
    render: (manager) =>
        render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={[
                    { scryfallId: "s1", ...BOLT },
                    { scryfallId: "s2", ...PLAINS },
                ]}
                existingDeck={
                    {
                        userDeckId: "deck-1",
                        name: "Test Deck",
                        cards: [BOLT],
                        sideboard: [PLAINS],
                    } as never
                }
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={[]}
                manager={manager}
            />
        ),
};

/** Columns rendered by the Maindeck pane — zero once it is empty (issue
 *  #11656: an empty zone draws no columns). */
function maindeckColumnCount(container: HTMLElement): number {
    return container.querySelectorAll(
        '[data-deck-pane="maindeck"] [data-column]'
    ).length;
}

/** Card names inside one Column, read off the real rendered DOM. */
function cardsIn(container: HTMLElement, columnId: string): string[] {
    const column = container.querySelector(`[data-column="${columnId}"]`);
    if (!column) return [];
    return [...column.querySelectorAll("[role=button][aria-description]")].map(
        (el) =>
            el
                .getAttribute("aria-description")!
                .replace(/^(Remove|Move|Add) /, "")
                .replace(/ \(.*$/, "")
                .replace(/ (to (Sideboard|Maindeck)|from the Sideboard)$/, "")
    );
}

/** A zone's pane element — its header span's grandparent. */
function paneOf(container: HTMLElement, title: RegExp): HTMLElement {
    const span = [...container.querySelectorAll("span")].find((el) =>
        title.test(el.textContent ?? "")
    )!;
    return span.parentElement!.parentElement!;
}

/** Column labels of one zone, in render order. */
function columnLabelsIn(pane: HTMLElement): string[] {
    return [...pane.querySelectorAll("[data-column]")].map(
        (el) => el.querySelector("span")!.textContent!
    );
}

beforeAll(installDndJsdomShims);
beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
});

describe.each([constructed, limited])(
    "deckbuilder parity — $name (issue #1623)",
    (wrapper: Wrapper) => {
        it("renders the whole shell: both zones on the fixed ladder, the split, both zoom sliders, the legality panel and the save bar", () => {
            const { container, getByLabelText, getByDisplayValue } =
                wrapper.render();

            // No header band of its own (issue #11655): title and exit are the
            // app's contextual bar's.
            expect(
                container.querySelectorAll("[data-deckbuilder-header]")
            ).toHaveLength(0);

            // Maindeck: the FULL fixed ladder, empty columns included, because
            // an empty column is exactly where a card gets dropped — plus the
            // always-rendered Catch-All (issue #1633).
            expect(columnLabelsIn(paneOf(container, /^Maindeck /))).toEqual([
                "Lands",
                "MV 0",
                "MV 1",
                "MV 2",
                "MV 3",
                "MV 4",
                "MV 5",
                "MV 6",
                "MV 7+",
                "Catch-All",
            ]);
            expect(cardsIn(container, "mv:1")).toEqual(["Lightning Bolt"]);

            // Sideboard: one pane, only its non-empty columns.
            const side = paneOf(container, wrapper.sidePane);
            expect(columnLabelsIn(side)).toEqual(["Lands"]);

            // Split + the two independent zoom sliders.
            expect(
                getByLabelText("Resize Maindeck and Sideboard")
            ).toBeTruthy();
            expect(
                screen.getByRole("slider", { name: "Maindeck card size" })
            ).toBeTruthy();
            expect(
                screen.getByRole("slider", { name: "Sideboard card size" })
            ).toBeTruthy();

            // Legality panel (its own live region) and the save bar.
            expect(container.querySelector('[role="status"]')).toBeTruthy();
            expect(container.querySelector("form")).toBeTruthy();
            expect(getByDisplayValue("Test Deck")).toBeTruthy();
        });

        it("renaming the deck in the save bar takes effect", () => {
            const { getByDisplayValue } = wrapper.render();
            const nameInput = getByDisplayValue(
                "Test Deck"
            ) as HTMLInputElement;
            fireEvent.change(nameInput, { target: { value: "Renamed" } });
            expect(nameInput.value).toBe("Renamed");
        });

        it("clicking a Maindeck card takes it out of the Maindeck", () => {
            const { container } = wrapper.render();
            expect(cardsIn(container, "mv:1")).toEqual(["Lightning Bolt"]);
            fireEvent.click(getByHint(document.body, wrapper.mainTile));
            // The Maindeck is now empty: no column left to read (issue #11656).
            expect(maindeckColumnCount(container)).toBe(0);
        });

        it("dragging a Maindeck card onto the Sideboard moves it out of the Maindeck and into the Sideboard", async () => {
            const manager = new DragDropManager();
            const { container } = wrapper.render(manager);

            await dragOnto(
                manager,
                getByHint(document.body, wrapper.mainTile),
                paneOf(container, wrapper.sidePane)
            );

            expect(maindeckColumnCount(container)).toBe(0);
            expect(
                getByHint(paneOf(container, wrapper.sidePane), wrapper.sideTile)
            ).toBeTruthy();
        });

        it("persists its split ratio under its OWN localStorage key, never the other builder's", () => {
            window.localStorage.setItem(wrapper.splitKey, "0.4");
            const { container } = wrapper.render();
            const split = container.querySelector(
                "[style*='--split-main']"
            ) as HTMLElement;
            expect(split.style.getPropertyValue("--split-main")).toBe("40%");

            cleanup();
            const otherKey =
                wrapper.splitKey === "tolaria:deckbuilderSplit:pool"
                    ? "tolaria:deckbuilderSplit:deckbuilder"
                    : "tolaria:deckbuilderSplit:pool";
            expect(window.localStorage.getItem(otherKey)).toBeNull();
        });
    }
);
