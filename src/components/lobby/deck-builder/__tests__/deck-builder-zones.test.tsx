// The CONSTRUCTED builder's deck zones, on the shared surface (issue #1622).
//
// Until this file, `DeckBuilder` had no render harness at all — the reason
// `deck-builder-height.test.ts` resorts to source-text assertions. But issue
// #1622 changes what a Constructed user SEES (fixed columns instead of only the
// non-empty Mana-Value piles; a columned, drop-targeted Sideboard; a draggable
// split), and the pin it records lives in `DeckBuilder`'s own working-deck
// state — none of which the shared-surface tests reach, because they mount the
// surface directly with a hand-supplied layout. So the harness gets built here:
// three module mocks (router + the two Convex `useQuery` call sites) are all
// `DeckBuilder` needs, and everything the assertions traverse is the real
// component, the real Column Layout engine and the real drag resolution.
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, fireEvent, within, act } from "@testing-library/react";
import { DragDropManager } from "@dnd-kit/dom";
import {
    dragOnto,
    installDndJsdomShims,
} from "~/components/deckbuilder/__tests__/dragHarness";
import {
    cardsIn,
    columnLabelsIn,
    paneOf,
} from "~/components/deckbuilder/__tests__/zoneQueries";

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

// `useBanlistOverride` and `DeckBanlistPanel` are the builder's only Convex
// readers; `undefined` is their real "still loading" value, which both already
// treat as "no override".
vi.mock("convex/react", () => ({
    useQuery: () => undefined,
    // The results grid's preferred-printing save (issue #8755).
    useMutation: () => () => Promise.resolve(null),
}));

import DeckBuilder from "../deck-builder";
import type { LobbyDeck } from "~/lib/deckTypes";

// Real registry ids — the Column Layout engine resolves each through the card
// registry, so their columns are the engine's real answer, not a fixture's.
const BOLT = {
    cardId: "d573ef03-4730-45aa-93dd-e45ac1dbaf4a",
    cardName: "Lightning Bolt",
}; // MV 1
const SERRA = {
    cardId: "f8ac5006-91bd-4803-93da-f87cf196dd2f",
    cardName: "Serra Angel",
}; // MV 5
const PLAINS = {
    cardId: "b1623d57-4729-4796-b3f7-f1837a05c6ed",
    cardName: "Plains",
}; // land

const SPLIT_KEY = "tolaria:deckbuilderSplit:deckbuilder";

const sinks = {
    user: {
        create: vi.fn().mockResolvedValue("deck-1"),
        update: vi.fn().mockResolvedValue(undefined),
    },
    preset: {
        create: vi.fn().mockResolvedValue("slug"),
        update: vi.fn().mockResolvedValue(undefined),
    },
};

function deck(
    cards = [BOLT],
    sideboard = [PLAINS],
    format = "freeform"
): LobbyDeck {
    return {
        id: "deck-1",
        name: "Test Deck",
        format,
        colors: [],
        cards,
        sideboard,
    } as unknown as LobbyDeck;
}

function renderBuilder(
    initialDeck: LobbyDeck | null = deck(),
    manager?: DragDropManager
) {
    return render(
        <DeckBuilder
            kind="user"
            initialDeck={initialDeck}
            initialIdentity="deck-1"
            initialDeckList={[]}
            sinks={sinks as never}
            onClose={() => {}}
            manager={manager}
        />
    );
}

beforeAll(installDndJsdomShims);
beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
});

