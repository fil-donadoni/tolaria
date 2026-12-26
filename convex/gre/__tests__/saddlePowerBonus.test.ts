// "This token saddles Mounts and crews Vehicles as though its power were N
// greater" (the Aetherdrift Pilot token, issue #14366).
//
// CR 702.122b — a creature crews a Vehicle when it is tapped to pay a crew
// cost; CR 702.171c — a creature saddles a permanent as it is tapped to pay a
// saddle cost. The two are different costs, so a token carries the two bonuses
// separately and each cost reads only its own.

import { describe, it, expect } from "vitest";
import type { GameState } from "../state";
import { resolveTopOfStack } from "../state";
import {
    activateAbilityOnState,
    selectActivationCostOnState,
} from "../../game";
import { projectPublicState } from "../../gameProjections";
import { refreshExpectedInput } from "../expectedInput";
import { registerTokenDefinition, tryGetDefinition } from "../../cards";
import { withSaddle } from "../../cards/abilities/mount";
import { makeVehicle } from "../../cards/abilities/vehicle";
import type { EffectTokenSpec } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";

const MOUNT_ID = "test-saddle-rider-mount";
const VEHICLE_ID = "test-saddle-rider-vehicle";

registerTokenDefinition(
    withSaddle(
        {
            id: MOUNT_ID,
            name: "Test Rider Mount",
            rarity: "common",
            manaCost: { X: 2 },
            types: ["Creature"],
            subtypes: ["Horse", "Mount"],
            power: 2,
            toughness: 2,
        },
        3
    )
);
registerTokenDefinition(
    makeVehicle({
        id: VEHICLE_ID,
        name: "Test Rider Vehicle",
        rarity: "common",
        manaCost: { X: 2 },
        oracleText: "Crew 3",
        power: 3,
        toughness: 3,
        crew: 3,
    })
);

const PILOT: EffectTokenSpec = {
    name: "Pilot",
    types: ["Creature"],
    subtypes: ["Pilot"],
    power: 1,
    toughness: 1,
    colors: [],
};

/** A sorcery creating one Pilot token with the given riders. */
function pilotScript(id: string, token: EffectTokenSpec): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { X: 1 },
        types: ["Sorcery"],
        effects: [{ op: "createToken", token, controller: "controller" }],
    });
    return id;
}

const BOTH = pilotScript("test-saddle-rider-both", {
    ...PILOT,
    crewPowerBonus: 2,
    saddlePowerBonus: 2,
});
const CREW_ONLY = pilotScript("test-saddle-rider-crew-only", {
    ...PILOT,
    crewPowerBonus: 2,
});

/** The host under p1, then the Pilot created by resolving its script. */
function board(hostId: string, scriptId: string): GameState {
    const host = makeInstance(hostId, {
        id: "host",
        controllerId: "p1",
        ownerId: "p1",
    });
    const state = makeState({
        players: [makePlayer("p1", { battlefield: [host] }), makePlayer("p2")],
    });
    pushSpell(state, scriptId, "p1");
    resolveTopOfStack(state);
    state.priorityPlayerId = "p1";
    state.passCount = 0;
    refreshExpectedInput(state);
    return state;
}

const pilotOf = (state: GameState) =>
    state.players[0].battlefield.find((c) => c.isToken)!;

const hostOf = (state: GameState) =>
    state.players[0].battlefield.find((c) => c.id === "host")!;

function activate(state: GameState, hostId: string, abilityId: string): void {
    activateAbilityOnState(state, {
        playerId: "p1",
        cardInstanceId: hostId,
        abilityId,
    });
}

const SADDLE_ABILITY = "test-rider-mount-saddle";
const CREW_ABILITY = "test-rider-vehicle-crew";

describe("saddlePowerBonus (CR 702.171c)", () => {
    it("a 1/1 Pilot with the rider pays Saddle 3 alone", () => {
        const state = board(MOUNT_ID, BOTH);
        activate(state, "host", SADDLE_ABILITY);
        // One candidate and it pays: the pick is forced and auto-commits.
        if (state.pendingActivation)
            selectActivationCostOnState(state, {
                playerId: "p1",
                cardInstanceId: pilotOf(state).id,
            });
        expect(state.pendingActivation).toBeUndefined();
        expect(pilotOf(state).isTapped).toBe(true);
        resolveTopOfStack(state);
        expect(hostOf(state).saddled).toBe(true);
    });

    it("a crew-only rider does not help to saddle (CR 702.122b)", () => {
        const state = board(MOUNT_ID, CREW_ONLY);
        expect(() => activate(state, "host", SADDLE_ABILITY)).toThrow(
            /Not enough untapped permanents/
        );
    });

    it("the same token still crews with its crew rider", () => {
        const state = board(VEHICLE_ID, BOTH);
        activate(state, "host", CREW_ABILITY);
        if (state.pendingActivation)
            selectActivationCostOnState(state, {
                playerId: "p1",
                cardInstanceId: pilotOf(state).id,
            });
        expect(pilotOf(state).isTapped).toBe(true);
    });

    it("the rider survives the token id and the wire projection", () => {
        const state = board(MOUNT_ID, BOTH);
        const id = pilotOf(state).card.id as string;
        expect(tryGetDefinition(id)?.saddlePowerBonus).toBe(2);
        expect(tryGetDefinition(id)?.crewPowerBonus).toBe(2);
        const wire = projectPublicState(state, 1, "p1");
        const token = wire.players[0].battlefield.find((c) => c.isToken)!;
        expect(token.card.id).toBe(id);
    });
});
