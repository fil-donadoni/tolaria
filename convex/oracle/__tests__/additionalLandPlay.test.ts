// "You may play an additional land on each of your turns." — the static clause
// frame (CR 305.2, issue #4570).
//
//  1. GOLDEN — Exploration compiled whole equals this Compiled Definition.
//     The COUNTED forms (issue #15207): Azusa, Lost but Seeking ("two
//     additional lands on each of your turns") and Summer Bloom ("up to three
//     additional lands this turn").
//  2. REFUSALS — the conditioned neighbours, and the counts no card
//     prints, stay unparsed.
//  3. BEHAVIOUR — the compiled definition, registered as-is, raises the land
//     allowance the engine reads (`getExtraLandDrops`), and a control run
//     without the permanent does not.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { applyPlayLand } from "../../gre/playLand";
import { getExtraLandDrops, getLegalActions } from "../../gre/rules";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { routeLine } from "../grammar/router";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const EXPLORATION = oracleCard({
    oracleId: "0c2841bb-038c-4fbf-8360-bc0a1522b58d",
    name: "Exploration",
    manaCost: "{G}",
    typeLine: "Enchantment",
    oracleText: "You may play an additional land on each of your turns.",
    power: undefined,
    toughness: undefined,
});

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name} ${outcome.state}`);
    return outcome.definition;
}

describe("additional land play — golden fixture (CR 305.2)", () => {
    it("Exploration: one extra land drop", () => {
        expect(sortKeys(compiled(EXPLORATION))).toEqual(
            sortKeys({
                name: "Exploration",
                types: ["Enchantment"],
                manaCost: { G: 1 },
                oracleText:
                    "You may play an additional land on each of your turns.",
                extraLandDrops: 1,
            })
        );
    });

    it("reads the sentence into the clause and routes it to the static slot", () => {
        const line = "You may play an additional land on each of your turns.";
        const parsed = staticSlot.run(line, parseContext());
        expect(parsed.ok).toBe(true);
        if (parsed.ok && parsed.value.kind === "static")
            expect(parsed.value.clause).toEqual({
                kind: "extra-land-drop",
                count: 1,
            });
        const routed = routeLine(line, parseContext());
        expect(routed.ok).toBe(true);
        if (routed.ok) expect(routed.value.slot).toBe("static");
    });

    it("two printed sentences add up (CR 305.2 — each effect raises the count)", () => {
        const definition = compiled(
            oracleCard({
                name: "Exploration",
                manaCost: "{G}",
                typeLine: "Enchantment",
                oracleText:
                    "You may play an additional land on each of your turns.\nYou may play an additional land on each of your turns.",
                power: undefined,
                toughness: undefined,
            })
        );
        expect(definition.extraLandDrops).toBe(2);
    });
});

describe("additional land play — refusals (fail-closed neighbours)", () => {
    it("refuses a condition: the count of land plays has no place for one", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Test Elf",
                manaCost: "{G}",
                typeLine: "Creature — Elf",
                oracleText:
                    "As long as you control another Elf, you may play an additional land on each of your turns.",
                power: "1",
                toughness: "1",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });

    const refused = [
        // A count no corpus card prints here, or an unbounded one.
        "You may play three additional lands on each of your turns.",
        "You may play up to two additional lands on each of your turns.",
        "You may play X additional lands on each of your turns.",
        "You may play any number of additional lands on each of your turns.",
        // Another holder or another window.
        "Each player may play an additional land on each of their turns.",
        "You may play an additional land this turn.",
        // Not a land play.
        "You may cast an additional spell on each of your turns.",
    ];
    for (const line of refused)
        it(`refuses "${line}"`, () => {
            expect(staticSlot.run(line, parseContext()).ok).toBe(false);
        });
});

describe("additional land play — the compiled definition in the real engine", () => {
    const ID = "compiled-exploration-4570";

    function withExploration<T>(fn: () => T): T {
        const definition: CardDefinition = {
            ...compiled(EXPLORATION),
            id: ID,
            rarity: "rare",
        };
        return withTemporaryDefinition(definition, fn);
    }

    it("raises the controller's land allowance by one", () => {
        withExploration(() => {
            const player = makePlayer("p1", {
                battlefield: [makeInstance(ID, { id: "exploration" })],
            });
            expect(getExtraLandDrops({}, player)).toBe(1);
        });
    });

    it("control: without the permanent the allowance is not raised", () => {
        withExploration(() => {
            expect(getExtraLandDrops({}, makePlayer("p1"))).toBe(0);
        });
    });
});

// "You may play an additional land this turn." — the ONE-SHOT twin, a spell
// effect sentence lowered to the `grantExtraLandDrops` Op (CR 305.2 / 514.2,
// issue #7220).

const EXPLORE_TEXT = "You may play an additional land this turn.\nDraw a card.";

function sorcery(oracleText: string, name = "Probe Sorcery") {
    return oracleCard({
        name,
        manaCost: "{1}{G}",
        typeLine: "Sorcery",
        oracleText,
        power: undefined,
        toughness: undefined,
    });
}

describe("additional land play this turn — golden fixture (CR 305.2)", () => {
    it("Explore: one more land play, then a draw", () => {
        expect(sortKeys(compiled(sorcery(EXPLORE_TEXT, "Explore")))).toEqual(
            sortKeys({
                name: "Explore",
                types: ["Sorcery"],
                manaCost: { X: 1, G: 1 },
                oracleText: EXPLORE_TEXT,
                effects: [
                    {
                        op: "grantExtraLandDrops",
                        player: "controller",
                        count: 1,
                    },
                    { op: "draw", player: "controller", count: 1 },
                ],
            })
        );
    });
});

describe("additional land play this turn — refusals (fail-closed)", () => {
    it.each([
        "You may play two additional lands this turn.",
        "You may play up to four additional lands this turn.",
        "You may play X additional lands this turn.",
        "You may play any number of additional lands this turn.",
        "Each player may play up to three additional lands this turn.",
        "Each player may play an additional land this turn.",
        "Target player may play an additional land this turn.",
        "You may play an additional land this turn and an additional land next turn.",
    ])("refuses %s", (text) => {
        expect(compileCard(sorcery(text)).state).toBe("unparsed");
    });
});

// A COUNT of additional lands (issue #15207): the static and the one-shot, each
// through the allowance the real land play reads.

const AZUSA_TEXT = "You may play two additional lands on each of your turns.";
const BLOOM_TEXT = "You may play up to three additional lands this turn.";

describe("a count of additional lands — goldens (CR 305.2)", () => {
    it("Azusa, Lost but Seeking: two extra land drops", () => {
        const azusa = compiled(
            oracleCard({
                name: "Azusa, Lost but Seeking",
                manaCost: "{2}{G}",
                typeLine: "Legendary Creature — Human Monk",
                oracleText: AZUSA_TEXT,
                power: "1",
                toughness: "2",
            })
        );
        expect(sortKeys(azusa)).toEqual(
            sortKeys({
                name: "Azusa, Lost but Seeking",
                supertypes: ["Legendary"],
                types: ["Creature"],
                subtypes: ["Human", "Monk"],
                manaCost: { X: 2, G: 1 },
                power: 1,
                toughness: 2,
                oracleText: AZUSA_TEXT,
                extraLandDrops: 2,
            })
        );
    });

    it("Summer Bloom: up to three more land plays this turn", () => {
        expect(sortKeys(compiled(sorcery(BLOOM_TEXT, "Summer Bloom")))).toEqual(
            sortKeys({
                name: "Summer Bloom",
                types: ["Sorcery"],
                manaCost: { X: 1, G: 1 },
                oracleText: BLOOM_TEXT,
                effects: [
                    {
                        op: "grantExtraLandDrops",
                        player: "controller",
                        count: 3,
                    },
                ],
            })
        );
    });

    it("Journey of Discovery's second mode: up to two (the card is held by Entwine)", () => {
        expect(
            compiled(
                sorcery("You may play up to two additional lands this turn.")
            ).effects
        ).toEqual([
            { op: "grantExtraLandDrops", player: "controller", count: 2 },
        ]);
    });
});

describe("a count of additional lands — lands played in the real engine (CR 305.2a)", () => {
    const ID = "compiled-land-count-15207";

    /** Plays lands from a hand of six until the engine offers no more. */
    function landsPlayable(state: GameState): number {
        const player = state.players[0]!;
        let played = 0;
        for (const { id } of [...player.hand]) {
            const card = player.hand.find((c) => c.id === id)!;
            if (!getLegalActions(state, player, card).includes("play")) break;
            applyPlayLand(state, player, id);
            played++;
        }
        return played;
    }

    function board(battlefield: ReturnType<typeof makeInstance>[]) {
        const forest = getCardByName("Forest").id;
        return makeState({
            activePlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
            players: [
                makePlayer("p1", {
                    battlefield,
                    hand: [1, 2, 3, 4, 5, 6].map((n) =>
                        makeInstance(forest, {
                            id: `forest-${n}`,
                            zone: "hand",
                        })
                    ),
                }),
                makePlayer("p2"),
            ],
        });
    }

    it("control: one land without either card", () => {
        expect(landsPlayable(board([]))).toBe(1);
    });

    it("Azusa on the battlefield: three lands, never a fourth", () => {
        const definition: CardDefinition = {
            ...compiled(
                oracleCard({
                    name: "Azusa, Lost but Seeking",
                    manaCost: "{2}{G}",
                    typeLine: "Legendary Creature — Human Monk",
                    oracleText: AZUSA_TEXT,
                    power: "1",
                    toughness: "2",
                })
            ),
            id: ID,
            rarity: "rare",
        };
        withTemporaryDefinition(definition, () => {
            const state = board([makeInstance(ID, { id: "azusa" })]);
            expect(landsPlayable(state)).toBe(3);
        });
    });

    it("Summer Bloom resolved: four lands, never a fifth", () => {
        const definition: CardDefinition = {
            ...compiled(sorcery(BLOOM_TEXT, "Summer Bloom")),
            id: ID,
            rarity: "uncommon",
        };
        withTemporaryDefinition(definition, () => {
            const state = board([]);
            pushSpell(state, ID, "p1");
            resolveTopOfStack(state);
            expect(landsPlayable(state)).toBe(4);
        });
    });
});
