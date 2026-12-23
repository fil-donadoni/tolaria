// CR 709.5c — a Room's lock state round-trips through the scenario spec.
//
// The unlocked designations ride the presented definition id (ADR 0123 §1),
// while a spec names a card by its name, which resolves to the parent id:
// both doors unlocked. `unlockedDoors` names the doors a battlefield Room
// holds, so a spec can stage CR 709.5e's unlock, and a live Room lowered and
// rebuilt keeps the doors it had.

import { describe, expect, it } from "vitest";
import { makeState } from "../../cards/__tests__/setup.helper";
import { preloadDefinitions } from "../../cards/registry";
import { walkInClosetForgottenCellar } from "../../cards/sets/dsk/green.cards";
import {
    lockStateDefinitionId,
    type SplitHalfSide,
} from "../../cards/splitCard";
import { normalizeScenarioSpec } from "../../debugScenarioSpec";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import type { GameState } from "../state";
import { unlockedHalvesOf } from "../unlock";

preloadDefinitions([walkInClosetForgottenCellar()]);
const ROOM = walkInClosetForgottenCellar();

function staged(unlockedDoors: SplitHalfSide[]): GameState {
    return buildStateFromScenario(makeState(), {
        cards: [{ name: ROOM.name, owner: "me", unlockedDoors }],
    });
}

const room = (state: GameState) =>
    state.players[0].battlefield.find((c) =>
        (c.card as { id: string }).id.startsWith(ROOM.id)
    )!;

describe("CR 709.5c — a spec Room's unlocked doors", () => {
    it.each<[string, SplitHalfSide[]]>([
        ["neither door", []],
        ["the left door", ["left"]],
        ["the right door", ["right"]],
    ])("enters with %s unlocked", (_, doors) => {
        const card = room(staged(doors));
        expect((card.card as { id: string }).id).toBe(
            lockStateDefinitionId(ROOM.id, doors)
        );
        expect(unlockedHalvesOf(card)).toEqual(doors);
    });

    it("survives the normalizer", () => {
        const spec = normalizeScenarioSpec({
            cards: [{ name: ROOM.name, unlockedDoors: ["right", "bogus"] }],
        });
        expect(spec.cards?.[0].unlockedDoors).toEqual(["right"]);
    });

    it.each<[string, SplitHalfSide[]]>([
        ["neither door", []],
        ["the left door", ["left"]],
        ["the right door", ["right"]],
        ["both doors", ["left", "right"]],
    ])("a live Room with %s unlocked is lowered and rebuilt", (_, doors) => {
        const live = staged(doors);
        const { spec } = specFromState(live, { mySeatId: "p1" });
        const rebuilt = buildStateFromScenario(makeState(), spec);
        expect(unlockedHalvesOf(room(rebuilt))).toEqual(doors);
    });

    it("an attachment names a locked Room by its card name", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [
                { name: ROOM.name, owner: "me", unlockedDoors: [] },
                { name: "Holy Strength", owner: "me", attachedTo: ROOM.name },
            ],
        });
        const aura = state.players[0].battlefield.find(
            (c) => c.attachedTo !== undefined
        );
        expect(aura?.attachedTo).toBe(room(state).id);
    });

    it("refuses doors on a card that is not a permanent split card", () => {
        expect(() =>
            buildStateFromScenario(makeState(), {
                cards: [
                    { name: "Grizzly Bears", owner: "me", unlockedDoors: [] },
                ],
            })
        ).toThrow(/unlockedDoors/);
    });
});