describe("DeckBuilder — Constructed zones on the shared surface (issue #1622)", () => {
    it("renders the FULL fixed ladder in the Maindeck, not only the non-empty piles", () => {
        // Before #1622 this deck rendered exactly `Lands | MV 1 | MV 5`; the
        // point of the rewire is that every column now exists as a drop target.
        const { container } = renderBuilder(deck([BOLT, SERRA, PLAINS], []));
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
        expect(cardsIn(container, "mv:lands")).toEqual(["Plains"]);
        expect(cardsIn(container, "mv:1")).toEqual(["Lightning Bolt"]);
        expect(cardsIn(container, "mv:5")).toEqual(["Serra Angel"]);
    });

    it("columns the Sideboard too — it was one flat drop area before #1622", () => {
        const { container } = renderBuilder(deck([], [BOLT, PLAINS]));
        expect(columnLabelsIn(paneOf(container, /^Sideboard /))).toEqual([
            "Lands",
            "MV 1",
        ]);
    });

    it("keeps the Sideboard's 0–15 count suffix, with no warning under the cap", () => {
        const { getByText, queryByText } = renderBuilder(deck([], [PLAINS]));
        expect(getByText(/^Sideboard 1\/15$/)).toBeTruthy();
        expect(queryByText("over limit")).toBeNull();
    });

    it("warns once the Sideboard is over the 15-card limit", () => {
        // Limited's Sideboard is uncapped by design — `sideCountSuffix` and
        // `sideWarning` are wired ONLY by this builder, so this is the
        // assertion that keeps the shared surface from flattening the two.
        const { getByText } = renderBuilder(
            deck(
                [],
                Array.from({ length: 16 }, () => PLAINS)
            )
        );
        expect(getByText(/^Sideboard 16\/15$/)).toBeTruthy();
        expect(getByText("over limit")).toBeTruthy();
    });

    it("renders the draggable split handle and both independent zoom sliders", () => {
        const { getByLabelText } = renderBuilder();
        expect(getByLabelText("Resize Maindeck and Sideboard")).toBeTruthy();
        const main = getByLabelText("Maindeck card size") as HTMLInputElement;
        const side = getByLabelText("Sideboard card size") as HTMLInputElement;
        // Independent multipliers: moving one must not move the other.
        fireEvent.change(main, { target: { value: "2" } });
        expect(main.value).toBe("2");
        expect(side.value).not.toBe("2");
    });

    it("persists the split ratio under the Constructed builder's OWN key", () => {
        // Pre-#1622 there was no split in this builder at all, so there was no
        // key either — and it must not share the Limited builder's `…:pool`.
        window.localStorage.setItem(SPLIT_KEY, "0.4");
        const { container } = renderBuilder();
        const split = container.querySelector(
            "[style*='--split-main']"
        ) as HTMLElement;
        expect(split.style.getPropertyValue("--split-main")).toBe("40%");
        expect(
            window.localStorage.getItem("tolaria:deckbuilderSplit:pool")
        ).toBeNull();
    });

    it("still marks the resolved Featured Card in the Maindeck — as a ring, not a button (issue #2584)", () => {
        // The PICKER moved off the tile with every other per-card overlay
        // button (issue #2584): setting the Featured Card is now a Peek Panel
        // / Inspect Overlay CTA, exercised through the real zone pair in
        // `deckbuilder/__tests__/deck-phone-panes.test.tsx`. What this asserts
        // is that the Constructed builder still RESOLVES a Featured Card and
        // still shows it — with no override, the first Maindeck card.
        const { container } = renderBuilder(deck([BOLT, SERRA], []));
        const bolt = container.querySelector('[data-column="mv:1"]')!;
        const serra = container.querySelector('[data-column="mv:5"]')!;
        expect(bolt.querySelectorAll(".card-ring-selected")).toHaveLength(1);
        expect(serra.querySelectorAll(".card-ring-selected")).toHaveLength(0);
        // …and no TILE carries a button any more (the Column's own
        // rename/delete control is a column affordance, not a card one).
        expect(
            within(bolt as HTMLElement)
                .getByTitle(/Remove Lightning Bolt/)
                .querySelectorAll("button")
        ).toHaveLength(0);
    });
});

