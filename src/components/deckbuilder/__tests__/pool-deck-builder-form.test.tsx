// Continuous draft→build seeding tests (ADR 0060, issue #1247): "the
// Arrangement built during the draft carries unchanged into deckbuild."
// Drives `PoolDeckBuilderForm`'s initial working-deck seed for both the
// Sealed path (no Arrangement — the pre-#1247 all-Sideboard default) and the
// Draft path (an Arrangement present, even empty — the continuous
// main-by-default seed via `splitPoolByArrangement`).
import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import {
    render,
    cleanup,
    fireEvent,
    within,
    act,
    waitFor,
} from "@testing-library/react";
import { DragDropManager } from "@dnd-kit/dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dragOnto, installDndJsdomShims } from "./dragHarness";
import { cardsIn, columnLabelsIn, paneOf } from "./zoneQueries";
import {
    ICE_MOUNTAIN_PRINT,
    LEB_MOUNTAIN_PRINT,
    storedBasicLandArt,
} from "./basicLandPrintRows";
import PoolDeckBuilderForm from "../pool-deck-builder-form";

const navigate = vi.fn();
const createMock = vi.fn().mockResolvedValue("deck-1");
const useMutationMock = vi.fn();
// The Pool Arrangement sink, mocked at the HOOK rather than at `useMutation`
// so it stays distinguishable from the deck-row mutations above (every
// `useMutation` call in this file returns the same stub).
const setColumnMock = vi.hoisted(() => vi.fn().mockResolvedValue(null));

// Auto-Build's one-shot query (issue #9976) needs `useConvex`, which this file's
// `convex/react` mock does not carry; the hook is not what these tests drive.
vi.mock("~/hooks/useAutoBuildMyDeck", () => ({
    useAutoBuildMyDeck: () => ({
        run: async () => null,
        pending: false,
        error: null,
    }),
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
vi.mock("~/hooks/useBasicLandArtPreference", async () => ({
    useBasicLandArtPreference: (
        await import("~/components/deckbuilder/__tests__/basicLandPrintRows")
    ).useBasicLandArtPreferenceStub,
}));
vi.mock("~/lib/useBasicLandPreferenceRows", async () => ({
    useBasicLandPreferenceRows: (
        await import("~/components/deckbuilder/__tests__/basicLandPrintRows")
    ).useBasicLandPreferenceRowsStub,
}));

vi.mock("@tanstack/react-router", () => ({
    useNavigate: () => navigate,
}));

vi.mock("~/hooks/useLimitedEvent", () => ({
    useLimitedEventMutations: () => ({
        setPoolArrangementEntry: setColumnMock,
    }),
}));

// The print resolver's `cardPrints` rows (issue #5550): loaded by default; a
// test that needs the loading window overrides it for one render.
const useQueryLoading = vi.hoisted(() => ({ value: false }));
vi.mock("convex/react", async () => {
    const { getByPrintIdsStub } =
        await import("~/components/deckbuilder/__tests__/basicLandPrintRows");
    return {
        useMutation: (...args: unknown[]) => useMutationMock(...args),
        useQuery: (query: unknown, args: unknown) =>
            useQueryLoading.value ? undefined : getByPrintIdsStub(query, args),
    };
});

vi.mock("@convex/_generated/api", () => {
    const apiProxy: unknown = new Proxy({}, { get: () => apiProxy });
    return { api: apiProxy };
});

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    // Grouping/Ordering are per-USER preferences (issue #1620's
    // `deckViewPrefs` seam), so a test that drives a control leaks its choice
    // into every LATER mount in this file — which is exactly what a fresh
    // mount is supposed to pick up. Cleared file-wide so no test's seed
    // depends on which tests ran before it.
    window.localStorage.clear();
    storedBasicLandArt.value = {};
});

// Real registry ids — the shared surface groups via the card registry.
const BOLT_ID = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a"; // Lightning Bolt (MV 1)
const PLAINS_ID = "b1623d57-4729-4796-b3f7-f1837a05c6ed"; // Plains (land)

const POOL = [
    { scryfallId: "s1", cardId: BOLT_ID, cardName: "Lightning Bolt" },
    { scryfallId: "s2", cardId: PLAINS_ID, cardName: "Plains" },
];

// Both zones populated (issue #11656: an EMPTY zone draws no controls and no
// columns): a Draft seat whose Arrangement sideboards the first two cards,
// leaving the third (a second Bolt) in the Maindeck.
const POOL_SPLIT = [
    ...POOL,
    { scryfallId: "s3", cardId: BOLT_ID, cardName: "Lightning Bolt" },
];
const SPLIT_ARRANGEMENT = [
    { poolIndex: 0, sideboard: true },
    { poolIndex: 1, sideboard: true },
];

function setup() {
    // Neither `create` nor `update` fires during initial render — the exact
    // function returned doesn't matter for these seeding assertions.
    useMutationMock.mockReturnValue(createMock);
}

describe("PoolDeckBuilderForm — default deck name from the Limited Origin (ADR 0106 §6, issue #5393)", () => {
    it("names a new cube-draft deck 'Vintage Cube Draft'", () => {
        setup();
        const { getByDisplayValue } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="draft"
                packSlots={["vintage-cube", "vintage-cube", "vintage-cube"]}
                poolArrangement={[]}
            />
        );
        expect(getByDisplayValue("Vintage Cube Draft")).toBeTruthy();
    });

    it("names a new Sealed deck after its set: 'Limited Edition Alpha Sealed'", () => {
        setup();
        const { getByDisplayValue } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        expect(getByDisplayValue("Limited Edition Alpha Sealed")).toBeTruthy();
    });
});

