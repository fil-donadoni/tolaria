// CR 701.23f / CR 614.1a — Aven Mindcensor: "If an opponent would search a
// library, that player searches the top four cards of that library instead."
// A `player-guard`'s `opponentsSearchTopOnly` clause, read by
// `librarySearchTopCount` (`gre/permanentGuard.ts`) as a genuine library search
// is raised. The narrowed search is still a search.

import { describe, it as baseIt, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    getCardByName,
    getDefinition,
    withTemporaryDefinition,
} from "../../cards";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { avenMindcensor } from "../../cards/sets/fut/white.cards";
import { projectFullState, projectPublicState } from "../../gameProjections";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { librarySearchTopCount } from "../permanentGuard";
import { resolveTopOfStack, type GameState } from "../state";

const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const WAN_SHI_TONG = "e20da6b5-1057-4a28-9e85-07de714e262f";
const mindcensor = avenMindcensor();
const forest = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b");
const DOOMSDAY = getDefinition("5b3c6d87-9383-450b-bba5-33435b6b0d08");

const it = (name: string, fn: () => void): void =>
    baseIt(name, () => withTemporaryDefinition(mindcensor, fn));

function tutor(
    id: string,
    search: Partial<Extract<EffectOp, { op: "choice" }>>
): CardDefinition {
    return {
        id,
        name: id,
        rarity: "common",
        manaCost: { B: 1 },
        types: ["Sorcery"],
        oracleText:
            "Search a library for a card, put it into its owner's hand.",
        effects: [
            {
                op: "choice",
                kind: "search-library",
                player: "controller",
                zone: "library",
                count: 1,
                prompt: "Search.",
                bind: "$picked",
                ...search,
            } as EffectOp,
            {
                op: "moveZone",
                cards: { ref: "$picked" },
                player: "controller",
                from: "library",
                to: "hand",
            },
        ],
    };
}

const ANY_CARD = tutor("test-any-card-tutor", {});
const LAND = tutor("test-land-tutor", { filter: { type: "Land" } });
const THEIR_LIBRARY = tutor("test-foreign-tutor", { zoneOwnerId: "opponent" });

function library(owner: string, cardIds: string[]) {
    return cardIds.map((cardId, i) =>
        makeInstance(cardId, {
            id: `${owner}-l${i + 1}`,
            controllerId: owner,
            ownerId: owner,
            zone: "library",
        })
    );
}

/** p1 controls `copies` Mindcensors; p2 is the opponent. In both libraries the
 *  only lands are the second and the sixth card from the top. */
