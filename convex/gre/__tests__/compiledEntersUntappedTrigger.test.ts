// A compiled "When this land enters untapped, …" head reaches the engine as a
// REAL trigger gated on the entry's tapped status (CR 603.6a + CR 110.5b).
//
// `oracle/__tests__/entersUntappedTriggerHead.test.ts` proves the Oracle text
// lowers to `filter: { tapped: false }`. It cannot prove the rebuilt ability
// fires only on an untapped entry: the entered-trigger subject must carry the
// event's `enteredTapped` snapshot, or the filter reads an absent status and
// matches every entry. So the real Dwarven Mine row is compiled, registered and
// played through `applyPlayLand`, whose entry condition (CR 614.1d, "unless
// you control three or more other Mountains") decides the tapped status.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { applyPlayLand } from "../playLand";
import { processPendingActionTriggers, resolveTopOfStack } from "../state";

const MINE_ID = "test-entered-untapped-dwarven-mine";
const MOUNTAIN_ID = "test-entered-untapped-mountain";

const outcome = compileCard(
    oracleCard({
        name: "Dwarven Mine",
        manaCost: "",
        typeLine: "Land — Mountain",
        oracleText:
            "({T}: Add {R}.)\nThis land enters tapped unless you control three or more other Mountains.\nWhen this land enters untapped, create a 1/1 red Dwarf creature token.",
        power: undefined,
        toughness: undefined,
    })
);
if (outcome.state === "unparsed")
    throw new Error(`Dwarven Mine unparsed: ${JSON.stringify(outcome.gaps)}`);
registerTokenDefinition({
    ...outcome.definition,
    id: MINE_ID,
    rarity: "common",
} as CardDefinition);
registerTokenDefinition({
    id: MOUNTAIN_ID,
    name: "Mountain",
    rarity: "common",
    types: ["Land"],
    subtypes: ["Mountain"],
    supertypes: ["Basic"],
} as CardDefinition);

function playMine(otherMountains: number) {
    const mountains = Array.from({ length: otherMountains }, (_, i) =>
        makeInstance(MOUNTAIN_ID, { id: `mountain-${i}` })
    );
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [makeInstance(MINE_ID, { id: "mine", zone: "hand" })],
                battlefield: mountains,
            }),
            makePlayer("p2"),
        ],
    });
    const player = state.players[0];
    applyPlayLand(state, player, "mine");
    processPendingActionTriggers(state);
    const mine = player.battlefield.find((c) => c.id === "mine")!;
    return { state, player, mine };
}

describe("compiled enters-untapped head at the real land play (CR 603.6a + CR 110.5b)", () => {
    it("three other Mountains: the land enters untapped, the trigger fires and makes a Dwarf", () => {
        const { state, player, mine } = playMine(3);
        expect(mine.isTapped).toBeFalsy();
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        const tokens = player.battlefield.filter((c) => c.isToken);
        expect(tokens).toHaveLength(1);
        expect(tokens[0]!.subtypes).toEqual(["Dwarf"]);
    });

    it("two other Mountains: the land enters tapped (CR 614.1d) and the trigger does not fire", () => {
        const { state, mine } = playMine(2);
        expect(mine.isTapped).toBe(true);
        expect(state.stack).toHaveLength(0);
    });
});