describe("PoolDeckBuilderForm — continuous draft→build seed (ADR 0060, issue #1247)", () => {
    it("Sealed (eventType 'sealed'): every Pool card still starts in the Sideboard — the pre-#1247 default, unchanged", () => {
        setup();
        const { getByText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        expect(getByText(/^Maindeck 0/)).toBeTruthy();
        expect(getByText(/^Pool \(Sideboard\) 2/)).toBeTruthy();
    });

    it("Draft with an untouched (empty) Arrangement: every Pool card is ALREADY in the Maindeck — the continuous 'Pool IS the working deck' seed", () => {
        setup();
        const { getByText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        expect(getByText(/^Maindeck 2/)).toBeTruthy();
        expect(getByText(/^Pool \(Sideboard\) 0/)).toBeTruthy();
    });

    it("Draft with a recorded sideboard move: the Arrangement's split carries over exactly", () => {
        setup();
        const { getByText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={[{ poolIndex: 1, sideboard: true }]}
            />
        );
        expect(getByText(/^Maindeck 1/)).toBeTruthy();
        expect(getByText(/^Pool \(Sideboard\) 1/)).toBeTruthy();
    });

    it("an existingDeck always wins regardless of poolArrangement", () => {
        setup();
        const { getByText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={{
                    kind: "user",
                    userDeckId: "deck-1" as never,
                    presetId: "deck-1",
                    name: "Saved Deck",
                    format: "limited",
                    colors: ["R"],
                    cards: [
                        {
                            cardId: BOLT_ID,
                            cardName: "Lightning Bolt",
                            definitionId: BOLT_ID,
                        },
                    ],
                    sideboard: [
                        {
                            cardId: PLAINS_ID,
                            cardName: "Plains",
                            definitionId: PLAINS_ID,
                        },
                    ],
                    featuredCardId: null,
                    isLegal: true,
                    reasons: [],
                }}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        expect(getByText(/^Maindeck 1/)).toBeTruthy();
        expect(getByText(/^Pool \(Sideboard\) 1/)).toBeTruthy();
    });
});

// Draft-phase manual COLUMN arrangement carries over into the deckbuilder's
// starting layout (issue #1575 AC3) — and, because the form reads the LIVE
// seat Pool Arrangement, the same rendering is what a page reload produces
// (AC2). Bolt is MV 1 by default; the Arrangement pins it to MV 6.
describe("PoolDeckBuilderForm — draft column arrangement carry-over (issue #1575)", () => {
    it("renders a Maindeck card under the manual column its Pool Arrangement recorded, not its auto column", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={[{ poolIndex: 0, column: 6 }]}
            />
        );
        const mv6 = container.querySelector(
            '[data-column="mv:6"]'
        ) as HTMLElement;
        const mv1 = container.querySelector(
            '[data-column="mv:1"]'
        ) as HTMLElement;
        expect(mv6).toBeTruthy();
        expect(
            within(mv6).getByTitle(/Move Lightning Bolt to Sideboard/)
        ).toBeTruthy();
        // ...and it is NOT in its auto MV 1 column.
        expect(
            within(mv1).queryByTitle(/Move Lightning Bolt to Sideboard/)
        ).toBeNull();
    });
});

// ────────────────────────────────────────────────────────────────────────────
// Per-copy Pin identity under a zone move (issue #1626, PR #2318 review B1)
// ────────────────────────────────────────────────────────────────────────────
//
// The Pin key of one physical copy must be an IDENTITY the copy carries, not a
// value re-derived on every render by counting positions in `deck.cards` — an
// array that renumbers on every Maindeck⇄Sideboard move. The first shipped
// attempt derived it as `poolIndexForCopy(pool, cardId, ordinalInZone)`, so
// sideboarding any copy of a card re-associated every REMAINING copy's Pin
// with a different physical card: the Pin silently detached from the view.
//
// Everything below drives the REAL form through the REAL shell and reads the
// REAL rendered columns — a hand-built pin map would mask exactly the
// derivation under test.
const THREE_BOLTS = [
    { scryfallId: "b1", cardId: BOLT_ID, cardName: "Lightning Bolt" },
    { scryfallId: "b2", cardId: BOLT_ID, cardName: "Lightning Bolt" },
    { scryfallId: "b3", cardId: BOLT_ID, cardName: "Lightning Bolt" },
];

/** Tiles rendered in one Column of one pane, as clickable elements. */
function tilesIn(pane: HTMLElement, columnId: string): HTMLElement[] {
    const column = pane.querySelector(`[data-column="${columnId}"]`);
    expect(column, `no column ${columnId} rendered`).toBeTruthy();
    return [...column!.querySelectorAll("[role=button][title]")].map(
        (el) => el as HTMLElement
    );
}

describe("PoolDeckBuilderForm — per-copy Pin identity survives a zone move (issue #1626, review B1)", () => {
    it("a Pin stays with its own physical copy when a DIFFERENT copy is sideboarded", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={THREE_BOLTS}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                // The THIRD Bolt (poolIndex 2) is pinned to MV 6.
                poolArrangement={[{ poolIndex: 2, pins: { mv: "mv:6" } }]}
            />
        );
        const main = () => paneOf(container, /^Maindeck/);
        expect(cardsIn(main(), "mv:6")).toHaveLength(1);
        expect(cardsIn(main(), "mv:1")).toHaveLength(2);

        // Sideboard one of the UNPINNED copies (a click on a tile sitting in
        // the auto MV 1 column).
        fireEvent.click(tilesIn(main(), "mv:1")[0]);

        expect(cardsIn(main(), "mv:1")).toHaveLength(1);
        // The pinned copy never moved, so MV 6 still holds it.
        expect(cardsIn(main(), "mv:6")).toHaveLength(1);
        expect(
            cardsIn(paneOf(container, /^Pool \(Sideboard\)/), "mv:1")
        ).toHaveLength(1);
    });

    it("sideboards the COPY that was clicked — a Pin is never re-associated with a copy that stayed", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={THREE_BOLTS}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                // The SECOND Bolt (poolIndex 1) is pinned to MV 6.
                poolArrangement={[{ poolIndex: 1, pins: { mv: "mv:6" } }]}
            />
        );
        const main = () => paneOf(container, /^Maindeck/);
        expect(cardsIn(main(), "mv:6")).toHaveLength(1);

        // Click the PINNED copy: it is the one that must leave the Maindeck.
        fireEvent.click(tilesIn(main(), "mv:6")[0]);

        // MV 6 empties because the only pinned copy left the zone — no
        // surviving copy inherits its Pin.
        expect(cardsIn(main(), "mv:6")).toHaveLength(0);
        expect(cardsIn(main(), "mv:1")).toHaveLength(2);
    });

    it("re-attaches Pins to physical copies when a SAVED deck is reopened (the pinned copy is the one in the Maindeck)", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={THREE_BOLTS}
                existingDeck={{
                    kind: "user",
                    userDeckId: "deck-1" as never,
                    presetId: "deck-1",
                    name: "Saved Deck",
                    format: "limited",
                    colors: ["R"],
                    cards: [
                        {
                            cardId: BOLT_ID,
                            cardName: "Lightning Bolt",
                            definitionId: BOLT_ID,
                        },
                        {
                            cardId: BOLT_ID,
                            cardName: "Lightning Bolt",
                            definitionId: BOLT_ID,
                        },
                    ],
                    sideboard: [
                        {
                            cardId: BOLT_ID,
                            cardName: "Lightning Bolt",
                            definitionId: BOLT_ID,
                        },
                    ],
                    featuredCardId: null,
                    isLegal: true,
                    reasons: [],
                }}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={[{ poolIndex: 2, pins: { mv: "mv:6" } }]}
            />
        );
        const main = paneOf(container, /^Maindeck/);
        // A saved deck stores card ids only, so which of the three physical
        // Bolts sits in the Maindeck is re-derived — and the derivation must
        // put the PINNED copy there, or the Pin is invisible after a reload.
        expect(cardsIn(main, "mv:6")).toHaveLength(1);
        expect(cardsIn(main, "mv:1")).toHaveLength(1);
    });
});