describe("DeckBuilder — Constructed mounted drag (issue #1622)", () => {
    it("dragging a Maindeck card onto another column pins it there, and the pin survives a re-render", async () => {
        const manager = new DragDropManager();
        const { container, getByTitle } = renderBuilder(
            deck([BOLT], []),
            manager
        );
        expect(cardsIn(container, "mv:1")).toEqual(["Lightning Bolt"]);

        await dragOnto(
            manager,
            getByTitle(/Remove Lightning Bolt/),
            container.querySelector('[data-column="mv:6"]')!
        );

        expect(cardsIn(container, "mv:1")).toEqual([]);
        expect(cardsIn(container, "mv:6")).toEqual(["Lightning Bolt"]);

        // The pin lives in the working deck (unpersisted in this slice), so it
        // must survive any unrelated re-render — here, editing the deck name.
        fireEvent.change(
            getByTitle(/Remove Lightning Bolt/).ownerDocument.querySelector(
                "input[type=text]"
            ) as HTMLInputElement,
            {
                target: { value: "Renamed" },
            }
        );
        expect(cardsIn(container, "mv:6")).toEqual(["Lightning Bolt"]);
    });

    it("dragging a Sideboard card onto a Maindeck column moves it in AND pins it, in one gesture", async () => {
        const manager = new DragDropManager();
        const { container, getByTitle } = renderBuilder(
            // A Maindeck with a card: an EMPTY one draws no Column to drop on
            // (issue #11656).
            deck([PLAINS], [BOLT]),
            manager
        );
        const sideboard = paneOf(container, /^Sideboard /);
        expect(columnLabelsIn(sideboard)).toEqual(["MV 1"]);

        await dragOnto(
            manager,
            getByTitle(/Remove Lightning Bolt/),
            container.querySelector('[data-column="mv:lands"]')!
        );

        // Moved into the Maindeck…
        expect(columnLabelsIn(paneOf(container, /^Sideboard /))).toEqual([]);
        // …and pinned to the Lands column it was dropped on, not its auto MV 1.
        expect(cardsIn(container, "mv:lands")).toEqual([
            "Lightning Bolt",
            "Plains",
        ]);
        expect(cardsIn(container, "mv:1")).toEqual([]);
    });

    it("dragging a Sideboard card onto an EMPTY Maindeck adds it (issue #11656)", async () => {
        const manager = new DragDropManager();
        const { container, getByTitle } = renderBuilder(
            deck([], [BOLT]),
            manager
        );
        expect(columnLabelsIn(paneOf(container, /^Maindeck /))).toEqual([]);

        await dragOnto(
            manager,
            getByTitle(/Remove Lightning Bolt/),
            paneOf(container, /^Maindeck /)
        );

        expect(cardsIn(paneOf(container, /^Maindeck /), "mv:1")).toEqual([
            "Lightning Bolt",
        ]);
        expect(columnLabelsIn(paneOf(container, /^Sideboard /))).toEqual([]);
    });

    it("dragging a Maindeck card onto the Sideboard moves it out of the deck", async () => {
        const manager = new DragDropManager();
        const { container, getByTitle } = renderBuilder(
            deck([BOLT], []),
            manager
        );

        await dragOnto(
            manager,
            getByTitle(/Remove Lightning Bolt/),
            paneOf(container, /^Sideboard /)
        );

        expect(columnLabelsIn(paneOf(container, /^Maindeck /))).toEqual([]);
        expect(
            within(paneOf(container, /^Sideboard /)).getByTitle(
                /Remove Lightning Bolt/
            )
        ).toBeTruthy();
    });
});

