// A spell's cast riders on a declared stack (issue #12963, ADR 0189): what the
// generated round trip cannot show, because its specimens are positions the
// lowering accepts — the shapes it must REFUSE, and the kinds it must not
// rebuild them on.

import { describe, expect, it } from "vitest";
import { makeState } from "../../cards/__tests__/setup.helper";
import type { ScenarioSpec } from "../../debugScenarioSpec";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import { targetKey } from "../state";

const BOLT_AT_BEARS: ScenarioSpec = {
    cards: [
        { name: "Grizzly Bears", owner: "opp" },
        { name: "Hill Giant", owner: "opp" },
    ],
    turn: 4,
    activePlayer: "me",
    priority: "opp",
    landCount: 2,
    libraryCount: 20,
    stack: [
        {
            kind: "spell",
            name: "Lightning Bolt",
            controller: "me",
            targets: [
                { kind: "permanent", name: "Grizzly Bears", seat: "opp" },
            ],
        },
    ],
};

const build = (spec: ScenarioSpec) =>
    buildStateFromScenario(makeState({ nextInstanceId: 500 }), spec);

describe("a spell's divided amounts on a declared stack (CR 601.2d)", () => {
    it("are keyed by the REBUILT targets, one amount per slot", () => {
        const state = build({
            ...BOLT_AT_BEARS,
            stack: [{ ...BOLT_AT_BEARS.stack![0], targetAmounts: [3] }],
        });
        const spell = state.stack[0];
        expect(spell.targetAmounts).toEqual({
            [targetKey(spell.targets![0])]: 3,
        });
    });

    it("are refused when an amount names an object that is none of its targets", () => {
        const live = build(BOLT_AT_BEARS);
        const spell = live.stack[0];
        const giant = live.players[1].battlefield.find(
            (c) => c.id !== spell.targets![0].id
        )!;
        spell.targetAmounts = {
            [targetKey(spell.targets![0])]: 2,
            [`permanent:${giant.id}`]: 1,
        };
        const { spec, stackBlockers } = specFromState(live, {
            mySeatId: live.players[0].id,
        });
        expect(spec.stack).toBeUndefined();
        expect(stackBlockers).toContainEqual({
            item: "me Lightning Bolt spell",
            field: "targetAmounts",
        });
    });
});

describe("a cast rider is a spell's alone (CR 601.2)", () => {
    it("throws when an ability entry declares one", () => {
        expect(() =>
            build({
                ...BOLT_AT_BEARS,
                cards: [
                    ...BOLT_AT_BEARS.cards,
                    { name: "Prodigal Sorcerer", owner: "me" },
                ],
                stack: [
                    {
                        kind: "ability",
                        name: "Prodigal Sorcerer",
                        controller: "me",
                        abilityId: "prodigal-sorcerer-ping",
                        targets: [{ kind: "player", seat: "opp" }],
                        buybackPaid: true,
                    },
                ],
            })
        ).toThrow(/cast rider/);
    });
});
