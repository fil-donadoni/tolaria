// The library size a judge reads (issue #15496 finding). A position taken from
// a game states none, so the builder fills each library with its own pile; the
// size in play is what is left of the decklist the reader is granted.
import { describe, expect, it } from "vitest";
import { tryGetDefinition } from "../../../cards";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import { moveKey } from "../../search";
import { seatPlayerId } from "../blade/matcher";
import { withCountedLibraries } from "../playbook/rebuiltLibrary";
import { buildVerdictState, type Verdict } from "../verdicts";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { judgePositionOf } from "../verdicts/judgePositions";

const times = (n: number, name: string): string[] =>
    Array.from({ length: n }, () => name);

/** Three cards of each seat's are outside its library. */
const SPEC: ScenarioSpec = {
    phase: "PRECOMBAT_MAIN",
    turn: 4,
    activePlayer: "me",
    cards: [
        { name: "Lightning Bolt", owner: "me", zone: "hand" },
        { name: "Mountain", owner: "me", zone: "battlefield" },
        { name: "Lightning Bolt", owner: "me", zone: "graveyard" },
        { name: "Grizzly Bears", owner: "opp", zone: "hand" },
        { name: "Forest", owner: "opp", zone: "battlefield" },
        { name: "Grizzly Bears", owner: "opp", zone: "exile" },
    ],
};
const MY_LIST = [...times(4, "Lightning Bolt"), ...times(36, "Mountain")];
/** Longer than the builder's own pile, so its library has to grow. */
const OPP_LIST = [...times(4, "Grizzly Bears"), ...times(76, "Forest")];
const BOTH: Verdict["deckKnowledge"] = [
    { seat: "me", cards: MY_LIST },
    { seat: "opp", cards: OPP_LIST },
];

function verdictAt(
    spec: ScenarioSpec,
    deckKnowledge: Verdict["deckKnowledge"]
): Verdict {
    const verdict: Verdict = {
        id: "library-count",
        spec,
        seat: "me",
        ...(deckKnowledge ? { deckKnowledge } : {}),
        candidates: [],
        answer: { kind: "right", rightIndexes: [0] },
        author: "test",
        createdAt: "",
        source: "authored",
    };
    const state = buildVerdictState(verdict);
    return {
        ...verdict,
        candidates: candidateMoves(state, seatPlayerId(state, "me")).map(
            (m) => ({ key: moveKey(m), description: "" })
        ),
    };
}

/** The two library lines of the board: the reader's, then the opponent's. */
function libraryLines(
    spec: ScenarioSpec,
    deckKnowledge: Verdict["deckKnowledge"]
): string[] {
    const row = judgePositionOf(verdictAt(spec, deckKnowledge));
    if ("error" in row) throw new Error(row.error);
    return row.board.split("\n").filter((l) => l.startsWith("Library: "));
}

describe("the library size a judge reads", () => {
    it("is what is left of each decklist granted", () => {
        expect(libraryLines(SPEC, BOTH)).toEqual([
            "Library: 37 cards",
            "Library: 77 cards",
        ]);
    });

    it("is the one the position states, when it states one", () => {
        expect(libraryLines({ ...SPEC, libraryCount: 5 }, BOTH)).toEqual([
            "Library: 5 cards",
            "Library: 5 cards",
        ]);
    });

    it("stays the built one for a seat with no decklist granted", () => {
        const [mine, theirs] = libraryLines(SPEC, [BOTH![0]]);
        const [, built] = libraryLines(SPEC, undefined);
        expect(mine).toBe("Library: 37 cards");
        expect(theirs).toBe(built);
    });

    it("keeps a library card the position places, at its depth from the nearer end", () => {
        const placed: ScenarioSpec = {
            ...SPEC,
            cards: [
                ...SPEC.cards,
                {
                    name: "Savannah Lions",
                    owner: "me",
                    zone: "library",
                    position: 2,
                },
                { name: "Grizzly Bears", owner: "me", zone: "library" },
            ],
        };
        for (const size of [20, 80]) {
            const state = buildVerdictPosition(placed);
            const me = seatPlayerId(state, "me");
            const counted = withCountedLibraries(state, { spec: placed }, [
                { playerId: me, cards: times(size, "Mountain") },
            ]);
            const library = counted.players.find((p) => p.id === me)!.library;
            const names = library.map(
                (c) => tryGetDefinition(String(c.card.id))?.name
            );
            expect(names).toHaveLength(size - 3);
            expect(names.indexOf("Savannah Lions")).toBe(1);
            expect(names.indexOf("Grizzly Bears")).toBe(size - 4);
            expect(new Set(library.map((c) => c.id)).size).toBe(size - 3);
        }
    });

    it("leaves a library the position names whole as it is", () => {
        const [mine, theirs] = libraryLines(
            {
                ...SPEC,
                namedLibrary: { me: true },
                cards: [
                    ...SPEC.cards,
                    { name: "Mountain", owner: "me", zone: "library" },
                ],
            },
            BOTH
        );
        expect(mine).toBe("Library: 1 cards");
        expect(theirs).toBe("Library: 77 cards");
    });
});
