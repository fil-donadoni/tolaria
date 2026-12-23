// The census of the store's `activate` decisions (issue #13539): one fixture
// entry per activation move kind, read through the engine the way
// `bun run playbook:activate-census` reads a store.

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../blade/registry";
import { verdictFromScenario } from "../../verdicts/registrySource";
import {
    formatActivateCensusReport,
    formatPlaybookActivateCensus,
    playbookActivateCensus,
} from "../activateCensus";
import { activateCensusReport } from "../activateCensusReport";
import {
    formatPlaybookActivatePicks,
    NOT_REBUILT_OPS,
    parsePolicyPicks,
    playbookActivatePicks,
    POLICY_PICKS_FORMAT,
    type PickDecision,
    type PolicyPicks,
} from "../activatePicks";
import {
    activateReadingsOf,
    activateReadingsOfStore,
    MANA_ONLY_OPS,
    type ActivateReading,
} from "../activateReading";
import { playbookEntryOf } from "../entry";
import type { PlaybookEntry } from "../types";

const OWNER = { id: "owner", kind: "owner" } as const;

function entryOfLabel(label: string): PlaybookEntry {
    const scenario = BLADE_SCENARIOS.find((s) => s.label === label);
    if (!scenario) throw new Error(`no blade entry "${label}"`);
    const lowered = verdictFromScenario(scenario);
    if (!("verdict" in lowered))
        throw new Error(`"${label}" yields no Verdict`);
    const out = playbookEntryOf(lowered.verdict, {
        source: OWNER,
        catalogueVersion: "test",
    });
    if (!("entry" in out)) throw new Error(`${label}: ${out.refused}`);
    return out.entry;
}

/** One `activate` entry per move kind. */
const FIXTURES = {
    // Polluted Delta: pay 1 life, sacrifice it — search for an Island and put
    // it onto the battlefield; a trigger is on the stack.
    "activate-ability":
        "charter: cracks its fetchland for the only answer to a trigger on the stack",
    // Channel's player-level grant: pay 1 life, add {C}.
    "activate-granted-ability":
        "channel: activates a player-level grant to fund a lethal Fireball (#2903)",
    // Island tapped in response to a Lair's return trigger.
    "activate-mana-ability":
        "return-cost mana float: the land a Lair's trigger returns taps first to fund a two-drop (#12210)",
    // Splinter Twin on Deceiver Exarch, proposed as one shortcut.
    "repeat-loop":
        "combo: activates Splinter Twin on enchanted Deceiver Exarch",
} as const;

function readingsOf(kind: keyof typeof FIXTURES): ActivateReading[] {
    return activateReadingsOf(entryOfLabel(FIXTURES[kind]));
}

