// Per-turn draw cap — "Each player can't draw more than one card each turn"
// and "Each opponent can't draw more than one card each turn" (CR 121.2b,
// CR 101.2, CR 109.5), emitted by the static clause as a compiled
// `draw-count-cap`.
//
//  1. GOLDEN fixtures — one real corpus card per accepted form, compiled whole.
//  2. REFUSALS — the neighbours this rule does not read (state "unparsed").
//  3. The compiled cap through the draw seam (`planDrawStep`).

import { describe, expect, it } from "vitest";
import {
    expandDefinition,
    withTemporaryDefinition,
} from "../../cards/registry";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { planDrawStep } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const EACH_PLAYER = "Each player can't draw more than one card each turn.";
const EACH_OPPONENT = "Each opponent can't draw more than one card each turn.";

const SPIRIT_OF_THE_LABYRINTH = {
    name: "Spirit of the Labyrinth",
    manaCost: "{1}{W}",
    typeLine: "Enchantment Creature — Spirit",
    oracleText: EACH_PLAYER,
    power: "3",
    toughness: "1",
};

const LEOVOLD_TRIGGER =
    "Whenever you or a permanent you control becomes the target of a spell or ability an opponent controls, you may draw a card.";
const LEOVOLD = {
    name: "Leovold, Emissary of Trest",
    manaCost: "{B}{G}{U}",
    typeLine: "Legendary Creature — Elf Advisor",
    oracleText: `${EACH_OPPONENT}\n${LEOVOLD_TRIGGER}`,
    power: "3",
    toughness: "3",
};

function compiled(card: Parameters<typeof oracleCard>[0]) {
    const outcome = compileCard(oracleCard(card));
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}

describe("per-turn draw cap — golden fixtures (CR 121.2b)", () => {
    it("each player: Spirit of the Labyrinth", () => {
        expect(sortKeys(compiled(SPIRIT_OF_THE_LABYRINTH))).toEqual(
            sortKeys({
                name: "Spirit of the Labyrinth",
                types: ["Enchantment", "Creature"],
                subtypes: ["Spirit"],
                manaCost: { X: 1, W: 1 },
                power: 3,
                toughness: 1,
                oracleText: EACH_PLAYER,
                compiledStaticEffects: [
                    {
                        kind: "draw-count-cap",
                        id: "spirit-of-the-labyrinth-draw-cap",
                        oracleText: EACH_PLAYER,
                        players: "any",
                        max: 1,
                    },
                ],
            })
        );
    });

    it("each opponent: Leovold, Emissary of Trest", () => {
        expect(sortKeys(compiled(LEOVOLD))).toEqual(
            sortKeys({
                name: "Leovold, Emissary of Trest",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Elf", "Advisor"],
                manaCost: { B: 1, G: 1, U: 1 },
                power: 3,
                toughness: 3,
                oracleText: LEOVOLD.oracleText,
                compiledStaticEffects: [
                    {
                        kind: "draw-count-cap",
                        id: "leovold-emissary-of-trest-draw-cap",
                        oracleText: EACH_OPPONENT,
                        players: "opponent",
                        max: 1,
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "leovold-emissary-of-trest-trigger",
                        oracleText: LEOVOLD_TRIGGER,
                        head: {
                            kind: "became-target",
                            scope: "you-or-yours",
                            by: "opponent",
                        },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                prompt: "Draw a card?",
                                bind: "$may1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$may1" },
                                then: [
                                    {
                                        op: "draw",
                                        player: "controller",
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("per-turn draw cap — refusals (fail-closed)", () => {
    it.each([
        // another player
        "You can't draw more than one card each turn.",
        // another count or window
        "Each player can't draw more than two cards each turn.",
        "Each player can't draw more than one card each combat.",
        // no draws at all (Maralen of the Mornsong, Omen Machine)
        "Players can't draw cards.",
    ])("refuses %s", (oracleText) => {
        expect(
            compileCard(
                oracleCard({
                    name: "Probe Relic",
                    manaCost: "{3}",
                    typeLine: "Artifact",
                    oracleText,
                })
            ).state
        ).toBe("unparsed");
    });
});

describe("per-turn draw cap — the draw seam (CR 121.2b, 109.5)", () => {
    const CAP_ID = "8582aaaa-2222-4222-8222-222222222222";
    /** The plan of `drawerId`'s next draw, one card already drawn, p1
     *  controlling the compiled card. */
    const secondDraw = (
        card: Parameters<typeof oracleCard>[0],
        drawerId: "p1" | "p2"
    ) =>
        withTemporaryDefinition(
            expandDefinition({
                ...compiled(card),
                id: CAP_ID,
                rarity: "rare",
            }),
            () =>
                planDrawStep(
                    makeState({
                        players: [
                            makePlayer("p1", {
                                drawnThisTurn: ["a"],
                                battlefield: [
                                    makeInstance(CAP_ID, {
                                        id: "cap",
                                        controllerId: "p1",
                                        ownerId: "p1",
                                    }),
                                ],
                            }),
                            makePlayer("p2", { drawnThisTurn: ["b"] }),
                        ],
                    }),
                    drawerId,
                    1,
                    false
                ).kind
        );

    it("each player: the controller too", () => {
        expect(secondDraw(SPIRIT_OF_THE_LABYRINTH, "p1")).toBe("prevent");
        expect(secondDraw(SPIRIT_OF_THE_LABYRINTH, "p2")).toBe("prevent");
    });

    it("each opponent: the controller draws freely", () => {
        expect(secondDraw(LEOVOLD, "p1")).toBe("normal");
        expect(secondDraw(LEOVOLD, "p2")).toBe("prevent");
    });
});
