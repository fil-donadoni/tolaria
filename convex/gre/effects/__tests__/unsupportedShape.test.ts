// Issue #11078 — an Op handler that reaches a shape the engine cannot perform
// fails closed: under vitest it throws `UnsupportedEffectShapeError`, outside
// test mode it logs ONE structured line and keeps its skip, so the game goes
// on. The first fixture is `moveZone` taking a battlefield permanent to the
// graveyard or exile, which only the LTB-aware `destroy` / `sacrifice` /
// `exile` Ops can do (CR 701.13a — The Wandering Emperor's −2, issue #10978).

import { afterEach, describe, expect, it, vi } from "vitest";
import { registerTokenDefinition } from "../../../cards";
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
import {
    noteEngineGameId,
    UNSUPPORTED_SHAPE_LOG_TAG,
    UnsupportedEffectShapeError,
} from "../unsupportedShape";
import { validateEffectScript } from "../validate";

const BEAR_ID = "test-unsupported-shape-bear";
registerTokenDefinition({
    id: BEAR_ID,
    name: BEAR_ID,
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    power: 2,
    toughness: 2,
});

/** A synthetic sorcery, registered only for the cast that reads it
 *  (`withTemporaryDefinition`): the node projects share one registry per
 *  worker, and a script the engine cannot perform must not outlive its test
 *  into a neighbour's catalogue sweep. */
const scriptDef = (id: string, effects: EffectOp[]): CardDefinition => ({
    id,
    name: id,
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Sorcery"],
    targetRequirement: { type: "Creature", count: 1 },
    effects,
});

const GAIN_TWO: EffectOp = { op: "gainLife", player: "controller", amount: 2 };

/** `moveZone { target: { target: 0 }, to }` then a life gain. */
const slotScript = (to: "graveyard" | "exile"): CardDefinition =>
    scriptDef(`test-unsupported-shape-slot-${to}`, [
        { op: "moveZone", target: { target: 0 }, to },
        GAIN_TWO,
    ]);

/** The same move through a `ref` the script bound to the permanent: the
 *  validator refuses it when written; at resolution a ref cannot be told from
 *  one that followed its object back (CR 400.7), so it stays a no-op there. */
const TAP_AND_BIND: EffectOp = {
    op: "tapUntap",
    action: "tap",
    target: { target: 0 },
    bind: "$it",
};
const REF_TO_EXILE: EffectOp[] = [
    TAP_AND_BIND,
    { op: "moveZone", target: { ref: "$it" }, to: "exile" },
    GAIN_TWO,
];
/** A ref that FOLLOWED its object into the hand (the delayed-return class:
 *  a second "return it to its owner's hand" after the first already did). */
const REF_FOLLOWED_TO_HAND: EffectOp[] = [
    TAP_AND_BIND,
    { op: "moveZone", target: { ref: "$it" }, to: "hand" },
    { op: "moveZone", target: { ref: "$it" }, to: "graveyard" },
    GAIN_TWO,
];

const AT_BEAR: TargetSelection[] = [{ type: "permanent", id: "bear" }];