// Per-zone Grouping/Ordering controls (issue #1624). Grouping decides which
// Columns exist; Ordering decides the sequence INSIDE a column — orthogonal
// axes, each with its own control per zone (PRD #1617).
describe("DeckBuilder — per-zone Grouping/Ordering controls (issue #1624)", () => {
    it("each zone carries its OWN Grouping and Ordering controls, defaulting to Mana Value / Name", () => {
        const { getByLabelText } = renderBuilder();
        expect(
            (getByLabelText("Maindeck grouping") as HTMLSelectElement).value
        ).toBe("mv");
        expect(
            (getByLabelText("Maindeck ordering") as HTMLSelectElement).value
        ).toBe("name");
        expect(
            (getByLabelText("Sideboard grouping") as HTMLSelectElement).value
        ).toBe("mv");
        expect(
            (getByLabelText("Sideboard ordering") as HTMLSelectElement).value
        ).toBe("name");
    });

    it("changing the Maindeck's Grouping to Colour re-columns it into the WUBRG ladder, leaving the Sideboard untouched", () => {
        const { container, getByLabelText } = renderBuilder(
            deck([BOLT, SERRA], [PLAINS])
        );

        fireEvent.change(getByLabelText("Maindeck grouping"), {
            target: { value: "color" },
        });

        // `color` always emits the full fixed WUBRG + Multicolour +
        // Colourless ladder (like `mv`'s fixed ladder) — every column is a
        // valid drop target even while empty.
        expect(columnLabelsIn(paneOf(container, /^Maindeck /))).toEqual([
            "Lands",
            "White",
            "Blue",
            "Black",
            "Red",
            "Green",
            "Multicolour",
            "Colourless",
            "Catch-All",
        ]);
        expect(cardsIn(container, "color:R")).toEqual(["Lightning Bolt"]);
        expect(cardsIn(container, "color:W")).toEqual(["Serra Angel"]);

        // The Sideboard never asked for this change — its own Grouping and
        // its own columns are exactly as they were.
        expect(
            (getByLabelText("Sideboard grouping") as HTMLSelectElement).value
        ).toBe("mv");
        expect(columnLabelsIn(paneOf(container, /^Sideboard /))).toEqual([
            "Lands",
        ]);
    });

    it("Grouping `type` shows one column per card type present, plus Lands", () => {
        const { container, getByLabelText } = renderBuilder(
            deck([SERRA, PLAINS], [])
        );

        fireEvent.change(getByLabelText("Maindeck grouping"), {
            target: { value: "type" },
        });

        expect(columnLabelsIn(paneOf(container, /^Maindeck /))).toEqual([
            "Lands",
            "Creature",
            "Catch-All",
        ]);
    });

    it("Grouping `none` collapses the zone into a single column", () => {
        const { container, getByLabelText } = renderBuilder(
            deck([BOLT, SERRA, PLAINS], [])
        );

        fireEvent.change(getByLabelText("Maindeck grouping"), {
            target: { value: "none" },
        });

        expect(columnLabelsIn(paneOf(container, /^Maindeck /))).toEqual([
            "All",
            "Catch-All",
        ]);
        expect(cardsIn(container, "all")).toEqual([
            "Lightning Bolt",
            "Plains",
            "Serra Angel",
        ]);
    });

    // The SIDEBOARD's own controls, driven for real (issue #1624 review
    // finding F2). Every other assertion in this block drives the Maindeck
    // and checks the Sideboard is "unchanged" — which a fully INERT
    // Sideboard control satisfies vacuously. These two are the positive
    // half: the Sideboard's own `<select>`s must actually re-column and
    // re-sequence the Sideboard.
    it("changing the SIDEBOARD's Grouping to Colour re-columns the Sideboard, leaving the Maindeck untouched", () => {
        const { container, getByLabelText } = renderBuilder(
            deck([BOLT], [SERRA, PLAINS])
        );
        // Pane model, so only the zone's NON-EMPTY columns render — under
        // `mv` that is Lands (Plains) + MV 5 (Serra).
        expect(columnLabelsIn(paneOf(container, /^Sideboard /))).toEqual([
            "Lands",
            "MV 5",
        ]);

        fireEvent.change(getByLabelText("Sideboard grouping"), {
            target: { value: "color" },
        });

        expect(columnLabelsIn(paneOf(container, /^Sideboard /))).toEqual([
            "Lands",
            "White",
        ]);
        expect(cardsIn(paneOf(container, /^Sideboard /), "color:W")).toEqual([
            "Serra Angel",
        ]);

        // The Maindeck never asked for this change.
        expect(
            (getByLabelText("Maindeck grouping") as HTMLSelectElement).value
        ).toBe("mv");
        expect(cardsIn(paneOf(container, /^Maindeck /), "mv:1")).toEqual([
            "Lightning Bolt",
        ]);
    });

    it("changing the SIDEBOARD's Ordering resequences the Sideboard's own column, leaving the Maindeck's order untouched", () => {
        const { container, getByLabelText } = renderBuilder(
            deck([SERRA, PLAINS], [BOLT, SERRA, PLAINS])
        );

        // Grouping `none` collapses the Sideboard into its single "All"
        // column, so any resequencing observed there is the Ordering axis
        // and nothing else.
        fireEvent.change(getByLabelText("Sideboard grouping"), {
            target: { value: "none" },
        });
        expect(cardsIn(paneOf(container, /^Sideboard /), "all")).toEqual([
            "Lightning Bolt",
            "Plains",
            "Serra Angel",
        ]);

        fireEvent.change(getByLabelText("Sideboard ordering"), {
            target: { value: "mv" },
        });

        expect(columnLabelsIn(paneOf(container, /^Sideboard /))).toEqual([
            "All",
        ]);
        expect(cardsIn(paneOf(container, /^Sideboard /), "all")).toEqual([
            "Plains",
            "Lightning Bolt",
            "Serra Angel",
        ]);

        // The Maindeck kept its own Grouping AND its own Ordering: still the
        // Mana-Value ladder, still by name inside each column.
        expect(
            (getByLabelText("Maindeck ordering") as HTMLSelectElement).value
        ).toBe("name");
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
    });

    it("Ordering resequences cards INSIDE a column without moving any card to a different column", () => {
        const { container, getByLabelText } = renderBuilder(
            deck([BOLT, SERRA, PLAINS], [])
        );

        // Grouping `none` puts every card in the one "All" column, so any
        // reordering observed here can only be the Ordering axis at work.
        fireEvent.change(getByLabelText("Maindeck grouping"), {
            target: { value: "none" },
        });
        expect(cardsIn(container, "all")).toEqual([
            "Lightning Bolt",
            "Plains",
            "Serra Angel",
        ]);

        fireEvent.change(getByLabelText("Maindeck ordering"), {
            target: { value: "mv" },
        });

        // Same single column, same three cards — only the SEQUENCE changed
        // (Plains and Lightning Bolt swap; Mana Value 0 sorts before 1).
        expect(columnLabelsIn(paneOf(container, /^Maindeck /))).toEqual([
            "All",
            "Catch-All",
        ]);
        expect(cardsIn(container, "all")).toEqual([
            "Plains",
            "Lightning Bolt",
            "Serra Angel",
        ]);
    });
});

