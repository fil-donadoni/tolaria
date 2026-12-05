// CR 616.1 (ADR 0190) — the affected player chooses which replacement or
// prevention effect applies first to a damage event, when the order can change
// the outcome (CR 616.1e). The choice is raised before ANY of the unit of work
// runs — a resolution, or a whole combat damage step (CR 510.2) — and the
// answer resumes it from the ledger, never re-prompting.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { buildAutoDamageAssignments, dealCombatDamageStep } from "../phases";
import { applyReplacementOrderSubmit } from "../pendingChoiceSubmit";
import { probeReplacementOrderChoices } from "../replacementOrder";
import {
    resolveTopOfStack,
    runDamageReplacement,
    type GameState,
} from "../state";

/** Lightning Bolt — 3 damage to any target. */
const BOLT = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a";
/** Grizzly Bears — a 2/2 attacker. */
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";

const SHIELD_FIRST = "source-prevention|0";
const REVERSE_FIRST = "damageRedirections|0";

const log: string[] = [];
const recorderId = (name: string) => `test-616-recorder-${name}`;

/** A CR 614 damage replacement that applies to every event and records its
 *  name — an effect whose order no data proves neutral. */
function recorderDef(name: string): CardDefinition {
    return {
        id: recorderId(name),
        name: `Recorder ${name}`,
        rarity: "common",
        types: ["Enchantment"],
        replacementEffects: [
            {
                id: `recorder-${name}`,
                oracleText: `Recorder ${name}.`,
                eventKind: "damage",
                damageEffectKind: "other",
                appliesTo: () => true,
                replace: (event) => {
                    log.push(name);
                    return { kind: "modified", event };
                },
            },
        ],
    };
}

beforeAll(() => {
    for (const name of ["A", "B", "C"])
        registerTokenDefinition(recorderDef(name));
});

beforeEach(() => {
    log.length = 0;
});

function recorder(name: string, controller: string) {
    return makeInstance(recorderId(name), {
        id: `rec-${name}`,
        controllerId: controller,
        ownerId: controller,
    });
}

/** p2 (active) casts Lightning Bolt at p1, who holds a source-scoped shield
 *  on the Bolt (CR 615) and a Reverse Damage shield on it (CR 614). */
function divergingStackBoard(): { state: GameState; boltId: string } {
    const state = makeState({
        players: [makePlayer("p1"), makePlayer("p2")],
        activePlayerId: "p2",
        priorityPlayerId: "p2",
    });
    const bolt = pushSpell(state, BOLT, "p2", [{ type: "player", id: "p1" }]);
    state.sourcePreventionShields = [{ sourceIds: [bolt.id] }];
    state.damageRedirections = [
        {
            kind: "prevent-from-source-gain-life",
            sourceInstanceId: bolt.id,
            playerId: "p1",
            duration: { phase: "end-of-turn" },
            origin: "Reverse Damage",
        },
    ];
    return { state, boltId: bolt.id };
}

function answer(state: GameState, optionId: string) {
    applyReplacementOrderSubmit(state, {
        playerId: state.pendingChoices![0].playerId,
        optionId,
    });
}

describe("CR 616.1e — the diverging pair on a resolving spell", () => {
    it("asks the affected player before anything resolves, naming each effect and the event", () => {
        const { state, boltId } = divergingStackBoard();
        resolveTopOfStack(state);
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("replacement-order");
        expect(head?.playerId).toBe("p1");
        expect(head?.options?.map((o) => o.id)).toEqual([
            SHIELD_FIRST,
            REVERSE_FIRST,
        ]);
        expect(head?.options?.[1].label).toBe(
            "Reverse Damage: prevent this damage and gain 3 life"
        );
        expect(head?.prompt).toBe(
            "Lightning Bolt would deal 3 damage to you. Choose which effect applies first."
        );
        // Suspended before the resolution ran: the Bolt is still on the stack.
        expect(state.stack.map((s) => s.id)).toEqual([boltId]);
        expect(state.priorityPlayerId).toBe("p1");
    });

    it("Reverse Damage first: the damage is prevented AND the life gained", () => {
        const { state } = divergingStackBoard();
        resolveTopOfStack(state);
        answer(state, REVERSE_FIRST);
        expect(state.players[0].life).toBe(23);
        expect(state.damageRedirections).toBeUndefined();
        expect(state.stack).toEqual([]);
        // A resumed pass re-derives the same candidates and never re-prompts.
        expect(state.pendingChoices).toBeUndefined();
        expect(state.replacementOrderDecisions).toBeUndefined();
    });

    it("the shield first: today's outcome — no life, the Reverse Damage shield unspent", () => {
        const { state } = divergingStackBoard();
        resolveTopOfStack(state);
        answer(state, SHIELD_FIRST);
        expect(state.players[0].life).toBe(20);
        expect(state.damageRedirections).toHaveLength(1);
        expect(state.stack).toEqual([]);
        expect(state.pendingChoices).toBeUndefined();
    });

    it("rejects an option the choice did not offer", () => {
        const { state } = divergingStackBoard();
        resolveTopOfStack(state);
        expect(() => answer(state, "rec-A|recorder-A")).toThrow(
            /not one of the offered/
        );
    });
});

