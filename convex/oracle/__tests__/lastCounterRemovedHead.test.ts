// The "last counter removed" trigger head: "when the last <counter> counter
// is removed from <this permanent>" (CR 122.1, CR 603.2), and its exile form
// "… from this card while it's exiled" (CR 113.6b — the zone the ability
// functions from), over the engine's `COUNTER_REMOVED` event.
//
// The engine half (does the expanded ability FIRE on the last removal, and
// only from its zone?) is `convex/cards/__tests__/counterRemovedHead.test.ts`.
//
// No corpus card prints the head beside a body this grammar reads whole yet,
// so the goldens are probe cards over the corpus phrasing; the corpus rows
// themselves are pinned to have their HEAD consumed, the gap moving on to
// the body.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

/** The grammar path each refused line stopped at. */
function gapPaths(card: OracleCard): string[][] {
    const outcome = compileCard(card);
    if (outcome.state !== "unparsed") return [];
    return outcome.gaps.map((gap) => [...(gap.attribution?.path ?? [])]);
}

const probe = (line: string): OracleCard =>
    oracleCard({
        name: "Probe Mine",
        manaCost: "{1}{R}",
        typeLine: "Artifact",
        oracleText: line,
        power: undefined,
        toughness: undefined,
    });

/** Riftmarked Knight's corpus row, verbatim (`data/oracle-corpus.json.gz`). */
const RIFTMARKED_KNIGHT: OracleCard = {
    oracleId: "a20093c6-b8b4-4051-808f-febd030f7fe4",
    name: "Riftmarked Knight",
    manaCost: "{1}{W}{W}",
    typeLine: "Creature — Human Rebel Knight",
    oracleText:
        "Protection from black; flanking (Whenever a creature without flanking blocks this creature, the blocking creature gets -1/-1 until end of turn.)\nSuspend 3—{1}{W}{W}\nWhen the last time counter is removed from this card while it's exiled, create a 2/2 black Knight creature token with flanking, protection from white, and haste.",
    power: "2",
    toughness: "2",
    layout: "normal",
};

/** Orcish Mine's corpus row, verbatim. */
const ORCISH_MINE: OracleCard = {
    oracleId: "a6bfa03e-6317-4550-960b-fbd2a30e521f",
    name: "Orcish Mine",
    manaCost: "{1}{R}{R}",
    typeLine: "Enchantment — Aura",
    oracleText:
        "Enchant land\nThis Aura enters with three ore counters on it.\nAt the beginning of your upkeep and whenever enchanted land becomes tapped, remove an ore counter from this Aura.\nWhen the last ore counter is removed from this Aura, destroy enchanted land and this Aura deals 2 damage to that land's controller.",
    layout: "normal",
};

describe("'last counter removed' trigger head — goldens (CR 122.1, CR 603.2)", () => {
    it("the source's own last counter, on the battlefield", () => {
        const line =
            "When the last ore counter is removed from this artifact, it deals 2 damage to each opponent.";
        expect(sortKeys(compiled(probe(line)))).toEqual(
            sortKeys({
                name: "Probe Mine",
                types: ["Artifact"],
                manaCost: { X: 1, R: 1 },
                oracleText: line,
                triggerDescriptors: [
                    {
                        id: "probe-mine-trigger",
                        oracleText: line,
                        head: {
                            kind: "counter-removed",
                            scope: "self",
                            counterType: "ore",
                            last: true,
                        },
                        effects: [
                            {
                                op: "dealDamage",
                                to: { player: "opponent" },
                                amount: 2,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it('"from this card while it\'s exiled" functions from exile (CR 113.6b)', () => {
        const text =
            "Suspend 3—{1}{W}{W}\nWhen the last time counter is removed from this card while it's exiled, create a 2/2 black Knight creature token with haste.";
        const card = oracleCard({
            name: "Probe Suspender",
            manaCost: "{2}{W}",
            typeLine: "Creature — Human Knight",
            oracleText: text,
        });
        expect(sortKeys(compiled(card))).toEqual(
            sortKeys({
                name: "Probe Suspender",
                types: ["Creature"],
                subtypes: ["Human", "Knight"],
                manaCost: { X: 2, W: 1 },
                power: 2,
                toughness: 2,
                oracleText: text,
                staticAbilities: ["suspend 3"],
                suspend: { X: 1, W: 2 },
                triggerDescriptors: [
                    {
                        id: "probe-suspender-trigger",
                        oracleText:
                            "When the last time counter is removed from this card while it's exiled, create a 2/2 black Knight creature token with haste.",
                        head: {
                            kind: "counter-removed",
                            scope: "self",
                            counterType: "time",
                            last: true,
                        },
                        zone: "exile",
                        effects: [
                            {
                                op: "createToken",
                                controller: "controller",
                                token: {
                                    name: "Knight",
                                    types: ["Creature"],
                                    subtypes: ["Knight"],
                                    colors: ["B"],
                                    power: 2,
                                    toughness: 2,
                                    staticAbilities: ["haste"],
                                },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it('"it" behind the head is the source (CR 608.2h)', () => {
        const line =
            "When the last time counter is removed from this artifact, sacrifice it.";
        expect(compiled(probe(line)).triggerDescriptors?.[0]?.effects).toEqual([
            { op: "sacrifice", target: { ref: "$source" } },
        ]);
    });
});

describe("'last counter removed' trigger head — the corpus rows read their head", () => {
    it("Riftmarked Knight and Orcish Mine stop on their bodies, never on the head", () => {
        for (const card of [RIFTMARKED_KNIGHT, ORCISH_MINE]) {
            const paths = gapPaths(card);
            expect(paths.length).toBeGreaterThan(0);
            expect(paths.flat()).not.toContain("trigger head");
        }
    });
});

describe("'last counter removed' trigger head — refusals", () => {
    it.each([
        // CR 113.6b — "this card" names the source off the battlefield, and
        // the line must say which zone.
        "When the last time counter is removed from this card, you gain 3 life.",
        // A permanent's own counters are never read "while it's exiled".
        "When the last ore counter is removed from this artifact while it's exiled, you gain 3 life.",
        // Not "the last": every removal, a head of its own.
        "Whenever a time counter is removed from this artifact, you gain 3 life.",
        // Another object's counters.
        "When the last time counter is removed from target artifact, you gain 3 life.",
    ])("%s", (line) => {
        expect(compileCard(probe(line)).state).toBe("unparsed");
    });
});