// Per-zone Grouping/Ordering controls (issue #1624) — the Limited builder is
// the SECOND declared variant (`DeckBuilderShell`, issue #1623), so the
// controls and the round-trip guarantee must hold here too, not only in
// Constructed.
describe("PoolDeckBuilderForm — per-zone Grouping/Ordering controls (issue #1624)", () => {
    afterEach(() => {
        window.localStorage.clear();
    });

    it("both zones carry their own Grouping and Ordering controls", () => {
        setup();
        const { getByLabelText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL_SPLIT}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={SPLIT_ARRANGEMENT}
            />
        );
        expect(
            (getByLabelText("Maindeck grouping") as HTMLSelectElement).value
        ).toBe("mv");
        expect(
            (getByLabelText("Maindeck ordering") as HTMLSelectElement).value
        ).toBe("name");
        expect(
            (getByLabelText("Pool (Sideboard) grouping") as HTMLSelectElement)
                .value
        ).toBe("mv");
        expect(
            (getByLabelText("Pool (Sideboard) ordering") as HTMLSelectElement)
                .value
        ).toBe("name");
    });

    it("changing the Maindeck's Grouping leaves the Sideboard's own Grouping untouched", () => {
        setup();
        const { getByLabelText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL_SPLIT}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={SPLIT_ARRANGEMENT}
            />
        );
        fireEvent.change(getByLabelText("Maindeck grouping"), {
            target: { value: "color" },
        });
        expect(
            (getByLabelText("Maindeck grouping") as HTMLSelectElement).value
        ).toBe("color");
        expect(
            (getByLabelText("Pool (Sideboard) grouping") as HTMLSelectElement)
                .value
        ).toBe("mv");
    });

    // The Pool Sideboard's OWN controls, driven for real (issue #1624 review
    // finding F2). "The Maindeck changed and the Sideboard did not" is
    // satisfied vacuously by a Sideboard control that does nothing at all —
    // these two are the positive half. The split seat gives both zones cards to column.
    it("changing the SIDEBOARD's Grouping to Colour re-columns the Pool (Sideboard), leaving the Maindeck untouched", () => {
        setup();
        const { container, getByLabelText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL_SPLIT}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={SPLIT_ARRANGEMENT}
            />
        );
        // Pane drop model, so only NON-EMPTY columns render: under `mv`
        // that is Lands (Plains) + MV 1 (Bolt).
        expect(
            columnLabelsIn(paneOf(container, /^Pool \(Sideboard\) /))
        ).toEqual(["Lands", "MV 1"]);

        fireEvent.change(getByLabelText("Pool (Sideboard) grouping"), {
            target: { value: "color" },
        });

        expect(
            columnLabelsIn(paneOf(container, /^Pool \(Sideboard\) /))
        ).toEqual(["Lands", "Red"]);
        expect(
            cardsIn(paneOf(container, /^Pool \(Sideboard\) /), "color:R")
        ).toEqual(["Lightning Bolt"]);

        // The Maindeck never asked for this change — still the Mana-Value
        // ladder, still its own Grouping.
        expect(
            (getByLabelText("Maindeck grouping") as HTMLSelectElement).value
        ).toBe("mv");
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

    it("changing the SIDEBOARD's Ordering resequences the Pool (Sideboard)'s own column", () => {
        setup();
        const { container, getByLabelText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL_SPLIT}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={SPLIT_ARRANGEMENT}
            />
        );

        // Grouping `none` collapses the zone into its single "All" column, so
        // any resequencing observed there is the Ordering axis and nothing
        // else.
        fireEvent.change(getByLabelText("Pool (Sideboard) grouping"), {
            target: { value: "none" },
        });
        expect(
            cardsIn(paneOf(container, /^Pool \(Sideboard\) /), "all")
        ).toEqual(["Lightning Bolt", "Plains"]);

        fireEvent.change(getByLabelText("Pool (Sideboard) ordering"), {
            target: { value: "mv" },
        });

        // Same single column, same two cards — only the SEQUENCE changed
        // (Plains' Mana Value 0 sorts before Bolt's 1).
        expect(
            columnLabelsIn(paneOf(container, /^Pool \(Sideboard\) /))
        ).toEqual(["All"]);
        expect(
            cardsIn(paneOf(container, /^Pool \(Sideboard\) /), "all")
        ).toEqual(["Plains", "Lightning Bolt"]);

        // The Maindeck kept its own Ordering.
        expect(
            (getByLabelText("Maindeck ordering") as HTMLSelectElement).value
        ).toBe("name");
    });
});

// Issue #1624 review finding F1. The Maindeck is `dropModel: "columns"`, so
// every Column the Grouping control generates is a live drop target that
// highlights and accepts a drag. Before the fix, the resulting Column id was
// squeezed back through the `mv`-only legacy shim at the call site, which
// returned `undefined` for a `color:`/`type:`/`custom:` id — so the mutation
// was never called and the drop did nothing at all. This drives the whole
// path: the REAL Grouping `<select>`, the REAL surface's droppable registry,
// a REAL drag, and the REAL `handlePin` → mutation seam.
describe("PoolDeckBuilderForm — a column drag persists under EVERY Grouping (issue #1624)", () => {
    beforeAll(installDndJsdomShims);

    /** A Draft seat with an untouched Arrangement: every Pool card is already
     *  in the Maindeck, and the Sideboard is empty (so a card's tile is
     *  unambiguous by title). */
    function renderDraftSeat() {
        setup();
        const manager = new DragDropManager();
        const rendered = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={[]}
                manager={manager}
            />
        );
        return { manager, ...rendered };
    }

    it("under the default Mana-Value Grouping (the pre-#1624 path, unchanged)", async () => {
        const { manager, container, getByTitle } = renderDraftSeat();
        await dragOnto(
            manager,
            getByTitle(/Move Lightning Bolt to Sideboard/),
            container.querySelector('[data-column="mv:6"]')!
        );
        expect(setColumnMock).toHaveBeenCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            column: "mv:6",
        });
    });

    it("under Grouping Colour — the drop target the control newly made reachable", async () => {
        const { manager, container, getByTitle, getByLabelText } =
            renderDraftSeat();
        fireEvent.change(getByLabelText("Maindeck grouping"), {
            target: { value: "color" },
        });
        await dragOnto(
            manager,
            getByTitle(/Move Lightning Bolt to Sideboard/),
            container.querySelector('[data-column="color:W"]')!
        );
        expect(setColumnMock).toHaveBeenCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            column: "color:W",
        });
    });

    // Grouping `type` generates one Column per type PRESENT plus Lands, so
    // this Pool's ladder is Lands + Instant — parking Bolt in the Lands
    // Column is the cross-column move available here (column placement is
    // player organisation, not a rules statement — issue #1573).
    it("under Grouping Type", async () => {
        const { manager, container, getByTitle, getByLabelText } =
            renderDraftSeat();
        fireEvent.change(getByLabelText("Maindeck grouping"), {
            target: { value: "type" },
        });
        await dragOnto(
            manager,
            getByTitle(/Move Lightning Bolt to Sideboard/),
            container.querySelector('[data-column="type:lands"]')!
        );
        expect(setColumnMock).toHaveBeenCalledWith({
            eventId: "event-1",
            poolIndex: 0,
            column: "type:lands",
        });
    });
});

