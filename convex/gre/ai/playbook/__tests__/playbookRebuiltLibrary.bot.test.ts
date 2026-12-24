// The deciding seat's library in a rebuilt entry (issue #13934): the list the
// entry records minus the seat's cards elsewhere, as the live Bot's adapter
// rebuilds it — never the builder's filler basics.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../../cards";
import { projectPublicState } from "../../../../gameProjections";
import { PLACEHOLDER_CARD_ID } from "../../../constants";
import { candidateMoves } from "../../verdicts/candidates";
import { moveKey } from "../../../search";
import type { CardInstanceState, GameState } from "../../../state";
import { buildPositionFromSpec } from "../../blade/build";
import { seatPlayerId } from "../../blade/matcher";
import { projectedToGameState } from "../../stateAdapter";
import { activateReadingsOf } from "../activateReading";
import { rebuildEntryVectors, rebuiltPlaybookDecision } from "../entry";
import { PLAYBOOK_ENTRY_SCHEMA, type PlaybookEntry } from "../types";

type Position = PlaybookEntry["position"];

/** An entry over every candidate of `position`; right: the ones of `kind`. */
function entryAt(position: Position, kind: string): PlaybookEntry {
    const state = buildPositionFromSpec(position.spec, position.setup);
    const moves = candidateMoves(state, seatPlayerId(state, position.seat));
    const rightIndexes = moves.flatMap((m, i) => (m.kind === kind ? [i] : []));
    expect(rightIndexes.length).toBeGreaterThan(0);
    return {
        schema: PLAYBOOK_ENTRY_SCHEMA,
        id: "pb1-test",
        verdictId: "test",
        position,
        candidates: moves.map((m) => ({ key: moveKey(m), description: "" })),
        rightIndexes,
        decisionClass: "activate",
        source: { id: "owner", kind: "owner" },
        game: null,
        catalogueVersion: "test",
        vectors: { position: [], candidates: [] },
    };
}

function rebuiltState(position: Position): GameState {
    return rebuiltPlaybookDecision({
        id: "test",
        ...position,
        candidates: [],
    }).state;
}

function player(state: GameState, id: string) {
    const found = state.players.find((p) => p.id === id);
    if (!found) throw new Error(`no player ${id}`);
    return found;
}

const idOf = (name: string): string => getCardByName(name).id;
const idsOf = (library: readonly CardInstanceState[]): string[] =>
    library.map((c) => String(c.card.id));
const times = (n: number, name: string): string[] =>
    Array.from({ length: n }, () => name);

const DELTA: Position = {
    spec: {
        phase: "PRECOMBAT_MAIN",
        turn: 4,
        cards: [{ name: "Polluted Delta", owner: "me", zone: "battlefield" }],
    },
    seat: "me",
    deckKnowledge: [
        {
            seat: "me",
            cards: ["Polluted Delta", ...times(9, "Island"), "Swamp"],
        },
    ],
};