describe("DeckBuilder — Grouping round-trip preserves Card Pins, through the real controls (issue #1624)", () => {
    it("flipping Grouping to Colour and back to Mana Value restores a drag-recorded Pin exactly", async () => {
        const manager = new DragDropManager();
        const { container, getByTitle, getByLabelText } = renderBuilder(
            deck([BOLT], []),
            manager
        );

        // Pin Lightning Bolt into MV 6 via a real drag — NOT its auto MV 1.
        await dragOnto(
            manager,
            getByTitle(/Remove Lightning Bolt/),
            container.querySelector('[data-column="mv:6"]')!
        );
        expect(cardsIn(container, "mv:6")).toEqual(["Lightning Bolt"]);

        // Flip to Colour: the `mv` Pin lives in a DIFFERENT namespace, so it
        // simply does not apply here — the card falls back to its natural
        // Red column, exactly as an un-pinned card would.
        fireEvent.change(getByLabelText("Maindeck grouping"), {
            target: { value: "color" },
        });
        expect(cardsIn(container, "color:R")).toEqual(["Lightning Bolt"]);

        // Flip back to Mana Value: the ORIGINAL Pin must still be there —
        // this is the whole reason Pins are namespaced (ADR 0075 §3) rather
        // than recomputed or cleared on a Grouping switch.
        fireEvent.change(getByLabelText("Maindeck grouping"), {
            target: { value: "mv" },
        });
        expect(cardsIn(container, "mv:6")).toEqual(["Lightning Bolt"]);
        expect(cardsIn(container, "mv:1")).toEqual([]);
    });
});

