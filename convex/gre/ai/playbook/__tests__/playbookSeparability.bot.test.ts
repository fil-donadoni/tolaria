// The separability gate (ADR 0187 Amendment V rule 1, issue #12172): an
// entry the Generated Vector does not tell apart from one that says the
// opposite is refused, whatever its source, and counted by its declared
// Minimal Pair's Discriminant.

import { describe, expect, it } from "vitest";
import {
    PLAYBOOK_SEPARABILITY_EPSILON,
    playbookOpposes,
    playbookSeparabilityGate,
    separabilityCensus,
    separabilityRefusalReason,
} from "../separability";
import {
    PLAYBOOK_ENTRY_SCHEMA,
    type NamedVector,
    type PlaybookEntry,
    type PlaybookSource,
} from "../types";

const OWNER: PlaybookSource = { id: "owner", kind: "owner" };
const MUST: PlaybookSource = { id: "blade-must", kind: "must-tier" };
const SYNTHETIC: PlaybookSource = { id: "model", kind: "synthetic" };

/** An entry at position `[x, n]` with two candidates — one raises `a`, one
 *  raises `b` — right on `right`. */
function entry(
    id: string,
    n: number,
    right: number,
    source: PlaybookSource = OWNER,
    verdictId = `v1-${id}`,
    gameId: string | null = null
): PlaybookEntry {
    const position: NamedVector = [["x", n]];
    const candidates: NamedVector[] = [
        [
            ["a", 1],
            ["x", n],
        ],
        [
            ["b", 1],
            ["x", n],
        ],
    ];
    return {
        schema: PLAYBOOK_ENTRY_SCHEMA,
        id: `pb1-${id}`,
        verdictId,
        position: {} as PlaybookEntry["position"],
        candidates: candidates.map((_, i) => ({
            key: JSON.stringify({ kind: "cast-spell", i }),
            description: `c${i}`,
        })) as PlaybookEntry["candidates"],
        rightIndexes: [right],
        decisionClass: "cast",
        source,
        game: gameId === null ? null : { gameId },
        catalogueVersion: "test",
        vectors: { position, candidates },
    };
}

const ids = (entries: readonly PlaybookEntry[]) => entries.map((e) => e.id);

describe("the separability gate (issue #12172)", () => {
    it("the shipped ε is the variant scale", () => {
        expect(PLAYBOOK_SEPARABILITY_EPSILON).toBe(14);
    });

    it("an entry opposes another when it supports none of its right moves", () => {
        expect(playbookOpposes(entry("a", 10, 0), entry("b", 10, 1))).toBe(
            true
        );
        expect(playbookOpposes(entry("a", 10, 0), entry("b", 10, 0))).toBe(
            false
        );
        // Two right moves, one of them the asked entry's: no opposition.
        const both = { ...entry("b", 10, 1), rightIndexes: [0, 1] };
        expect(playbookOpposes(entry("a", 10, 0), both)).toBe(false);
    });

    it("refuses both of two opposite entries within ε, of any source, and keeps the rest", () => {
        const store = [
            entry("yes", 10, 0, SYNTHETIC),
            entry("no", 12, 1, OWNER),
            // Near and agreeing: kept.
            entry("agrees", 30, 0),
            entry("agrees-too", 31, 0),
            // Opposite, but farther than ε from every entry: kept.
            entry("far-no", 60, 1),
        ];
        const gate = playbookSeparabilityGate(store, 5);
        expect(ids(gate.kept)).toEqual([
            "pb1-agrees",
            "pb1-agrees-too",
            "pb1-far-no",
        ]);
        expect(
            gate.refused.map((r) => [r.entryId, r.opponent.entryId])
        ).toEqual([
            ["pb1-yes", "pb1-no"],
            ["pb1-no", "pb1-yes"],
        ]);
        expect(gate.refused[0].opponent.distance).toBe(2);
        expect(separabilityRefusalReason(gate.refused[0], 5)).toMatch(
            /inseparable.*within 5 — v1-no \(owner\) at distance 2/
        );
    });

    it("ε is inclusive, and an entry just beyond it is kept", () => {
        const pair = [entry("yes", 10, 0), entry("no", 15, 1)];
        expect(playbookSeparabilityGate(pair, 5).kept).toEqual([]);
        expect(ids(playbookSeparabilityGate(pair, 4).kept)).toEqual([
            "pb1-yes",
            "pb1-no",
        ]);
    });

    it("two decisions of one game never refuse each other", () => {
        const game = [
            entry("turn-3", 10, 0, OWNER, "v1-t3", "g"),
            entry("turn-4", 11, 1, OWNER, "v1-t4", "g"),
        ];
        expect(playbookSeparabilityGate(game, 5).refused).toEqual([]);
    });

    it("a must position is refused with every variant of it; a game only by the decision", () => {
        const store = [
            entry("p", 10, 0, MUST, "registry:p"),
            // The variant alone is beyond ε of the opposite entry.
            entry("p-hand", 3, 0, MUST, "registry:p ~variant:hand"),
            entry("q", 12, 1, MUST, "registry:q"),
            // One game: only its inseparable decision goes.
            entry("turn-3", 11, 1, OWNER, "v1-t3", "g"),
            entry("turn-9", 80, 1, OWNER, "v1-t9", "g"),
        ];
        const gate = playbookSeparabilityGate(store, 5);
        expect(ids(gate.kept)).toEqual(["pb1-turn-9"]);
        const variant = gate.refused.find((r) => r.entryId === "pb1-p-hand");
        expect(variant?.withItsJudgement).toBe(true);
        expect(variant?.judgement).toBe("must:registry:p");
        // The judgement's nearest opponent: turn-3, one away.
        expect(variant?.opponent.entryId).toBe("pb1-turn-3");
        expect(separabilityRefusalReason(variant!, 5)).toMatch(
            /another writing of its judgement/
        );
    });

    it("is one pass over every entry offered: the order does not matter, and a refused entry still refuses", () => {
        // `mid` opposes both ends; `left` and `right` agree with each
        // other. Dropping `mid` first would let the ends in.
        const store = [
            entry("left", 10, 0),
            entry("mid", 13, 1),
            entry("right", 16, 0),
        ];
        const forward = playbookSeparabilityGate(store, 3);
        const backward = playbookSeparabilityGate(store.slice().reverse(), 3);
        expect(forward.kept).toEqual([]);
        expect(new Set(backward.refused.map((r) => r.entryId))).toEqual(
            new Set(forward.refused.map((r) => r.entryId))
        );
    });
});

