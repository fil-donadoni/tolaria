// Opponent deck recognition against the registered Modern lists
// (`data/modern-metagame-decks.json`, `data/modern-preset-decks.json`): the
// cards a seat has shown name its list, or the answer is "unknown". What
// counts as shown is Deck Knowledge's public-zone rule (`seenPublicCards`)
// plus a hand card the observer was shown and the revealed companion
// (CR 702.139a); a token is not a card (CR 111.1).

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../../gameProjections";
import type { CardInstanceState, GameState } from "../../state";
import type { Zone } from "../../types";
import { projectedToGameState } from "../stateAdapter";
import {
    recogniseDeck,
    recogniseOpponentDeck,
    registeredDeckLists,
    type DeckListFile,
    type RegisteredDeckList,
} from "../opponentDeck";

const deckFile = (file: string): DeckListFile =>
    JSON.parse(
        readFileSync(
            fileURLToPath(new URL(`../../../../data/${file}`, import.meta.url)),
            "utf8"
        )
    ) as DeckListFile;

const idOf = (name: string): string | undefined => {
    try {
        return getCardByName(name).id;
    } catch {
        return undefined;
    }
};

const LISTS: RegisteredDeckList[] = [
    ...registeredDeckLists(deckFile("modern-metagame-decks.json"), idOf),
    ...registeredDeckLists(deckFile("modern-preset-decks.json"), idOf),
];

/** How many registered lists hold each card. */
const HOLDERS = new Map<string, number>();
for (const list of LISTS) {
    for (const id of new Set(list.cardIds)) {
        HOLDERS.set(id, (HOLDERS.get(id) ?? 0) + 1);
    }
}

const listOf = (slug: string): RegisteredDeckList => {
    const list = LISTS.find((l) => l.slug === slug);
    if (!list) throw new Error(`no registered list "${slug}"`);
    return list;
};

/** A list's cards no other registered list holds, sorted. */
const ownCards = (slug: string): string[] =>
    [...new Set(listOf(slug).cardIds)]
        .filter((id) => HOLDERS.get(id) === 1)
        .sort();

/** A list's cards that at least `n` registered lists hold, sorted. */
const sharedCards = (slug: string, n: number): string[] =>
    [...new Set(listOf(slug).cardIds)]
        .filter((id) => (HOLDERS.get(id) ?? 0) >= n)
        .sort();

/** Cards the observer `p1` holds nothing of: owned by the opponent `p2`. */
const theirs = (
    ids: readonly string[],
    zone: Zone,
    extra: Partial<CardInstanceState> = {}
): CardInstanceState[] =>
    ids.map((id) =>
        makeInstance(id, { zone, controllerId: "p2", ownerId: "p2", ...extra })
    );

/** The live Bot's view of `state`: projected for `p1`, rebuilt for search. */
const asSeenBy = (state: GameState, viewerId: string): GameState =>
    projectedToGameState(
        projectPublicState(state, 1, viewerId),
        undefined,
        viewerId
    );

const LIVING_END = "living-end";
/** A quarter of the registered lists, rounded up: "many" lists. */
const MANY = Math.ceil(LISTS.length / 4);

