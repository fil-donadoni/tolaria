// CN2 — multicolor card behavior tests. Leovold, Emissary of Trest carries a
// `draw-count-cap` (CR 121.2b) for its "can't draw more than one card each
// turn" clause and the BECAME_TARGET trigger foundation (CR 603.2c,
// issue #1265) for its "becomes the target" draw.

import { describe, it, expect } from "vitest";
import type { EffectOp, GameEvent, TargetSelection } from "../../../types";
import { registerTokenDefinition } from "../../../index";
import {
    emitBecameTargetEvents,
    planDrawStep,
    processPendingActionTriggers,
    resolveTopOfStack,
} from "../../../../gre/state";
import { projectPublicState } from "../../../../gameProjections";
import { applyMayPaySubmit } from "../../../../gre/pendingChoiceSubmit";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import { getDefinition } from "../../../index";

const leovoldEmissaryOfTrest = getDefinition(
    "49bb0ad3-1082-41f1-82a4-52a4006cc9b6"
);

const bearsId = getDefinition("ef5297cb-e763-4871-9cd3-0e2dbcc52095").id;

function leovoldInstance(controllerId: string, id = "leo") {
    return makeInstance(leovoldEmissaryOfTrest.id, {
        id,
        controllerId,
        ownerId: controllerId,
    });
}

function registerDrawSpell(id: string, count: number): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Sorcery"],
        effects: [{ op: "draw", player: "controller", count } as EffectOp],
    });
    return id;
}

function libCard(id: string, owner: string) {
    return makeInstance(bearsId, { id, ownerId: owner, zone: "library" });
}

