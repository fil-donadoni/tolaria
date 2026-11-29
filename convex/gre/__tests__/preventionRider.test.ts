// CR 615.5 — a prevention effect's additional effect: `preventDamage`
// `"next-from-source"`'s `then: { dealPreventedAmountTo: "source-controller" }`.
// "The prevention takes place at the time the original event would have
// happened; the rest of the effect takes place immediately afterward." The
// rider is not a triggered ability: no stack object, no response window. Its
// damage is dealt by the spell that created the shield — gone from the stack
// by then, so by its last known information (CR 608.2h).
import { describe, expect, it } from "vitest";
import { resolveTopOfStack } from "../state";
import type { GameState } from "../state";
import { applyAllCombatDamage } from "../phases";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { validateEffectScript } from "../effects/validate";
import { compactState, expandState } from "../serialize";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getDefinition, withTemporaryDefinition } from "../../cards";
import type { CardDefinition, EffectOp } from "../../cards/types";

const lightningBolt = getDefinition("d573ef03-4730-45aa-93dd-e45ac1dbaf4a");
const grayOgre = getDefinition("73ae5276-b607-4f23-a9d2-e8cc7b8e3693");
const justice = getDefinition("9a6e0c8d-0fc1-4f52-8357-e550b0ac579a");

const RIDER_ORACLE =
    "The next time a source of your choice would deal damage to you this turn, prevent that damage. If damage is prevented this way, this spell deals that much damage to that source's controller.";

function riderScript(): EffectOp[] {
    return [
        {
            op: "choice",
            kind: "pick-source",
            player: "controller",
            zone: "battlefield-or-stack",
            count: 1,
            prompt: "Choose the source whose next damage to you this turn is prevented.",
            bind: "$chosen",
        },
        {
            op: "preventDamage",
            mode: "next-from-source",
            source: { ref: "$chosen" },
            to: { player: "controller" },
            duration: { phase: "end-of-turn" },
            then: { dealPreventedAmountTo: "source-controller" },
        },
    ];
}

/** A red-white instant carrying the rider — the shape Deflecting Palm
 *  prints, under a test-only id. */
const PROBE: CardDefinition = {
    id: "test-prevention-rider-probe",
    name: "Prevention Rider Probe",
    rarity: "common",
    oracleText: RIDER_ORACLE,
    manaCost: { R: 1, W: 1 },
    types: ["Instant"],
    effects: riderScript(),
};

function twoPlayers(p2Battlefield: ReturnType<typeof makeInstance>[] = []) {
    return makeState({
        players: [
            makePlayer("p1"),
            makePlayer("p2", { battlefield: p2Battlefield }),
        ],
    });
}

/** Resolves the probe on top of the stack (cast by `caster`) and answers its
 *  source choice with `sourceId`. */
function castProbe(state: GameState, caster: string, sourceId: string) {
    const probe = pushSpell(state, PROBE.id, caster);
    resolveTopOfStack(state);
    const head = state.pendingChoices![0]!;
    expect(head.kind).toBe("pick-source");
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: [sourceId],
    });
    return probe;
}

function lifeOf(state: GameState, id: string): number {
    return state.players.find((p) => p.id === id)!.life;
}

