// Compiled "<player> is dealt [combat | noncombat] damage" heads reach the
// engine as REAL triggers (issue #14333, CR 120.2a / 120.2b / 120.3 / 603.2c).
//
// The grammar test (`oracle/__tests__/dealtDamageHeads.test.ts`) proves the
// Oracle text lowers to the right descriptor. These prove the rebuilt ability
// FIRES on the right damage through the real trigger scan: the right player,
// the right kind, and "one or more opponents" once per batch where "an
// opponent" fires once per event.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition, DamageDealtEvent } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { collectTriggers } from "../triggers";
import type { GameState } from "../state";

function register(
    id: string,
    card: ReturnType<typeof oracleCard>
): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    const definition = {
        ...outcome.definition,
        id,
        rarity: "common" as const,
    } as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}

const MASTER_OF_BARBS = register(
    "test-14333-master-of-barbs",
    oracleCard({
        name: "Master of Barbs",
        manaCost: "{1}{R}",
        typeLine: "Creature — Lizard Bard",
        oracleText:
            "Menace\nWhenever one or more opponents are dealt noncombat damage, creatures you control get +1/+0 until end of turn.",
        power: "2",
        toughness: "1",
    })
);

const CHANDRAS_SPITFIRE = register(
    "test-14333-chandras-spitfire",
    oracleCard({
        name: "Chandra's Spitfire",
        manaCost: "{2}{R}",
        typeLine: "Creature — Elemental",
        oracleText:
            "Flying\nWhenever an opponent is dealt noncombat damage, this creature gets +3/+0 until end of turn.",
        power: "1",
        toughness: "3",
    })
);

const SWARMBORN_GIANT = register(
    "test-14333-swarmborn-giant",
    oracleCard({
        name: "Swarmborn Giant",
        manaCost: "{2}{G}{G}",
        typeLine: "Creature — Giant",
        oracleText: "When you're dealt combat damage, sacrifice this creature.",
        power: "6",
        toughness: "6",
    })
);

function boardWith(def: CardDefinition): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(def.id, { id: "watcher", controllerId: "p1" }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

const damage = (
    to: string,
    isCombat: boolean,
    source = "bolt"
): DamageDealtEvent => ({
    type: "DAMAGE_DEALT",
    sourceInstanceId: source,
    sourceControllerId: "p1",
    target: { type: "player", id: to },
    amount: 2,
    isCombat,
});

describe("'one or more opponents are dealt noncombat damage' (CR 603.2c)", () => {
    it("fires ONCE for two noncombat damage events dealt at once", () => {
        const state = boardWith(MASTER_OF_BARBS);
        const items = collectTriggers(state, [
            damage("p2", false, "a"),
            damage("p2", false, "b"),
        ]);
        expect(items).toHaveLength(1);
    });

    it("never fires on combat damage (CR 120.2a), nor on damage to its controller", () => {
        const state = boardWith(MASTER_OF_BARBS);
        expect(collectTriggers(state, [damage("p2", true)])).toHaveLength(0);
        expect(collectTriggers(state, [damage("p1", false)])).toHaveLength(0);
    });
});

describe("'an opponent is dealt noncombat damage' — once per event", () => {
    it("fires once for EACH of two noncombat damage events", () => {
        const state = boardWith(CHANDRAS_SPITFIRE);
        const items = collectTriggers(state, [
            damage("p2", false, "a"),
            damage("p2", false, "b"),
        ]);
        expect(items).toHaveLength(2);
    });
});

describe("'you're dealt combat damage' (CR 120.2a)", () => {
    it("fires on combat damage to the controller only", () => {
        const state = boardWith(SWARMBORN_GIANT);
        expect(collectTriggers(state, [damage("p1", true)])).toHaveLength(1);
        expect(collectTriggers(state, [damage("p1", false)])).toHaveLength(0);
        expect(collectTriggers(state, [damage("p2", true)])).toHaveLength(0);
    });
});
