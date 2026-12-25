// Several TARGETED graveyard cards put onto the battlefield by one instruction
// (`forEach { set: "targets", zone: "graveyard" }, simultaneous: true`).
//
// The cards enter as ONE event. What tells that from one move per target is
// what a card needs from its siblings AS it enters: an Aura targeted ahead of
// the creature it will enchant finds that creature entering beside it, where
// one move per target would leave the Aura behind (CR 303.4g).

import { describe, expect, it } from "vitest";
import { getCardByName, withTemporaryDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition, TargetSelection } from "../../cards/types";
import { validateEffectScript } from "../effects/validate";
import { resolveTopOfStack, type GameState } from "../state";

const WARDEN = getCardByName("Soul Warden").id;
const AURA = getCardByName("Holy Strength").id;

const GROUP_RETURN: CardDefinition = {
    id: "3a0e1b52-7a66-4f2b-9d57-146740000001",
    name: "Group Return Probe",
    rarity: "uncommon",
    manaCost: { W: 1 },
    types: ["Sorcery"],
    targetRequirement: {
        type: ["Creature", "Enchantment"],
        count: { min: 0, max: 3 },
        zone: "graveyard",
        controller: "you",
    },
    effects: [
        {
            op: "forEach",
            select: { set: "targets", zone: "graveyard" },
            simultaneous: true,
            effects: [
                { op: "moveZone", target: { ref: "$each" }, to: "battlefield" },
            ],
        },
    ],
};

const inGraveyard = (cardId: string, id: string) =>
    makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        zone: "graveyard",
    });

function resolveReturning(
    def: CardDefinition,
    graveyard: string[],
    targets: string[]
): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                graveyard: graveyard.map((id) =>
                    inGraveyard(id === "aura" ? AURA : WARDEN, id)
                ),
            }),
            makePlayer("p2"),
        ],
    });
    withTemporaryDefinition(def, () => {
        pushSpell(
            state,
            def.id,
            "p1",
            targets.map(
                (id): TargetSelection => ({
                    type: "graveyard-card",
                    id,
                    playerId: "p1",
                })
            )
        );
        resolveTopOfStack(state);
    });
    return state;
}

/** Whose "whenever another creature enters" is on the stack, and for whom. */
const wardenTriggers = (state: GameState): string[] =>
    state.stack
        .map((item) => {
            const event = item.triggerEvent;
            const entered =
                event?.type === "PERMANENT_ENTERED" ? event.instanceId : "?";
            return `${item.triggerSourceId} sees ${entered}`;
        })
        .sort();

describe("several targeted cards return as one event", () => {
    it("an Aura targeted first enters attached to the creature beside it", () => {
        const state = resolveReturning(
            GROUP_RETURN,
            ["aura", "a"],
            ["aura", "a"]
        );
        const aura = state.players[0].battlefield.find((c) => c.id === "aura");
        expect(aura?.attachedTo).toBe("a");
    });

    it("each returned card sees the other enter (CR 603.6a)", () => {
        const state = resolveReturning(GROUP_RETURN, ["a", "b"], ["a", "b"]);
        expect(state.players[0].battlefield.map((c) => c.id).sort()).toEqual([
            "a",
            "b",
        ]);
        expect(wardenTriggers(state)).toEqual(["a sees b", "b sees a"]);
    });

    it("returns the announced cards alone, not the rest of the graveyard", () => {
        const state = resolveReturning(
            GROUP_RETURN,
            ["a", "b", "c"],
            ["a", "c"]
        );
        expect(state.players[0].battlefield.map((c) => c.id).sort()).toEqual([
            "a",
            "c",
        ]);
        expect(state.players[0].graveyard.map((c) => c.id)).toContain("b");
    });

    it("skips a target that left the graveyard (CR 608.2b)", () => {
        const state = resolveReturning(GROUP_RETURN, ["a"], ["a", "gone"]);
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual(["a"]);
    });
});

describe("the validator admits the pairing and nothing wider", () => {
    const sweep = GROUP_RETURN.effects![0] as Extract<
        NonNullable<CardDefinition["effects"]>[number],
        { op: "forEach" }
    >;
    const errorsOf = (op: unknown) =>
        validateEffectScript({
            ...GROUP_RETURN,
            effects: [op],
        } as CardDefinition);

    it("accepts the graveyard-narrowed target set", () => {
        expect(errorsOf(sweep)).toEqual([]);
    });

    it("refuses the un-narrowed target set: its members are permanents", () => {
        expect(errorsOf({ ...sweep, select: { set: "targets" } })).not.toEqual(
            []
        );
    });

    it("refuses a body that is not the one battlefield move", () => {
        expect(
            errorsOf({
                ...sweep,
                effects: [
                    {
                        op: "moveZone",
                        target: { ref: "$each" },
                        from: "graveyard",
                        to: "hand",
                    },
                ],
            })
        ).not.toEqual([]);
    });
});
