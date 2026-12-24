// CR 603.7b / 603.3d / 514.2 (issue #14320) — "Until the end of your next turn,
// whenever you cast a spell, <source> deals 2 damage to up to one target
// creature.": a delayed trigger with a stated duration fires on every cast,
// announces its own target as it goes on the stack, and ends at the cleanup of
// its controller's NEXT turn.
import { describe, it, expect } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../effects/validate";
import { advancePhase, finalizeCleanup } from "../phases";
import {
    emitSpellCastEvent,
    getPlayer,
    processPendingActionTriggers,
    resolveTopOfStack,
} from "../state";
import type { GameState, StackItem } from "../state";
import { finalizeTargetSelection } from "../../game";
import { persisted } from "./reservedFieldNames.helper";

const TIMING = "until-end-of-your-next-turn-spell-cast" as const;

const WATCH: Extract<EffectOp, { op: "delayedTrigger" }> = {
    op: "delayedTrigger",
    timing: TIMING,
    oracleText:
        "Until the end of your next turn, whenever you cast a spell, this spell deals 2 damage to up to one target creature.",
    targetRequirement: { type: "Creature", count: { min: 0, max: 1 } },
    effects: [{ op: "dealDamage", amount: 2, to: { target: 0 } }],
};

const card = (
    id: string,
    types: CardDefinition["types"],
    effects: EffectOp[],
    extra: Partial<CardDefinition> = {}
): CardDefinition => ({
    id,
    name: id,
    rarity: "common",
    manaCost: { R: 1 },
    types,
    effects,
    ...extra,
});

const SEASON = card("t14320-watch", ["Sorcery"], [WATCH]);
const GAIN = card(
    "t14320-gain",
    ["Sorcery"],
    [{ op: "gainLife", player: "controller", amount: 1 }]
);
const WALL = card("t14320-wall", ["Creature"], [], { power: 0, toughness: 5 });
registerTokenDefinition(SEASON);
registerTokenDefinition(GAIN);
registerTokenDefinition(WALL);

function armed(active = "p1"): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", { turnsTaken: 1 }),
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
        activePlayerId: active,
    });
    pushSpell(state, SEASON.id, "p1");
    resolveTopOfStack(state);
    return state;
}

function cast(state: GameState, id: string, by: string): StackItem {
    const spell = pushSpell(state, id, by);
    emitSpellCastEvent(state, spell);
    processPendingActionTriggers(state);
    return spell;
}

/** Answers the fired ability's own target announcement. */
function announce(state: GameState, targetIds: string[]): void {
    const pending = state.pendingTarget!;
    pending.selected = targetIds.map((id) => ({ type: "permanent", id }));
    finalizeTargetSelection(state, pending, "p1");
}

const fired = (state: GameState) =>
    state.stack.filter((s) => s.delayedTriggerId !== undefined);
const wallDamage = (state: GameState) =>
    getPlayer(state, "p2").battlefield.find((c) => c.id === "wall")!
        .damageMarked ?? 0;

