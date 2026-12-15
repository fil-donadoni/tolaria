// "if you've drawn more than one card this turn" / "if you've drawn two or more
// cards this turn" — the intervening "if" that reads the ability controller's
// per-turn draw tally (CR 603.4, CR 121.1; ADR 0182 §3).
//
//  1. GRAMMAR — `conditionRule` reads the printed forms; neighbours are refused.
//  2. GOLDEN — each accepted form compiled whole behind the head its corpus
//     card prints.
//  3. THE CONDITION IS NO LONGER A GAP — the corpus cards that still stop,
//     stop on another part of the line.
//
// The engine half (firing and the resolution re-check) is
// `cards/__tests__/cardsDrawnThisTurnCondition.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const read = (span: string) => conditionRule.run(span, parseContext());

const MORE_THAN_ONE = "if you've drawn more than one card this turn";
const TWO_OR_MORE = "if you've drawn two or more cards this turn";
const THREE_OR_MORE = "if you've drawn three or more cards this turn";

const PROFTS_EIDETIC_MEMORY: OracleCard = {
    oracleId: "b749e9e4-0f2a-4157-8cca-facd6b48157f",
    name: "Proft's Eidetic Memory",
    manaCost: "{1}{U}",
    typeLine: "Legendary Enchantment",
    oracleText: `When Proft's Eidetic Memory enters, draw a card.\nYou have no maximum hand size.\nAt the beginning of combat on your turn, ${MORE_THAN_ONE}, put X +1/+1 counters on target creature you control, where X is the number of cards you've drawn this turn minus one.`,
    layout: "normal",
};

const LAKE_TOWN_TOYMAKER: OracleCard = {
    oracleId: "0f208cd3-7673-4380-9cb8-5b6f09966ebd",
    name: "Lake-town Toymaker",
    manaCost: "{3}{W}",
    typeLine: "Creature — Human Artificer",
    oracleText: `At the beginning of combat on your turn, ${TWO_OR_MORE}, another target creature you control gets +3/+0 and gains first strike until end of turn.`,
    power: "3",
    toughness: "4",
    layout: "normal",
};

/** Lyra's token line. Her third line ("Until end of turn, whenever …") is a gap
 *  of its own, so the whole card has no Compiled Definition to pin. */
const LYRA_TOKEN_LINE = `At the beginning of each end step, ${THREE_OR_MORE}, create a 3/3 blue Angel creature token with flying.`;

const LYRA: OracleCard = {
    oracleId: "d9060fff-0b65-4b3d-930d-6e36315b802c",
    name: "Lyra, Tolarian Archangel",
    manaCost: "{1}{U}{U}",
    typeLine: "Legendary Creature — Angel Wizard",
    oracleText: `Flying\n${LYRA_TOKEN_LINE}\n{3}{U}{U}: Until end of turn, whenever Lyra deals combat damage to a player, draw two cards.`,
    power: "3",
    toughness: "3",
    layout: "normal",
};

describe("cards-drawn-this-turn condition (CR 603.4, CR 121.1)", () => {
    it.each([
        [MORE_THAN_ONE, 2],
        [TWO_OR_MORE, 2],
        [THREE_OR_MORE, 3],
    ])("reads '%s'", (span, atLeast) => {
        const parsed = read(span);
        expect(parsed.ok && parsed.value).toEqual({
            kind: "cards-drawn-this-turn",
            atLeast,
        });
    });

    it.each([
        "if you've drawn a card this turn",
        "if you've drawn one or more cards this turn",
        "if you've drawn 2 or more cards this turn",
        "if you've drawn more than two cards this turn",
        "if you've drawn two or fewer cards this turn",
        "if you haven't drawn two or more cards this turn",
        "if an opponent has drawn two or more cards this turn",
        "if you've drawn two or more cards this game",
        "if you've discarded two or more cards this turn",
    ])("refuses the neighbour '%s'", (span) => {
        expect(read(span).ok).toBe(false);
    });
});

/** The definition of a card this grammar compiles `ready`. */
function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name} is ${outcome.state}`);
    return outcome.definition;
}

describe("golden fixtures (CR 603.4, CR 121.1)", () => {
    it("two or more: Lake-town Toymaker compiled whole", () => {
        expect(sortKeys(compiled(LAKE_TOWN_TOYMAKER))).toEqual(
            sortKeys({
                name: "Lake-town Toymaker",
                types: ["Creature"],
                subtypes: ["Human", "Artificer"],
                manaCost: { X: 3, W: 1 },
                power: 3,
                toughness: 4,
                oracleText: LAKE_TOWN_TOYMAKER.oracleText,
                triggerDescriptors: [
                    {
                        id: "lake-town-toymaker-trigger",
                        oracleText: LAKE_TOWN_TOYMAKER.oracleText,
                        head: {
                            kind: "phase",
                            phase: "BEGINNING_OF_COMBAT",
                            scope: "your",
                        },
                        condition: {
                            kind: "cards-drawn-this-turn",
                            atLeast: 2,
                        },
                        targetRequirement: {
                            type: "Creature",
                            count: 1,
                            controller: "you",
                            excludeSource: true,
                        },
                        effects: [
                            {
                                op: "pump",
                                target: { target: 0 },
                                power: 3,
                                toughness: 0,
                                duration: { phase: "end-of-turn" },
                            },
                            {
                                op: "grantAbility",
                                target: { target: 0 },
                                ability: "first strike",
                                duration: { phase: "end-of-turn" },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("three or more: Lyra's token line behind its own head", () => {
        const definition = compiled({
            ...LYRA,
            oracleText: `Flying\n${LYRA_TOKEN_LINE}`,
        });
        expect(sortKeys(definition.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "lyra-tolarian-archangel-trigger",
                    oracleText: LYRA_TOKEN_LINE,
                    head: { kind: "phase", phase: "END_STEP", scope: "each" },
                    condition: { kind: "cards-drawn-this-turn", atLeast: 3 },
                    effects: [
                        {
                            op: "createToken",
                            token: {
                                name: "Angel",
                                types: ["Creature"],
                                subtypes: ["Angel"],
                                power: 3,
                                toughness: 3,
                                colors: ["U"],
                                staticAbilities: ["flying"],
                            },
                            controller: "controller",
                        },
                    ],
                },
            ])
        );
    });

    it("more than one: behind Proft's Eidetic Memory's own head", () => {
        const oracleText = `At the beginning of combat on your turn, ${MORE_THAN_ONE}, draw a card.`;
        const definition = compiled(
            oracleCard({ name: "Draw Tally Probe", oracleText })
        );
        expect(sortKeys(definition.triggerDescriptors)).toEqual(
            sortKeys([
                {
                    id: "draw-tally-probe-trigger",
                    oracleText,
                    head: {
                        kind: "phase",
                        phase: "BEGINNING_OF_COMBAT",
                        scope: "your",
                    },
                    condition: { kind: "cards-drawn-this-turn", atLeast: 2 },
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                },
            ])
        );
    });
});

describe("the condition is no longer a gap", () => {
    it.each([PROFTS_EIDETIC_MEMORY, LYRA])(
        "$name stops on another part of its text",
        (card) => {
            const outcome = compileCard(card);
            expect(outcome.state).toBe("unparsed");
            const gaps = outcome.state === "unparsed" ? outcome.gaps : [];
            expect(gaps.length).toBeGreaterThan(0);
            for (const gap of gaps)
                expect(gap.attribution?.path ?? []).not.toContain("condition");
        }
    );
});
