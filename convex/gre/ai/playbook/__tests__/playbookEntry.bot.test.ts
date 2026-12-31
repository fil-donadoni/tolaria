// A Verdict lowered to a Playbook entry (ADR 0187): sparse vectors named by
// column, zeros omitted; the vectors rebuilt from the stored position alone;
// the judgement, source and game named.

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../blade/registry";
import { generatedColumnIndex } from "../../generatedVector/columns";
import { verdictFromScenario } from "../../verdicts/registrySource";
import type { Verdict } from "../../verdicts/types";
import { playbookEntryOf, rebuildEntryVectors } from "../entry";
import type { NamedVector, PlaybookEntry } from "../types";

const OWNER = { id: "owner", kind: "owner" } as const;

function verdictOfLabel(label: string): Verdict {
    const scenario = BLADE_SCENARIOS.find((s) => s.label === label);
    if (!scenario) throw new Error(`no blade entry "${label}"`);
    const lowered = verdictFromScenario(scenario);
    if (!("verdict" in lowered))
        throw new Error(`"${label}" yields no Verdict`);
    return lowered.verdict;
}

function entryOf(verdict: Verdict): PlaybookEntry {
    const out = playbookEntryOf(verdict, {
        source: OWNER,
        catalogueVersion: "test",
    });
    if (!("entry" in out)) throw new Error(`${verdict.id}: ${out.refused}`);
    return out.entry;
}

/** Sparse, named by a column of this build, sorted by name, no zero. */
function expectSparseNamed(vector: NamedVector): void {
    const names = vector.map(([name]) => name);
    expect(names).toEqual(names.slice().sort());
    expect(new Set(names).size).toBe(names.length);
    for (const [name, count] of vector) {
        expect(generatedColumnIndex(name), name).toBeTypeOf("number");
        expect(count, name).not.toBe(0);
    }
}

describe("a Verdict as a Playbook entry (ADR 0187)", () => {
    it("pins one real Verdict's entry: a land in hand on an empty board", () => {
        const verdict = verdictOfLabel(
            "positive-control: plays its only land on an empty board"
        );
        const entry = entryOf(verdict);
        expect(entry.verdictId).toBe(verdict.id);
        expect(entry.rightIndexes).toEqual([1]);
        expect(entry.decisionClass).toBe("land-drop");
        expect(entry.game).toBeNull();
        expect(entry.source).toEqual(OWNER);
        expect(entry.catalogueVersion).toBe("test");
        expect(entry.position.spec).toEqual(verdict.spec);
        expect(entry.candidates.map((c) => c.description)).toEqual([
            "pass",
            "play Forest",
        ]);
        const board: NamedVector = [
            ["cards.library.opp", 20],
            ["cards.library.self", 20],
            ["life.opp", 20],
            ["life.self", 20],
            // What each side's life is after its own step triggers: no
            // trigger here, so its life (issue #13881).
            ["selfHarm.lifeLeft.opp", 20],
            ["selfHarm.lifeLeft.self", 20],
            ["step.POSTCOMBAT_MAIN.self", 1],
        ];
        const before: NamedVector = [
            ["cards.hand.self", 1],
            ...board,
            ["type.Land.hand.self", 1],
        ].sort((a, b) => (a[0] < b[0] ? -1 : 1)) as NamedVector;
        expect(entry.vectors).toEqual({
            position: before,
            candidates: [
                before,
                [
                    ["cards.battlefield.self", 1],
                    ["cards.library.opp", 20],
                    ["cards.library.self", 20],
                    ["life.opp", 20],
                    ["life.self", 20],
                    ["mana.base.G.self", 1],
                    ["mana.base.total.self", 1],
                    ["mana.now.G.self", 1],
                    ["mana.now.total.self", 1],
                    ["selfHarm.lifeLeft.opp", 20],
                    ["selfHarm.lifeLeft.self", 20],
                    ["step.POSTCOMBAT_MAIN.self", 1],
                    ["type.Land.battlefield.self", 1],
                ],
            ],
        });
        expectSparseNamed(entry.vectors.position);
        entry.vectors.candidates.forEach(expectSparseNamed);
    });

    it("rebuilds the same vectors from the stored position alone — setup and deck knowledge included", () => {
        // Registry decisions walked to by setup steps, and one read with the
        // deciding seat's own list — the only list the vector reads, through
        // its Deck Needs; no registry entry knows its own seat's list, so
        // that one is authored: the parts of a position a rebuild could drop.
        const walked: Verdict[] = [];
        for (const scenario of BLADE_SCENARIOS) {
            if (walked.length === 3) break;
            if (scenario.tier !== "must" || !scenario.setup?.length) continue;
            const lowered = verdictFromScenario(scenario);
            if (!("verdict" in lowered)) continue;
            const out = playbookEntryOf(lowered.verdict, {
                source: OWNER,
                catalogueVersion: "test",
            });
            if ("entry" in out) walked.push(lowered.verdict);
        }
        expect(walked.length).toBe(3);
        const plain = verdictOfLabel(
            "positive-control: plays its only land on an empty board"
        );
        const informed: Verdict = {
            ...plain,
            deckKnowledge: [
                {
                    seat: plain.seat,
                    cards: [
                        "Forest",
                        "Urza's Tower",
                        "Urza's Mine",
                        "Urza's Power Plant",
                    ],
                },
            ],
        };
        // The list is read at all: the vectors move with it.
        expect(entryOf(informed).vectors).not.toEqual(entryOf(plain).vectors);
        for (const verdict of [...walked, informed]) {
            const entry = entryOf(verdict);
            // Through JSON, as an entry is stored.
            const stored = JSON.parse(JSON.stringify(entry)) as PlaybookEntry;
            expect(rebuildEntryVectors(stored), verdict.id).toEqual(
                entry.vectors
            );
        }
    });

    it("names the game a Verdict came from, and keeps the entry id off the vectors", () => {
        const verdict = verdictOfLabel(
            "positive-control: plays its only land on an empty board"
        );
        const inGame = entryOf({
            ...verdict,
            origin: { gameId: "g-1", seq: 7 },
        });
        expect(inGame.game).toEqual({ gameId: "g-1", seq: 7 });
        const plain = entryOf(verdict);
        expect(inGame.id).not.toBe(plain.id);
        const recomputed = playbookEntryOf(verdict, {
            source: OWNER,
            catalogueVersion: "another-catalogue",
        });
        expect("entry" in recomputed && recomputed.entry.id).toBe(plain.id);
        const otherSource = playbookEntryOf(verdict, {
            source: { id: "model-x", kind: "synthetic" },
            catalogueVersion: "test",
        });
        expect("entry" in otherSource && otherSource.entry.id).not.toBe(
            plain.id
        );
    });

    it("refuses a Verdict that proposes no move", () => {
        const verdict = verdictOfLabel(
            "positive-control: plays its only land on an empty board"
        );
        const refusedOf = (v: Verdict) => {
            const out = playbookEntryOf(v, {
                source: OWNER,
                catalogueVersion: "test",
            });
            return "refused" in out ? out.refused : null;
        };
        expect(
            refusedOf({ ...verdict, reading: { grade: "indifferent" } })
        ).toMatch(/Indifferent/);
        expect(
            refusedOf({
                ...verdict,
                answer: { kind: "forbidden", forbiddenIndexes: [] },
            })
        ).toMatch(/every candidate/);
        expect(refusedOf(verdict)).toBeNull();
    });
});
