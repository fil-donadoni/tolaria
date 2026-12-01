// "Whenever an opponent casts their first noncreature spell each turn, draw a
// card unless that player pays {X}, where X is this creature's power."
// (CR 601.2i + CR 205.2b head, CR 118.12 punisher, CR 208.1 power).
//
//  1. GOLDEN — Esper Sentinel compiled whole.
//  2. HEAD — the hydrated trigger counts only the caster's noncreature spells.
//  3. REFUSALS — each neighbour form stays unparsed.

import { describe, expect, it } from "vitest";
import type { GameEvent, PermanentView } from "../../cards/types";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const HEAD =
    "Whenever an opponent casts their first noncreature spell each turn, ";
const BODY =
    "draw a card unless that player pays {X}, where X is this creature's power.";
const SENTINEL = `${HEAD}${BODY}`;

function compiled(oracleText: string) {
    return compileCard(
        oracleCard({
            oracleId: "5def9f38-0a0b-4e8d-9f9d-29dcb46520b4",
            name: "Esper Sentinel",
            manaCost: "{W}",
            typeLine: "Artifact Creature — Human Soldier",
            oracleText,
            power: "1",
            toughness: "1",
        })
    );
}

describe("opponent's first noncreature spell + unless-pays draw (CR 118.12)", () => {
    it("GOLDEN: the trigger lowers to mayPay + if-not-draw reading the event caster and source power", () => {
        const out = compiled(SENTINEL);
        if (out.state === "unparsed") throw new Error(JSON.stringify(out.gaps));
        const [ability] = out.definition.compiledTriggeredAbilities!;
        expect(sortKeys(ability)).toEqual(
            sortKeys({
                id: "esper-sentinel-trigger",
                oracleText: SENTINEL,
                head: {
                    kind: "spell-cast",
                    scope: "opponent",
                    filter: { excludeTypes: ["Creature"] },
                    nthSpellThisTurn: 1,
                },
                effects: [
                    {
                        op: "mayPay",
                        player: { ref: "$event.caster" },
                        cost: { genericEqualTo: { ref: "$source.power" } },
                        prompt: "Pay {X}, where X is Esper Sentinel's power, to stop its controller drawing a card?",
                        bind: "$may1",
                    },
                    {
                        op: "if",
                        predicate: { not: { binding: "$may1" } },
                        then: [{ op: "draw", player: "controller", count: 1 }],
                    },
                ],
            })
        );
    });

    it.each([
        [
            "a second spell",
            `Whenever an opponent casts their second noncreature spell each turn, ${BODY}`,
        ],
        [
            "a bare X (no where-tail)",
            `${HEAD}draw a card unless that player pays {X}.`,
        ],
        [
            "another X definition",
            `${HEAD}draw a card unless that player pays {X}, where X is this creature's toughness.`,
        ],
        ["a fixed payment", `${HEAD}draw a card unless that player pays {2}.`],
        [
            "a power tail on a plain draw",
            `${HEAD}draw X cards, where X is this creature's power.`,
        ],
        [
            "a power tail on a life gain",
            `${HEAD}you gain X life, where X is this creature's power.`,
        ],
        [
            "a creature-spell head",
            `Whenever an opponent casts their first creature spell each turn, ${BODY}`,
        ],
    ])("REFUSES %s", (_label, oracleText) => {
        expect(compiled(oracleText).state).toBe("unparsed");
    });
});

describe("their first noncreature spell each turn head (CR 601.2i, CR 205.2b)", () => {
    function fires(
        spellTypes: string[],
        total: number,
        creatures: number,
        casterId = "p2"
    ): boolean {
        const out = compiled(SENTINEL);
        if (out.state === "unparsed") throw new Error(JSON.stringify(out.gaps));
        const trigger = resolveCompiledTrigger(
            out.definition.compiledTriggeredAbilities![0]!
        );
        return trigger.matches(
            {
                type: "SPELL_CAST",
                casterId,
                spellTypes,
                spellSubtypes: [],
                spellColors: [],
                casterSpellCountThisTurn: total,
                casterSpellTypeCountsThisTurn: { Creature: creatures },
            } as unknown as GameEvent,
            { controllerId: "p1", id: "src" } as unknown as PermanentView
        );
    }

    it("fires on the first noncreature spell even after creature spells", () => {
        expect(fires(["Instant"], 0, 0)).toBe(true);
        expect(fires(["Sorcery"], 2, 2)).toBe(true);
    });

    it("does not fire on a second noncreature spell, a creature spell, or your own cast", () => {
        expect(fires(["Instant"], 1, 0)).toBe(false);
        expect(fires(["Artifact", "Creature"], 0, 0)).toBe(false);
        expect(fires(["Instant"], 0, 0, "p1")).toBe(false);
    });
});
