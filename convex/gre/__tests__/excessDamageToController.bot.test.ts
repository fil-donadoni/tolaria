// The Bot sees excess damage dealt to the creature's controller (CR 120.4a):
// the search resolves it through the real engine, so the player's life loss is
// in the leaf it scores. A pair of positions with two different right answers:
// at 3 life the small creature is the lethal target, at 20 the big one is the
// better kill.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { search } from "../search";
import type { GameState } from "../state";

const SPELL = {
    id: "test-excess-burn",
    name: "Excess Burn Probe",
    rarity: "common",
    oracleText: "",
    manaCost: { R: 1 },
    types: ["Sorcery"],
    targetRequirement: { type: "Creature", count: 1 },
    effects: [
        {
            op: "dealDamage",
            amount: 5,
            to: { target: 0 },
            excessToController: true,
        },
    ],
} as CardDefinition;

function position(opponentLife: number): GameState {
    const bears = getCardByName("Grizzly Bears").id;
    const body = (id: string, size: number) =>
        makeInstance(bears, {
            id,
            controllerId: "p2",
            ownerId: "p2",
            power: size,
            toughness: size,
        });
    const own = (id: string, card: string, zone: "hand" | "battlefield") =>
        makeInstance(card, { id, controllerId: "p1", ownerId: "p1", zone });
    const library = (seat: string) =>
        Array.from({ length: 10 }, (_, i) =>
            makeInstance(getCardByName("Mountain").id, {
                id: `${seat}-lib-${i}`,
                controllerId: seat,
                ownerId: seat,
                zone: "library",
            })
        );
    return makeState({
        players: [
            makePlayer("p1", {
                hand: [own("burn", SPELL.id, "hand")],
                battlefield: [
                    own("mtn", getCardByName("Mountain").id, "battlefield"),
                ],
                library: library("p1"),
            }),
            makePlayer("p2", {
                life: opponentLife,
                battlefield: [body("small", 2), body("big", 5)],
                library: library("p2"),
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
}

function burnTarget(opponentLife: number, seed: number): string | undefined {
    return withTemporaryDefinition(SPELL, () => {
        const move = search(
            position(opponentLife),
            "p1",
            { iterations: 200 },
            seed
        );
        return move?.kind === "cast-spell" ? move.targets[0]?.id : undefined;
    });
}

describe("Bot: excess damage to the creature's controller (CR 120.4a)", () => {
    it.each([1, 2, 3])(
        "takes the lethal excess at 3 life (seed %i)",
        (seed) => {
            expect(burnTarget(3, seed)).toBe("small");
        }
    );

    it.each([1, 2, 3])("kills the bigger body at 20 life (seed %i)", (seed) => {
        expect(burnTarget(20, seed)).toBe("big");
    });
});