describe("opponent deck recognition", () => {
    it("names every registered list from three of its own cards", () => {
        expect(LISTS.length).toBeGreaterThanOrEqual(10);
        for (const list of LISTS) {
            const shown = ownCards(list.slug).slice(0, 3);
            expect(shown, list.slug).toHaveLength(3);
            const answer = recogniseDeck(shown, LISTS);
            expect(answer, list.slug).toMatchObject({
                kind: "recognised",
                slug: list.slug,
            });
        }
    });

    it("names the list from the cards on the opponent's board and graveyard", () => {
        const [a, b, c] = ownCards(LIVING_END);
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", {
                    battlefield: theirs([a], "battlefield"),
                    graveyard: theirs([b, c], "graveyard"),
                }),
            ],
        });
        expect(recogniseOpponentDeck(state, "p2", "p1", LISTS)).toMatchObject({
            kind: "recognised",
            slug: LIVING_END,
        });
    });

    it("never lets cards many lists hold decide alone", () => {
        for (const list of LISTS) {
            const shown = sharedCards(list.slug, MANY);
            const answer = recogniseDeck(shown, LISTS);
            expect(answer.kind, `${list.slug} (${shown.length} cards)`).toBe(
                "unknown"
            );
        }
        const basics = ["Plains", "Island", "Swamp", "Mountain", "Forest"].map(
            (name) => getCardByName(name).id
        );
        expect(recogniseDeck(basics, LISTS).kind).toBe("unknown");
    });

    it("answers unknown between two near lists rather than guess", () => {
        const own = ownCards(LIVING_END);
        const shown = own.slice(0, 4);
        // The same list with its last own card swapped for a basic: the shown
        // cards sit in both.
        const swapped = own[own.length - 1];
        const forest = getCardByName("Forest").id;
        const twin: RegisteredDeckList = {
            slug: "living-end-twin",
            cardIds: listOf(LIVING_END).cardIds.map((id) =>
                id === swapped ? forest : id
            ),
        };
        expect(recogniseDeck(shown, LISTS).kind).toBe("recognised");
        expect(recogniseDeck(shown, [...LISTS, twin])).toMatchObject({
            kind: "unknown",
            reason: "too-close",
        });
    });

    it("answers unknown for a deck that matches no registered list", () => {
        const goblins = deckFile("premodern-metagame-decks.json").decks.find(
            (d) => d.slug === "goblin"
        );
        if (!goblins) throw new Error("no Premodern goblin list");
        const shown = goblins.main
            .map((e) => idOf(e.name))
            .filter((id): id is string => id !== undefined)
            .filter((id) => !HOLDERS.has(id));
        expect(shown.length).toBeGreaterThanOrEqual(5);
        expect(recogniseDeck(shown, LISTS)).toMatchObject({
            kind: "unknown",
            reason: "no-near-list",
        });
    });

    it("answers unknown when a list's cards sit among many no list holds", () => {
        const goblins = deckFile("premodern-metagame-decks.json").decks.find(
            (d) => d.slug === "goblin"
        );
        if (!goblins) throw new Error("no Premodern goblin list");
        const offList = goblins.main
            .map((e) => idOf(e.name))
            .filter((id): id is string => id !== undefined)
            .filter((id) => !HOLDERS.has(id));
        const own = ownCards(LIVING_END).slice(0, 2);
        expect(recogniseDeck(own, LISTS).kind).toBe("recognised");
        expect(recogniseDeck([...own, ...offList], LISTS).kind).toBe("unknown");
    });

    it("reads the revealed companion (CR 702.139a)", () => {
        // No registered list runs a companion, so one of the list's own cards
        // stands in the slot: what is under test is that the slot is read.
        const [a, b] = ownCards(LIVING_END);
        const companion = theirs([b], "hand")[0];
        const board = (withCompanion: boolean): GameState =>
            makeState({
                players: [
                    makePlayer("p1"),
                    makePlayer("p2", {
                        battlefield: theirs([a], "battlefield"),
                        ...(withCompanion
                            ? {
                                  companion: {
                                      instance: companion,
                                      used: false,
                                  },
                              }
                            : {}),
                    }),
                ],
            });
        expect(
            recogniseOpponentDeck(board(false), "p2", "p1", LISTS).kind
        ).toBe("unknown");
        expect(
            recogniseOpponentDeck(board(true), "p2", "p1", LISTS)
        ).toMatchObject({ kind: "recognised", slug: LIVING_END });
    });

    it("never reads a hidden zone: the projected state gives the full state's answer", () => {
        // The opponent's hand and library are full of Living End's own cards;
        // only cards many lists hold are on its battlefield.
        const own = ownCards(LIVING_END);
        const hidden = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", {
                    hand: theirs(own.slice(0, 5), "hand"),
                    library: theirs(own.slice(5), "library"),
                    battlefield: theirs(
                        sharedCards(LIVING_END, MANY),
                        "battlefield"
                    ),
                }),
            ],
        });
        const full = recogniseOpponentDeck(hidden, "p2", "p1", LISTS);
        expect(full.kind).toBe("unknown");
        expect(
            recogniseOpponentDeck(asSeenBy(hidden, "p1"), "p2", "p1", LISTS)
        ).toEqual(full);
    });

    it("reads a hand card the observer was shown, on the full and the projected state", () => {
        const own = ownCards(LIVING_END);
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", {
                    hand: [
                        ...theirs(own.slice(0, 3), "hand", {
                            knownTo: ["p1"],
                        }),
                        ...theirs(own.slice(3, 5), "hand"),
                    ],
                }),
            ],
        });
        const full = recogniseOpponentDeck(state, "p2", "p1", LISTS);
        expect(full).toMatchObject({ kind: "recognised", slug: LIVING_END });
        expect(
            recogniseOpponentDeck(asSeenBy(state, "p1"), "p2", "p1", LISTS)
        ).toEqual(full);
    });

    it("counts no token (CR 111.1), even a copy of a list's own card", () => {
        const shown = ownCards(LIVING_END).slice(0, 3);
        const board = (tokens: boolean): GameState =>
            makeState({
                players: [
                    makePlayer("p1"),
                    makePlayer("p2", {
                        battlefield: theirs(
                            shown,
                            "battlefield",
                            tokens ? { isToken: true } : {}
                        ),
                    }),
                ],
            });
        expect(
            recogniseOpponentDeck(board(false), "p2", "p1", LISTS).kind
        ).toBe("recognised");
        expect(recogniseOpponentDeck(board(true), "p2", "p1", LISTS)).toEqual(
            recogniseDeck([], LISTS)
        );
    });

    it("is deterministic: order and repeats of the shown cards change nothing", () => {
        const shown = [
            ...ownCards(LIVING_END).slice(0, 2),
            ...sharedCards(LIVING_END, MANY),
        ];
        const reversed = [...shown].reverse();
        const repeated = [...shown, ...shown];
        const answer = recogniseDeck(shown, LISTS);
        expect(recogniseDeck(reversed, LISTS)).toEqual(answer);
        expect(recogniseDeck(repeated, LISTS)).toEqual(answer);
        expect(recogniseDeck(shown, LISTS)).toEqual(answer);
    });
});
