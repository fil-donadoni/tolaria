// HOU (Hour of Devastation) — red card behavior tests (ADR 0043 colour
// split). Each card's describe block cites the CR section it exercises.

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../../__tests__/setup.helper";
import { resolveTopOfStack } from "../../../../gre/state";
import { getDefinition, preloadDefinitions } from "../../../index";
import { chandrasDefeat as chandrasDefeatCard } from "../red.cards";
import { checkStateBasedActions } from "../../../../gre/sba";
import { getLegalTargets, NO_TARGETING_SOURCE } from "../../../../gre/rules";

const abrade = getDefinition("84319dfb-eaf7-4b98-8c4f-30f5e779591b");

// A registered creature and a NON-creature artifact (Black Lotus — no
// toughness, so it can't die to an unrelated SBA and mask a broken destroy).
const CREATURE_ID = "6914c5a8-2114-41c5-a471-ca97524d622f"; // Sabretooth Tiger
const ARTIFACT_ID = "b0faa7f2-b547-42c4-a810-839da50dadfe"; // Black Lotus

describe("Abrade (CR 700.2 modal — damage a creature or destroy an artifact)", () => {
    it("damage mode deals 3 damage to target creature (CR 120.1)", () => {
        const creature = makeInstance(CREATURE_ID, {
            id: "creature-1",
            controllerId: "p2",
            ownerId: "p2",
            toughness: 2,
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [creature] }),
            ],
        });
        state.stack.push({
            ...makeInstance(abrade.id, {
                controllerId: "p1",
                ownerId: "p1",
                zone: "stack",
            }),
            castById: "p1",
            chosenModeIds: ["damage"],
            targets: [{ type: "permanent", id: "creature-1" }],
        });
        resolveTopOfStack(state);
        checkStateBasedActions(state);
        // 2 toughness, 3 damage marked → SBA destroys it (CR 704.5g).
        expect(
            state.players[1].battlefield.some((c) => c.id === "creature-1")
        ).toBe(false);
    });

    it("destroy mode destroys target artifact (CR 701.8)", () => {
        expect(getDefinition(ARTIFACT_ID).types).toContain("Artifact");
        const artifact = makeInstance(ARTIFACT_ID, {
            id: "artifact-1",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [artifact] }),
            ],
        });
        state.stack.push({
            ...makeInstance(abrade.id, {
                controllerId: "p1",
                ownerId: "p1",
                zone: "stack",
            }),
            castById: "p1",
            chosenModeIds: ["destroy"],
            targets: [{ type: "permanent", id: "artifact-1" }],
        });
        resolveTopOfStack(state);
        expect(
            state.players[1].battlefield.some((c) => c.id === "artifact-1")
        ).toBe(false);
    });
});

preloadDefinitions([chandrasDefeatCard()]);
const chandrasDefeat = getDefinition("f38c6613-b1f7-4b38-b956-7860d041e593");
const CHANDRA_ID = "ff8086cd-b868-4f4e-823e-2635ad7ebc07"; // Chandra, Torch of Defiance

function castDefeatOn(
    targetId: string,
    target: ReturnType<typeof makeInstance>
) {
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [makeInstance(CREATURE_ID, { id: "h1", ownerId: "p1" })],
            }),
            makePlayer("p2", { battlefield: [target] }),
        ],
    });
    state.stack.push({
        ...makeInstance(chandrasDefeat.id, {
            controllerId: "p1",
            ownerId: "p1",
            zone: "stack",
        }),
        castById: "p1",
        targets: [{ type: "permanent", id: targetId }],
    });
    resolveTopOfStack(state);
    return state;
}

describe("Chandra's Defeat (CR 608.2 — 5 damage, loot only off a Chandra planeswalker)", () => {
    it("offers the discard-then-draw choice when the target is a Chandra planeswalker", () => {
        const chandra = makeInstance(CHANDRA_ID, {
            id: "chandra-1",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = castDefeatOn("chandra-1", chandra);
        expect(state.pendingChoices?.length ?? 0).toBeGreaterThan(0);
    });

    it("offers no loot when the target is a red creature", () => {
        const creature = makeInstance(CREATURE_ID, {
            id: "creature-1",
            controllerId: "p2",
            ownerId: "p2",
            toughness: 2,
        });
        const state = castDefeatOn("creature-1", creature);
        expect(state.pendingChoices?.length ?? 0).toBe(0);
    });

    it("offers no loot when the target is a red planeswalker that is not a Chandra", () => {
        const ral = makeInstance(CHANDRA_ID, {
            id: "ral-1",
            controllerId: "p2",
            ownerId: "p2",
            subtypes: ["Ral"],
        });
        const state = castDefeatOn("ral-1", ral);
        expect(state.pendingChoices?.length ?? 0).toBe(0);
    });

    it("deals 5 damage (CR 120.3): a 5-toughness red creature dies (CR 704.5g)", () => {
        const creature = makeInstance(CREATURE_ID, {
            id: "big-1",
            controllerId: "p2",
            ownerId: "p2",
            toughness: 5,
        });
        const state = castDefeatOn("big-1", creature);
        checkStateBasedActions(state);
        expect(state.players[1].battlefield.some((c) => c.id === "big-1")).toBe(
            false
        );
    });

    it("offers only red creatures and red planeswalkers as targets (CR 115.1)", () => {
        const red = makeInstance(CREATURE_ID, {
            id: "red-1",
            controllerId: "p2",
        });
        const green = makeInstance("21551cb6-3a53-42dd-9bbd-4bc56304d6d3", {
            id: "green-1",
            controllerId: "p2",
        });
        const chandra = makeInstance(CHANDRA_ID, {
            id: "chandra-1",
            controllerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [red, green, chandra] }),
            ],
        });
        const offered = getLegalTargets(
            state,
            chandrasDefeat.targetRequirement!,
            NO_TARGETING_SOURCE,
            "p1"
        )
            .map((t) => t.id)
            .sort();
        expect(offered).toEqual(["chandra-1", "red-1"]);
    });
});
