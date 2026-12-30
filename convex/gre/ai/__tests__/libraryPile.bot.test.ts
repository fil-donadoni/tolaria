/**
 * Issue #14452 — an effect whose picks become its controller's whole library
 * (`PendingChoice.remadeLibrarySize`, Doomsday). The positions are played by the
 * blade entries; this file names the mechanism: which cards the pile holds, in
 * which orders, and where the reading does not apply.
 */

import { describe, expect, it } from "vitest";
import { getCardByName, tryGetDefinition } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import {
    bladeScenarioAtSeed,
    findBladeScenario,
    runBladeScenario,
} from "../blade";
import { choiceCandidates, isSearchableChoiceNode } from "../choiceCandidates";
import { rankPile, pileOrders } from "../libraryPile";
import type { CardInstanceState, GameState, PendingChoice } from "../../state";

type Zone = "library" | "hand" | "graveyard" | "battlefield";

function cards(zone: Zone, names: readonly string[]): CardInstanceState[] {
    return names.map((name, i) =>
        makeInstance(getCardByName(name).id, {
            id: `${zone}-${i}-${name}`,
            controllerId: "p1",
            ownerId: "p1",
            zone,
        })
    );
}

function board(zones: Partial<Record<Zone, readonly string[]>>): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                library: cards("library", zones.library ?? []),
                hand: cards("hand", zones.hand ?? []),
                graveyard: cards("graveyard", zones.graveyard ?? []),
                battlefield: cards(
                    "battlefield",
                    zones.battlefield ?? ["Island", "Island", "Island"]
                ),
            }),
            makePlayer("p2"),
        ],
    });
}

const nameOf = (card: CardInstanceState): string =>
    tryGetDefinition(String(card.card.id))!.name;

function libraryPick(
    state: GameState,
    over: Partial<PendingChoice> = {}
): PendingChoice {
    const me = state.players[0];
    const total = Math.min(5, me.library.length + me.graveyard.length);
    return {
        stackItemId: "s",
        step: 0,
        choiceId: "pile",
        playerId: "p1",
        kind: "search-library",
        zone: "library",
        count: {
            min: Math.max(0, total - me.graveyard.length),
            max: Math.min(total, me.library.length),
        },
        prompt: "",
        remadeLibrarySize: total,
        ...over,
    };
}

/** The submitted card names of every candidate answer. */
function answers(state: GameState, choice: PendingChoice): string[][] {
    const me = state.players[0];
    const pool = me.library.concat(me.graveyard);
    return choiceCandidates(state, choice).map((c) => {
        if (c.move.kind !== "resolution-choice") throw new Error(c.move.kind);
        return c.move.cardInstanceIds.map((id) =>
            nameOf(pool.find((card) => card.id === id)!)
        );
    });
}

describe("the cards of a remade library (issue #14452)", () => {
    const LIBRARY = [
        "Serra Angel",
        "Air Elemental",
        "Craw Wurm",
        "Shivan Dragon",
        "Ponder",
        "Ancestral Recall",
        "Street Wraith",
        "Thassa's Oracle",
    ];

    it("ranks the win first, then the payable draws by how many cards they draw", () => {
        const state = board({ library: LIBRARY });
        const ranked = rankPile(state, "p1", state.players[0].library)!;
        expect(ranked.slice(0, 4).map((p) => nameOf(p.card))).toEqual([
            "Thassa's Oracle",
            "Ancestral Recall",
            "Street Wraith",
            "Ponder",
        ]);
        expect(ranked.filter((p) => p.isWin)).toHaveLength(1);
    });

    it("counts no draw the board cannot pay for, but a life-paid one", () => {
        const state = board({ library: LIBRARY, battlefield: [] });
        const ranked = rankPile(state, "p1", state.players[0].library)!;
        const draws = ranked.filter((p) => p.draws > 0);
        expect(draws.map((p) => nameOf(p.card))).toEqual(["Street Wraith"]);
    });

    it("reads a draw from an empty library turned into a win (CR 614.1a)", () => {
        const state = board({
            library: ["Island", "Jace, Wielder of Mysteries"],
        });
        const ranked = rankPile(state, "p1", state.players[0].library)!;
        expect(nameOf(ranked[0].card)).toBe("Jace, Wielder of Mysteries");
        expect(ranked[0].isWin).toBe(true);
    });

    it("finds no pile without a win off the library, whatever else wins", () => {
        const library = ["Ancestral Recall", "Coalition Victory", "Ponder"];
        const state = board({ library });
        expect(rankPile(state, "p1", state.players[0].library)).toBeNull();
    });

    it("spends no slot on a win already in hand", () => {
        const state = board({ library: LIBRARY, hand: ["Thassa's Oracle"] });
        const ranked = rankPile(state, "p1", state.players[0].library)!;
        expect(ranked.some((p) => p.isWin)).toBe(false);
        expect(nameOf(ranked[0].card)).toBe("Ancestral Recall");
    });

    it("every library answer holds the win and the best draw or its rival", () => {
        const state = board({ library: LIBRARY });
        const piles = answers(state, libraryPick(state));
        expect(piles.length).toBeGreaterThan(1);
        for (const pile of piles) {
            expect(pile).toHaveLength(5);
            expect(pile).toContain("Thassa's Oracle");
            expect(pile).toContain("Ancestral Recall");
        }
    });

    it("leaves the graveyard's cards of the pile to the graveyard pick", () => {
        const state = board({
            library: LIBRARY.slice(0, 7),
            graveyard: ["Grizzly Bears", "Thassa's Oracle"],
        });
        const [pile] = answers(state, libraryPick(state));
        expect(pile).toHaveLength(4);
        expect(pile).toContain("Ancestral Recall");
        const graveyard = state.players[0].graveyard;
        const second = libraryPick(state, {
            kind: "choose-graveyard-card",
            zone: "graveyard",
            candidateIds: graveyard.map((c) => c.id),
            count: 1,
        });
        expect(isSearchableChoiceNode(second)).toBe(true);
        expect(answers(state, second)).toEqual([["Thassa's Oracle"]]);
    });

    it("keeps the graveyard's draw when the win is in the library", () => {
        const state = board({
            library: LIBRARY.filter((name) => name !== "Ancestral Recall"),
            graveyard: ["Shivan Dragon", "Ancestral Recall"],
        });
        const [pile] = answers(state, libraryPick(state));
        expect(pile).toHaveLength(4);
        expect(pile).toContain("Thassa's Oracle");
        const second = libraryPick(state, {
            kind: "choose-graveyard-card",
            zone: "graveyard",
            candidateIds: state.players[0].graveyard.map((c) => c.id),
            count: 1,
        });
        expect(answers(state, second)).toEqual([["Ancestral Recall"]]);
    });

    it("ranks an undeclared search by worth, as before", () => {
        const state = board({ library: LIBRARY });
        const plain = libraryPick(state, { remadeLibrarySize: undefined });
        expect(answers(state, plain)[0]).not.toContain("Thassa's Oracle");
    });
});

