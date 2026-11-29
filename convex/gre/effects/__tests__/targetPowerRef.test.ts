// `{ ref: "$target<N>.power" }` — the reserved announced-target power read
// (issue #10361), the value a one-sided bite deals: "Target creature you
// control deals damage equal to its power to target creature you don't
// control" (Rabid Bite). CR 208.1 — the creature's power; CR 608.2h — read as
// the effect is applied, so it is the LIVE layer-computed power, never a
// snapshot taken earlier in the script; CR 120.1 — the dealer is the source.
//
// Driven through the real entry point: the spell is pushed and resolved by
// `resolveTopOfStack`, so the CR 608.2b legality gate runs as in play.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../../cards/registry";
import type {
    CardDefinition,
    EffectOp,
    TargetSelection,
} from "../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";
import type { GameState } from "../../state";
import { validateEffectScript } from "../validate";
import { projectPublicState } from "../../../gameProjections";

/** A 3/3 lifelink biter: lifelink proves the CREATURE is the damage source
 *  (CR 702.15b), not the resolving spell. */
const BITER: CardDefinition = {
    id: "test-target-power-biter",
    name: "Power Probe Biter",
    rarity: "common",
    oracleText: "Lifelink",
    manaCost: { G: 1 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 3,
    toughness: 3,
    staticAbilities: ["lifelink"],
} as CardDefinition;

/** A 0/9 wall, so the damage it is dealt stays marked and readable. */
const WALL: CardDefinition = {
    id: "test-target-power-wall",
    name: "Power Probe Wall",
    rarity: "common",
    oracleText: "",
    manaCost: { W: 1 },
    types: ["Creature"],
    subtypes: ["Wall"],
    power: 0,
    toughness: 9,
} as CardDefinition;

const BITE: EffectOp[] = [
    {
        op: "dealDamage",
        amount: { ref: "$target0.power" },
        to: { target: 1 },
        source: { target: 0 },
    },
];

function spellDef(effects: EffectOp[]): CardDefinition {
    return {
        id: "test-target-power-spell",
        name: "Power Probe",
        rarity: "common",
        oracleText: "",
        manaCost: { G: 1 },
        types: ["Instant"],
        targetRequirement: { type: "Creature", count: 1, controller: "you" },
        additionalTargetRequirements: [
            { type: "Creature", count: 1, controller: "opponent" },
        ],
        effects,
    } as CardDefinition;
}

function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [makeInstance(BITER.id, { id: "biter" })],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(WALL.id, {
                        id: "wall",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

const BITER_AND_WALL: TargetSelection[] = [
    { type: "permanent", id: "biter" },
    { type: "permanent", id: "wall" },
];

function resolveWith(
    effects: EffectOp[],
    prepare: (state: GameState) => void = () => {}
): GameState {
    let state!: GameState;
    const def = spellDef(effects);
    withTemporaryDefinition(BITER, () =>
        withTemporaryDefinition(WALL, () =>
            withTemporaryDefinition(def, () => {
                state = board();
                prepare(state);
                pushSpell(state, def.id, "p1", BITER_AND_WALL);
                resolveTopOfStack(state);
            })
        )
    );
    return state;
}

const wallDamage = (state: GameState) =>
    state.players[1]!.battlefield.find((c) => c.id === "wall")!.damageMarked ??
    0;
const life = (state: GameState, id: string) =>
    state.players.find((p) => p.id === id)!.life;

describe("$target<N>.power — the announced target's live power (CR 208.1, CR 608.2h)", () => {
    it("validates in a numeric position and as a scaled operand, with no preceding bind", () => {
        expect(validateEffectScript(spellDef(BITE))).toEqual([]);
        expect(
            validateEffectScript(
                spellDef([
                    {
                        op: "dealDamage",
                        amount: {
                            scaled: {
                                value: { ref: "$target0.power" },
                                times: 2,
                            },
                        },
                        to: { target: 1 },
                        source: { target: 0 },
                    },
                ])
            )
        ).toEqual([]);
    });

    it("rejects any other property of the reserved target ref in a numeric position", () => {
        const errors = validateEffectScript(
            spellDef([
                {
                    op: "dealDamage",
                    amount: { ref: "$target0.toughness" },
                    to: { target: 1 },
                    source: { target: 0 },
                },
            ])
        );
        expect(errors.join("\n")).toMatch(/\$target0/);
    });

    it("the dealer deals damage equal to its power, as the source (CR 120.1)", () => {
        const state = resolveWith(BITE);
        expect(wallDamage(state)).toBe(3);
        // Lifelink keys off the dealer: the BITER's controller gains 3.
        expect(life(state, "p1")).toBe(23);
        // Wire format: the marked damage survives the projection.
        const projected = projectPublicState(state, 1, "p1");
        const wall = projected.players[1]!.battlefield.find(
            (c) => c.id === "wall"
        )!;
        expect(wall.damageMarked).toBe(3);
    });

    it("reads the power LIVE: a pump earlier in the same script counts (CR 608.2h)", () => {
        const state = resolveWith([
            {
                op: "pump",
                target: { target: 0 },
                power: 1,
                toughness: 0,
                duration: { phase: "end-of-turn" },
            },
            ...BITE,
        ]);
        expect(wallDamage(state)).toBe(4);
    });

    it("scaled by 2 — 'twice its power'", () => {
        const state = resolveWith([
            {
                op: "dealDamage",
                amount: {
                    scaled: { value: { ref: "$target0.power" }, times: 2 },
                },
                to: { target: 1 },
                source: { target: 0 },
            },
        ]);
        expect(wallDamage(state)).toBe(6);
    });

    it("an illegal dealer slot deals nothing (CR 608.2b)", () => {
        const state = resolveWith(BITE, (s) => {
            // The biter leaves before resolution: its slot is blanked.
            s.players[0]!.battlefield = [];
        });
        expect(wallDamage(state)).toBe(0);
        expect(life(state, "p1")).toBe(20);
    });
});
