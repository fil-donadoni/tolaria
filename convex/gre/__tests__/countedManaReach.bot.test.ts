// Bot reachability of mana in counted amounts (issue #14032): the enumerator
// plans a cast through one source whose options are scaled by its power, and
// only for a spell its restriction admits (CR 106.6).

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { enumerateMoves } from "../moves";

const SEER: CardDefinition = {
    id: "test-14032-bot-seer",
    name: "Bot Seer",
    rarity: "rare",
    oracleText: "",
    manaCost: { G: 1 },
    types: ["Creature"],
    power: 4,
    toughness: 3,
    activatedAbilities: [
        {
            id: "counted",
            oracleText: "",
            cost: { tap: true },
            useStack: false,
            manaChoices: [{ W: 1 }, { U: 1 }, { B: 1 }, { R: 1 }, { G: 1 }],
            manaAmountSource: { characteristic: "source-power" },
            manaRestriction: "creature-spell-mv4-or-x",
        },
    ],
};
const spell = (
    id: string,
    manaCost: CardDefinition["manaCost"]
): CardDefinition => ({
    id,
    name: id,
    rarity: "common",
    oracleText: "",
    manaCost,
    types: ["Creature"],
    power: 1,
    toughness: 1,
});

function castPlans(def: CardDefinition) {
    return withTemporaryDefinition(SEER, () =>
        withTemporaryDefinition(def, () => {
            const mine = { controllerId: "p1", ownerId: "p1" };
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        battlefield: [
                            makeInstance(SEER.id, { id: "seer", ...mine }),
                        ],
                        hand: [
                            makeInstance(def.id, {
                                id: "spell",
                                zone: "hand",
                                ...mine,
                            }),
                        ],
                    }),
                    makePlayer("p2"),
                ],
                activePlayerId: "p1",
                priorityPlayerId: "p1",
                phase: "PRECOMBAT_MAIN",
            });
            return enumerateMoves(state, "p1").filter(
                (m) => m.kind === "cast-spell"
            );
        })
    );
}

describe("the Bot casts with counted mana", () => {
    it("one tap of a power-4 source pays a whole four-mana creature", () => {
        const plans = castPlans(spell("test-14032-bot-big", { X: 3, G: 1 }));
        expect(plans.length).toBeGreaterThan(0);
        expect(JSON.stringify(plans[0])).toContain('"seer"');
    });

    it("a three-mana creature is not castable with it", () => {
        expect(
            castPlans(spell("test-14032-bot-small", { X: 2, G: 1 }))
        ).toEqual([]);
    });
});
