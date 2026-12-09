// Manual Columns, delete-only-while-empty, and the layout persisting ON THE
// DECK (ADR 0075 §2/§4, PRD #1617 stories 17–22 and 28, issue #1626).
//
// Mounted on the REAL `DeckBuilder`, for the same reason
// `deck-builder-zones.test.tsx` builds this harness: the column gestures write
// to the builder's own working deck and are read back through the real Column
// Layout engine, so a test that mounts the zone surface with a hand-supplied
// layout would assert on a fixture instead of on the feature. Three module
// mocks (router + the two Convex `useQuery` call sites) are all `DeckBuilder`
// needs; everything the assertions traverse is real.
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";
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
import { COLUMN_DELETE_BLOCKED_REASON } from "~/components/deckbuilder/deck-column-actions";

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
    useQuery: () => undefined,
    // The results grid's preferred-printing save (issue #8755).
    useMutation: () => () => Promise.resolve(null),
}));

import DeckBuilder from "../deck-builder";
import type { LobbyDeck } from "~/lib/deckTypes";
import { getByHint, getAllByHint } from "~/lib/__tests__/hint-queries";

// Real registry ids — every column these land in is the engine's real answer.
const BOLT = {
    cardId: "d573ef03-4730-45aa-93dd-e45ac1dbaf4a",
    cardName: "Lightning Bolt",
}; // MV 1, red instant
const SERRA = {
    cardId: "f8ac5006-91bd-4803-93da-f87cf196dd2f",
    cardName: "Serra Angel",
}; // MV 5, white creature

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
    sideboard: (typeof BOLT)[] = [],
    layout?: LobbyDeck["layout"]
): LobbyDeck {
    return {
        id: "deck-1",
        name: "Test Deck",
        format: "freeform",
        colors: [],
        cards,
        sideboard,
        layout,
    } as unknown as LobbyDeck;
}

function renderBuilder(
    initialDeck: LobbyDeck | null = deck(),
    manager?: DragDropManager,
    kind: "user" | "preset" = "user"
) {
    return render(
        <DeckBuilder
            kind={kind}
            initialDeck={initialDeck}
            initialIdentity="deck-1"
            initialDeckList={[]}
            sinks={sinks as never}
            onClose={() => {}}
            manager={manager}
        />
    );
}

/** Adds a manual Column through the real affordance. */
function addColumn(
    rendered: ReturnType<typeof render>,
    label: string,
    zone = "Maindeck"
) {
    fireEvent.click(rendered.getByLabelText(`Add ${zone} column`));
    fireEvent.change(rendered.getByLabelText(`New ${zone} column name`), {
        target: { value: label },
    });
    fireEvent.click(rendered.getByLabelText(`Create ${zone} column`));
}

function mainPane(container: HTMLElement) {
    return paneOf(container, /^Maindeck /);
}

beforeAll(installDndJsdomShims);
beforeEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
});

describe("a new deck seeded with the lobby's Format filter", () => {
    async function savedFormat(defaultFormat: "limited" | "premodern") {
        sinks.user.create.mockClear();
        const onClose = vi.fn();
        const { getByLabelText, getByRole } = render(
            <DeckBuilder
                kind="user"
                mode="create"
                defaultFormat={defaultFormat}
                initialDeck={null}
                initialIdentity={null}
                initialDeckList={[]}
                sinks={sinks as never}
                onClose={onClose}
            />
        );
        fireEvent.click(getByLabelText("Add one Mountain"));
        fireEvent.click(getByRole("button", { name: "Done" }));
        await waitFor(() => expect(onClose).toHaveBeenCalled());
        return sinks.user.create.mock.calls[0][0].format;
    }

    it("keeps a Format the builder can create", async () => {
        expect(await savedFormat("premodern")).toBe("premodern");
    });

    it("saves Freeform from a Limited seed, which only an Event can create", async () => {
        expect(await savedFormat("limited")).toBe("freeform");
    });
});

