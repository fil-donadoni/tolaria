// The census of the store's `activate` decisions (issue #13539): one fixture
// entry per activation move kind, read through the engine the way
// `bun run playbook:activate-census` reads a store.

import { describe, expect, it } from "vitest";
import { BLADE_SCENARIOS } from "../../blade/registry";
import { verdictFromScenario } from "../../verdicts/registrySource";
import {
    formatPlaybookActivateCensus,
    playbookActivateCensus,
} from "../activateCensus";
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
                kind: "activate-ability",
                ops: ["choice", "libraryLook", "moveZone"],
                costOnly: true,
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
                kind: "activate-granted-ability",
                ops: [MANA_ONLY_OPS],
                costOnly: false,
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

    it("reads a loop's Ops off its first step, with no cost to separate (CR 732.2a)", () => {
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
                kind: "activate-ability",
                ops,
                costOnly: false,
                suspended: false,
                sameAsPass: false,
                sameAsOther: false,
                inResponse: false,
                right: false,
            },
            {
                kind: "repeat-loop",
                ops,
                costOnly: null,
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
});
