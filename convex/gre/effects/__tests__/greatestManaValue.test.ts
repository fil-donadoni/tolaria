// CR 202.3 + CR 404.1 — the `greatestManaValue` EffectValue: the largest mana
// value among the cards in a player's graveyard, read as the effect resolves
// (CR 608.2h). Driven through the real stack resolution; the validator admits
// the shape.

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

const SMALL = "t14050-gmv-small";
const BIG = "t14050-gmv-big";
const LAND = "t14050-gmv-land";
registerTokenDefinition({
    id: SMALL,
    name: SMALL,
    rarity: "common",
    manaCost: { G: 2 },
    types: ["Creature"],
    power: 2,
    toughness: 2,
});
registerTokenDefinition({
    id: BIG,
    name: BIG,
    rarity: "common",
    manaCost: { X: 3, B: 2 },
    types: ["Sorcery"],
});
registerTokenDefinition({
    id: LAND,
    name: LAND,
    rarity: "common",
    types: ["Land"],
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

const YOURS = script("t14050-gmv-yours", {
    greatestManaValue: { zone: "graveyard", of: "controller" },
});
const THEIRS = script("t14050-gmv-theirs", {
    greatestManaValue: { zone: "graveyard", of: "opponent" },
});

function board(
    p1: ReturnType<typeof makeInstance>[],
    p2: ReturnType<typeof makeInstance>[] = []
): GameState {
    return makeState({
        players: [
            makePlayer("p1", { life: 20, graveyard: p1 }),
            makePlayer("p2", { graveyard: p2 }),
        ],
    });
}

function resolve(state: GameState, spell: string): number {
    pushSpell(state, spell, "p1", []);
    resolveTopOfStack(state);
    return state.players[0].life - 20;
}

describe("greatestManaValue (CR 202.3, CR 404.1)", () => {
    it("reads the largest mana value among the cards in the controller's own graveyard", () => {
        const state = board(
            [
                makeInstance(SMALL, { id: "small" }),
                makeInstance(BIG, { id: "big" }),
                makeInstance(LAND, { id: "land" }),
            ],
            // The opponent's graveyard is not read.
            [makeInstance(BIG, { id: "their-big" })]
        );
        expect(resolve(state, YOURS)).toBe(5);
    });

    it("reads the named player's graveyard", () => {
        const state = board(
            [makeInstance(SMALL, { id: "small" })],
            [makeInstance(BIG, { id: "their-big" })]
        );
        expect(resolve(state, THEIRS)).toBe(5);
    });

    it("reads 0 over an empty graveyard, and over lands alone (CR 202.3a)", () => {
        expect(resolve(board([]), YOURS)).toBe(0);
        expect(
            resolve(board([makeInstance(LAND, { id: "land" })]), YOURS)
        ).toBe(0);
    });

    it("the validator admits the shape and refuses an unknown key or zone", () => {
        const problems = (amount: unknown) =>
            validateEffectScript({
                id: "t14050-gmv-host",
                name: "t14050-gmv-host",
                types: ["Sorcery"],
                effects: [{ op: "gainLife", player: "controller", amount }],
            } as never);
        expect(
            problems({
                greatestManaValue: { zone: "graveyard", of: "controller" },
            })
        ).toEqual([]);
        expect(
            problems({
                greatestManaValue: { zone: "hand", of: "controller" },
            })
        ).not.toEqual([]);
        expect(
            problems({
                greatestManaValue: {
                    zone: "graveyard",
                    of: "controller",
                    filter: { type: ["Creature"] },
                },
            })
        ).not.toEqual([]);
    });
});