describe("preventDamage next-from-source rider (CR 615.5)", () => {
    it("prevented N → the spell immediately deals N to the source's controller, no stack item", () => {
        withTemporaryDefinition(PROBE, () => {
            const state = twoPlayers();
            const bolt = pushSpell(state, lightningBolt.id, "p2", [
                { type: "player", id: "p1" },
            ]);
            const probe = castProbe(state, "p1", bolt.id);
            expect(state.preventionEffects).toHaveLength(1);
            expect(state.preventionEffects![0]!.then).toEqual({
                dealPreventedAmountTo: "source-controller",
                dealer: expect.objectContaining({
                    instanceId: probe.id,
                    controllerId: "p1",
                    cardId: PROBE.id,
                }),
            });
            resolveTopOfStack(state); // the Bolt
            expect(lifeOf(state, "p1")).toBe(20);
            expect(lifeOf(state, "p2")).toBe(17);
            // Not a trigger: nothing waits on the stack, the shield is spent.
            expect(state.stack).toEqual([]);
            expect(state.preventionEffects).toBeUndefined();
            expect(state.damageSourceLki).toBeUndefined();
        });
    });

    it("the rider's damage is the spell's, by its last known information — a red instant (CR 608.2h)", () => {
        withTemporaryDefinition(PROBE, () => {
            // Justice: "Whenever a red creature or spell deals damage, this
            // enchantment deals that much damage to that creature's or
            // spell's controller." It reads the damage event's source colours,
            // types and controller — the probe's, though it has left the stack.
            const state = twoPlayers([
                makeInstance(justice.id, {
                    id: "justice",
                    controllerId: "p2",
                    ownerId: "p2",
                }),
            ]);
            const bolt = pushSpell(state, lightningBolt.id, "p2", [
                { type: "player", id: "p1" },
            ]);
            castProbe(state, "p1", bolt.id);
            resolveTopOfStack(state); // the Bolt, prevented; the rider hits p2
            expect(lifeOf(state, "p2")).toBe(17);
            expect(state.stack.map((s) => s.triggerSourceId)).toEqual([
                "justice",
            ]);
            resolveTopOfStack(state); // Justice's trigger, at the probe's controller
            expect(lifeOf(state, "p1")).toBe(17);
        });
    });

    it("unpreventable damage is not prevented, so nothing follows and the shield stays (CR 615.12)", () => {
        withTemporaryDefinition(PROBE, () => {
            const state = twoPlayers();
            const bolt = pushSpell(state, lightningBolt.id, "p2", [
                { type: "player", id: "p1" },
            ]);
            castProbe(state, "p1", bolt.id);
            state.damageUnpreventableThisTurn = true;
            resolveTopOfStack(state);
            expect(lifeOf(state, "p1")).toBe(17);
            expect(lifeOf(state, "p2")).toBe(20);
            expect(state.preventionEffects).toHaveLength(1);
        });
    });

    it("a source the caster controls → the caster takes the rider's damage", () => {
        withTemporaryDefinition(PROBE, () => {
            const state = twoPlayers();
            const bolt = pushSpell(state, lightningBolt.id, "p1", [
                { type: "player", id: "p1" },
            ]);
            castProbe(state, "p1", bolt.id);
            resolveTopOfStack(state);
            expect(lifeOf(state, "p1")).toBe(17);
            expect(lifeOf(state, "p2")).toBe(20);
        });
    });

    it("combat damage: the rider follows the whole combat damage event (CR 510.2)", () => {
        withTemporaryDefinition(PROBE, () => {
            const state = twoPlayers([
                makeInstance(grayOgre.id, {
                    id: "ogre",
                    controllerId: "p2",
                    ownerId: "p2",
                }),
            ]);
            castProbe(state, "p1", "ogre");
            const ogre = state.players[1].battlefield[0]!;
            ogre.isAttacking = true;
            ogre.isSummoningSick = false;
            state.activePlayerId = "p2";
            state.phase = "COMBAT_DAMAGE";
            state.combat = {
                attackerIds: ["ogre"],
                confirmed: true,
                blockerAssignments: {},
                blockersConfirmed: true,
            };
            applyAllCombatDamage(state, {});
            expect(lifeOf(state, "p1")).toBe(20);
            expect(lifeOf(state, "p2")).toBe(18);
            expect(state.preventionEffects).toBeUndefined();
        });
    });

    it("the rider's damage is real damage: a shield on the spell prevents it (CR 615)", () => {
        withTemporaryDefinition(PROBE, () => {
            const state = twoPlayers();
            const bolt = pushSpell(state, lightningBolt.id, "p2", [
                { type: "player", id: "p1" },
            ]);
            const probe = castProbe(state, "p1", bolt.id);
            // p2 chose the probe as a source while it was on the stack
            // (CR 609.7a): its next damage to p2 is prevented.
            state.preventionEffects = state.preventionEffects!.concat([
                {
                    sourceInstanceId: probe.id,
                    playerId: "p2",
                    duration: { phase: "end-of-turn" },
                },
            ]);
            resolveTopOfStack(state);
            expect(lifeOf(state, "p1")).toBe(20);
            expect(lifeOf(state, "p2")).toBe(20);
            expect(state.preventionEffects).toBeUndefined();
        });
    });

    it("the rider survives the save between the shield and its use", () => {
        withTemporaryDefinition(PROBE, () => {
            const state = twoPlayers();
            const bolt = pushSpell(state, lightningBolt.id, "p2", [
                { type: "player", id: "p1" },
            ]);
            castProbe(state, "p1", bolt.id);
            const reread = expandState(
                JSON.parse(JSON.stringify(compactState(state)))
            );
            expect(reread.preventionEffects).toEqual(state.preventionEffects);
            resolveTopOfStack(reread);
            expect(lifeOf(reread, "p2")).toBe(17);
        });
    });
});

describe("validateEffectScript — the rider shape (CR 615.5)", () => {
    const errorsOf = (effects: EffectOp[]) =>
        validateEffectScript({ id: "probe", name: "Probe", effects });
    const shield = riderScript()[1] as Record<string, unknown>;

    it("accepts the rider on next-from-source", () => {
        expect(errorsOf(riderScript())).toEqual([]);
    });

    it("rejects an unknown rider shape", () => {
        const bad = {
            ...shield,
            then: { dealPreventedAmountTo: "source-owner" },
        } as unknown as EffectOp;
        expect(errorsOf([riderScript()[0]!, bad])).not.toEqual([]);
    });

    it("rejects the rider on another mode", () => {
        const wrongMode = {
            op: "preventDamage",
            mode: "all-from-chosen-source",
            source: { ref: "$chosen" },
            then: { dealPreventedAmountTo: "source-controller" },
        } as unknown as EffectOp;
        expect(errorsOf([riderScript()[0]!, wrongMode])).toEqual(
            expect.arrayContaining([
                expect.stringContaining(
                    'field "then" is not valid with mode "all-from-chosen-source"'
                ),
            ])
        );
    });
});