describe("CR 616.1f / 614.5 — the question repeats, an applied effect is never offered again", () => {
    it("asks again after each pick, without the effect already applied", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        recorder("A", "p1"),
                        recorder("B", "p1"),
                        recorder("C", "p1"),
                    ],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p2",
            priorityPlayerId: "p2",
        });
        pushSpell(state, BOLT, "p2", [{ type: "player", id: "p1" }]);
        resolveTopOfStack(state);
        expect(state.pendingChoices![0].options!.map((o) => o.id)).toEqual([
            "rec-A|recorder-A",
            "rec-B|recorder-B",
            "rec-C|recorder-C",
        ]);
        answer(state, "rec-B|recorder-B");
        // CR 616.1f — a second choice is open; CR 614.5 — B is not in it.
        expect(state.pendingChoices![0].replacementOrder?.round).toBe(1);
        expect(state.pendingChoices![0].options!.map((o) => o.id)).toEqual([
            "rec-A|recorder-A",
            "rec-C|recorder-C",
        ]);
        expect(state.players[0].life).toBe(20);
        log.length = 0;
        answer(state, "rec-C|recorder-C");
        // One effect left: nothing to choose, it applies. The probe walks the
        // unit on a clone first, then the live run repeats it: both in the
        // chosen order.
        expect(state.pendingChoices).toBeUndefined();
        expect(log).toEqual(["B", "C", "A", "B", "C", "A"]);
        expect(state.players[0].life).toBe(17);
    });
});

describe("CR 616.1 / 101.4 — two players choosing at once are asked in APNAP order", () => {
    it("enqueues the active player's choice first, whatever the event order", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [recorder("A", "p1"), recorder("B", "p1")],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p2",
            priorityPlayerId: "p2",
        });
        const requests = probeReplacementOrderChoices(state, (probe) => {
            runDamageReplacement(
                probe,
                "src",
                "p2",
                { type: "player", id: "p1" },
                2,
                false
            );
            runDamageReplacement(
                probe,
                "src",
                "p1",
                { type: "player", id: "p2" },
                2,
                false
            );
        });
        expect(requests.map((r) => r.chooserId)).toEqual(["p2", "p1"]);
        // The probe ran on a clone: nothing happened on the real state.
        expect(log.length).toBeGreaterThan(0);
        expect(state.players.map((p) => p.life)).toEqual([20, 20]);
    });

    it("only the head of the queue awaits an answer", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [recorder("A", "p1"), recorder("B", "p1")],
                }),
                makePlayer("p2"),
            ],
            activePlayerId: "p2",
            priorityPlayerId: "p2",
        });
        // A spell dealing damage to each player through one resolution would
        // queue both; a hand-placed pair stands in for it.
        pushSpell(state, BOLT, "p2", [{ type: "player", id: "p1" }]);
        resolveTopOfStack(state);
        expect(state.pendingChoices).toHaveLength(1);
        expect(() =>
            applyReplacementOrderSubmit(state, {
                playerId: "p2",
                optionId: "rec-A|recorder-A",
            })
        ).toThrow(/Not your pending choice/);
    });
});

/** p2's two Grizzly Bears attack p1 unblocked in the combat damage step; p1
 *  holds a combat source shield and a Reverse Damage shield on the first. */
function divergingCombatBoard(): GameState {
    const attacker = (id: string) =>
        makeInstance(BEARS, {
            id,
            controllerId: "p2",
            ownerId: "p2",
            isAttacking: true,
        });
    const state = makeState({
        players: [
            makePlayer("p1"),
            makePlayer("p2", {
                battlefield: [attacker("bears-1"), attacker("bears-2")],
            }),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p2",
        phase: "COMBAT_DAMAGE",
        combat: {
            attackerIds: ["bears-1", "bears-2"],
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: true,
        },
    });
    state.sourcePreventionShields = [
        { sourceIds: ["bears-1"], combatOnly: true },
    ];
    state.damageRedirections = [
        {
            kind: "prevent-from-source-gain-life",
            sourceInstanceId: "bears-1",
            playerId: "p1",
            duration: { phase: "end-of-turn" },
            origin: "Reverse Damage",
        },
    ];
    return state;
}

describe("CR 510.2 / 616.1 — the combat damage step suspends before any damage lands", () => {
    it("the suspended state has no damage applied; the resume deals all of it", () => {
        const state = divergingCombatBoard();
        const dealt = dealCombatDamageStep(
            state,
            buildAutoDamageAssignments(state, "regular"),
            "regular"
        );
        expect(dealt).toBe(false);
        expect(state.pendingChoices?.[0].kind).toBe("replacement-order");
        expect(state.pendingChoices?.[0].replacementOrder?.resume).toBe(
            "combat-damage"
        );
        // Not even the unshielded attacker's 2 damage has been dealt.
        expect(state.players[0].life).toBe(20);
        expect(state.combat?.damageConfirmed).toBe(false);

        answer(state, REVERSE_FIRST);
        // bears-2 deals its 2; bears-1's 2 is prevented and gained.
        expect(state.players[0].life).toBe(20);
        expect(state.lifeGainedThisTurn?.p1).toBe(2);
        expect(state.damageRedirections).toBeUndefined();
        expect(state.combat?.damageConfirmed).toBe(true);
        expect(state.pendingChoices).toBeUndefined();
    });

    it("the shield first: only the unshielded attacker's damage lands", () => {
        const state = divergingCombatBoard();
        dealCombatDamageStep(
            state,
            buildAutoDamageAssignments(state, "regular"),
            "regular"
        );
        answer(state, SHIELD_FIRST);
        expect(state.players[0].life).toBe(18);
        expect(state.damageRedirections).toHaveLength(1);
        expect(state.combat?.damageConfirmed).toBe(true);
    });

    it("control: with one effect up nobody is asked and the step deals at once", () => {
        const state = divergingCombatBoard();
        state.damageRedirections = undefined;
        const dealt = dealCombatDamageStep(
            state,
            buildAutoDamageAssignments(state, "regular"),
            "regular"
        );
        expect(dealt).toBe(true);
        expect(state.pendingChoices).toBeUndefined();
        expect(state.players[0].life).toBe(18);
    });
});
