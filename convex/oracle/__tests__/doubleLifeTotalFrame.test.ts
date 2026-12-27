// The double-life-total Verb Frame (CR 701.10d): "To double a player's life
// total, the player gains or loses an amount of life such that their new life
// total is twice its current value." The gain (or, below zero, the loss) is the
// current total itself, read as the ability resolves.
//
//  1. GOLDEN — "your" and "target player's" lower to the same two-branch script.
//  2. ENGINE — the compiled script resolved from the stack.
//  3. REFUSALS — the neighbours the frame does not read.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../../gre/effects/validate";
import { resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const YOURS = "Double your life total.";
const TARGETS = "Double target player's life total.";

function compile(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Life Probe",
            manaCost: "{5}{W}",
            typeLine: "Instant",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
}

function spell(oracleText: string): CardDefinition {
    const outcome = compile(oracleText);
    if (outcome.state === "unparsed") throw new Error("unparsed");
    return {
        ...outcome.definition,
        id: "test-double-life-spell",
        rarity: "rare",
    } as CardDefinition;
}

/** Both players' life on the opponent's client after `p1` casts the spell. */
function lifeAfter(
    oracleText: string,
    life: readonly [number, number],
    target?: "p1" | "p2"
): number[] {
    const def = spell(oracleText);
    return withTemporaryDefinition(def, () => {
        const state = makeState({
            players: [
                makePlayer("p1", { life: life[0] }),
                makePlayer("p2", { life: life[1] }),
            ],
        });
        pushSpell(
            state,
            def.id,
            "p1",
            target === undefined ? [] : [{ type: "player", id: target }]
        );
        resolveTopOfStack(state);
        return projectPublicState(state, 1, "p2").players.map((p) => p.life);
    });
}

describe("double-life-total frame — golden (CR 701.10d)", () => {
    it.each([
        [YOURS, "controller", undefined],
        [TARGETS, { target: 0 }, { type: "player", count: 1 }],
    ])("%s", (text, player, targetRequirement) => {
        const total = { lifeTotal: { of: player } };
        const def = spell(text);
        expect(def.targetRequirement).toEqual(targetRequirement);
        expect(def.effects).toEqual([
            {
                op: "if",
                predicate: { left: total, op: "ge", right: 1 },
                then: [{ op: "gainLife", player, amount: total }],
                else: [{ op: "loseLife", player, amount: { negate: total } }],
            },
        ]);
        expect(validateEffectScript(def)).toEqual([]);
    });
});

describe("double-life-total frame — engine (CR 701.10d)", () => {
    it("a positive total is gained once more", () => {
        expect(lifeAfter(YOURS, [7, 20])).toEqual([14, 20]);
    });

    it("the announced player's total doubles, not the caster's", () => {
        expect(lifeAfter(TARGETS, [7, 13], "p2")).toEqual([7, 26]);
    });

    it("a negative total loses its magnitude", () => {
        expect(lifeAfter(TARGETS, [-3, 20], "p1")).toEqual([-6, 20]);
    });
});

describe("double-life-total frame — refusals", () => {
    it.each([
        "Double its controller's life total.",
        "Double each player's life total.",
        "Double target opponent's life total.",
        "Triple your life total.",
    ])("%s", (text) => {
        expect(compile(text).state).toBe("unparsed");
    });
});
