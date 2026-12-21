// `playbook:suspects` (issue #13797): the Suspect Verdicts of a store —
// every Synthetic Verdict asked back with its own unit left out, a contrary
// proposal ranked by its confidence; two synthetic judges at one position
// with no right move in common; the blind spot counted apart.
import { describe, expect, it } from "vitest";
import {
    formatPlaybookSuspects,
    parsePlaybookSuspectsArgs,
    playbookSuspectsOf,
    playbookSuspectsText,
    type SuspectStoreEntry,
} from "../lib/playbook-suspects";
import {
    playbookReferenceAnswer,
    playbookRequestOf,
} from "../../convex/gre/ai/playbook/contract";
import {
    PLAYBOOK_ENTRY_SCHEMA,
    type NamedVector,
    type PlaybookSourceKind,
} from "../../convex/gre/ai/playbook/types";

const JUDGE = "synthetic:m:high:judge-5";

/** Two candidates from position `[x, n]`: a cast that raises `a`, a cast
 *  that raises `b`. */
function twoWay(n: number): { position: NamedVector; after: NamedVector[] } {
    return {
        position: [["x", n]],
        after: [
            [
                ["a", 1],
                ["x", n],
            ],
            [
                ["b", 1],
                ["x", n],
            ],
        ],
    };
}

/** An entry at `[x, n]`, right on `right`, from game `gameId` at `seq`. */
function entry(
    id: string,
    n: number,
    right: number,
    options: {
        gameId?: string | null;
        seq?: number;
        kind?: PlaybookSourceKind;
        sourceId?: string;
        deck?: string;
        plan?: string;
        moveKind?: string;
    } = {}
): SuspectStoreEntry {
    const { position, after } = twoWay(n);
    const kind = options.kind ?? "synthetic";
    const gameId = options.gameId === undefined ? `g-${id}` : options.gameId;
    return {
        schema: PLAYBOOK_ENTRY_SCHEMA,
        id: `pb1-${id}`,
        verdictId: `v1-${id}`,
        position: {} as SuspectStoreEntry["position"],
        candidates: after.map((_, i) => ({
            key: JSON.stringify({ kind: options.moveKind ?? "cast-spell", i }),
            description: `c${i}`,
        })) as SuspectStoreEntry["candidates"],
        rightIndexes: [right],
        decisionClass: "cast",
        source: {
            id: options.sourceId ?? (kind === "synthetic" ? JUDGE : kind),
            kind,
        },
        game:
            gameId === null
                ? null
                : {
                      gameId,
                      ...(options.seq !== undefined
                          ? { seq: options.seq }
                          : {}),
                  },
        catalogueVersion: "test",
        vectors: { position, candidates: after },
        ...(kind === "synthetic"
            ? {
                  synthetic: {
                      deck: options.deck ?? "mono-red",
                      plan: options.plan ?? "aggro",
                  },
              }
            : {}),
    };
}

describe("the neighbour test: a Synthetic Verdict asked back with its unit left out", () => {
    it("is a suspect when other games' neighbours propose another move, at the reference answer's confidence", () => {
        const x = entry("x", 10, 0, { gameId: "g1", seq: 3 });
        const others = [
            entry("o1", 11, 1, { kind: "owner" }),
            entry("o2", 12, 1, { kind: "must-tier" }),
        ];
        const census = playbookSuspectsOf([x, ...others], 5);
        const suspect = census.suspects.find((s) => s.entryId === "pb1-x");
        const expected = playbookReferenceAnswer(
            playbookRequestOf(x.vectors.position, x.vectors.candidates, 5, [
                "cast-spell",
                "cast-spell",
            ]),
            others
        );
        expect(expected.proposal).toBe(1);
        expect(suspect).toMatchObject({
            positionId: "g1#3",
            decisionClass: "cast",
            deck: "mono-red",
            plan: "aggro",
            sourceId: JUDGE,
            signals: ["neighbours"],
            contrary: { index: 1, key: x.candidates[1].key },
            contrarySourceKinds: ["must-tier", "owner"],
        });
        expect(suspect?.confidence).toBe(expected.confidence);
    });

    it("never reads its own game: a same-game entry at its position does not contradict it", () => {
        // Same game as x, at x's very position, right on the other move. Read
        // by the neighbour test it would win at distance 0; left out with x's
        // unit, only the far entry of another game answers — and agrees.
        const x = entry("x", 10, 0, { gameId: "g1", seq: 3 });
        const twin = entry("twin", 10, 1, {
            gameId: "g1",
            seq: 4,
            kind: "owner",
        });
        const far = entry("far", 30, 0, { kind: "owner" });
        const census = playbookSuspectsOf([x, twin, far], 5);
        expect(
            census.suspects.find((s) => s.entryId === "pb1-x")
        ).toBeUndefined();
    });

    it("agreeing neighbours make no suspect", () => {
        const census = playbookSuspectsOf(
            [entry("x", 10, 0), entry("o", 11, 0, { kind: "owner" })],
            5
        );
        expect(census.suspects.map((s) => s.entryId)).not.toContain("pb1-x");
    });

    it("an entry no other entry answers is in the blind spot, never a suspect", () => {
        // `x` alone offers a `declare-attackers` move: the kinds gate gives no
        // proposal; `lone` is the store's only entry besides x.
        const x = entry("x", 10, 0, { moveKind: "declare-attackers" });
        const lone = entry("lone", 11, 1, { kind: "owner" });
        const census = playbookSuspectsOf([x, lone], 5);
        expect(census.suspects).toEqual([]);
        expect(census.synthetic).toBe(1);
        expect(census.blind).toBe(1);
        expect(census.byClass).toEqual([
            { key: "cast", entries: 1, suspects: 0, blind: 1 },
        ]);
    });

    it("only Synthetic Verdicts are asked", () => {
        const census = playbookSuspectsOf(
            [
                entry("owner", 10, 0, { kind: "owner" }),
                entry("must", 11, 1, { kind: "must-tier" }),
            ],
            5
        );
        expect(census.synthetic).toBe(0);
        expect(census.suspects).toEqual([]);
    });
});

