// The two engine halves of "Each creature … loses all abilities until end of
// turn. Destroy those creatures." (CR 608.2c), through the real resolution
// path (`pushSpell` → `resolveTopOfStack`).
//
//  - `loseAllAbilities.duration` (CR 611.2a, CR 613.1f): the timed strip ends
//    at cleanup, the indefinite one does not; a later grant survives it
//    (CR 613.7); a permanent that left and returned carries no residue
//    (CR 400.7); the client reads the same lost abilities.
//  - `forEach.bindAll`: "those creatures" is the set the first sweep froze,
//    never the board as the second instruction finds it (CR 611.2c).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../../cards";
import type {
    CardDefinition,
    EffectForEachSelector,
    EffectOp,
} from "../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../../gameProjections";
import { getEffectiveActivatedAbilities } from "../../activatedAbilities";
import { finalizeCleanup } from "../../phases";
import { resolveTopOfStack, type GameState } from "../../state";
import { validateEffectScript } from "../validate";

function register(id: string, rest: Partial<CardDefinition>): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
        types: ["Creature"],
        power: 2,
        toughness: 2,
        ...rest,
    } as CardDefinition);
    return id;
}

const IDOL = register("test-group-idol", {
    staticAbilities: ["indestructible", "flying"],
    activatedAbilities: [
        {
            id: "idol-draw",
            oracleText: "{2}: Draw a card.",
            cost: { mana: { generic: 2 } },
            useStack: true,
            effects: [{ op: "draw", player: "controller", count: 1 }],
        },
    ],
});
const GIANT = register("test-group-giant", { manaCost: { X: 4, R: 1 } });

const UNTIL_EOT = { phase: "end-of-turn" } as const;
const EACH = { ref: "$each" } as const;

function script(id: string, effects: EffectOp[]): string {
    return register(id, {
        types: ["Sorcery"],
        power: undefined,
        toughness: undefined,
        effects,
    });
}

function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1"),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(IDOL, { controllerId: "p2", id: "idol" }),
                    makeInstance(GIANT, { controllerId: "p2", id: "giant" }),
                ],
            }),
        ],
    });
}

const idol = (state: GameState) =>
    state.players[1].battlefield.find((c) => c.id === "idol")!;
const standing = (state: GameState) =>
    state.players.flatMap((p) => p.battlefield.map((c) => c.id));

function cleanup(state: GameState): void {
    state.phase = "CLEANUP";
    finalizeCleanup(state);
}

const errorsOf = (effects: EffectOp[]) =>
    validateEffectScript({
        id: "test-group-host",
        name: "Test Group Host",
        types: ["Sorcery"],
        effects,
    });

function cast(state: GameState, id: string, targets: string[] = []): void {
    pushSpell(
        state,
        id,
        "p1",
        targets.map((t) => ({ type: "permanent" as const, id: t }))
    );
    resolveTopOfStack(state);
}

describe("loseAllAbilities with a duration (CR 613.1f, CR 611.2a)", () => {
    const TIMED = script("test-group-strip-eot", [
        {
            op: "loseAllAbilities",
            target: { target: 0 },
            duration: UNTIL_EOT,
        },
    ]);

    it("strips every ability now and gives them back at cleanup", () => {
        const state = board();
        cast(state, TIMED, ["idol"]);
        expect(idol(state).staticAbilities).toEqual([]);
        expect(getEffectiveActivatedAbilities(idol(state))).toEqual([]);

        cleanup(state);
        expect(idol(state).staticAbilities).toEqual([
            "indestructible",
            "flying",
        ]);
        expect(getEffectiveActivatedAbilities(idol(state))).toHaveLength(1);
    });

    it("the strip with no duration outlives the cleanup", () => {
        const forever = script("test-group-strip-forever", [
            { op: "loseAllAbilities", target: { target: 0 } },
        ]);
        const state = board();
        cast(state, forever, ["idol"]);
        cleanup(state);
        expect(idol(state).staticAbilities).toEqual([]);
    });

    it("a later grant survives the strip (CR 613.7)", () => {
        const grant = script("test-group-grant", [
            { op: "grantAbility", target: { target: 0 }, ability: "haste" },
        ]);
        const state = board();
        cast(state, TIMED, ["idol"]);
        cast(state, grant, ["idol"]);
        expect(idol(state).staticAbilities).toEqual(["haste"]);
    });

    it("a creature that left and returned has its abilities back (CR 400.7)", () => {
        const flicker = script("test-group-flicker", [
            { op: "exile", target: { target: 0 }, bind: "$exiled" },
            {
                op: "moveZone",
                target: { ref: "$exiled" },
                from: "exile",
                to: "battlefield",
            },
        ]);
        const state = board();
        cast(state, TIMED, ["idol"]);
        cast(state, flicker, ["idol"]);
        const returned = state.players
            .flatMap((p) => p.battlefield)
            .find((c) => c.card.id === IDOL)!;
        expect(returned.staticAbilities).toEqual(["indestructible", "flying"]);
    });

    it("the lost abilities are lost on the client too (wire format)", () => {
        const state = board();
        cast(state, TIMED, ["idol"]);
        const slim = projectPublicState(
            state,
            1,
            "p1"
        ).players[1].battlefield.find((c) => c.id === "idol")!;
        expect(slim.staticAbilities).toEqual([]);
        expect(getEffectiveActivatedAbilities(slim)).toEqual([]);
    });
});

describe("forEach bindAll: the set a later instruction names (CR 608.2c)", () => {
    const SMALL: EffectForEachSelector = {
        set: "permanents",
        zone: "battlefield",
        filter: { type: "Creature", manaValueAtMost: 1 },
    };
    const STRIP: EffectOp = {
        op: "forEach",
        select: SMALL,
        effects: [
            { op: "loseAllAbilities", target: EACH, duration: UNTIL_EOT },
        ],
        bindAll: "$group",
    };
    const DESTROY_THEM: EffectOp = {
        op: "forEach",
        select: { set: "bound", ref: "$group" },
        effects: [{ op: "destroy", target: EACH }],
    };

    it("destroys the stripped creature, indestructible gone first, and spares the rest", () => {
        const id = script("test-group-strip-destroy", [STRIP, DESTROY_THEM]);
        const state = board();
        cast(state, id);
        expect(standing(state)).toEqual(["giant"]);
    });

    it("a creature that joins after the first sweep is not one of those creatures (CR 611.2c)", () => {
        const id = script("test-group-latecomer", [
            STRIP,
            {
                op: "createToken",
                controller: "controller",
                count: 1,
                token: {
                    name: "Goblin",
                    types: ["Creature"],
                    subtypes: ["Goblin"],
                    colors: ["R"],
                    power: 1,
                    toughness: 1,
                },
            } as EffectOp,
            DESTROY_THEM,
        ]);
        const state = board();
        cast(state, id);
        // The 0-mana-value token matches the selector now and did not then.
        expect(state.players[0].battlefield).toHaveLength(1);
        expect(state.players[1].battlefield.map((c) => c.id)).toEqual([
            "giant",
        ]);
    });

    it("the validator reads the name as a set, and refuses it over anything but permanents", () => {
        expect(errorsOf([STRIP, DESTROY_THEM])).toEqual([]);
        expect(errorsOf([DESTROY_THEM, STRIP])).not.toEqual([]);
        expect(
            errorsOf([
                {
                    op: "forEach",
                    select: { set: "players" },
                    effects: [{ op: "draw", player: EACH, count: 1 }],
                    bindAll: "$group",
                },
            ]).join()
        ).toContain("bindAll");
    });
});