// Per-zone build-time filter (PRD #1617, issue #1625, ADR 0075 § "Filter is
// momentary"). The `deck-zone-surface.test.tsx` suite covers the filter's
// own mechanics against `DeckZoneSurface` in isolation; this block is the
// integration proof — through the REAL two-zone `DeckBuilder` tree — that
// the filter changes only what's RENDERED and touches nothing a save or a
// legality check reads.
describe("DeckBuilder — per-zone build-time filter (issue #1625)", () => {
    it("hides a Maindeck card from its column without touching the Sideboard", () => {
        const { container, getByLabelText } = renderBuilder(
            deck([BOLT, SERRA], [PLAINS])
        );
        expect(cardsIn(container, "mv:1")).toEqual(["Lightning Bolt"]);

        fireEvent.click(getByLabelText("Maindeck colour W"));

        expect(cardsIn(container, "mv:1")).toEqual([]); // Bolt (Red) hidden
        expect(cardsIn(container, "mv:5")).toEqual(["Serra Angel"]); // Serra (W) stays
        expect(columnLabelsIn(paneOf(container, /^Sideboard /))).toEqual([
            "Lands",
        ]);
        expect(cardsIn(paneOf(container, /^Sideboard /), "mv:lands")).toEqual([
            "Plains",
        ]);
    });

    it("never changes the SAVED card count — SaveDeckBar reads the real Maindeck, not the filtered view", () => {
        const { getByLabelText, getByText } = renderBuilder(
            deck([BOLT, SERRA], [])
        );
        expect(getByText("2 cards")).toBeTruthy();

        fireEvent.click(getByLabelText("Maindeck colour W")); // hides Bolt from view
        expect(getByText("2 cards")).toBeTruthy(); // unchanged — nothing was removed
    });

    it("the Maindeck's filter never narrows the Sideboard's own filter, and vice versa", () => {
        const { container, getByLabelText } = renderBuilder(
            deck([BOLT], [BOLT, SERRA])
        );
        fireEvent.click(getByLabelText("Maindeck colour W"));

        // Maindeck: Bolt (Red) hidden by the White-only filter.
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
        expect(cardsIn(container, "mv:1")).toEqual([]);

        // Sideboard never had a filter applied — both its cards still show.
        expect(columnLabelsIn(paneOf(container, /^Sideboard /))).toEqual([
            "MV 1",
            "MV 5",
        ]);
    });
});

describe("DeckBuilder — Grouping/Ordering persist per-user via the view-preferences seam (issue #1624/#1620)", () => {
    it("persists a change to the shared deckViewPrefs key, and a fresh mount (any deck) picks it up", () => {
        const { getByLabelText, unmount } = renderBuilder();

        fireEvent.change(getByLabelText("Sideboard ordering"), {
            target: { value: "rarity" },
        });
        expect(
            window.localStorage.getItem("tolaria:deckViewPrefs:ordering:side")
        ).toBe(JSON.stringify("rarity"));

        unmount();

        // A fresh mount of a DIFFERENT deck reads the SAME per-user
        // preference — Grouping/Ordering are remembered for the user, not
        // scoped to one deck (PRD #1617 § "view preferences on the user").
        const { getByLabelText: getByLabelTextAgain } = renderBuilder(
            deck([], [PLAINS])
        );
        expect(
            (getByLabelTextAgain("Sideboard ordering") as HTMLSelectElement)
                .value
        ).toBe("rarity");
    });
});

