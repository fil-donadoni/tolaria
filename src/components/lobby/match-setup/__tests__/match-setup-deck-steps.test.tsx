// Steps 4–5's wiring (PRD #5334 stories 29–39, issue #5341): the grid offers
// only the decks the Match Format admits, an illegal deck cannot be picked,
// and step 5 always offers Mirror — preselected when nothing is stored. The
// grid's rules themselves are `src/lib/__tests__/matchSetupDeckGrid.test.ts`.
import { useState } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { LobbyDeck } from "~/lib/deckTypes";
import { BOT_KNOWS_DECKLIST_LINE } from "~/lib/difficultyLabels";
import { applyChange, loadSetup, type MatchSetup } from "~/lib/matchSetup";
import MatchSetupPanes from "../match-setup-panes";
import {
    chooseOption,
    cleanUpSelectLeftovers,
} from "@/components/ui/__tests__/select-field.helper";

cleanUpSelectLeftovers();

function deck(overrides: Partial<LobbyDeck>): LobbyDeck {
    return {
        kind: "preset",
        presetId: "deck",
        name: "Deck",
        format: "premodern",
        colors: ["R"],
        cards: [],
        sideboard: [],
        featuredCardId: null,
        isLegal: true,
        reasons: [],
        ...overrides,
    } as LobbyDeck;
}

const DECKS = [
    deck({ presetId: "burn", name: "Burn" }),
    deck({ presetId: "atog", name: "Atog", format: "old-school" }),
    deck({
        presetId: "broken",
        name: "Broken",
        isLegal: false,
        reasons: [{ code: "size", message: "Main deck has 12 cards" }],
    } as Partial<LobbyDeck>),
];

function Harness({
    initial,
    decks = DECKS,
}: {
    initial: MatchSetup;
    decks?: LobbyDeck[];
}) {
    const [setup, setSetup] = useState(initial);
    return (
        <MatchSetupPanes
            setup={setup}
            decks={decks}
            tables={[]}
            onChange={(patch) => setSetup((s) => applyChange(s, patch, decks))}
            canStart={false}
            busy={false}
            error={null}
            onStart={() => {}}
        />
    );
}

const gridDecks = () =>
    [...document.querySelectorAll("[data-grid-deck]")].map((el) =>
        el.getAttribute("data-grid-deck")
    );

const tileButton = (id: string) =>
    document.querySelector<HTMLButtonElement>(
        `[data-grid-deck="${id}"] [data-deck-select]`
    )!;

const mirror = () =>
    document.querySelector<HTMLButtonElement>('[data-setup-choice="mirror"]')!;

/** Nothing stored: the setup a first visit opens on, answered to step 4. */
const firstVisit = (patch: Partial<MatchSetup>): MatchSetup => ({
    ...loadSetup(),
    mode: "arena",
    opponent: "bot",
    matchFormat: "premodern",
    ...patch,
});

beforeEach(() => localStorage.clear());

describe("step 4 — your deck", () => {
    it("shows only the decks the Match Format admits", () => {
        render(<Harness initial={firstVisit({})} />);
        expect(gridDecks()).toEqual(["burn", "broken"]);
    });

    it("an illegal deck is shown, flagged with its reason, not selectable", () => {
        render(<Harness initial={firstVisit({})} />);
        expect(tileButton("broken").disabled).toBe(true);
        expect(screen.getByText("Main deck has 12 cards")).toBeTruthy();
        expect(tileButton("burn").disabled).toBe(false);
    });

    it("picking a deck moves on to step 5", () => {
        render(<Harness initial={firstVisit({})} />);
        fireEvent.click(tileButton("burn"));
        expect(
            document.querySelector('[data-slot="panel-title"]')?.textContent
        ).toBe("Bot deck");
    });
});

describe("step 5 — the Bot's deck", () => {
    // issue #10113 — no difficulty is offered; the Bot plays `expert`.
    it("offers Mirror, preselected when nothing is stored, and no difficulty", () => {
        render(<Harness initial={firstVisit({ myDeckId: "burn" })} />);
        expect(mirror().getAttribute("aria-pressed")).toBe("true");
        expect(
            screen.queryByRole("radiogroup", { name: "Bot difficulty" })
        ).toBeNull();
        expect(screen.getByText(BOT_KNOWS_DECKLIST_LINE)).toBeTruthy();
    });

    it("choosing a deck un-presses Mirror; Mirror stays offered", () => {
        render(<Harness initial={firstVisit({ myDeckId: "burn" })} />);
        fireEvent.click(tileButton("burn"));
        expect(mirror().getAttribute("aria-pressed")).toBe("false");
        expect(
            document
                .querySelector('[data-grid-deck="burn"] [data-deck-tile]')
                ?.getAttribute("data-selected")
        ).toBe("true");
    });

    it("Solo chooses the second seat's deck with no difficulty", () => {
        render(
            <Harness
                initial={firstVisit({ opponent: "solo", myDeckId: "burn" })}
            />
        );
        expect(mirror()).toBeTruthy();
        expect(
            screen.queryByRole("radiogroup", { name: "Bot difficulty" })
        ).toBeNull();
        expect(screen.queryByText(BOT_KNOWS_DECKLIST_LINE)).toBeNull();
    });
});