describe("PoolDeckBuilderForm — Grouping round-trip preserves the Pool Arrangement Pin (issue #1624)", () => {
    afterEach(() => {
        window.localStorage.clear();
    });

    it("flipping Grouping to Colour and back to Mana Value keeps the Pool Arrangement's Pin exactly", () => {
        setup();
        const { container, getByLabelText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={[{ poolIndex: 0, column: 6 }]}
            />
        );
        expect(
            within(container.querySelector('[data-column="mv:6"]')!).getByTitle(
                /Move Lightning Bolt to Sideboard/
            )
        ).toBeTruthy();

        fireEvent.change(getByLabelText("Maindeck grouping"), {
            target: { value: "color" },
        });
        expect(
            within(
                container.querySelector('[data-column="color:R"]')!
            ).getByTitle(/Move Lightning Bolt to Sideboard/)
        ).toBeTruthy();

        fireEvent.change(getByLabelText("Maindeck grouping"), {
            target: { value: "mv" },
        });
        const mv6 = container.querySelector(
            '[data-column="mv:6"]'
        ) as HTMLElement;
        const mv1 = container.querySelector(
            '[data-column="mv:1"]'
        ) as HTMLElement;
        expect(
            within(mv6).getByTitle(/Move Lightning Bolt to Sideboard/)
        ).toBeTruthy();
        expect(
            within(mv1).queryByTitle(/Move Lightning Bolt to Sideboard/)
        ).toBeNull();
    });
});

// All-five-basics-always-offered + autosave wiring (issue #1576).
const MOUNTAIN_ID = "eace2c85-976c-425e-9800-5a6ccbd91b56"; // catalogue Mountain

describe("PoolDeckBuilderForm — Add Basic bar (issue #1576)", () => {
    it("offers all five basics for a Pool with no basics at all (Vintage-Cube-style seat), adds to the Maindeck, and persists through the autosave path", async () => {
        setup();
        const { getByText, getByLabelText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={[
                    {
                        scryfallId: "s1",
                        cardId: BOLT_ID,
                        cardName: "Lightning Bolt",
                    },
                ]}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );

        // All five buttons render even though the Pool opened no basics.
        for (const subtype of [
            "Plains",
            "Island",
            "Swamp",
            "Mountain",
            "Forest",
        ]) {
            expect(getByLabelText(`Add one ${subtype}`)).toBeTruthy();
        }

        expect(getByText(/^Maindeck 0/)).toBeTruthy();
        fireEvent.click(getByLabelText("Add one Mountain"));
        expect(getByText(/^Maindeck 1/)).toBeTruthy();

        // Unmount triggers the flush-on-unmount effect cleanup, driving the
        // debounced autosave immediately rather than waiting out the timer.
        cleanup();

        expect(createMock).toHaveBeenCalledTimes(1);
        const payload = createMock.mock.calls[0][0] as {
            cards: { cardId: string; cardName: string }[];
        };
        expect(payload.cards).toEqual([
            { cardId: MOUNTAIN_ID, cardName: "Mountain" },
        ]);
    });
});

describe("PoolDeckBuilderForm — basic-land art read from the per-user preference (issue #10462)", () => {
    it("a stored Mountain printing is the one the bar adds", () => {
        setup();
        storedBasicLandArt.value = { Mountain: LEB_MOUNTAIN_PRINT };
        const { getByLabelText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={[
                    {
                        scryfallId: "s1",
                        cardId: BOLT_ID,
                        cardName: "Lightning Bolt",
                    },
                ]}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        fireEvent.click(getByLabelText("Add one Mountain"));
        cleanup();

        expect(createMock).toHaveBeenCalledTimes(1);
        const payload = createMock.mock.calls[0][0] as {
            cards: { cardId: string; cardName: string }[];
        };
        expect(payload.cards).toEqual([
            { cardId: LEB_MOUNTAIN_PRINT, cardName: "Mountain" },
        ]);
    });
});

// Issue #2056 defect 3: the route-level surface must claim the shell's
// REMAINING height (`flex-1 min-h-0`), not a whole extra viewport (`h-dvh`)
// — the shell (`app-shell.tsx`) already owns `min-h-dvh`, and stacking a
// second full-viewport claim under its header band made the document 112px
// taller than the viewport (measured at 852x303), pushing the Save bar and
// legality panel off-screen.
describe("PoolDeckBuilderForm — root surface height (issue #2056 defect 3)", () => {
    it("claims the remaining flex height (flex-1 min-h-0), never a hard h-dvh", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        const root = container.firstElementChild as HTMLElement;
        const classes = root.className.split(/\s+/);
        expect(classes).toContain("flex-1");
        expect(classes).toContain("min-h-0");
        expect(classes).not.toContain("h-dvh");
    });
});

