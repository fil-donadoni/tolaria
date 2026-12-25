// The Playbook read on a verdict (ADR 0187 Decision 9, issue #11347): the
// first reading's measurement. `searchVerdict` handed a Playbook asks it once,
// reads its first proposal against the verdict ("Playbook alone") and against
// each seed's pick; the search is handed it only under a variant that weighs
// it, so the Brain arm stays today's search byte for byte.

import { afterEach, describe, expect, it } from "vitest";
import {
    formatPlaybookReading,
    searchVerdict,
    verdictsFromRegistry,
    type Verdict,
    type VerdictSearchRow,
} from "../../verdicts";
import { LADDER_VARIANTS, setSearchVariant } from "../../searchVariant";
import {
    setRootDecisionSink,
    type RootDecisionRecord,
} from "../../decisionTelemetry";
import { playbookEntriesOfFiles } from "../entriesFile";
import {
    fullPullPlaybook,
    entryProposing,
    SEEDS,
    THREE_CREATURES,
} from "./playbook.fixture";

const BUDGET = { iterations: THREE_CREATURES.budget.iterations, seeds: SEEDS };

/** The three-creature board as a verdict: casting a one-drop is right. */
function oneDropVerdict(): Verdict {
    const v = verdictsFromRegistry([THREE_CREATURES]).verdicts[0];
    if (!v) throw new Error("the fixture yields no verdict");
    return v;
}

/** A Playbook whose only entry proposes the Grizzly Bears there. */
function bearsPlaybook() {
    return fullPullPlaybook([
        entryProposing(THREE_CREATURES, {
            kind: "cast-spell",
            card: "Grizzly Bears",
        }),
    ]);
}

afterEach(() => setSearchVariant(null));

describe("a verdict read with a Playbook (ADR 0187 Decision 9)", () => {
    it("with no weight, the searches are today's and the proposal is read beside them", () => {
        const verdict = oneDropVerdict();
        const alone = searchVerdict(verdict, BUDGET);
        const read = searchVerdict(verdict, BUDGET, bearsPlaybook());
        expect(read.picks).toEqual(alone.picks);
        expect(read.agreed).toBe(SEEDS.length);
        const reading = read.playbook!;
        expect(reading.proposed).not.toBeNull();
        expect(verdict.candidates[reading.proposed!].description).toMatch(
            /Grizzly Bears/
        );
        expect(reading.proposal).toMatch(/Grizzly Bears/);
        expect(reading.agrees).toBe(false);
        expect(reading.nearestDistance).toBe(0);
        // Nothing was handed to the search, so nothing was bought.
        expect(read.boughtVisits).toEqual(SEEDS.map(() => 0));
        expect(reading.pickIsProposal).toEqual(SEEDS.map(() => false));
    }, 240_000);

    // The search records a consultation only when it was handed the
    // Playbook; the pick stays its own (issue #12077: the Bears are
    // outcome-equal with the one-drops and lose the tie-break, and the visits the
    // pull buys them never decide it).
    it("under the reading's variant, the search is handed the Playbook and keeps its own pick", () => {
        const consulted = (): number => {
            const records: RootDecisionRecord[] = [];
            setRootDecisionSink((r) => records.push(r));
            try {
                searchVerdict(oneDropVerdict(), BUDGET, bearsPlaybook());
            } finally {
                setRootDecisionSink(null);
            }
            return records.filter((r) => r.playbook !== undefined).length;
        };
        expect(consulted()).toBe(0);
        setSearchVariant(LADDER_VARIANTS["playbook-root-weight-1"]);
        expect(consulted()).toBe(SEEDS.length);
        const read = searchVerdict(oneDropVerdict(), BUDGET, bearsPlaybook());
        expect(read.agreed).toBe(SEEDS.length);
        expect(read.playbook!.pickIsProposal).toEqual(SEEDS.map(() => false));
        // Issue #14269: what the pull cost the other moves, seed by seed.
        expect(read.iterations).toHaveLength(SEEDS.length);
        for (let i = 0; i < SEEDS.length; i++) {
            expect(read.boughtVisits![i]).toBeGreaterThan(0);
            expect(read.boughtVisits![i]).toBeLessThan(read.iterations![i]);
        }
    }, 240_000);
});

describe("the Playbook reading's report", () => {
    const row = (
        id: string,
        cls: string,
        reading: VerdictSearchRow["playbook"]
    ): VerdictSearchRow => ({
        verdictId: id,
        class: cls,
        timing: false,
        agreed: 1,
        seeds: 2,
        picks: [],
        searchMs: 20,
        playbook: reading,
    });

    it("counts a verdict with no proposal as a miss, and prints the answered share", () => {
        const text = formatPlaybookReading([
            row("a", "cast", {
                proposed: 0,
                agrees: true,
                nearestDistance: 3,
                support: 2,
                confidence: 0.5,
                pull: 0,
                ms: 4,
                pickIsProposal: [true, false],
            }),
            row("b", "cast", {
                proposed: null,
                agrees: false,
                nearestDistance: null,
                support: 0,
                confidence: null,
                pull: null,
                ms: 2,
                pickIsProposal: [false, false],
            }),
        ]);
        expect(text).toContain(
            "  all                : 1/2 (50.0%)  answered 1/2 (50.0%)"
        );
        expect(text).toContain("  any distance       : 1/2 (50.0%) seeds");
    });
});

describe("a Playbook entries file", () => {
    const line = JSON.stringify(
        entryProposing(THREE_CREATURES, {
            kind: "cast-spell",
            card: "Grizzly Bears",
        })
    );

    it("reads every entry of every file", () => {
        expect(
            playbookEntriesOfFiles([{ name: "a.jsonl", text: `${line}\n\n` }])
        ).toHaveLength(1);
    });

    it("refuses an entry read twice, naming where", () => {
        expect(() =>
            playbookEntriesOfFiles([
                { name: "a.jsonl", text: line },
                { name: "b.jsonl", text: line },
            ])
        ).toThrow(/b\.jsonl:1: entry .* is read twice/);
    });

    it("refuses a line of another schema", () => {
        const other = JSON.stringify({ ...JSON.parse(line), schema: 2 });
        expect(() =>
            playbookEntriesOfFiles([{ name: "a.jsonl", text: other }])
        ).toThrow(/a\.jsonl:1: schema 2/);
    });
});