describe("Leovold, Emissary of Trest (CR 121.2b / 603.2c — issue #1265)", () => {
    // --- Clause 1: "Each opponent can't draw more than one card each turn." ---
    describe("scope (CR 121.2b, 109.5)", () => {
        const plan = (drawerId: "p1" | "p2", drawn: number, step = false) =>
            planDrawStep(
                makeState({
                    players: ["p1", "p2"].map((id) =>
                        makePlayer(id, {
                            drawnThisTurn: Array.from(
                                { length: drawn },
                                (_, i) => `${id}-${i}`
                            ),
                            battlefield:
                                id === "p2" ? [leovoldInstance("p2")] : [],
                        })
                    ),
                }),
                drawerId,
                1,
                step
            ).kind;

        it("an opponent's SECOND draw this turn can't happen", () => {
            expect(plan("p1", 1)).toBe("prevent");
        });

        it("an opponent's FIRST draw does, the draw step's included", () => {
            expect(plan("p1", 0)).toBe("normal");
            expect(plan("p1", 0, true)).toBe("normal");
        });

        it("the controller's own draws are free", () => {
            expect(plan("p2", 2)).toBe("normal");
        });
    });

    it("no replacement stands in for a draw Leovold forbids (CR 614.17c)", () => {
        const id = registerDrawSpell("test-leovold-hullbreacher", 1);
        const hullbreacher = getDefinition(
            "4df8aabc-7fcb-4b7b-980b-18f499e6c170"
        ).id;
        const treasuresAfterDraw = (withLeovold: boolean) => {
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        drawnThisTurn: ["already"],
                        library: [libCard("p1-top", "p1")],
                    }),
                    makePlayer("p2", {
                        battlefield: [
                            makeInstance(hullbreacher, {
                                id: "hb",
                                controllerId: "p2",
                                ownerId: "p2",
                            }),
                            ...(withLeovold ? [leovoldInstance("p2")] : []),
                        ],
                    }),
                ],
            });
            pushSpell(state, id, "p1");
            resolveTopOfStack(state);
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(state.players[0].hand).toHaveLength(0);
            return state.players[1].battlefield.filter((c) => c.isToken).length;
        };
        expect(treasuresAfterDraw(false)).toBe(1);
        expect(treasuresAfterDraw(true)).toBe(0);
    });

    describe("prevent e2e — opponent's 2nd effect draw is prevented", () => {
        it("draws nothing and triggers no draw-from-empty loss", () => {
            const id = registerDrawSpell("test-leovold-prevent", 1);
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        drawnThisTurn: ["already"],
                        library: [libCard("p1-top", "p1")],
                    }),
                    makePlayer("p2", { battlefield: [leovoldInstance("p2")] }),
                ],
            });
            pushSpell(state, id, "p1");
            resolveTopOfStack(state);
            expect(state.players[0].hand).toHaveLength(0);
            expect(state.players[0].library).toHaveLength(1);
            expect(state.players[0].hasDrawnFromEmpty).toBeFalsy();
        });

        it("an opponent's FIRST effect draw of the turn is unaffected", () => {
            const id = registerDrawSpell("test-leovold-first", 1);
            const state = makeState({
                players: [
                    makePlayer("p1", {
                        drawnThisTurn: [],
                        library: [libCard("p1-top", "p1")],
                    }),
                    makePlayer("p2", { battlefield: [leovoldInstance("p2")] }),
                ],
            });
            pushSpell(state, id, "p1");
            resolveTopOfStack(state);
            expect(state.players[0].hand.map((c) => c.id)).toContain("p1-top");
        });
    });

    // --- Clause 2: BECAME_TARGET trigger (CR 603.2b) ---
    describe("becomes-the-target trigger (CR 603.2b)", () => {
        const trig = leovoldEmissaryOfTrest.triggeredAbilities![0];
        const self = {
            id: "leo",
            controllerId: "p2",
            ownerId: "p2",
            types: ["Creature"],
            subtypes: ["Elf", "Advisor"],
            isTapped: false,
            card: {},
        } as never;

        const targetedByOpponent: GameEvent = {
            type: "BECAME_TARGET",
            sourceKind: "spell",
            target: { type: "permanent", id: "leo" },
            targetControllerId: "p2",
            sourceControllerId: "p1",
            sourceInstanceId: "opponent-spell-1",
        };

        it("matches when a permanent you control is targeted by an opponent", () => {
            expect(trig.matches(targetedByOpponent, self)).toBe(true);
        });

        it("matches when YOU (the player) are targeted by an opponent", () => {
            expect(
                trig.matches(
                    {
                        type: "BECAME_TARGET",
                        sourceKind: "spell",
                        target: { type: "player", id: "p2" },
                        targetControllerId: "p2",
                        sourceControllerId: "p1",
                        sourceInstanceId: "opponent-spell-1",
                    },
                    self
                )
            ).toBe(true);
        });

        it("does NOT match your OWN spell/ability targeting your object", () => {
            expect(
                trig.matches(
                    { ...targetedByOpponent, sourceControllerId: "p2" },
                    self
                )
            ).toBe(false);
        });

        it("does NOT match an opponent's object being targeted", () => {
            expect(
                trig.matches(
                    { ...targetedByOpponent, targetControllerId: "p1" },
                    self
                )
            ).toBe(false);
        });
    });

    describe("becomes-the-target e2e — opponent target lets you may-draw", () => {
        function stateTargetedByOpponent() {
            return makeState({
                players: [
                    makePlayer("p1"),
                    makePlayer("p2", {
                        battlefield: [leovoldInstance("p2")],
                        library: [libCard("p2-top", "p2")],
                    }),
                ],
            });
        }

        it("accepting the may-pay draws a card", () => {
            const state = stateTargetedByOpponent();
            // An opponent (p1) spell/ability targets Leovold (a permanent p2
            // controls) — the BECAME_TARGET emission choke.
            emitBecameTargetEvents(
                state,
                [{ type: "permanent", id: "leo" }],
                "p1",
                "opponent-spell-1",
                "spell"
            );
            processPendingActionTriggers(state);
            // Leovold's trigger resolves and raises the optional draw.
            resolveTopOfStack(state);
            expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
            expect(state.pendingChoices?.[0]?.playerId).toBe("p2");
            applyMayPaySubmit(state, { playerId: "p2", accept: true });
            expect(state.players[1].hand.map((c) => c.id)).toContain("p2-top");
        });

        it("declining the may-pay draws nothing", () => {
            const state = stateTargetedByOpponent();
            emitBecameTargetEvents(
                state,
                [{ type: "permanent", id: "leo" }],
                "p1",
                "opponent-spell-1",
                "spell"
            );
            processPendingActionTriggers(state);
            resolveTopOfStack(state);
            applyMayPaySubmit(state, { playerId: "p2", accept: false });
            expect(state.players[1].hand).toHaveLength(0);
        });

        /** Leovold's triggers put on the stack by one opposing spell. */
        function firingsOf(targets: TargetSelection[]): number {
            const state = stateTargetedByOpponent();
            emitBecameTargetEvents(
                state,
                targets,
                "p1",
                "opponent-spell-1",
                "spell"
            );
            processPendingActionTriggers(state);
            return state.stack.filter(
                (item) =>
                    item.triggeredAbilityId ===
                    "leovold-emissary-of-trest-trigger"
            ).length;
        }

        // CR 603.2c + the 2018-12-07 ruling: "If you and a permanent you
        // control each become the target of the same spell or ability an
        // opponent controls, Leovold's ability will trigger twice."
        it("one spell targeting you and a permanent you control triggers twice", () => {
            expect(
                firingsOf([
                    { type: "player", id: "p2" },
                    { type: "permanent", id: "leo" },
                ])
            ).toBe(2);
        });

        // CR 115.3 — a spell printing "target" twice may name one object for
        // both; that object becomes the target of the spell once (CR 603.2c).
        it("one spell targeting the same object twice triggers once", () => {
            expect(
                firingsOf([
                    { type: "permanent", id: "leo" },
                    { type: "permanent", id: "leo" },
                ])
            ).toBe(1);
            expect(
                firingsOf([
                    { type: "player", id: "p2" },
                    { type: "player", id: "p2" },
                ])
            ).toBe(1);
        });

        it("your OWN spell targeting your permanent does not trigger it", () => {
            const state = stateTargetedByOpponent();
            emitBecameTargetEvents(
                state,
                [{ type: "permanent", id: "leo" }],
                "p2",
                "opponent-spell-1",
                "spell"
            );
            processPendingActionTriggers(state);
            expect(state.stack).toHaveLength(0);
            expect(state.pendingChoices ?? []).toHaveLength(0);
        });
    });

    describe("wire format (S5) — the may-draw choice survives projection", () => {
        it("the may-pay pending choice crosses projectPublicState", () => {
            const state = makeState({
                players: [
                    makePlayer("p1"),
                    makePlayer("p2", {
                        battlefield: [leovoldInstance("p2")],
                        library: [libCard("p2-top", "p2")],
                    }),
                ],
            });
            emitBecameTargetEvents(
                state,
                [{ type: "permanent", id: "leo" }],
                "p1",
                "opponent-spell-1",
                "spell"
            );
            processPendingActionTriggers(state);
            resolveTopOfStack(state);
            const projected = projectPublicState(state, 2, "p2");
            expect(projected.pendingChoices?.[0]?.kind).toBe("may-pay");
            expect(projected.pendingChoices?.[0]?.playerId).toBe("p2");
        });
    });
});