// Issue #2056 defect 2: on a short viewport (852x303 baseline, <=500px
// tall), the header band's padding and title size must shrink under the
// `short-viewport:` variant (`max-height: 500px`, defined once in
// `index.css`) so the chrome stops eating the majority of the viewport.
// jsdom doesn't evaluate media queries, so this asserts the CLASS is
// present on the right elements rather than a resolved pixel height — the
// actual "chrome <= 30% of the viewport" measurement needs a browser pass.
//
// Defect 3 AMPLIFICATION (browser-measured on this branch at 852x277,
// post-fix): shrinking the header/legality bands wasn't enough — their
// COMBINED chrome (169px) still exceeded what `<main>` had left (165px),
// so `PoolDeckbuilderSurface` (no floor, `overflow-hidden` triggers CSS's
// automatic-minimum-size-zero exception) collapsed to a measured 0px ("no
// pane has clientHeight: 0" / "at least one row of tiles" both failed).
// The header and legality bands now HIDE entirely under short-viewport
// (rather than merely shrinking) and fold into `SaveDeckBar`'s single row
// instead — see `save-deck-bar.tsx`'s `onBack`/`legality` props.
describe("PoolDeckBuilderForm — short-viewport chrome treatment (issue #2056 defects 2 & 3)", () => {
    it("the header band still hides entirely under short-viewport — Stats (issue #1631) is a FOLDABLE action, not a control", () => {
        // Review finding F1 (PR #2324 fixup): a first pass put the Stats
        // button in `headerActions`, which flips `DeckBuilderHeader`'s
        // `carriesControls` rule and makes the band compact instead of
        // hiding — handing #2056's reclaimed ~39px back to the chrome on the
        // exact route (`/limited/$eventId/build`, landscape phone) whose bug
        // report was measured with only ~4px of slack. Stats is wired
        // through `headerFoldableActions` instead, which deliberately does
        // NOT flip `carriesControls`, so this builder's header — which
        // carries no other controls — keeps hiding exactly as #2056 shipped
        // it. Stats itself is not lost: its compact twin lives in
        // `SaveDeckBar`'s short-viewport row (asserted below).
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        const header = container.querySelector("h1")!.parentElement!;
        const classes = header.className.split(/\s+/);
        expect(classes).toContain("short-viewport:hidden");
    });

    it("Stats stays reachable at short viewport via SaveDeckBar's folded, compact twin of the header button", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        const form = container.querySelector("form")!;
        const foldedStats = within(form).getByRole("button", {
            name: "Stats",
        });
        const wrapper = foldedStats.parentElement as HTMLElement;
        expect(wrapper.className.split(/\s+/)).toEqual(
            expect.arrayContaining(["hidden", "short-viewport:inline-flex"])
        );

        // Issue #1631 fixup R-F6: the twin must actually be compact, not
        // merely documented as such. Without a `short-viewport:` override it
        // renders at the base `size="sm"` padding (py-1.5, ~30px tall) —
        // taller than every other control in this row (Back is `xs`,
        // Delete/Done/the name input all carry `short-viewport:py-1`,
        // ~26px), handing back roughly the same ~4px of chrome the #2056
        // budget this row exists to protect was short by. Matching
        // Delete/Done's own override keeps it at that ~26px ceiling instead.
        expect(foldedStats.className.split(/\s+/)).toEqual(
            expect.arrayContaining([
                "short-viewport:py-1",
                "short-viewport:px-2",
            ])
        );

        // It is the SAME real toolbar affordance, not a stand-in — clicking
        // it opens the actual Stats dialog.
        fireEvent.click(foldedStats);
        expect(container.ownerDocument.body.textContent).toContain(
            "Deck Statistics"
        );
    });

    it("the legality panel band hides itself entirely under short-viewport — its content moves into SaveDeckBar's compact chip instead", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        const legalityBand =
            container.querySelector('[role="status"]')!.parentElement!;
        expect(legalityBand.className.split(/\s+/)).toContain(
            "short-viewport:hidden"
        );
    });

    it("SaveDeckBar's row carries a short-viewport-only Back button and legality chip so the two hidden bands' functionality survives", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        const form = container.querySelector("form")!;
        const backButtons = within(form).getAllByText("← Back to Event");
        const shortViewportBack = backButtons.find((el) =>
            el.className.split(/\s+/).includes("short-viewport:inline-flex")
        );
        expect(shortViewportBack).toBeTruthy();

        const chipWrapper = form.querySelector(
            "span.hidden.short-viewport\\:inline-flex"
        );
        expect(chipWrapper).toBeTruthy();
    });

    it("PoolDeckbuilderSurface keeps a min-height floor tied to the SAME floored card size defect 1 fixed, so it cannot collapse to 0", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        const surfaceRoot = container.querySelector(
            '[style*="--card-base"]'
        ) as HTMLElement;
        expect(surfaceRoot).toBeTruthy();
        // jsdom's CSSOM (`cssstyle`) doesn't round-trip a `calc()` nesting
        // `min()`/`max()` faithfully — it numerically folds the `* 7 / 5`
        // term and mangles the inner min()/max() commas on read-back, which
        // is a jsdom parsing limitation, not a real-browser one. Assert only
        // that SOME non-empty min-height made it onto the element (the thing
        // that matters for "does not collapse") here; the exact expression
        // is pinned as a source-text assertion below instead, following the
        // same jsdom-can't-verify-this precedent as `deck-builder-height.test.ts`.
        expect(surfaceRoot.style.minHeight).not.toBe("");
    });
});

// Review finding F2 (PR #2324 fixup): the pre-existing "Maindeck only" test
// on `DeckStatsButton` itself only ever proved the COMPONENT'S contract —
// it stood a sideboarded card in by simply omitting it from the
// `mainCards` prop, never touching a real wrapper. The wrapper is the only
// place the criterion can actually break (it decides which zone's array
// becomes `mainCards`), and mutation M6 proved it was unguarded there:
// pointing both wrappers at `[...deck.cards, ...deck.sideboard]` left the
// entire suite green.
describe("PoolDeckBuilderForm — Stats reflects the Maindeck only (issue #1631 fixup F2)", () => {
    it("a Pool card sitting in the Sideboard moves no Stats number", () => {
        setup();
        const { getAllByRole, getAllByText, getByText, queryByText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        // Sealed seeds EVERY Pool card (Lightning Bolt, an Instant; Plains,
        // a land) into the Sideboard, none into the Maindeck. If the wrapper
        // fed Stats the Sideboard too, Lightning Bolt's Instant type and its
        // {R} pip would show up; if it correctly feeds only the (empty)
        // Maindeck, every section reports empty.
        const [statsButton] = getAllByRole("button", { name: "Stats" });
        fireEvent.click(statsButton);

        expect(getAllByText("No cards in the Maindeck yet.")).toHaveLength(2); // Types AND Subtypes lists
        expect(
            getByText("No coloured mana costs or sources in the Maindeck yet.")
        ).toBeTruthy();
        expect(queryByText("Instant")).toBeNull();
        expect(queryByText("Land")).toBeNull();
    });
});

// jsdom's CSSOM mangles a `calc()` that nests `min()`/`max()` on read-back
// (see the test above), so the exact minHeight expression is pinned here as
// a source-text assertion instead — legitimate per the same
// jsdom-can't-verify-this precedent `deck-builder-height.test.ts` documents.
describe("DeckBuilderShell — builder pane floor (issue #2056 defect 3 amplification)", () => {
    it("the min-height expression is tied to the variant's declared card base (the SAME floored card size defect 1 fixed), not a second unrelated hardcoded number", () => {
        // Issue #1623 absorbed `pool-deckbuilder-surface.tsx` into the shared
        // `DeckBuilderShell`, so the floor now derives from the view spec the
        // variant declares (`view.cardBase`) rather than a per-surface const.
        const src = readFileSync(
            join(__dirname, "..", "deck-builder-shell.tsx"),
            "utf8"
        );
        expect(src).toContain("`calc(${view.cardBase} * 7 / 5 + 3.5rem)`");
    });
});

// Issue #2056 defect 1: the responsive card-size clamp must carry the
// CARD_MIN_W floor (via `cardBase()`), or a short-and-wide viewport (the
// `dvh` term binding) collapses tiles below legibility (measured 27.3px at
// 852x303). This asserts the emitted `--card-base` CSS var — the thing
// `--card-w`/`--card-h` are computed from — carries the floor, since jsdom
// can't measure a resolved pixel width. Moved here from the retired
// `pool-deckbuilder-surface.test.tsx` (issue #1623): the constant is this
// VARIANT's, so the guard belongs where the variant is mounted.
describe("PoolDeckBuilderForm — card-size floor (issue #2056, unchanged by #2275)", () => {
    it("emits the same --card-base clamp as issue #2056 shipped — wrapped in a max() floor, not a bare min()", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        const surfaceRoot = container.querySelector(
            '[style*="--card-base"]'
        ) as HTMLElement;
        expect(surfaceRoot.style.getPropertyValue("--card-base")).toBe(
            "max(4.5rem, min(7.5rem, 17vw, 9dvh))"
        );
    });
});

