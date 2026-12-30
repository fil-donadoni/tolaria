// "Enchant player" / "Enchant opponent" (CR 702.5d), the heads naming the
// enchanted player's step (CR 603.2b), and "enchanted player" as a player
// reference. Every span below is a real corpus card's printed text.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { enchantRule } from "../grammar/slots/keywordLine";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import { playerRefRule } from "../grammar/shared/playerRef";
import { oracleCard, parseContext } from "./oracle.fixture";

const CURSE_OF_THE_BLOODY_TOME = oracleCard({
    oracleId: "5480f855-80b7-45c7-94a9-071c7b5d5ccf",
    name: "Curse of the Bloody Tome",
    manaCost: "{2}{U}",
    typeLine: "Enchantment — Aura Curse",
    oracleText:
        "Enchant player\nAt the beginning of enchanted player's upkeep, that player mills two cards.",
    power: undefined,
    toughness: undefined,
});

describe("enchant player (CR 702.5d) — goldens", () => {
    it("Curse of the Bloody Tome compiles whole: a player target, the enchanted player's upkeep", () => {
        const compiled = compileCard(CURSE_OF_THE_BLOODY_TOME);
        expect(compiled.state).toBe("ready");
        expect(
            sortKeys((compiled as { definition: unknown }).definition)
        ).toEqual(
            sortKeys({
                name: "Curse of the Bloody Tome",
                types: ["Enchantment"],
                subtypes: ["Aura", "Curse"],
                manaCost: { X: 2, U: 1 },
                oracleText: CURSE_OF_THE_BLOODY_TOME.oracleText,
                targetRequirement: { type: "player", count: 1 },
                triggerDescriptors: [
                    {
                        id: "curse-of-the-bloody-tome-trigger",
                        oracleText:
                            "At the beginning of enchanted player's upkeep, that player mills two cards.",
                        head: {
                            kind: "phase",
                            phase: "UPKEEP",
                            scope: "enchanted-player",
                        },
                        effects: [
                            {
                                op: "mill",
                                player: { ref: "$event.activePlayerId" },
                                count: 2,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it('"Enchant opponent" (Overencumbered) announces an opponent', () => {
        const read = enchantRule.run("Enchant opponent", parseContext());
        expect(read).toEqual({
            ok: true,
            value: {
                kind: "enchant",
                requirement: {
                    type: "player",
                    count: 1,
                    controller: "opponent",
                },
            },
        });
    });
});

describe("the enchanted player's step (CR 603.2b) — head goldens", () => {
    const heads: readonly [string, string, string][] = [
        // [card, printed head, phase]
        [
            "Curse of the Bloody Tome",
            "At the beginning of enchanted player's upkeep",
            "UPKEEP",
        ],
        [
            "Curse of Obsession",
            "At the beginning of enchanted player's draw step",
            "DRAW",
        ],
        [
            "Curse of Obsession",
            "At the beginning of enchanted player's end step",
            "END_STEP",
        ],
        [
            "Tenuous Truce",
            "At the beginning of enchanted opponent's end step",
            "END_STEP",
        ],
        [
            "Overencumbered",
            "At the beginning of combat on enchanted opponent's turn",
            "BEGINNING_OF_COMBAT",
        ],
    ];
    for (const [card, head, phase] of heads) {
        it(`${card}: "${head}"`, () => {
            const read = triggerHeadRule.run(head, parseContext());
            expect(read).toEqual({
                ok: true,
                value: {
                    kind: "phase",
                    phase,
                    scope: "enchanted-player",
                    namesPlayer: true,
                },
            });
        });
    }
});

describe('"enchanted player" / "enchanted opponent" — player reference', () => {
    it.each([
        ["Enchanted player", false],
        ["enchanted opponent", true],
    ])("%s reads as the enchanted player", (span, opponent) => {
        expect(playerRefRule.run(span, parseContext())).toEqual({
            ok: true,
            value: { kind: "enchanted-player", opponent },
        });
    });

    // A lowering invariant, not a golden: every corpus line printing the
    // subject still stops on another gap (a token list, "loses the game").
    it("lowers to $host, the player the Aura is attached to", () => {
        const compiled = compileCard(
            oracleCard({
                typeLine: "Enchantment — Aura Curse",
                manaCost: "{4}{B}",
                power: undefined,
                toughness: undefined,
                oracleText:
                    "Enchant player\nAt the beginning of your upkeep, enchanted player loses 1 life.",
            })
        );
        const effects = (
            compiled as {
                definition?: { triggerDescriptors?: { effects: unknown }[] };
            }
        ).definition?.triggerDescriptors?.[0]?.effects;
        expect(effects).toEqual([
            { op: "loseLife", player: { ref: "$host" }, amount: 1 },
        ]);
    });
});

describe("refused neighbours (fail-closed)", () => {
    it('"Enchant player" with a further qualifier is no player host', () => {
        expect(
            enchantRule.run(
                "Enchant player who controls a creature",
                parseContext()
            ).ok
        ).toBe(false);
    });

    it('"that opponent" behind the enchanted player\'s step names no one', () => {
        const compiled = compileCard(
            oracleCard({
                ...CURSE_OF_THE_BLOODY_TOME,
                oracleText:
                    "Enchant player\nAt the beginning of enchanted player's upkeep, that opponent mills two cards.",
            })
        );
        expect(compiled.state).toBe("unparsed");
    });
});