/** A card of the seat's in every zone, and the list they come from. */
const EVERYWHERE: Position = {
    spec: {
        phase: "PRECOMBAT_MAIN",
        turn: 4,
        cards: [
            { name: "Lightning Bolt", owner: "me", zone: "hand" },
            { name: "Mountain", owner: "me", zone: "battlefield" },
            { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
            { name: "Lightning Bolt", owner: "me", zone: "graveyard" },
            { name: "Savannah Lions", owner: "me", zone: "exile" },
            { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
        ],
    },
    seat: "me",
    deckKnowledge: [
        {
            seat: "me",
            cards: [
                ...times(4, "Lightning Bolt"),
                ...times(5, "Mountain"),
                ...times(2, "Grizzly Bears"),
                "Savannah Lions",
            ],
        },
        { seat: "opp", cards: times(12, "Grizzly Bears") },
    ],
};
const EVERYWHERE_LEFT = [
    ...times(2, "Lightning Bolt"),
    ...times(4, "Mountain"),
    "Grizzly Bears",
];

describe("a rebuilt entry's library (issue #13934)", () => {
    it("finds a card of the recorded list on a typed library search (CR 701.23a)", () => {
        const entry = entryAt(DELTA, "activate-ability");
        const [reading] = activateReadingsOf(entry);
        expect(reading).toMatchObject({ suspended: false, costOnly: false });
        expect(reading.effectColumns).toBeGreaterThan(0);
        const found = rebuildEntryVectors(entry).candidates[reading.index];
        expect(found).toContainEqual(["type.Land.battlefield.self", 1]);
    });

    it("is the live adapter's library, as a multiset of cards", () => {
        // The game as it stood: the seat's library holds what is left of its
        // list, in an order of its own.
        const game = buildPositionFromSpec(EVERYWHERE.spec);
        const me = seatPlayerId(game, "me");
        player(game, me).library = EVERYWHERE_LEFT.slice()
            .reverse()
            .map((name, i) => ({
                ...player(game, me).library[0],
                id: `game-${i}`,
                card: { id: idOf(name) },
            }));
        const live = projectedToGameState(
            projectPublicState(game, 1, me),
            [
                {
                    playerId: me,
                    cardIds: EVERYWHERE.deckKnowledge![0].cards.map(idOf),
                },
            ],
            me
        );
        const rebuilt = idsOf(player(rebuiltState(EVERYWHERE), me).library);
        expect(rebuilt.slice().sort()).toEqual(
            idsOf(player(live, me).library).sort()
        );
        expect(rebuilt.slice().sort()).toEqual(
            EVERYWHERE_LEFT.map(idOf).sort()
        );
        // The same order too: the list's, never the game's.
        expect(rebuilt).toEqual(idsOf(player(live, me).library));
    });

    it("leaves the other seat's library unnamed, as the live adapter does", () => {
        const state = rebuiltState(EVERYWHERE);
        const opp = player(state, seatPlayerId(state, "opp")).library;
        expect(opp).toHaveLength(53);
        expect(new Set(idsOf(opp))).toEqual(new Set([PLACEHOLDER_CARD_ID]));
    });

    it("keeps a library card the spec places, at its depth", () => {
        const placed = (libraryCount?: number): string[] => {
            const state = rebuiltState({
                ...EVERYWHERE,
                spec: {
                    ...EVERYWHERE.spec,
                    landCount: 1,
                    ...(libraryCount === undefined ? {} : { libraryCount }),
                    cards: [
                        ...EVERYWHERE.spec.cards,
                        {
                            name: "Mountain",
                            owner: "me",
                            zone: "library",
                            position: 2,
                        },
                        { name: "Grizzly Bears", owner: "me", zone: "library" },
                    ],
                },
            });
            return idsOf(player(state, seatPlayerId(state, "me")).library);
        };
        // Stated: four filler cards and the two placed ones.
        const stated = placed(4);
        expect(stated).toHaveLength(6);
        expect(stated[1]).toBe(idOf("Mountain"));
        expect(stated[5]).toBe(idOf("Grizzly Bears"));
        // Unstated: what is left of the list (one Mountain is `landCount`'s),
        // nothing duplicated.
        const unstated = placed();
        expect(unstated[1]).toBe(idOf("Mountain"));
        expect(unstated[unstated.length - 1]).toBe(idOf("Grizzly Bears"));
        expect(unstated.filter((c) => c === idOf("Grizzly Bears"))).toEqual([
            idOf("Grizzly Bears"),
        ]);
    });

    it("keeps the builder's library when no list is recorded for the seat", () => {
        const { deckKnowledge, ...rest } = EVERYWHERE;
        for (const position of [
            rest,
            { ...rest, deckKnowledge: [deckKnowledge![1]] },
        ]) {
            const state = rebuiltState(position);
            for (const p of state.players) {
                expect(idsOf(p.library)).toEqual(times(53, "Plains").map(idOf));
            }
        }
    });
});