// The Add-Basic bar, generalised from Limited-only to BOTH builders (issue
// #1627, PRD #1617 § "basics bar ships in BOTH builders"). One mounted test
// covering the whole quintet the acceptance criteria calls for — counter,
// add, remove, floor, — through the REAL Constructed builder, not a
// hand-built bar.
describe("DeckBuilder — Add-Basic bar counter/add/remove/floor (issue #1627)", () => {
    it("counts, adds, removes, floors at zero — all through the real Maindeck", () => {
        const { container, getByLabelText, getByTestId } = renderBuilder(
            deck([], [])
        );

        // A brand-new deck has no Mountains — the remove control starts
        // disabled: the floor is visible before anything is ever added.
        expect(getByTestId("basic-count-Mountain").textContent).toBe("0");
        expect(
            (getByLabelText("Remove one Mountain") as HTMLButtonElement)
                .disabled
        ).toBe(true);

        // Click adds one.
        fireEvent.click(getByLabelText("Add one Mountain"));
        expect(getByTestId("basic-count-Mountain").textContent).toBe("1");
        expect(
            (getByLabelText("Remove one Mountain") as HTMLButtonElement)
                .disabled
        ).toBe(false);

        // Five more clicks add five more.
        for (let i = 0; i < 5; i++) {
            fireEvent.click(getByLabelText("Add one Mountain"));
        }
        expect(getByTestId("basic-count-Mountain").textContent).toBe("6");
        expect(cardsIn(paneOf(container, /^Maindeck /), "mv:lands")).toEqual(
            Array(6).fill("Mountain")
        );

        // Two clicks on − remove two.
        fireEvent.click(getByLabelText("Remove one Mountain"));
        fireEvent.click(getByLabelText("Remove one Mountain"));
        expect(getByTestId("basic-count-Mountain").textContent).toBe("4");

        // Drain the rest via the dedicated − button back to zero.
        for (let i = 0; i < 4; i++) {
            fireEvent.click(getByLabelText("Remove one Mountain"));
        }
        expect(getByTestId("basic-count-Mountain").textContent).toBe("0");

        // Floored: the remove control is disabled again, and a further click
        // (or shift-click) is a no-op — the count never goes negative.
        expect(
            (getByLabelText("Remove one Mountain") as HTMLButtonElement)
                .disabled
        ).toBe(true);
        fireEvent.click(getByLabelText("Remove one Mountain"));
        expect(getByTestId("basic-count-Mountain").textContent).toBe("0");
    });

    it("a basic added from the bar lands in the Lands column under EVERY Grouping that has one", () => {
        const { container, getByText, getByLabelText } = renderBuilder(
            deck([], [])
        );
        const main = () => paneOf(container, /^Maindeck /);
        // An empty Maindeck draws no columns at all (issue #11656).
        expect(columnLabelsIn(main())).toEqual([]);

        fireEvent.click(getByLabelText("Add one Forest"));

        expect(cardsIn(main(), "mv:lands")).toEqual(["Forest"]);
        expect(getByText(/^Maindeck 1$/)).toBeTruthy();

        const grouping = () => getByLabelText("Maindeck grouping");
        fireEvent.change(grouping(), { target: { value: "color" } });
        expect(cardsIn(main(), "color:lands")).toEqual(["Forest"]);

        // `type` is the third Grouping that generates a Lands Column
        // (`deckLayout.ts` `landsColumn("type")`); `none` deliberately has no
        // Lands Column at all (issue #1618). The AC says EVERY Grouping, so
        // stopping at two of the three left one untested (PR #2320 review NB2).
        fireEvent.change(grouping(), { target: { value: "type" } });
        expect(cardsIn(main(), "type:lands")).toEqual(["Forest"]);
    });

    // The AC's other half, previously claimed by a title whose body never
    // read a legality surface (PR #2320 review NB4). Old School has a real
    // `minMain` (60), so the live `validateDeck` readout names the Maindeck
    // count — and a bar-added basic has to move it.
    it("a basic added from the bar counts toward Format legality exactly like any other card", () => {
        const { getByText, getByLabelText } = renderBuilder(
            deck([], [], "old-school")
        );
        expect(getByText("Illegal")).toBeTruthy();
        expect(getByText("Maindeck has 0 cards, minimum is 60.")).toBeTruthy();

        fireEvent.click(getByLabelText("Add one Forest"));

        expect(getByText("Maindeck has 1 cards, minimum is 60.")).toBeTruthy();
    });
});