describe("whenever you cast a spell, until the end of your next turn (CR 603.7b)", () => {
    it("validates, and only this timing announces targets", () => {
        expect(validateEffectScript(SEASON)).toEqual([]);
        expect(
            validateEffectScript({
                ...SEASON,
                effects: [{ ...WATCH, timing: "next-end-step" }],
            }).join("\n")
        ).toContain("targetRequirement");
    });

    it("rejects a target player and a watched object", () => {
        expect(
            validateEffectScript({
                ...SEASON,
                effects: [{ ...WATCH, targetPlayer: "controller" }],
            })
        ).not.toEqual([]);
        expect(
            validateEffectScript({
                ...SEASON,
                effects: [{ ...WATCH, watch: { ref: "$source" } }],
            })
        ).not.toEqual([]);
    });

    it("announces its target as it goes on the stack, then deals the damage (CR 603.3d)", () => {
        const state = armed();
        cast(state, GAIN.id, "p1");
        expect(fired(state)).toHaveLength(1);
        expect(state.pendingTarget).toMatchObject({
            kind: "trigger",
            playerId: "p1",
            cardInstanceId: fired(state)[0].id,
            count: { min: 0, max: 1 },
        });
        announce(state, ["wall"]);
        expect(wallDamage(state)).toBe(0);
        resolveTopOfStack(state);
        expect(wallDamage(state)).toBe(2);
    });

    it("resolves with no target chosen (CR 115.6)", () => {
        const state = armed();
        cast(state, GAIN.id, "p1");
        announce(state, []);
        expect(fired(state)[0].targets).toEqual([]);
        resolveTopOfStack(state);
        expect(wallDamage(state)).toBe(0);
    });

    it("fires on every cast of any type, never on an opponent's", () => {
        const state = armed();
        cast(state, GAIN.id, "p1");
        announce(state, []);
        cast(state, WALL.id, "p1");
        announce(state, []);
        expect(fired(state)).toHaveLength(2);
        cast(state, GAIN.id, "p2");
        expect(fired(state)).toHaveLength(2);
        expect(state.delayedTriggers).toHaveLength(1);
    });

    it("survives this turn's cleanup and the opponent's, and ends at its controller's next (CR 514.2)", () => {
        const state = armed();
        finalizeCleanup(state);
        expect(state.delayedTriggers).toHaveLength(1);
        // The opponent's turn.
        state.turn += 1;
        state.activePlayerId = "p2";
        getPlayer(state, "p2").turnsTaken = 1;
        finalizeCleanup(state);
        expect(state.delayedTriggers).toHaveLength(1);
        // The controller's next turn: live until its cleanup.
        state.turn += 1;
        state.activePlayerId = "p1";
        getPlayer(state, "p1").turnsTaken = 2;
        cast(state, GAIN.id, "p1");
        expect(fired(state)).toHaveLength(1);
        announce(state, []);
        state.stack = [];
        finalizeCleanup(state);
        expect(state.delayedTriggers).toBeUndefined();
    });

    it("created on the opponent's turn, it still covers the controller's next turn", () => {
        const state = armed("p2");
        finalizeCleanup(state);
        expect(state.delayedTriggers).toHaveLength(1);
        state.turn += 1;
        state.activePlayerId = "p1";
        getPlayer(state, "p1").turnsTaken = 2;
        finalizeCleanup(state);
        expect(state.delayedTriggers).toBeUndefined();
    });

    it("the real turn machinery ends it, not only the cleanup helper", () => {
        const state = armed();
        for (const player of state.players)
            player.library = Array.from({ length: 5 }, (_, i) =>
                makeInstance(GAIN.id, {
                    id: `${player.id}-lib-${i}`,
                    controllerId: player.id,
                    ownerId: player.id,
                    zone: "library",
                })
            );
        const seen: boolean[] = [];
        let turn = state.turn;
        for (let i = 0; i < 60 && seen.length < 3; i++) {
            advancePhase(state);
            if (state.turn !== turn) {
                turn = state.turn;
                seen.push(state.delayedTriggers !== undefined);
            }
        }
        // Into the opponent's turn, into the controller's next, past it.
        expect(seen).toEqual([true, true, false]);
    });

    it("keeps its requirement and its end across a save and the wire", () => {
        const state = persisted(armed());
        const wire = projectPublicState(state, 1, "p1").delayedTriggers!;
        expect(wire).toHaveLength(1);
        expect(wire[0]).toMatchObject({
            timing: TIMING,
            targetRequirement: WATCH.targetRequirement,
            expiresAfterOwnTurn: 2,
        });
        cast(state, GAIN.id, "p1");
        const reloaded = persisted(state);
        expect(reloaded.pendingTarget?.kind).toBe("trigger");
        const onWire = projectPublicState(reloaded, 1, "p1").stack.find(
            (s) => s.delayedTriggerId !== undefined
        );
        expect(onWire?.delayedOracleText).toBe(WATCH.oracleText);
    });
});
