// CR 208.1 — the `greatestPower` and `totalPower` EffectValues: the greatest,
// or the summed, live power among the creatures a player controls that a filter matches, read as the effect
// resolves (CR 208.3: a noncreature has no power, so it is never read). Driven
// through the real stack resolution; the validator admits the shape.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import type { EffectOp, EffectValue } from "../../../cards/types";
import { resolveTopOfStack } from "../../state";
import type { GameState } from "../../state";
import { validateEffectScript } from "../validate";

const BEAR = "t14316-gp-bear";
const GIANT = "t14316-gp-giant";
const STATUE = "t14316-gp-statue";
registerTokenDefinition({
    id: BEAR,
    name: BEAR,
    rarity: "common",
    manaCost: { G: 2 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 2,
    toughness: 2,
});
registerTokenDefinition({
    id: GIANT,
    name: GIANT,
    rarity: "common",
    manaCost: { R: 4 },
    types: ["Creature"],
    subtypes: ["Giant"],
    power: 4,
    toughness: 4,
});
// A noncreature that prints a power: it is still no creature (CR 208.3).
registerTokenDefinition({
    id: STATUE,
    name: STATUE,
    rarity: "common",
    manaCost: { X: 3 },
    types: ["Artifact"],
    subtypes: ["Bear"],
    power: 9,
    toughness: 9,
});

function script(id: string, amount: EffectValue): string {
    const effects: EffectOp[] = [
        { op: "gainLife", player: "controller", amount },
    ];
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        effects,
    });
    return id;
}

const YOURS = script("t14316-gp-yours", {
    greatestPower: { of: "controller", filter: { type: ["Creature"] } },
});
const YOUR_BEARS = script("t14316-gp-bears", {
    greatestPower: { of: "controller", filter: { subtype: "Bear" } },
});
const TOTAL = script("t14047-tp-yours", {
    totalPower: { of: "controller" },
});
const TOTAL_BEARS = script("t14047-tp-bears", {
    totalPower: { of: "controller", filter: { subtype: "Bear" } },
});

function board(p1: ReturnType<typeof makeInstance>[]): GameState {
    return makeState({
        players: [
            makePlayer("p1", { life: 20, battlefield: p1 }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(GIANT, {
                        id: "their-giant",
                        controllerId: "p2",
                        ownerId: "p2",
                        counters: { "+1/+1": 5 },
                    }),
                ],
            }),
        ],
    });
}

function resolve(state: GameState, spell: string): number {
    pushSpell(state, spell, "p1", []);
    resolveTopOfStack(state);
    return state.players[0].life - 20;
}

describe("greatestPower (CR 208.1)", () => {
    it("reads the largest LIVE power among the controller's own creatures", () => {
        const state = board([
            makeInstance(BEAR, { id: "bear", counters: { "+1/+1": 3 } }),
            makeInstance(GIANT, { id: "giant" }),
            makeInstance(STATUE, { id: "statue" }),
        ]);
        // The bear's 2 + 3 counters beats the giant's 4; the opponent's
        // 9-power giant and the noncreature statue are not read.
        expect(resolve(state, YOURS)).toBe(5);
    });

    it("narrows by the filter, and reads only creatures whatever it matches (CR 208.3)", () => {
        const state = board([
            makeInstance(BEAR, { id: "bear" }),
            makeInstance(GIANT, { id: "giant" }),
            makeInstance(STATUE, { id: "statue" }),
        ]);
        expect(resolve(state, YOUR_BEARS)).toBe(2);
    });

    it("reads 0 when the controller has no creature", () => {
        const state = board([makeInstance(STATUE, { id: "statue" })]);
        expect(resolve(state, YOURS)).toBe(0);
    });

    it("the validator admits the shape and refuses an unknown key", () => {
        const host = (amount: unknown) =>
            ({
                id: "t14316-gp-host",
                name: "t14316-gp-host",
                types: ["Sorcery"],
                effects: [{ op: "gainLife", player: "controller", amount }],
            }) as never;
        expect(
            validateEffectScript(
                host({
                    greatestPower: {
                        of: "controller",
                        filter: { type: ["Creature"] },
                    },
                })
            )
        ).toEqual([]);
        expect(
            validateEffectScript(
                host({ greatestPower: { of: "controller", zone: "graveyard" } })
            )
        ).not.toEqual([]);
    });
});

describe("totalPower (CR 208.1)", () => {
    const mine = () => [
        makeInstance(BEAR, { id: "bear", counters: { "+1/+1": 3 } }),
        makeInstance(BEAR, { id: "weak", counters: { "-1/-1": 1 } }),
        makeInstance(GIANT, { id: "giant" }),
        makeInstance(STATUE, { id: "statue" }),
    ];

    it("adds the LIVE powers of the controller's own creatures", () => {
        // 5 + 1 + 4; not the opponent's giant, not the noncreature statue.
        expect(resolve(board(mine()), TOTAL)).toBe(10);
    });

    it("narrows by the filter, and reads only creatures whatever it matches (CR 208.3)", () => {
        expect(resolve(board(mine()), TOTAL_BEARS)).toBe(6);
    });

    it("adds a negative power as it is (CR 107.1b)", () => {
        const state = board([
            makeInstance(GIANT, { id: "giant" }),
            makeInstance(BEAR, { id: "drained", counters: { "-1/-0": 5 } }),
        ]);
        expect(resolve(state, TOTAL)).toBe(1);
    });

    it("the validator admits the shape and refuses an unknown key", () => {
        const problems = (amount: unknown) =>
            validateEffectScript({
                id: "t14047-tp-host",
                name: "t14047-tp-host",
                types: ["Sorcery"],
                effects: [{ op: "gainLife", player: "controller", amount }],
            } as never);
        expect(
            problems({
                totalPower: { of: "controller", filter: { subtype: "Bear" } },
            })
        ).toEqual([]);
        expect(
            problems({ totalPower: { of: "controller", zone: "graveyard" } })
        ).not.toEqual([]);
    });
});