function bearState(): GameState {
    return makeState({
        players: [
            makePlayer("p1"),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(BEAR_ID, {
                        id: "bear",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

function cast(def: CardDefinition, before?: (state: GameState) => void) {
    return withTemporaryDefinition(def, () => {
        const state = bearState();
        pushSpell(state, def.id, "p1", AT_BEAR);
        before?.(state);
        resolveTopOfStack(state);
        return state;
    });
}

const SHAPES = [
    ["slot", "graveyard", slotScript("graveyard")],
    ["slot", "exile", slotScript("exile")],
] as const;

describe("unsupported Op shapes fail closed (issue #11078)", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    for (const [form, to, def] of SHAPES) {
        it(`throws under vitest: moveZone a battlefield permanent to ${to} through a ${form}`, () => {
            let caught: unknown;
            try {
                cast(def);
            } catch (err) {
                caught = err;
            }
            expect(caught).toBeInstanceOf(UnsupportedEffectShapeError);
            const record = (caught as UnsupportedEffectShapeError).record;
            expect(record.op).toBe("moveZone");
            expect(record.shape).toBe(`a battlefield permanent to "${to}"`);
            expect(record.cardId).toBe(def.id);
        });
    }

    it("outside test mode logs one structured line and the game goes on", () => {
        vi.stubEnv("VITEST", "");
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        noteEngineGameId("game-11078");
        const def = slotScript("exile");
        const state = cast(def);

        expect(log).toHaveBeenCalledTimes(1);
        const line = String(log.mock.calls[0][0]);
        expect(line.startsWith(`${UNSUPPORTED_SHAPE_LOG_TAG} `)).toBe(true);
        const record = JSON.parse(
            line.slice(UNSUPPORTED_SHAPE_LOG_TAG.length + 1)
        );
        expect(record).toMatchObject({
            op: "moveZone",
            shape: 'a battlefield permanent to "exile"',
            cardId: def.id,
            gameId: "game-11078",
        });
        // Today's skip is kept: the bear stays, the rest of the script runs,
        // and the spell leaves the stack.
        const p2 = state.players[1];
        expect(p2.battlefield.map((c) => c.id)).toEqual(["bear"]);
        expect(p2.exile).toEqual([]);
        expect(state.players[0].life).toBe(22);
        expect(state.stack).toEqual([]);
    });

    it("a ref to a battlefield permanent is refused when written, and skipped at resolution", () => {
        const def = scriptDef("test-unsupported-shape-ref-exile", REF_TO_EXILE);
        expect(
            validateEffectScript(def).some((e) =>
                /names a battlefield permanent and is skipped/.test(e)
            )
        ).toBe(true);
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        const state = cast(def);
        expect(log).not.toHaveBeenCalled();
        expect(state.players[1].battlefield.map((c) => c.id)).toEqual(["bear"]);
        expect(state.players[0].life).toBe(22);
    });

    it("a ref that followed its object into the hand stays silent (CR 400.7)", () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        const state = cast(
            scriptDef("test-unsupported-shape-followed", REF_FOLLOWED_TO_HAND)
        );
        expect(log).not.toHaveBeenCalled();
        expect(state.players[1].hand.map((c) => c.id)).toEqual(["bear"]);
        expect(state.players[1].graveyard).toEqual([]);
        expect(state.players[0].life).toBe(22);
    });

    it("stays silent for a rules no-op: the target already left (CR 608.2b)", () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        const state = cast(slotScript("exile"), (s) => {
            s.players[1].battlefield = [];
        });
        expect(log).not.toHaveBeenCalled();
        // Its only target is illegal, so the spell does not resolve at all.
        expect(state.players[0].life).toBe(20);
        expect(state.stack).toEqual([]);
    });
});

describe("validator refuses a ref-bound battlefield moveZone (issue #11078)", () => {
    const SKIPPED = /names a battlefield permanent and is skipped/;
    const host = (effects: EffectOp[]) => ({
        id: "test-host",
        name: "Test Host",
        effects,
    });

    it("refuses a ref bound by tapUntap / createToken, and a permanents-set $each", () => {
        const tapped = validateEffectScript(
            host([
                {
                    op: "tapUntap",
                    action: "tap",
                    target: { target: 0 },
                    bind: "$it",
                },
                { op: "moveZone", target: { ref: "$it" }, to: "exile" },
            ])
        );
        const token = validateEffectScript(
            host([
                {
                    op: "createToken",
                    controller: "controller",
                    token: {
                        name: "Bear",
                        types: ["Creature"],
                        subtypes: ["Bear"],
                        colors: ["G"],
                        power: 2,
                        toughness: 2,
                    },
                    bind: "$tok",
                },
                { op: "moveZone", target: { ref: "$tok" }, to: "graveyard" },
            ])
        );
        const each = validateEffectScript(
            host([
                {
                    op: "forEach",
                    select: { set: "permanents", zone: "battlefield" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            to: "exile",
                        },
                    ],
                },
            ])
        );
        expect(tapped.some((e) => SKIPPED.test(e))).toBe(true);
        expect(token.some((e) => SKIPPED.test(e))).toBe(true);
        expect(each.some((e) => SKIPPED.test(e))).toBe(true);
    });

    it("accepts the departed-object path, a graveyard sweep and $source", () => {
        const departed = validateEffectScript(
            host([
                {
                    op: "tapUntap",
                    action: "tap",
                    target: { target: 0 },
                    bind: "$it",
                },
                {
                    op: "moveZone",
                    target: { ref: "$it" },
                    from: "graveyard",
                    to: "exile",
                },
            ])
        );
        const graveyard = validateEffectScript(
            host([
                {
                    op: "forEach",
                    select: { set: "graveyard", player: "controller" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            to: "exile",
                        },
                    ],
                } as EffectOp,
            ])
        );
        const source = validateEffectScript(
            host([{ op: "moveZone", target: { ref: "$source" }, to: "exile" }])
        );
        expect(
            [...departed, ...graveyard, ...source].filter((e) =>
                SKIPPED.test(e)
            )
        ).toEqual([]);
    });
});