describe("two judges disagree", () => {
    it("two synthetic sources at one position with different right moves are both suspects, unranked", () => {
        // One game: each entry is in the other's unit, so the neighbour test
        // reads neither (both in the blind spot) — only this signal sees them.
        const a = entry("a", 10, 0, { gameId: "g1", seq: 7 });
        const b = entry("b", 10, 1, {
            gameId: "g1",
            seq: 7,
            sourceId: "synthetic:m:high:judge-6",
        });
        const census = playbookSuspectsOf([a, b], 5);
        const byId = new Map(census.suspects.map((s) => [s.entryId, s]));
        expect(byId.get("pb1-a")).toMatchObject({
            signals: ["judges"],
            confidence: null,
            disagreeingSources: ["synthetic:m:high:judge-6"],
        });
        expect(byId.get("pb1-b")).toMatchObject({
            signals: ["judges"],
            confidence: null,
            disagreeingSources: [JUDGE],
        });
        expect(census.judges).toBe(2);
    });

    it("two sources sharing a right move do not disagree", () => {
        const a = entry("a", 10, 0, { gameId: "g1", seq: 7 });
        const b = entry("b", 10, 0, {
            gameId: "g1",
            seq: 7,
            sourceId: "synthetic:m:high:judge-6",
        });
        const census = playbookSuspectsOf([a, b], 5);
        expect(census.judges).toBe(0);
    });

    it("two sources at two different positions of one game do not disagree", () => {
        const census = playbookSuspectsOf(
            [
                entry("a", 10, 0, { gameId: "g1", seq: 7 }),
                entry("b", 10, 1, {
                    gameId: "g1",
                    seq: 8,
                    sourceId: "synthetic:m:high:judge-6",
                }),
            ],
            5
        );
        expect(census.judges).toBe(0);
    });
});

describe("the report and the suspects file", () => {
    function store(): SuspectStoreEntry[] {
        return [
            entry("x", 10, 0, { deck: "mono-red", seq: 1 }),
            entry("y", 50, 0, { deck: "uw-control", plan: "control", seq: 1 }),
            entry("o1", 11, 1, { kind: "owner" }),
            entry("o2", 51, 0, { kind: "owner" }),
        ];
    }

    it("prints suspects per Decision Class and per deck against their entries, the blind spot and the confidence spread", () => {
        const census = playbookSuspectsOf(store(), 5);
        expect(census.byDeck).toEqual([
            { key: "mono-red", entries: 1, suspects: 1, blind: 0 },
            { key: "uw-control", entries: 1, suspects: 0, blind: 0 },
        ]);
        const text = formatPlaybookSuspects(census);
        expect(text).toMatch(/per Decision Class/);
        expect(text).toMatch(/cast\s+2\s+1\s+0/);
        expect(text).toMatch(/per deck/);
        expect(text).toMatch(/mono-red\s+1\s+1/);
        expect(text).toMatch(/confidence/);
        // Aggregates only: no entry id crosses into the report.
        expect(text).not.toMatch(/pb1-/);
    });

    it("writes one JSON line per suspect, most confident first", () => {
        const lines = playbookSuspectsText(playbookSuspectsOf(store(), 5))
            .trim()
            .split("\n")
            .map((l) => JSON.parse(l) as Record<string, unknown>);
        expect(lines.map((l) => l.entryId)).toEqual(["pb1-x"]);
        expect(Object.keys(lines[0]).sort()).toEqual([
            "confidence",
            "contrary",
            "contrarySourceKinds",
            "decisionClass",
            "deck",
            "disagreeingSources",
            "entryId",
            "plan",
            "positionId",
            "schema",
            "signals",
            "sourceId",
        ]);
    });
});

describe("parsePlaybookSuspectsArgs", () => {
    it("reads the store, the suspects file and k", () => {
        expect(
            parsePlaybookSuspectsArgs([
                "--store",
                "a.jsonl,b.jsonl",
                "--out",
                "s.jsonl",
                "--k",
                "7",
            ])
        ).toEqual({ store: ["a.jsonl", "b.jsonl"], out: "s.jsonl", k: 7 });
    });

    it("defaults k and refuses a missing store or out", () => {
        expect(
            parsePlaybookSuspectsArgs(["--store", "a", "--out", "o"]).k
        ).toBe(5);
        expect(() => parsePlaybookSuspectsArgs(["--out", "o"])).toThrow(
            /--store/
        );
        expect(() => parsePlaybookSuspectsArgs(["--store", "a"])).toThrow(
            /--out/
        );
        expect(() =>
            parsePlaybookSuspectsArgs([
                "--store",
                "a",
                "--out",
                "o",
                "--k",
                "0",
            ])
        ).toThrow(/--k/);
    });
});