// Issue #2275: below 800px of viewport height, `PoolDeckbuilderSurface`'s
// own `minHeight` is a CONSTANT (156.8px, `poolSurfaceMinHeightPx()` in
// `~/lib/cardSizing.ts` proves the math — see `deck-builder-height.test.ts`)
// while the space `<main>` (the shell) actually has left for this route
// keeps shrinking with the viewport. Below ~246px that constant used to win,
// and since nothing absorbed the shortfall except `<main>`'s own fallback
// scrollbar, `SaveDeckBar` — the primary Done action — spilled past the
// bottom of the viewport, exactly the symptom the #2056 fix removed at
// taller viewports.
//
// Chosen fix (branch (b) from the issue): PIN `SaveDeckBar`. Everything that
// can outgrow its box — the header, the basics bar, and above all the pane
// carrying the forced floor — now lives inside its OWN `overflow-y-auto`
// wrapper; `SaveDeckBar` is a plain sibling flex item OUTSIDE it. This is
// deliberately NOT a fix that only holds above/below some specific pixel
// value: it is a structural invariant (a flex sibling outside a `min-h-0
// flex-1 overflow-y-auto` wrapper always renders at its own natural height,
// regardless of how much the wrapper's content overflows), so it holds at
// EVERY viewport height the app supports — jsdom cannot run real layout to
// prove a number, but it CAN prove the DOM shape that makes the number
// irrelevant, which is what this sweep asserts once at each representative
// height band (down to 64px — well under any real device, past which no
// fix restores usability; through the issue's own ~246px measurement; up
// past the 800px floor-vs-scaling boundary `deck-builder-height.test.ts`
// exercises numerically). The fallback-scroll crossover — the height below
// which the WRAPPER now needs its own scrollbar to show the whole pane,
// where before this fix the deficit spilled onto `SaveDeckBar` instead — is
// unchanged from the issue's own ~246px measurement: the pane's floor and
// the surrounding chrome are both untouched by this fix, only what absorbs
// the shortfall is different.
describe("PoolDeckBuilderForm — SaveDeckBar stays reachable regardless of the pane's forced floor (issue #2275)", () => {
    // Height is not an input this component reads (no windowed media-query
    // JS, no ResizeObserver) — the `short-viewport:` variant is a pure CSS
    // media query jsdom never evaluates. So "sweeping viewport heights"
    // here means: at every height in the band, the SAME rendered DOM shape
    // applies, and that shape is what the assertions below pin. There is
    // nothing further to vary per height because the component's output is
    // height-invariant by design — that invariance IS the fix.
    const REPRESENTATIVE_HEIGHTS_PX = [
        64, 150, 200, 245, 246, 247, 300, 500, 800, 1200,
    ];

    it.each(REPRESENTATIVE_HEIGHTS_PX)(
        "at a %ipx-tall viewport, SaveDeckBar's form is NOT inside the pane's scrollable wrapper",
        () => {
            setup();
            const { container } = render(
                <PoolDeckBuilderForm
                    eventId={"event-1" as never}
                    seatIndex={0}
                    pool={POOL}
                    existingDeck={null}
                    eventType="sealed"
                    packSlots={["lea"]}
                    poolArrangement={[]}
                />
            );
            const form = container.querySelector("form")!;
            const scrollWrapper = container.querySelector(".overflow-y-auto")!;
            expect(scrollWrapper).toBeTruthy();
            expect(scrollWrapper.contains(form)).toBe(false);
            cleanup();
        }
    );

    it("the scrollable wrapper contains the pane carrying the forced min-height floor, so its shortfall is absorbed there instead of pushing SaveDeckBar out of the flex column", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        const surfaceRoot = container.querySelector('[style*="--card-base"]')!;
        const scrollWrapper = container.querySelector(".overflow-y-auto")!;
        expect(scrollWrapper.contains(surfaceRoot)).toBe(true);
    });

    it("SaveDeckBar's own wrapper is a shrink-0 sibling of the scrollable wrapper — it never competes for the pane's shortfall", () => {
        setup();
        const { container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        const form = container.querySelector("form")!;
        const saveBarWrapper = form.parentElement!;
        expect(saveBarWrapper.className.split(/\s+/)).toContain("shrink-0");
        const root = container.firstElementChild as HTMLElement;
        expect(Array.from(root.children)).toContain(saveBarWrapper);
    });
});