// PR #2320 review B1: the bar's counter classifies by SUBTYPE
// (`countBasicLandCopies`), so its remove gesture must too. Constructed is
// where this is trivially reachable — the search grid adds a card by PRINT id
// (`result-card.tsx`: the edition dropdown's value), and Mountain has 30+ of
// them, every one of which `tryGetDefinition` resolves back to the Mountain
// definition. Matching removal by `cardId` therefore counted those copies,
// enabled the `−` button for them, and removed nothing.
const MOUNTAIN_LEB_PRINT = {
    cardId: "7af9c715-8d72-4eae-b412-fc89138ff588", // a real LEB Mountain PRINT id
    cardName: "Mountain",
};

describe("DeckBuilder — the bar removes exactly what it counted (PR #2320 review B1)", () => {
    it("removes a Mountain added under a non-canonical PRINTING and a bar-added one interchangeably", () => {
        const { container, getByLabelText, getByTestId } = renderBuilder(
            deck([MOUNTAIN_LEB_PRINT], [])
        );

        // The search grid's printing counts toward "Mountain" …
        expect(getByTestId("basic-count-Mountain").textContent).toBe("1");
        const minus = () =>
            getByLabelText("Remove one Mountain") as HTMLButtonElement;
        expect(minus().disabled).toBe(false);

        // … alongside the canonical printing the bar itself adds.
        fireEvent.click(getByLabelText("Add one Mountain"));
        expect(getByTestId("basic-count-Mountain").textContent).toBe("2");

        // Both must come off — an enabled control that silently does nothing
        // is the inverse of the floor the acceptance criteria asks for.
        fireEvent.click(minus());
        fireEvent.click(minus());
        expect(getByTestId("basic-count-Mountain").textContent).toBe("0");
        expect(columnLabelsIn(paneOf(container, /^Maindeck /))).toEqual([]);
        expect(minus().disabled).toBe(true);
    });
});

// The disabled-while-saving acceptance criterion, asserted through the real
// builder rather than by handing the bar a `disabled` prop (PR #2320 review
// NB3). The prop-level test could not see this wiring at all: setting
// `disabled={false}` at the call site left the whole 341-test deckbuilder
// suite green. Constructed's `saving` destructure is new in this slice, so
// nothing else covered it either.
describe("DeckBuilder — Add-Basic bar disabled while a save is in flight (issue #1627)", () => {
    it("disables every add/remove control for the duration of the write", () => {
        vi.useFakeTimers();
        try {
            // A write that never settles: `saving` stays true so the assertion
            // is not a race against the debounce.
            sinks.user.update.mockReturnValueOnce(new Promise(() => {}));
            const { getByLabelText, getByTestId } = renderBuilder(deck([], []));
            const pill = () =>
                getByLabelText("Add one Mountain") as HTMLButtonElement;
            const minus = () =>
                getByLabelText("Remove one Mountain") as HTMLButtonElement;
            const artButton = () =>
                getByLabelText("Choose Mountain art") as HTMLButtonElement;

            fireEvent.click(getByLabelText("Add one Mountain"));
            expect(getByTestId("basic-count-Mountain").textContent).toBe("1");
            // Before the debounce trailing edge nothing is in flight yet.
            expect(pill().disabled).toBe(false);
            expect(minus().disabled).toBe(false);

            act(() => {
                vi.advanceTimersByTime(1000);
            });

            expect(sinks.user.update).toHaveBeenCalledTimes(1);
            expect(pill().disabled).toBe(true);
            expect(minus().disabled).toBe(true);
            expect(artButton().disabled).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});