function board(copies = 1): GameState {
    const deck = [BEARS, forest.id, BEARS, BEARS, BEARS, forest.id, BEARS];
    return makeState({
        players: [
            makePlayer("p1", {
                library: library("p1", deck),
                battlefield: Array.from({ length: copies }, (_, i) =>
                    makeInstance(mindcensor.id, {
                        id: `mindcensor-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                    })
                ),
            }),
            makePlayer("p2", { library: library("p2", deck) }),
        ],
    });
}

function cast(state: GameState, spell: CardDefinition, playerId: string) {
    pushSpell(state, spell.id, playerId);
    resolveTopOfStack(state);
    return state.pendingChoices?.[0];
}

const top = (owner: string, n: number) =>
    Array.from({ length: n }, (_, i) => `${owner}-l${i + 1}`);

describe("an opponent searches only the top four cards (CR 701.23f)", () => {
    it("an unfiltered search offers the top four and stays mandatory", () =>
        withTemporaryDefinition(ANY_CARD, () => {
            const head = cast(board(), ANY_CARD, "p2");
            expect(head?.candidateIds).toEqual(top("p2", 4));
            expect(head?.count).toBe(1);
        }));

    it("a filtered search misses a match below the fourth card", () =>
        withTemporaryDefinition(LAND, () => {
            expect(cast(board(), LAND, "p2")?.candidateIds).toEqual(["p2-l2"]);
            expect(cast(board(0), LAND, "p2")?.candidateIds).toEqual([
                "p2-l2",
                "p2-l6",
            ]);
        }));

    it("a second copy changes nothing: still the top four", () =>
        withTemporaryDefinition(ANY_CARD, () => {
            const head = cast(board(2), ANY_CARD, "p2");
            expect(head?.candidateIds).toEqual(top("p2", 4));
        }));

    it("the searching player decides, not the library's owner", () =>
        withTemporaryDefinition(THEIR_LIBRARY, () => {
            expect(cast(board(), THEIR_LIBRARY, "p2")?.candidateIds).toEqual(
                top("p1", 4)
            );
            expect(
                cast(board(), THEIR_LIBRARY, "p1")?.candidateIds
            ).toBeUndefined();
        }));

    it("its controller still searches the whole library", () =>
        withTemporaryDefinition(ANY_CARD, () => {
            const head = cast(board(), ANY_CARD, "p1");
            expect(head?.candidateIds).toBeUndefined();
            expect(head?.searchTopCount).toBeUndefined();
        }));

    it("a card below the fourth is rejected, one of the four is taken", () =>
        withTemporaryDefinition(ANY_CARD, () => {
            const state = board();
            const head = cast(state, ANY_CARD, "p2")!;
            expect(head.isSearch).toBe(true);
            const answer = (id: string) => ({
                playerId: "p2",
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: [id],
            });
            expect(() =>
                applyPendingChoiceSubmit(
                    structuredClone(state),
                    answer("p2-l5")
                )
            ).toThrow();
            applyPendingChoiceSubmit(state, answer("p2-l3"));
            expect(state.players[1].hand.map((c) => c.id)).toEqual(["p2-l3"]);
        }));

    it("search triggers still fire (CR 701.23f)", () =>
        withTemporaryDefinition(ANY_CARD, () => {
            const state = board();
            state.players[0].battlefield.push(
                makeInstance(WAN_SHI_TONG, {
                    id: "watcher",
                    controllerId: "p1",
                    ownerId: "p1",
                })
            );
            const head = cast(state, ANY_CARD, "p2")!;
            applyPendingChoiceSubmit(state, {
                playerId: "p2",
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: ["p2-l3"],
            });
            expect(state.stack.map((i) => i.triggeredAbilityId)).toContain(
                "wan-shi-tong-librarian-opponent-search"
            );
        }));
});

describe("searches before one shuffle are one search (CR 701.23h)", () => {
    const search = (bind: string): EffectOp[] => [
        {
            op: "choice",
            kind: "search-library",
            player: "controller",
            zone: "library",
            count: 1,
            prompt: "Search.",
            bind,
        },
        {
            op: "moveZone",
            cards: { ref: bind },
            player: "controller",
            from: "library",
            to: "hand",
        },
    ];
    const THREE_SEARCHES: CardDefinition = {
        ...ANY_CARD,
        id: "test-three-searches",
        effects: [
            ...search("$first"),
            ...search("$second"),
            { op: "libraryLook", action: "shuffle", player: "controller" },
            ...search("$third"),
        ],
    };

    it("a found card lets no deeper one in; after the shuffle the look is fresh", () =>
        withTemporaryDefinition(THREE_SEARCHES, () => {
            const state = board();
            cast(state, THREE_SEARCHES, "p2");
            const take = (id: string) => {
                const head = state.pendingChoices![0];
                applyPendingChoiceSubmit(state, {
                    playerId: "p2",
                    stackItemId: head.stackItemId,
                    step: head.step,
                    choiceId: head.choiceId,
                    cardInstanceIds: [id],
                });
                return state.pendingChoices?.[0];
            };
            const second = take("p2-l2");
            expect(second?.candidateIds).toEqual(["p2-l1", "p2-l3", "p2-l4"]);
            expect(second?.searchTopCount).toBe(3);
            const third = take("p2-l1");
            expect(third?.candidateIds).toEqual(
                state.players[1].library.slice(0, 4).map((c) => c.id)
            );
        }));

    it("Haunting Echoes searches once, among the top four cards only", () => {
        const giant = getCardByName("Hill Giant").id;
        const state = board();
        const inZone = (
            cardId: string,
            id: string,
            zone: "library" | "graveyard"
        ) =>
            makeInstance(cardId, {
                id,
                controllerId: "p1",
                ownerId: "p1",
                zone,
            });
        state.players[0].graveyard = [
            inZone(BEARS, "g1", "graveyard"),
            inZone(giant, "g2", "graveyard"),
        ];
        // The first Bears leaves the four: the Giant below must not slide in.
        state.players[0].library = [
            BEARS,
            forest.id,
            forest.id,
            forest.id,
            giant,
            BEARS,
        ].map((cardId, i) => inZone(cardId, `p1-l${i + 1}`, "library"));
        pushSpell(state, getCardByName("Haunting Echoes").id, "p2", [
            { type: "player", id: "p1" },
        ]);
        resolveTopOfStack(state);
        // One search over both exiled names, narrowed to the top four: the
        // Giant and the second Bears below them are never offered.
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("search-library");
        expect(head.searchTopCount).toBe(4);
        expect(head.candidateIds).toEqual(["p1-l1"]);
        applyPendingChoiceSubmit(state, {
            playerId: "p2",
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["p1-l1"],
        });
        expect(state.players[0].exile.map((c) => c.id).sort()).toEqual([
            "g1",
            "g2",
            "p1-l1",
        ]);
    });
});

describe("Doomsday searches four cards and exiles the rest (CR 701.23d, CR 701.13a)", () => {
    it("finds the four it looked at, exiles the rest, and asks for no fifth card", () => {
        const state = board();
        const head = cast(state, DOOMSDAY, "p2")!;
        expect(head.count).toEqual({ min: 4, max: 4 });
        applyPendingChoiceSubmit(state, {
            playerId: "p2",
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: top("p2", 4),
        });
        // The graveyard is empty: a fifth pick would have no legal answer.
        expect(state.pendingChoices?.[0]?.kind).toBe("reorder-library");
        expect(state.players[1].library.map((c) => c.id)).toEqual(top("p2", 4));
        expect(state.players[1].exile).toHaveLength(3);
    });
});

describe("the searching player sees only the narrowed cards (CR 400.2)", () => {
    it("the projection exposes the top four to the searcher and nothing to the opponent", () =>
        withTemporaryDefinition(ANY_CARD, () => {
            const state = board();
            cast(state, ANY_CARD, "p2");
            const seen = projectPublicState(state, 1, "p2").players[1];
            expect(seen.librarySearch?.map((c) => c.id)).toEqual(top("p2", 4));
            expect(seen.library.count).toBe(7);
            const other = projectPublicState(state, 1, "p1");
            expect(other.players[1].librarySearch).toBeUndefined();
            expect(other.pendingChoices?.[0].candidateIds).toBeUndefined();
            expect(
                projectFullState(state, 1).players[1].librarySearch
            ).toHaveLength(4);
        }));

    it("the guard survives the wire projection", () => {
        const projected = projectPublicState(board(), 1, "p2");
        expect(librarySearchTopCount(projected, "p2")).toBe(4);
        expect(librarySearchTopCount(projected, "p1")).toBeUndefined();
    });
});