describe("a save the server refuses", () => {
    function renderEditedDeck() {
        const onClose = vi.fn();
        sinks.user.update.mockRejectedValueOnce(
            Object.assign(new Error("Server Error"), {
                data: "Cannot add cards outside this deck's Pool.",
            })
        );
        const rendered = render(
            <DeckBuilder
                kind="user"
                initialDeck={deck()}
                initialIdentity="deck-1"
                initialDeckList={[]}
                sinks={sinks as never}
                onClose={onClose}
            />
        );
        fireEvent.change(rendered.getByLabelText("Deck name"), {
            target: { value: "Renamed" },
        });
        return { ...rendered, onClose };
    }

    it("keeps Done on the screen and names the refusal", async () => {
        const { getByRole, findByRole, onClose } = renderEditedDeck();
        fireEvent.click(getByRole("button", { name: "Done" }));
        const alert = await findByRole("alert");
        expect(alert.textContent).toContain(
            "Cannot add cards outside this deck's Pool."
        );
        expect(onClose).not.toHaveBeenCalled();
        fireEvent.click(getByRole("button", { name: "Leave without saving" }));
        expect(onClose).toHaveBeenCalledWith("deck-1");
    });

    it("writes the same edit again on the next Done", async () => {
        const { getByRole, findByRole, onClose } = renderEditedDeck();
        fireEvent.click(getByRole("button", { name: "Done" }));
        await findByRole("alert");
        fireEvent.click(getByRole("button", { name: "Done" }));
        await waitFor(() => expect(onClose).toHaveBeenCalledWith("deck-1"));
        expect(sinks.user.update.mock.lastCall?.[1]).toMatchObject({
            name: "Renamed",
        });
    });
});

describe("an alternate printing in the deck (issue #8387)", () => {
    const PRINT = "aaaaaaaa-0000-4000-8000-000000000001";

    it.each([
        ["its `definitionId`", { definitionId: BOLT.cardId }],
        ["only its name (a drag add, before the server fills the id)", {}],
    ])("sits in its Mana Value column, knowing %s", (_how, identity) => {
        const { container } = renderBuilder(
            deck([{ cardId: PRINT, cardName: "Lightning Bolt", ...identity }])
        );
        expect(cardsIn(container, "mv:1")).toEqual(["Lightning Bolt"]);
        expect(cardsIn(container, "catch-all")).toEqual([]);
    });
});

describe("DeckBuilder — manual Columns (ADR 0075 §2, issue #1626)", () => {
    it("an add-column affordance creates a NAMED column, last before the Catch-All", () => {
        const rendered = renderBuilder();
        expect(columnLabelsIn(mainPane(rendered.container))).not.toContain(
            "Removal"
        );

        addColumn(rendered, "Removal");

        const labels = columnLabelsIn(mainPane(rendered.container));
        expect(labels).toContain("Removal");
        // Manual Columns render after the generated ladder; the Catch-All is
        // last of all — and, since issue #1633, always rendered regardless
        // of emptiness.
        expect(labels[labels.length - 2]).toBe("Removal");
        expect(labels[labels.length - 1]).toBe("Catch-All");
        expect(
            rendered.container.querySelector('[data-column="custom:removal"]')
        ).toBeTruthy();
    });

    it("nothing lands in a manual column on its own — only a drag puts a card there", async () => {
        const manager = new DragDropManager();
        const rendered = renderBuilder(deck([BOLT]), manager);
        addColumn(rendered, "Removal");

        // Bolt is still claimed by its predicate column, not by the brand-new
        // manual one: a manual Column carries NO predicate.
        expect(cardsIn(rendered.container, "custom:removal")).toEqual([]);
        expect(cardsIn(rendered.container, "mv:1")).toEqual(["Lightning Bolt"]);

        await dragOnto(
            manager,
            getByHint(document.body, /Remove Lightning Bolt/),
            rendered.container.querySelector('[data-column="custom:removal"]')!
        );

        expect(cardsIn(rendered.container, "custom:removal")).toEqual([
            "Lightning Bolt",
        ]);
        expect(cardsIn(rendered.container, "mv:1")).toEqual([]);
    });

    it("a manual column — and the `custom` pin in it — survives every Grouping", async () => {
        const manager = new DragDropManager();
        const rendered = renderBuilder(deck([BOLT]), manager);
        addColumn(rendered, "Removal");
        await dragOnto(
            manager,
            getByHint(document.body, /Remove Lightning Bolt/),
            rendered.container.querySelector('[data-column="custom:removal"]')!
        );

        for (const grouping of ["color", "type", "none", "mv"]) {
            fireEvent.change(rendered.getByLabelText("Maindeck grouping"), {
                target: { value: grouping },
            });
            expect(columnLabelsIn(mainPane(rendered.container))).toContain(
                "Removal"
            );
            // A `custom` Pin outranks the active Grouping's generated
            // predicate under EVERY Grouping (ADR 0075 §2 claiming order) —
            // including `none`, whose single column claims everything else.
            expect(cardsIn(rendered.container, "custom:removal")).toEqual([
                "Lightning Bolt",
            ]);
        }
    });

    it("a manual column can be renamed, keeping the cards pinned into it", async () => {
        const manager = new DragDropManager();
        const rendered = renderBuilder(deck([BOLT]), manager);
        addColumn(rendered, "Removal");
        await dragOnto(
            manager,
            getByHint(document.body, /Remove Lightning Bolt/),
            rendered.container.querySelector('[data-column="custom:removal"]')!
        );

        fireEvent.click(rendered.getByLabelText("Rename column Removal"));
        fireEvent.change(rendered.getByLabelText("Rename column Removal"), {
            target: { value: "Burn" },
        });
        fireEvent.click(
            rendered.getByLabelText("Save name for column Removal")
        );

        expect(columnLabelsIn(mainPane(rendered.container))).toContain("Burn");
        // The ID is what a Pin names, so it must NOT be re-slugged: the card
        // is still in the same column.
        expect(cardsIn(rendered.container, "custom:removal")).toEqual([
            "Lightning Bolt",
        ]);
    });

    it("only a MANUAL column offers a rename — a generated one's label comes from its Grouping", () => {
        const rendered = renderBuilder();
        addColumn(rendered, "Removal");
        expect(rendered.queryByLabelText("Rename column Removal")).toBeTruthy();
        expect(rendered.queryByLabelText("Rename column MV 1")).toBeNull();
    });
});