describe("the order of a remade library (CR 401.4, issue #14452)", () => {
    const PILE = ["Craw Wurm", "Thassa's Oracle", "Ponder", "Ancestral Recall"];

    /** Where the winning card sits in each order offered. */
    const depths = (orders: CardInstanceState[][]): number[] =>
        orders.map((o) => o.map(nameOf).indexOf("Thassa's Oracle"));
    const DEEP = ["Ponder", "Craw Wurm", "Thassa's Oracle", "Air Elemental"];

    it("weighs the win at every depth a draw on top reaches", () => {
        const state = board({ library: PILE });
        const orders = pileOrders(state, "p1", state.players[0].library)!;
        expect(depths(orders)).toEqual([1, 2, 3]);
        for (const order of orders) {
            expect(
                order.map(nameOf).filter((n) => n !== "Thassa's Oracle")
            ).toEqual(["Ancestral Recall", "Ponder", "Craw Wurm"]);
        }
    });

    it("drops the depths no draw reaches (CR 504.1)", () => {
        const state = board({ library: DEEP });
        const orders = pileOrders(state, "p1", state.players[0].library)!;
        expect(depths(orders)).toEqual([1]);
    });

    it("weighs the top too with a draw in hand", () => {
        const state = board({ library: DEEP, hand: ["Ancestral Recall"] });
        const orders = pileOrders(state, "p1", state.players[0].library)!;
        expect(depths(orders)).toEqual([0, 1, 2, 3]);
    });

    it("puts the win on top of a pile with no draw", () => {
        const state = board({ library: ["Craw Wurm", "Thassa's Oracle"] });
        const orders = pileOrders(state, "p1", state.players[0].library)!;
        expect(depths(orders)).toEqual([0]);
    });

    it("offers no order over cards the library does not show", () => {
        const state = board({ library: PILE });
        const order = libraryPick(state, {
            kind: "reorder-library",
            candidateIds: ["unseen-1", "unseen-2"],
            count: 2,
            remadeLibrarySize: 2,
        });
        expect(choiceCandidates(state, order)).toEqual([]);
    });

    it("is a search node only for a remade library", () => {
        const state = board({ library: PILE });
        const order = libraryPick(state, {
            kind: "reorder-library",
            candidateIds: state.players[0].library.map((c) => c.id),
            count: PILE.length,
        });
        expect(isSearchableChoiceNode(order)).toBe(true);
        expect(answers(state, order)).toHaveLength(3);
        const looked = { ...order, remadeLibrarySize: undefined };
        expect(isSearchableChoiceNode(looked)).toBe(false);
        expect(choiceCandidates(state, looked)).toEqual([]);
    });
});

/** One seed of a registry entry: the search end to end through the real card. */
function playEntry(label: string): string {
    const entry = findBladeScenario(label);
    if (!entry) throw new Error(`No blade entry "${label}"`);
    return runBladeScenario(bladeScenarioAtSeed(entry, 1)).failureMessage;
}

describe("the search over a remade library (issue #14452)", () => {
    it("reads a win on the turn after the horizon's boundary", () => {
        expect(
            playEntry(
                "remade library: casts Doomsday when the pile wins next turn"
            )
        ).toBe("");
    });

    it("answers the order window the card itself raises", () => {
        expect(
            playEntry(
                "remade library: Doomsday orders the draw over the winning card"
            )
        ).toBe("");
    });
});