// The Add-Basic bar, generalised to the shell and given a per-subtype
// counter, a remove gesture floored at zero, and a `+5` step (issue #1627,
// PRD #1617 § "basics bar ships in BOTH builders"). One mounted test covering
// the whole quintet the acceptance criteria calls for — counter, add, remove,
// floor, — through the REAL Limited form, not a hand-built bar.
describe("PoolDeckBuilderForm — Add-Basic bar counter/add/remove/floor (issue #1627)", () => {
    it("counts, adds, removes, floors at zero — all through the real Maindeck", () => {
        setup();
        const { getByText, getByLabelText, getByTestId } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );

        // Starts at zero — POOL's own Basic is a Plains (sitting in the
        // Sideboard by the Sealed default, `defaultWorkingDeck`), not a
        // Mountain — and the remove control for a zero-count subtype is
        // disabled: the floor is visible before anything is ever added.
        expect(getByTestId("basic-count-Mountain").textContent).toBe("0");
        expect(
            (getByLabelText("Remove one Mountain") as HTMLButtonElement)
                .disabled
        ).toBe(true);

        // Click adds one.
        fireEvent.click(getByLabelText("Add one Mountain"));
        expect(getByTestId("basic-count-Mountain").textContent).toBe("1");
        expect(getByText(/^Maindeck 1/)).toBeTruthy();
        expect(
            (getByLabelText("Remove one Mountain") as HTMLButtonElement)
                .disabled
        ).toBe(false);

        // Five more clicks add five more.
        for (let i = 0; i < 5; i++) {
            fireEvent.click(getByLabelText("Add one Mountain"));
        }
        expect(getByTestId("basic-count-Mountain").textContent).toBe("6");
        expect(getByText(/^Maindeck 6/)).toBeTruthy();

        // − removes one.
        fireEvent.click(getByLabelText("Remove one Mountain"));
        expect(getByTestId("basic-count-Mountain").textContent).toBe("5");
        fireEvent.click(getByLabelText("Remove one Mountain"));
        expect(getByTestId("basic-count-Mountain").textContent).toBe("4");

        // Drain the rest via the dedicated − button back to zero.
        for (let i = 0; i < 4; i++) {
            fireEvent.click(getByLabelText("Remove one Mountain"));
        }
        expect(getByTestId("basic-count-Mountain").textContent).toBe("0");
        expect(getByText(/^Maindeck 0/)).toBeTruthy();

        // Floored: the remove control is disabled again, and a further click
        // (or shift-click) is a no-op — the count never goes negative and
        // the Maindeck never gains a stray removal.
        expect(
            (getByLabelText("Remove one Mountain") as HTMLButtonElement)
                .disabled
        ).toBe(true);
        fireEvent.click(getByLabelText("Remove one Mountain"));
        expect(getByTestId("basic-count-Mountain").textContent).toBe("0");
        expect(getByText(/^Maindeck 0/)).toBeTruthy();
    });

    it("adding a basic never touches Pool membership — the Pool-sourced Sideboard count is unaffected", () => {
        setup();
        const { getByText, getByLabelText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        expect(getByText(/^Pool \(Sideboard\) 2/)).toBeTruthy();
        fireEvent.click(getByLabelText("Add one Forest"));
        // The Maindeck gained a card the Sideboard never held — this is not
        // a move, so the Sideboard's Pool-sourced count is untouched.
        expect(getByText(/^Pool \(Sideboard\) 2/)).toBeTruthy();
        expect(getByText(/^Maindeck 1/)).toBeTruthy();
    });

    it("a basic added from the bar lands in the Lands column under EVERY Grouping that has one", () => {
        setup();
        const { getByLabelText, container } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        fireEvent.click(getByLabelText("Add one Mountain"));

        const main = () => paneOf(container, /^Maindeck /);
        expect(cardsIn(main(), "mv:lands")).toEqual(["Mountain"]);

        const grouping = () => getByLabelText("Maindeck grouping");
        fireEvent.change(grouping(), { target: { value: "color" } });
        expect(cardsIn(main(), "color:lands")).toEqual(["Mountain"]);

        // `type` is the third Grouping that generates a Lands Column
        // (`deckLayout.ts` `landsColumn("type")`); `none` deliberately has
        // none (issue #1618). The AC says EVERY Grouping, so stopping at two
        // of the three left one untested (PR #2320 review NB2).
        fireEvent.change(grouping(), { target: { value: "type" } });
        expect(cardsIn(main(), "type:lands")).toEqual(["Mountain"]);
    });
});

// PR #2320 review B1/NB1: the bar's counter classifies by SUBTYPE
// (`countBasicLandCopies`), so its remove gesture must classify by subtype
// too. Matching the removal by `cardId` made the two halves disagree about
// what "a Mountain" is: a Maindeck Mountain under any printing other than the
// ONE id `resolveBasicLandCardIds` resolved was counted, offered an enabled
// `−` button — and never removed. And when both halves DID agree on the id,
// first-match removal took the PINNED Pool copy rather than the unpinned
// copy the bar itself had just appended (NB1), stranding a recorded Column.
const CANONICAL_MOUNTAIN_ID = "eace2c85-976c-425e-9800-5a6ccbd91b56";
// A real LEB Mountain PRINT id. `tryGetDefinition` resolves it back to the
// Mountain definition (whose own id is the canonical one above), which is why
// the subtype counter sees it and an id match does not.
const LEB_MOUNTAIN_PRINT_ID = "7af9c715-8d72-4eae-b412-fc89138ff588";

describe("PoolDeckBuilderForm — the bar removes exactly what it counted (PR #2320 review B1/NB1)", () => {
    it("removes a Mountain the Pool opened under a DIFFERENT printing — no copy is counted but unremovable", () => {
        setup();
        const { getByLabelText, getByTestId } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={[
                    {
                        scryfallId: "m1",
                        cardId: LEB_MOUNTAIN_PRINT_ID,
                        cardName: "Mountain",
                    },
                    {
                        scryfallId: "m2",
                        cardId: CANONICAL_MOUNTAIN_ID,
                        cardName: "Mountain",
                    },
                ]}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );

        // Both printings are Mountains, so the counter reads 2 …
        expect(getByTestId("basic-count-Mountain").textContent).toBe("2");
        const minus = () =>
            getByLabelText("Remove one Mountain") as HTMLButtonElement;
        expect(minus().disabled).toBe(false);

        // … and BOTH must actually come off. An enabled control that silently
        // does nothing is worse than a disabled one: it lies about the floor.
        fireEvent.click(minus());
        expect(getByTestId("basic-count-Mountain").textContent).toBe("1");
        fireEvent.click(minus());
        expect(getByTestId("basic-count-Mountain").textContent).toBe("0");
        expect(minus().disabled).toBe(true);
    });

    it("takes back its OWN copy, never a pinned Pool copy of the same basic (NB1)", () => {
        setup();
        const { container, getByLabelText, getByTestId } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={[
                    {
                        scryfallId: "m1",
                        cardId: CANONICAL_MOUNTAIN_ID,
                        cardName: "Mountain",
                    },
                ]}
                existingDeck={null}
                eventType="draft"
                packSlots={["lea"]}
                // The Pool's own Mountain carries a Column Pin: it is the copy
                // whose removal would strand a recorded arrangement.
                poolArrangement={[{ poolIndex: 0, pins: { mv: "mv:6" } }]}
            />
        );
        const main = () => paneOf(container, /^Maindeck/);
        expect(cardsIn(main(), "mv:6")).toEqual(["Mountain"]);

        fireEvent.click(getByLabelText("Add one Mountain"));
        expect(getByTestId("basic-count-Mountain").textContent).toBe("2");
        expect(cardsIn(main(), "mv:lands")).toEqual(["Mountain"]);

        // "Undo my own click" — the likeliest gesture now that `−` sits one
        // pixel from `+`.
        fireEvent.click(getByLabelText("Remove one Mountain"));

        expect(getByTestId("basic-count-Mountain").textContent).toBe("1");
        // The Pool copy kept its Column; the bar took back the copy it added.
        expect(cardsIn(main(), "mv:6")).toEqual(["Mountain"]);
        expect(cardsIn(main(), "mv:lands")).toEqual([]);
    });
});