describe("DeckBuilder — deleting a column (ADR 0075 §2, issue #1626)", () => {
    it("refuses to delete a column holding a card, and SHOWS the reason", () => {
        const rendered = renderBuilder(deck([BOLT]));
        const button = rendered.getByLabelText(
            `Cannot delete column MV 1. ${COLUMN_DELETE_BLOCKED_REASON}`
        );
        expect((button as HTMLButtonElement).disabled).toBe(true);
        // The reason is on the control the player reaches for, not buried in
        // a console message or a silent no-op.
        expect(button.getAttribute("aria-description")).toBe(
            COLUMN_DELETE_BLOCKED_REASON
        );
        // An EMPTY column, by contrast, offers a live delete.
        expect(
            (rendered.getByLabelText("Delete column MV 3") as HTMLButtonElement)
                .disabled
        ).toBe(false);
    });

    it("deletes an empty column, and it stays gone", () => {
        const rendered = renderBuilder(deck([BOLT]));
        fireEvent.click(rendered.getByLabelText("Delete column MV 3"));

        const labels = columnLabelsIn(mainPane(rendered.container));
        expect(labels).not.toContain("MV 3");
        expect(labels).toContain("MV 2");
        expect(labels).toContain("MV 4");
    });

    it("a card that WOULD have matched a deleted column lands in the Catch-All", () => {
        // PRD #1617 story 22 — "deleting the empty MV 5 column does not make a
        // later 5-drop vanish". Here the deletion is one the deck was SAVED
        // with, and the 5-drop is in the deck: the card is claimed by nothing,
        // so the Catch-All takes it and it stays visible.
        const rendered = renderBuilder(
            deck([BOLT, SERRA], [], {
                maindeck: { removedColumnIds: ["mv:5"] },
            })
        );
        const labels = columnLabelsIn(mainPane(rendered.container));
        expect(labels).not.toContain("MV 5");
        expect(labels.at(-1)).toBe("Catch-All");
        expect(cardsIn(rendered.container, "catch-all")).toEqual([
            "Serra Angel",
        ]);
        expect(cardsIn(rendered.container, "mv:1")).toEqual(["Lightning Bolt"]);
    });

    it("the Catch-All is never deletable and never renameable", () => {
        // It only renders while it holds something, so open a deck whose
        // saved layout has already deleted the column Serra would sit in.
        const rendered = renderBuilder(
            deck([SERRA], [], { maindeck: { removedColumnIds: ["mv:5"] } })
        );

        expect(cardsIn(rendered.container, "catch-all")).toEqual([
            "Serra Angel",
        ]);
        expect(columnLabelsIn(mainPane(rendered.container)).at(-1)).toBe(
            "Catch-All"
        );
        expect(
            rendered.queryByLabelText(/delete column Catch-All/i)
        ).toBeNull();
        expect(
            rendered.queryByLabelText(/rename column Catch-All/i)
        ).toBeNull();
    });
});