describe("the census of the store's activate decisions (issue #13539)", () => {
    it("reads a fetch in response as suspended: its search never resolves in the probe", () => {
        expect(readingsOf("activate-ability")).toEqual([
            {
                // Candidate 0 is `pass`.
                index: 1,
                kind: "activate-ability",
                ops: ["choice", "libraryLook", "moveZone"],
                costOnly: true,
                costColumns: expect.any(Number),
                effectColumns: expect.any(Number),
                suspended: true,
                sameAsPass: false,
                sameAsOther: false,
                inResponse: true,
                right: true,
            },
        ]);
    }, 120_000);

    it("reads a player-level grant's mana as its effect, not its life cost", () => {
        expect(readingsOf("activate-granted-ability")).toEqual([
            {
                index: expect.any(Number),
                kind: "activate-granted-ability",
                ops: [MANA_ONLY_OPS],
                costOnly: false,
                costColumns: expect.any(Number),
                effectColumns: expect.any(Number),
                suspended: false,
                sameAsPass: false,
                sameAsOther: false,
                inResponse: false,
                right: true,
            },
        ]);
    }, 120_000);

    it("reads a mana ability's pool, an intrinsic one included (CR 305.6)", () => {
        const readings = readingsOf("activate-mana-ability");
        expect(readings).toHaveLength(4);
        for (const r of readings) {
            expect(r).toMatchObject({
                kind: "activate-mana-ability",
                ops: [MANA_ONLY_OPS],
                costOnly: false,
                suspended: false,
                inResponse: true,
            });
        }
        expect(readings.map((r) => r.right)).toEqual([
            true,
            false,
            false,
            false,
        ]);
    }, 120_000);

    it("reads a loop's Ops off its first step, with no cost to separate (CR 733.2a)", () => {
        const readings = readingsOf("repeat-loop");
        const ops = [
            "createTokenCopy",
            "delayedTrigger",
            "exile",
            "grantAbility",
            "if",
        ];
        expect(readings).toEqual([
            {
                index: expect.any(Number),
                kind: "activate-ability",
                ops,
                costOnly: false,
                costColumns: expect.any(Number),
                effectColumns: expect.any(Number),
                suspended: false,
                sameAsPass: false,
                sameAsOther: false,
                inResponse: false,
                right: false,
            },
            {
                index: expect.any(Number),
                kind: "repeat-loop",
                ops,
                costOnly: null,
                costColumns: 0,
                effectColumns: 0,
                suspended: false,
                sameAsPass: false,
                sameAsOther: false,
                inResponse: false,
                right: true,
            },
        ]);
    }, 120_000);

    it("reads the cost board at the candidate's own horizon: a ping that wears off at cleanup is cost-only", () => {
        // Walking Ballista at the opponent's end step, the stack empty and
        // `pass` ending the step: each probe reads past the step's end. The
        // ping at a creature that survives leaves nothing once its damage
        // wears off (CR 514.2); the pings at a player change a life total.
        const readings = activateReadingsOf(
            entryOfLabel(
                "activation timing: does not shoot away its own last counter at the opponent's end step"
            )
        );
        expect(readings.map((r) => [r.ops, r.costOnly, r.suspended])).toEqual([
            [["dealDamage"], true, false],
            [["dealDamage"], false, false],
            [["dealDamage"], false, false],
        ]);
    }, 120_000);

    it("sums the store's activate entries per kind and per Op, aggregates only", () => {
        const entries = Object.values(FIXTURES).map(entryOfLabel);
        // A cast decision is not read; a position that no longer rebuilds is
        // counted as refused.
        const cast = entryOfLabel(
            "positive-control: plays its only land on an empty board"
        );
        const broken: PlaybookEntry = {
            ...entries[0],
            candidates: [
                {
                    key: '{"kind":"activate-ability","card":"x"}',
                    description: "gone",
                },
            ],
        };
        const census = playbookActivateCensus(
            activateReadingsOfStore([...entries, cast, broken])
        );
        expect(census.entries).toBe(5);
        expect(census.refused).toBe(1);
        expect(census.total).toMatchObject({
            count: 8,
            right: 4,
            costOnly: 1,
            costUnread: 1,
            suspended: 1,
            inResponse: 5,
        });
        expect(census.kinds.map((r) => [r.name, r.count])).toEqual([
            ["activate-mana-ability", 4],
            ["activate-ability", 2],
            ["activate-granted-ability", 1],
            ["repeat-loop", 1],
        ]);
        expect(census.ops.find((r) => r.name === "libraryLook")).toMatchObject({
            count: 1,
            costOnly: 1,
            suspended: 1,
        });
        expect(census.ops.find((r) => r.name === MANA_ONLY_OPS)?.count).toBe(5);
        const table = formatPlaybookActivateCensus(census);
        expect(table).toContain("activate entries: 5 (1 no longer rebuild)");
        for (const name of ["Polluted Delta", "Island", "Channel", "Exarch"]) {
            expect(table).not.toContain(name);
        }
    }, 300_000);

    it("reads each activation's candidate index, and the columns its cost and its effect change", () => {
        const entry = entryOfLabel(
            "activation timing: does not shoot away its own last counter at the opponent's end step"
        );
        const readings = activateReadingsOf(entry);
        const kinds = entry.candidates.map(
            (c) => (JSON.parse(c.key) as { kind: string }).kind
        );
        expect(readings.map((r) => r.index)).toEqual(
            kinds.flatMap((k, i) => (k === "activate-ability" ? [i] : []))
        );
        // Every ping removes a counter: the cost changes a column. A ping
        // whose damage wears off leaves no effect column; a ping at a player
        // leaves one.
        for (const r of readings) {
            expect(r.costColumns).toBeGreaterThan(0);
            expect(r.effectColumns === 0).toBe(r.costOnly === true);
        }
    }, 120_000);

    it("counts an activation whose cost changes at least as many columns as its effect", () => {
        const base: ActivateReading = {
            index: 0,
            kind: "activate-ability",
            ops: ["draw"],
            costOnly: false,
            costColumns: 1,
            effectColumns: 3,
            suspended: false,
            sameAsPass: false,
            sameAsOther: false,
            inResponse: false,
            right: true,
        };
        const census = playbookActivateCensus([
            [
                base,
                { ...base, costColumns: 3 },
                { ...base, costColumns: 4 },
                // Cost-only and unread activations have no effect to weigh.
                { ...base, costOnly: true, effectColumns: 0 },
                { ...base, kind: "repeat-loop", costOnly: null },
            ],
        ]);
        expect(census.total).toMatchObject({
            count: 5,
            costOnly: 1,
            costUnread: 1,
            costHeavy: 2,
        });
        expect(formatPlaybookActivateCensus(census)).toContain("cost≥eff");
    });

    it("reads the Policy's pick by class, both ways, over decision × seed reads", () => {
        const activation = { kind: "activate-ability", ops: ["draw"] };
        const decisions: PickDecision[] = [
            // Right: the activation at 1. Seed 1 picks it, seed 2 passes.
            {
                id: "a",
                decisionClass: "activate",
                kinds: ["pass", "activate-ability", "cast-spell"],
                rightIndexes: [1],
                inResponse: false,
                activations: new Map([[1, activation]]),
            },
            // Right: a mana ability not rebuilt. Both seeds cast.
            {
                id: "b",
                decisionClass: "activate",
                kinds: ["activate-mana-ability", "cast-spell"],
                rightIndexes: [0],
                inResponse: null,
                activations: new Map(),
            },
            // Right: a land; the Policy activates on seed 1.
            {
                id: "c",
                decisionClass: "land-drop",
                kinds: ["play-land", "activate-ability", "pass"],
                rightIndexes: [0],
                inResponse: null,
                activations: new Map(),
            },
            // No activation candidate: in neither table.
            {
                id: "d",
                decisionClass: "cast",
                kinds: ["cast-spell", "pass"],
                rightIndexes: [0],
                inResponse: null,
                activations: new Map(),
            },
            // No pick: left out.
            {
                id: "e",
                decisionClass: "activate",
                kinds: ["activate-ability"],
                rightIndexes: [0],
                inResponse: false,
                activations: new Map([[0, activation]]),
            },
        ];
        const picks: PolicyPicks = {
            seeds: [1, 2],
            picks: [
                { seed: 1, entryId: "a", pick: 1, tied: false },
                { seed: 2, entryId: "a", pick: 0, tied: true },
                { seed: 1, entryId: "b", pick: 1, tied: false },
                { seed: 2, entryId: "b", pick: 1, tied: false },
                { seed: 1, entryId: "c", pick: 1, tied: false },
                { seed: 2, entryId: "c", pick: 0, tied: false },
                { seed: 1, entryId: "d", pick: 0, tied: false },
                { seed: 2, entryId: "d", pick: 1, tied: false },
                { seed: 1, entryId: "gone", pick: 0, tied: false },
            ],
        };
        const p = playbookActivatePicks(decisions, picks);
        expect(p.unknown).toBe(1);
        expect(p.whenRight.total).toMatchObject({
            decisions: 2,
            reads: 4,
            picked: { right: 1, pass: 1, activation: 0, cast: 2 },
            tied: 1,
        });
        expect(
            p.whenRight.kinds.map((r) => [r.name, r.decisions, r.picked.right])
        ).toEqual([
            ["activate-ability", 1, 1],
            ["activate-mana-ability", 1, 0],
        ]);
        expect(p.whenRight.ops.map((r) => r.name).sort()).toEqual(
            [NOT_REBUILT_OPS, "draw"].sort()
        );
        expect(p.whenRight.response.map((r) => r.name).sort()).toEqual([
            "(not rebuilt)",
            "stack empty",
        ]);
        expect(p.whenNot.total).toMatchObject({
            decisions: 1,
            reads: 2,
            picked: { right: 1, activation: 1 },
        });
        expect(p.whenNot.classes.map((r) => r.name)).toEqual(["land-drop"]);
        const table = formatPlaybookActivatePicks(p);
        expect(table).toContain("seeds 1, 2");
        expect(table).not.toContain('"a"');
    });

    it("refuses a file that is not the experiment's picks file", () => {
        expect(() => parsePolicyPicks('{"format":"other"}')).toThrow(
            /not a picks file/
        );
        expect(
            parsePolicyPicks(
                JSON.stringify({
                    format: POLICY_PICKS_FORMAT,
                    seeds: [7],
                    picks: [],
                })
            ).seeds
        ).toEqual([7]);
    });

    it("splits the report into the earlier store's Verdicts and the added ones, the picks in each", () => {
        const entries = Object.values(FIXTURES).map(entryOfLabel);
        const cast = entryOfLabel(
            "positive-control: plays its only land on an empty board"
        );
        const all = [...entries, cast];
        const earlier = new Set([entries[0].verdictId, cast.verdictId]);
        const picks: PolicyPicks = {
            seeds: [1],
            picks: [
                ...all.map((e) => ({
                    seed: 1,
                    entryId: e.id,
                    pick: e.rightIndexes[0],
                    tied: false,
                })),
                // A pick over another store: named in the whole store's
                // section, never in a split one.
                { seed: 1, entryId: "not-in-this-store", pick: 0, tied: false },
            ],
        };
        const report = activateCensusReport(all, { picks, earlier });
        expect(report.sections.map((s) => s.picks?.unknown)).toEqual([1, 0, 0]);
        expect(report.sections.map((s) => s.name)).toEqual([
            "all",
            "earlier",
            "added",
        ]);
        const [whole, before, added] = report.sections;
        expect(before.census.entries + added.census.entries).toBe(
            whole.census.entries
        );
        expect(before.census.entries).toBe(1);
        expect(
            (before.picks?.whenRight.total.decisions ?? 0) +
                (added.picks?.whenRight.total.decisions ?? 0)
        ).toBe(whole.picks?.whenRight.total.decisions);
        expect(whole.picks?.whenRight.total.picked.right).toBe(
            whole.picks?.whenRight.total.reads
        );
        const text = formatActivateCensusReport(report);
        expect(text).toContain("── earlier");
        expect(text).toContain("── added");
        for (const name of ["Polluted Delta", "Island", "Channel", "Exarch"]) {
            expect(text).not.toContain(name);
        }
    }, 300_000);
});