describe("the census of what the vector does not see (issue #12172)", () => {
    it("counts each refused judgement once, under its declared pair's Discriminant", () => {
        const store = [
            // A declared Minimal Pair, the anchor with one variant.
            entry("anchor", 10, 0, MUST, "registry:anchor"),
            entry("anchor-l", 11, 0, MUST, "registry:anchor ~variant:life"),
            entry("half", 12, 1, MUST, "registry:half"),
            // Two `must` positions no pair links.
            entry("r", 100, 0, MUST, "registry:r"),
            entry("s", 101, 1, MUST, "registry:s"),
            // An owner entry against a Synthetic one.
            entry("o", 200, 0, OWNER),
            entry("y", 201, 1, SYNTHETIC),
        ];
        const census = separabilityCensus(playbookSeparabilityGate(store, 5), [
            {
                anchor: "registry:anchor",
                half: "registry:half",
                discriminant: "step",
            },
        ]);
        expect(census.refusedEntries).toBe(7);
        expect(census.refusedJudgements).toBe(6);
        expect(census.bySource).toEqual([
            { source: "must-tier", entries: 5 },
            { source: "owner", entries: 1 },
            { source: "synthetic", entries: 1 },
        ]);
        expect(census.rows).toEqual([
            { key: "step", declared: true, judgements: 2, entries: 3 },
            { key: "undeclared", declared: false, judgements: 2, entries: 2 },
            {
                key: "owner × synthetic",
                declared: false,
                judgements: 1,
                entries: 1,
            },
            {
                key: "synthetic × owner",
                declared: false,
                judgements: 1,
                entries: 1,
            },
        ]);
    });

    it("files a judgement under its nearest opponent, whichever writing met it and in any order", () => {
        // The anchor's own nearest opponent is an unlinked `must` position
        // five away; its variant stands two from the declared half. The
        // judgement is refused by the half, and filed under the pair.
        const store = [
            entry("anchor", 10, 0, MUST, "registry:anchor"),
            entry("anchor-l", 18, 0, MUST, "registry:anchor ~variant:life"),
            entry("half", 20, 1, MUST, "registry:half"),
            entry("other", 5, 1, MUST, "registry:other"),
        ];
        const pairs = [
            {
                anchor: "registry:anchor",
                half: "registry:half",
                discriminant: "mana",
            },
        ];
        const rowsOf = (entries: PlaybookEntry[]) =>
            separabilityCensus(playbookSeparabilityGate(entries, 5), pairs)
                .rows;
        const expected = [
            { key: "mana", declared: true, judgements: 2, entries: 3 },
            { key: "undeclared", declared: false, judgements: 1, entries: 1 },
        ];
        expect(rowsOf(store)).toEqual(expected);
        expect(rowsOf(store.slice().reverse())).toEqual(expected);
    });
});