describe("DeckBuilder — the layout persists on the deck (ADR 0075 §4, issue #1626)", () => {
    it("saves manual columns and pins through the deck's own autosave", async () => {
        const manager = new DragDropManager();
        const rendered = renderBuilder(deck([BOLT]), manager);
        addColumn(rendered, "Removal");
        await dragOnto(
            manager,
            getByHint(document.body, /Remove Lightning Bolt/),
            rendered.container.querySelector('[data-column="custom:removal"]')!
        );
        // Leaving the screen flushes the debounced save.
        rendered.unmount();

        await waitFor(() => expect(sinks.user.update).toHaveBeenCalled());
        const [, payload] = sinks.user.update.mock.calls.at(-1)!;
        expect(payload.layout).toEqual({
            maindeck: {
                manualColumns: [{ id: "custom:removal", label: "Removal" }],
                pins: { [BOLT.cardId]: { custom: "custom:removal" } },
            },
        });
        // Saving the layout never alters deck CONTENTS (issue #1626 AC).
        expect(payload.cards).toEqual([BOLT]);
        expect(payload.sideboard).toEqual([]);
    });

    it("in Constructed, pinning a card pins EVERY copy of it", async () => {
        const manager = new DragDropManager();
        const rendered = renderBuilder(deck([BOLT, BOLT, BOLT]), manager);
        addColumn(rendered, "Removal");
        await dragOnto(
            manager,
            getAllByHint(
                rendered.container.querySelector(
                    '[data-column="mv:1"]'
                )! as HTMLElement,
                /Remove Lightning Bolt/
            )[0],
            rendered.container.querySelector('[data-column="custom:removal"]')!
        );
        // All three copies move together — the Constructed Pin is keyed by
        // Card ID (ADR 0075 §4).
        expect(cardsIn(rendered.container, "custom:removal")).toEqual([
            "Lightning Bolt",
            "Lightning Bolt",
            "Lightning Bolt",
        ]);
    });

    // A preset row stores no `layout` at all (`toPresetPayload` strips it at
    // the save boundary), so every affordance that would record one is
    // withheld — including the column DRAG, which was the one entry point
    // still wired (PR #2318 review NB1). A drag that moves the card, redraws
    // it in its new Column and then has its Pin silently discarded at save is
    // worse than a drag that does nothing.
    it("a PRESET records no Card Pin from a column drag either", async () => {
        const manager = new DragDropManager();
        const rendered = renderBuilder(deck([BOLT]), manager, "preset");
        // The other three entry points were already withheld…
        expect(rendered.queryByLabelText("Add Maindeck column")).toBeNull();
        // …and the drag now is too: the card stays in its auto Column.
        await dragOnto(
            manager,
            getByHint(document.body, /Remove Lightning Bolt/),
            rendered.container.querySelector('[data-column="mv:6"]')!
        );
        expect(cardsIn(rendered.container, "mv:6")).toEqual([]);
        expect(cardsIn(rendered.container, "mv:1")).toEqual(["Lightning Bolt"]);
        // Nothing was recorded, so nothing was scheduled to be saved and
        // stripped.
        rendered.unmount();
        expect(sinks.preset.update).not.toHaveBeenCalled();
    });

    it("reopening the deck restores the saved manual columns and pins", () => {
        // The other half of "it persists": a deck row that ALREADY carries a
        // layout renders it, with no gesture at all.
        const rendered = renderBuilder(
            deck([BOLT], [], {
                maindeck: {
                    manualColumns: [{ id: "custom:removal", label: "Removal" }],
                    removedColumnIds: ["mv:3"],
                    pins: { [BOLT.cardId]: { custom: "custom:removal" } },
                },
            })
        );
        const labels = columnLabelsIn(mainPane(rendered.container));
        expect(labels).toContain("Removal");
        expect(labels).not.toContain("MV 3");
        expect(cardsIn(rendered.container, "custom:removal")).toEqual([
            "Lightning Bolt",
        ]);
    });

    it("a deck saved BEFORE this slice loads with no layout and never grows one", async () => {
        // The no-migration guarantee: editing such a deck's cards must leave
        // its stored row without a `layout` field entirely.
        const rendered = renderBuilder(deck([BOLT], []));
        expect(columnLabelsIn(mainPane(rendered.container))).toEqual([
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
        // Remove the card — a plain contents edit.
        fireEvent.click(getByHint(document.body, /Remove Lightning Bolt/));
        rendered.unmount();

        await waitFor(() => expect(sinks.user.update).toHaveBeenCalled());
        const [, payload] = sinks.user.update.mock.calls.at(-1)!;
        expect(payload.layout).toBeUndefined();
    });
});
