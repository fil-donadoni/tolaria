// The contract between Tolaria and the Playbook service (ADR 0187): one
// fixture, `playbook-contract.jsonl` beside the module, that the private
// repository copies and tests its answer against. Here, Tolaria's side: the
// entries and the request are rebuilt from real registry Verdicts and must
// reproduce the committed text byte for byte, answer included.
//
// A deliberate change to the columns, the entry or the request rewrites it:
//   PLAYBOOK_CONTRACT_WRITE=1 bunx vitest run <this file>
// and the private repository copies the new file.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../blade/registry";
import { verdictFromScenario } from "../../verdicts/registrySource";
import {
    playbookContractText,
    playbookReferenceAnswer,
    playbookRequestOf,
    type PlaybookContractFixture,
} from "../contract";
import { playbookEntryOf } from "../entry";
import type { NamedVector, PlaybookEntry } from "../types";

const FIXTURE_PATH = fileURLToPath(
    new URL("../playbook-contract.jsonl", import.meta.url)
);

/** The position asked about: a land in hand on an empty board. */
const QUERY_LABEL = "positive-control: plays its only land on an empty board";

/** The entries the service holds: the same decision, a nearby land drop
 *  where passing is also right, and a far-away attack — so the fixture reads
 *  the k cutoff, a neighbour with two right moves, and the mapping of a
 *  stored move onto today's candidates by after-state. */
const ENTRY_LABELS = [
    QUERY_LABEL,
    "bounce land: Simic Growth Chamber is never played as the only land",
    "attack: Ragavan attacks an empty board",
];

const K = 2;

/** A constant, so the fixture does not move with every catalogue rebuild. */
const CATALOGUE_VERSION = "contract-fixture";

function entryOfLabel(label: string): PlaybookEntry {
    const scenario = BLADE_SCENARIOS.find((s) => s.label === label);
    if (!scenario) throw new Error(`no blade entry "${label}"`);
    const lowered = verdictFromScenario(scenario);
    if (!("verdict" in lowered))
        throw new Error(`"${label}" yields no Verdict`);
    const out = playbookEntryOf(lowered.verdict, {
        source: { id: "owner", kind: "owner" },
        catalogueVersion: CATALOGUE_VERSION,
    });
    if (!("entry" in out)) throw new Error(`"${label}": ${out.refused}`);
    return out.entry;
}

function buildFixture(): PlaybookContractFixture {
    const entries = ENTRY_LABELS.map(entryOfLabel);
    const query = entries[0];
    const request = playbookRequestOf(
        query.vectors.position,
        query.vectors.candidates,
        K
    );
    return {
        entries,
        request,
        answer: playbookReferenceAnswer(request, entries),
    };
}

const ENV: Record<string, string | undefined> =
    (globalThis as { process?: { env?: Record<string, string | undefined> } })
        .process?.env ?? {};

describe("playbook contract fixture (ADR 0187)", () => {
    it("Tolaria's side reproduces the committed request, entries and answer byte for byte", () => {
        const text = playbookContractText(buildFixture());
        if (ENV.PLAYBOOK_CONTRACT_WRITE === "1") {
            writeFileSync(FIXTURE_PATH, text);
        }
        expect(text).toBe(readFileSync(FIXTURE_PATH, "utf8"));
    });

    it("the fixture's answer proposes the land drop, out of the two nearest entries", () => {
        const { answer, entries } = buildFixture();
        // The query's own decision (distance 0) and Simic Growth Chamber
        // (whose two right moves both map) are read; Ragavan is cut by k.
        const supporting = new Set(
            answer.candidates.flatMap((c) => c.support.map((s) => s.entryId))
        );
        expect(supporting).toEqual(new Set([entries[0].id, entries[1].id]));
        expect(answer.candidates.map((c) => c.support.length)).toEqual([1, 2]);
        expect(answer.proposal).toBe(1);
    });
});

describe("playbook reference answer — after-states, never move names", () => {
    const v = (...rows: [string, number][]): NamedVector => rows;
    const entry = (
        id: string,
        position: NamedVector,
        candidates: NamedVector[],
        rightIndexes: number[]
    ): PlaybookEntry =>
        ({
            id,
            rightIndexes,
            source: { id: "owner", kind: "owner" },
            vectors: { position, candidates },
        }) as unknown as PlaybookEntry;

    it("maps a stored right move onto the request candidate that makes the same change", () => {
        // Stored: from {a:1}, the right move adds a `b`. Asked: from {a:2},
        // candidate 0 adds a `c`, candidate 1 adds a `b` — the order the
        // service is asked in is not the order the entry was stored in.
        const stored = entry(
            "e1",
            v(["a", 1]),
            [v(["a", 1], ["b", 1]), v(["a", 1], ["c", 1])],
            [0]
        );
        const request = playbookRequestOf(
            v(["a", 2]),
            [v(["a", 2], ["c", 1]), v(["a", 2], ["b", 1])],
            1
        );
        const answer = playbookReferenceAnswer(request, [stored]);
        expect(answer.proposal).toBe(1);
        expect(answer.candidates[1].support).toEqual([
            {
                entryId: "e1",
                source: { id: "owner", kind: "owner" },
                distance: 1,
                moveDistance: 0,
            },
        ]);
        expect(answer.candidates[0].support).toEqual([]);
    });

    it("reads only the k nearest entries, ties by id", () => {
        const near = entry("e-near", v(["a", 1]), [v(["a", 1], ["b", 1])], [0]);
        const far = entry("e-far", v(["a", 9]), [v(["a", 9], ["c", 1])], [0]);
        const request = playbookRequestOf(
            v(["a", 1]),
            [v(["a", 1], ["c", 1]), v(["a", 1], ["b", 1])],
            1
        );
        const answer = playbookReferenceAnswer(request, [far, near]);
        expect(answer.proposal).toBe(1);
        expect(answer.candidates[0].support).toEqual([]);
    });

    it("proposes nothing with no entry", () => {
        const request = playbookRequestOf(v(["a", 1]), [v(["a", 2])], 3);
        expect(playbookReferenceAnswer(request, []).proposal).toBeNull();
    });
});
