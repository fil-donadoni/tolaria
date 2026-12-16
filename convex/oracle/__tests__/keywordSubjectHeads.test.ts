// Keyword-narrowed trigger subjects (issue #11027): "whenever a creature you
// control with flying enters", "whenever a creature with flying dies"
// (CR 702.1d — an object "with [keyword ability]"). The zone-change events
// snapshot the moving permanent's keywords (CR 603.10, CR 603.10a), so the
// shared trigger subject offers the narrowing to the enters and dies verbs.
//
//  1. GOLDEN fixtures — a real corpus card compiled whole, one per accepted
//     form: a creature with a keyword enters, a creature with a keyword dies.
//     ("this creature or another … with flying" lives in
//     `selfOrAnotherHeads.bot.test.ts`.)
//  2. REFUSALS — the neighbours the rule must not read (fail-closed).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { matchSubjectHead } from "../grammar/shared/triggerSubjectHeads";
import { oracleCard } from "./oracle.fixture";

/** Compile a card and return its definition, failing the test if refused. */
function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const WATERKIN_SHAMAN = oracleCard({
    name: "Waterkin Shaman",
    manaCost: "{1}{U}",
    typeLine: "Creature — Elemental Shaman",
    oracleText:
        "Whenever a creature you control with flying enters, this creature gets +1/+1 until end of turn.",
    power: "2",
    toughness: "1",
});

const SOULCATCHER = oracleCard({
    name: "Soulcatcher",
    manaCost: "{1}{W}",
    typeLine: "Creature — Bird Soldier",
    oracleText:
        "Flying\nWhenever a creature with flying dies, put a +1/+1 counter on this creature.",
    power: "1",
    toughness: "1",
});

describe("keyword-narrowed trigger subjects — golden fixtures (CR 702.1d)", () => {
    it("a creature you control with flying enters (CR 603.6a, CR 603.10): Waterkin Shaman", () => {
        expect(sortKeys(compiled(WATERKIN_SHAMAN))).toEqual(
            sortKeys({
                name: "Waterkin Shaman",
                types: ["Creature"],
                subtypes: ["Elemental", "Shaman"],
                manaCost: { X: 1, U: 1 },
                power: 2,
                toughness: 1,
                oracleText: WATERKIN_SHAMAN.oracleText,
                triggerDescriptors: [
                    {
                        id: "waterkin-shaman-trigger",
                        oracleText: WATERKIN_SHAMAN.oracleText,
                        head: {
                            kind: "entered",
                            scope: "yours",
                            filter: {
                                types: ["Creature"],
                                requireAbility: "flying",
                            },
                        },
                        effects: [
                            {
                                op: "pump",
                                target: { ref: "$source" },
                                power: 1,
                                toughness: 1,
                                duration: { phase: "end-of-turn" },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("a creature with flying dies (CR 700.4, CR 603.10a): Soulcatcher", () => {
        const text =
            "Whenever a creature with flying dies, put a +1/+1 counter on this creature.";
        expect(sortKeys(compiled(SOULCATCHER))).toEqual(
            sortKeys({
                name: "Soulcatcher",
                types: ["Creature"],
                subtypes: ["Bird", "Soldier"],
                manaCost: { X: 1, W: 1 },
                power: 1,
                toughness: 1,
                oracleText: SOULCATCHER.oracleText,
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "soulcatcher-trigger",
                        oracleText: text,
                        head: {
                            kind: "died",
                            scope: "any",
                            filter: { requireAbility: "flying" },
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("keyword-narrowed trigger subjects — refused neighbours (fail-closed)", () => {
    it.each([
        // CR 702.1d — one keyword, never an "or" / "and/or" list of them.
        "Whenever a creature you control with flash or haste dies",
        "Whenever a creature you control with flying and/or haste attacks",
        // No zone-change head reads an absent keyword: "without" is unread.
        "Whenever a creature you control without flying enters",
        // The attack, block and damage heads snapshot no keyword.
        "Whenever a creature you control with flying attacks",
        "Whenever a creature you control with menace becomes blocked",
        "Whenever a creature you control with deathtouch deals combat damage to a player",
        // No departure form prints a keyword; the departure heads read none.
        "Whenever a creature you control with flying leaves the battlefield",
        // No plural form prints a keyword on a verb whose head carries one.
        "Whenever one or more creatures you control with flying enter",
        // A word the Mechanics Registry spells no keyword.
        "Whenever a creature you control with wings enters",
    ])("refuses %j", (span) => {
        expect(matchSubjectHead(span)).toBeNull();
    });
});