describe("Limited Origin (issue #5394)", () => {
    const limited = (id: string, limitedOrigin?: string) =>
        deck({
            kind: "user",
            presetId: id,
            name: id,
            format: "limited",
            limitedOrigin,
        });
    const LIMITED = [
        limited("cube-a", "draft:cube:vintage"),
        limited("cube-b", "draft:cube:vintage"),
        limited("alpha", "sealed:lea"),
        limited("legacy"),
    ];
    const limitedSetup = firstVisit({ matchFormat: "limited" });
    const headings = () =>
        [...document.querySelectorAll("h3")].map((h) => h.textContent);

    it("groups the player's decks by origin, unclassified last", () => {
        render(<Harness initial={limitedSetup} decks={LIMITED} />);
        expect(headings()).toEqual([
            "Limited Edition Alpha Sealed · 1",
            "Vintage Cube Draft · 2",
            "Unclassified · 1",
        ]);
    });

    it("the origin select narrows the grid to one origin", async () => {
        render(<Harness initial={limitedSetup} decks={LIMITED} />);
        await chooseOption(
            screen.getByLabelText("Limited Origin"),
            /^Vintage Cube Draft/
        );
        expect(gridDecks()).toEqual(["cube-a", "cube-b"]);
    });

    it("step 5 preselects a same-origin deck instead of Mirror", () => {
        render(<Harness initial={limitedSetup} decks={LIMITED} />);
        fireEvent.click(tileButton("cube-a"));
        expect(mirror().getAttribute("aria-pressed")).toBe("false");
        expect(
            document
                .querySelector('[data-grid-deck="cube-b"] [data-deck-tile]')
                ?.getAttribute("data-selected")
        ).toBe("true");
    });
});

describe("Limited Origin under Freeform", () => {
    const limited = (id: string, limitedOrigin: string, isLegal = true) =>
        deck({
            kind: "user",
            presetId: id,
            name: id,
            format: "limited",
            limitedOrigin,
            isLegal,
            reasons: isLegal ? [] : [{ code: "size", message: "Too small" }],
        } as Partial<LobbyDeck>);
    const FREEFORM_DECKS = [
        limited("cube-a", "draft:cube:vintage"),
        limited("alpha", "sealed:lea"),
        limited("alpha-bad", "sealed:lea", false),
        deck({ presetId: "burn", kind: "user", name: "Burn" }),
    ];
    const originSelect = () => screen.queryByLabelText("Limited Origin");
    const pickFormat = (label: string) =>
        chooseOption(screen.getByLabelText("Deck Format"), label);
    const steps: [string, Partial<MatchSetup>][] = [
        ["your deck", {}],
        ["the opponent's deck", { myDeckId: "burn" }],
    ];

    for (const [step, patch] of steps) {
        describe(step, () => {
            const open = () =>
                render(
                    <Harness
                        initial={firstVisit({
                            matchFormat: "freeform",
                            ...patch,
                        })}
                        decks={FREEFORM_DECKS}
                    />
                );

            it("shows the origin select only while Deck Format is Limited", async () => {
                open();
                expect(originSelect()).toBeNull();
                await pickFormat("Limited");
                expect(originSelect()).not.toBeNull();
                await pickFormat("Premodern");
                expect(originSelect()).toBeNull();
            });

            it("narrows the grid, and leaving Limited drops the narrowing", async () => {
                open();
                await pickFormat("Limited");
                await chooseOption(originSelect()!, /^Vintage Cube Draft/);
                expect(gridDecks()).toEqual(["cube-a"]);
                await pickFormat("All Formats");
                expect(gridDecks()).toHaveLength(4);
                await pickFormat("Limited");
                expect(gridDecks()).toHaveLength(3);
            });

            it("shows an illegal Limited deck but cannot select it", async () => {
                open();
                await pickFormat("Limited");
                expect(tileButton("alpha-bad").disabled).toBe(true);
                expect(tileButton("alpha").disabled).toBe(false);
            });
        });
    }
});