// The disabled-while-saving acceptance criterion, asserted through the real
// form rather than by handing the bar a `disabled` prop (PR #2320 review
// NB3) — the prop-level test never reaches this wiring, so removing
// `disabled={saving}` here left the whole suite green.
describe("PoolDeckBuilderForm — Add-Basic bar disabled while a save is in flight (issue #1627)", () => {
    it("disables every add/remove control for the duration of the write", () => {
        vi.useFakeTimers();
        try {
            // A write that never settles: `saving` stays true so the assertion
            // is not a race against the debounce.
            useMutationMock.mockReturnValue(
                vi.fn().mockReturnValue(new Promise(() => {}))
            );
            const { getByLabelText, getByTestId } = render(
                <PoolDeckBuilderForm
                    eventId={"event-1" as never}
                    seatIndex={0}
                    pool={POOL}
                    existingDeck={null}
                    eventType="sealed"
                    packSlots={["lea"]}
                    poolArrangement={[]}
                />
            );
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

            expect(pill().disabled).toBe(true);
            expect(minus().disabled).toBe(true);
            expect(artButton().disabled).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});

// The basic-land art picker ships in BOTH builders (issue #1629, PRD #1617
// § "the basics bar ships in BOTH builders"). Limited's `allowedSets: null`
// (Pool-scoped legality never restricts by set) means the grid is always
// unfiltered here — the interesting Limited-specific behavior is that the
// retroactive rewrite reaches a Pool-sourced Sideboard copy exactly like a
// bar-added Maindeck one, and never touches the Pool's own membership.
describe("PoolDeckBuilderForm — basic-land art picker (issue #1629)", () => {
    afterEach(() => {
        window.localStorage.clear();
    });

    it("offers every printing, unfiltered (Limited: allowedSets null)", () => {
        setup();
        const { getByLabelText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={POOL}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        fireEvent.click(getByLabelText("Choose Mountain art"));
        expect(document.querySelectorAll("button[data-print-id]")).toHaveLength(
            15
        );
    });

    it("rewrites a Pool-sourced Sideboard Mountain AND a bar-added Maindeck one, without touching the Pool's own membership", async () => {
        setup();
        const { getByLabelText, unmount } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={[
                    {
                        scryfallId: "m1",
                        cardId: CANONICAL_MOUNTAIN_ID,
                        cardName: "Mountain",
                    },
                    {
                        scryfallId: "b1",
                        cardId: BOLT_ID,
                        cardName: "Lightning Bolt",
                    },
                ]}
                existingDeck={null}
                eventType="sealed"
                packSlots={["lea"]}
                poolArrangement={[]}
            />
        );
        // Sealed default: both Pool cards start in the Sideboard. Add one
        // Mountain from the bar so the Maindeck holds a copy too.
        fireEvent.click(getByLabelText("Add one Mountain"));

        fireEvent.click(getByLabelText("Choose Mountain art"));
        const target = document.querySelector<HTMLElement>(
            `button[data-print-id="${LEB_MOUNTAIN_PRINT_ID}"]`
        )!;
        const chosenPrintId = target.getAttribute("data-print-id")!;
        fireEvent.click(target);

        unmount();
        await waitFor(() => expect(createMock).toHaveBeenCalled());
        const payload = createMock.mock.calls[0][0] as {
            cards: { cardId: string; cardName: string }[];
            sideboard: { cardId: string; cardName: string }[];
        };
        expect(payload.cards).toEqual([
            { cardId: chosenPrintId, cardName: "Mountain" },
        ]);
        // The Pool-sourced Mountain (Sideboard) was rewritten too; the
        // Pool's OTHER card (Lightning Bolt) is untouched, and the Pool's
        // total membership (2 cards) is unchanged.
        expect(payload.sideboard).toEqual([
            { cardId: chosenPrintId, cardName: "Mountain" },
            // A reprint opened as `b1` is minted per ADR 0140 §5 (issue
            // #5473): `cardId` = the opened print, `definitionId` = canonical.
            {
                cardId: "b1",
                cardName: "Lightning Bolt",
                definitionId: BOLT_ID,
            },
        ]);
    });
});

// Live legality resolves the deck side through the `cardPrints` rows, like
// the server (issue #5550): a Basic re-arted to a reprint by the art picker
// is still a Basic — exempt from the Pool — never a raw Print ID the Pool
// does not grant.
describe("PoolDeckBuilderForm — re-arted basic stays Pool-exempt (issue #5550)", () => {
    afterEach(() => {
        window.localStorage.clear();
        useQueryLoading.value = false;
    });

    it("reads no pool-not-granted reason while the reprint's row is still loading", () => {
        setup();
        useQueryLoading.value = true;
        const { getByLabelText, queryAllByText } = render(
            <PoolDeckBuilderForm
                eventId={"event-1" as never}
                seatIndex={0}
                pool={[
                    {
                        scryfallId: "b1",
                        cardId: BOLT_ID,
                        cardName: "Lightning Bolt",
                    },
                ]}
                existingDeck={null}
                eventType="sealed"
                packSlots={["ice"]}
                poolArrangement={[]}
            />
        );
        // Re-art first, then add: both the rewrite and the bar's add carry
        // the reprint's Print ID.
        fireEvent.click(getByLabelText("Add one Mountain"));
        fireEvent.click(getByLabelText("Choose Mountain art"));
        fireEvent.click(
            document.querySelector<HTMLElement>(
                `button[data-print-id="${ICE_MOUNTAIN_PRINT}"]`
            )!
        );
        fireEvent.click(getByLabelText("Add one Mountain"));
        expect(queryAllByText(/Mountain: not in this seat's Pool/)).toEqual([]);
    });

    it("a non-Alpha Mountain print in the Maindeck reads no pool-not-granted reason", async () => {
        setup();
        const { getByLabelText, queryAllByText, getAllByText, unmount } =
            render(
                <PoolDeckBuilderForm
                    eventId={"event-1" as never}
                    seatIndex={0}
                    pool={[
                        {
                            scryfallId: "b1",
                            cardId: BOLT_ID,
                            cardName: "Lightning Bolt",
                        },
                    ]}
                    existingDeck={null}
                    eventType="sealed"
                    packSlots={["ice"]}
                    poolArrangement={[]}
                />
            );
        fireEvent.click(getByLabelText("Add one Mountain"));
        fireEvent.click(getByLabelText("Choose Mountain art"));
        fireEvent.click(
            document.querySelector<HTMLElement>(
                `button[data-print-id="${ICE_MOUNTAIN_PRINT}"]`
            )!
        );
        expect(queryAllByText(/Mountain: not in this seat's Pool/)).toEqual([]);
        // The panel is live, not blank: the 1-card Maindeck still fails the
        // Limited minimum.
        expect(getAllByText(/minimum is 40/).length).toBeGreaterThan(0);

        // The rewrite really landed on the reprint — the assertion above
        // would pass vacuously on the Alpha print, which always resolved.
        unmount();
        await waitFor(() => expect(createMock).toHaveBeenCalled());
        const payload = createMock.mock.calls[0][0] as {
            cards: { cardId: string }[];
        };
        expect(payload.cards.map((c) => c.cardId)).toEqual([
            ICE_MOUNTAIN_PRINT,
        ]);
    });
});
