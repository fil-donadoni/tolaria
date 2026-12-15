// CR 508.1 / 509.1 (issue #3458, PRD #3397) — the BEHAVIOURAL half of the
// scenario spec's declared combat: what the rebuilt position actually lets the
// seats DO.
//
// The round-trip assertions live beside the builder's other tests
// (`scenarioBuilder.test.ts`); this file reads the legal-move list through
// `enumerateMoves`, which `bot-suite-boundary.test.ts` classifies as a bot-only
// module — the app suite loses the CPU race on those and times out.
//
// The claim it defends is the one the old `dropped[]` note made impossible: a
// position captured DURING the block window rebuilds as the same question. Not
// "a combat object exists" — that a rebuild which rewound to an undeclared
// attack step would offer the attack the seat had already made, and would owe
// the defender nothing at all.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../ai/blade/runner";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import { buildBladeBaseState } from "../ai/blade/baseState";
import { enumerateMoves } from "../moves";
import { describeMove } from "../describeMove";
import { decidingPlayer } from "../search";
import { lowerDecision } from "../ai/verdicts/lowering";
import type { GameState } from "../state";
import type { ScenarioSpec } from "../../debugScenarioSpec";
import { getDefinition } from "../../cards";
import { stampAttackedPlayers } from "../combat";
import { cardNameOf } from "../replacementOrder";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const shivanDragon = () =>
    getDefinition("fefbf149-f988-4f8b-9f53-56f5878116a6");

/** Two creatures, one per seat, at the attack step — the board the blade
 *  `declare-attackers` step walks forward into an open block window. */
const COMBAT_BOARD: ScenarioSpec = {
    cards: [
        { name: grizzlyBears().name, owner: "me" },
        { name: shivanDragon().name, owner: "opp" },
    ],
    phase: "DECLARE_ATTACKERS",
    turn: 5,
    landCount: 0,
    libraryCount: 20,
};

/** The LIVE position: attackers declared through the engine's own move
 *  application, priority walked to the defender's block declaration. */
function blockWindow(): GameState {
    return buildBladeState({
        label: "scenario combat fixture",
        spec: COMBAT_BOARD,
        setup: [{ kind: "declare-attackers" }],
        bot: "opp",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
}

describe("the attacked-players record through the scenario spec (CR 508.1b)", () => {
    it("a declared attack on a player lowers with no combat loss and rebuilds its record", () => {
        const live = blockWindow();
        expect(live.combat?.attackedPlayerIds).toHaveLength(1);
        const { spec, dropped } = specFromState(live, {
            mySeatId: live.activePlayerId,
        });
        expect(dropped.filter((d) => d.startsWith("combat:"))).toEqual([]);
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);
        expect(rebuilt.combat?.attackedPlayerIds).toEqual(
            rebuilt.players
                .filter((p) => p.id !== rebuilt.activePlayerId)
                .map((p) => p.id)
        );
    });

    it("a record the attackers no longer imply is reported, not rebuilt wrong", () => {
        const live = blockWindow();
        const [attackerId] = live.combat!.attackerIds;
        live.players
            .flatMap((p) => p.battlefield)
            .filter((c) => c.id === attackerId)
            .forEach((c) => (c.isAttacking = false));
        live.combat!.attackerIds = [];
        const { dropped } = specFromState(live, {
            mySeatId: live.activePlayerId,
        });
        expect(dropped.some((d) => d.includes("attacked players"))).toBe(true);
    });
});

function movesFor(state: GameState, playerId: string): string[] {
    return enumerateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

describe("a captured block window rebuilds as the same decision (issue #3458)", () => {
    it("owes the DEFENDER the block, and offers the attacker's controller no second attack", () => {
        const live = blockWindow();
        const defenderId = live.players[1].id;
        expect(live.phase).toBe("DECLARE_BLOCKERS");
        expect(decidingPlayer(live)).toBe(defenderId);

        const { spec } = specFromState(live, { mySeatId: defenderId });
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);

        // The judged seat is `"me"` in the spec's own frame, so the DEFENDER
        // is players[0] on the rebuild and the attacker players[1].
        const rebuiltDefenderId = rebuilt.players[0].id;
        expect(rebuilt.phase).toBe("DECLARE_BLOCKERS");
        expect(decidingPlayer(rebuilt)).toBe(rebuiltDefenderId);

        const rebuiltMoves = enumerateMoves(rebuilt, rebuiltDefenderId);
        // CR 509.1a — the block it owed, which a rebuild rewound to the attack
        // step could not offer at all.
        expect(
            rebuiltMoves.some((move) => move.kind === "declare-blockers")
        ).toBe(true);
        // CR 508.1 — and NOT a fresh declaration: the attack already happened.
        expect(
            rebuiltMoves.some((move) => move.kind === "declare-attackers")
        ).toBe(false);
    });

    it("offers the defender exactly the moves the live position did", () => {
        const live = blockWindow();
        const defenderId = live.players[1].id;

        const { spec } = specFromState(live, { mySeatId: defenderId });
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);

        // Compared through the describer, the only vocabulary the two share —
        // the instance ids underneath are allocated by each build separately.
        // This is the check the verdict quiz makes before it files anything
        // (`lowerDecision`'s `different-decision`), run here on the position
        // class that used to fail it.
        expect(movesFor(rebuilt, rebuilt.players[0].id)).toEqual(
            movesFor(live, defenderId)
        );
    });
});

describe("same-named combatants in different roles lower by position (CR 508.1a)", () => {
    /** Two Grizzly Bears, told apart only by a counter and a tap, and only
     *  the SECOND attacking. A bare name binds the first copy, so the rebuild
     *  would hand the attack — and the counter's maths — to the bench Bears
     *  while `describeMove` renders both as the same sentence. */
    function secondBearsAttacking(): GameState {
        const state = buildStateFromScenario(buildBladeBaseState(), {
            cards: [
                { name: grizzlyBears().name, owner: "me" },
                {
                    name: grizzlyBears().name,
                    owner: "me",
                    counters: { "+1/+1": 1 },
                    tapped: true,
                },
                { name: shivanDragon().name, owner: "opp" },
            ],
            phase: "DECLARE_BLOCKERS",
            turn: 5,
            libraryCount: 20,
        });
        const attacker = state.players[0].battlefield[1];
        attacker.isAttacking = true;
        attacker.hasAttackedThisTurn = true;
        state.creatureAttackedThisTurn = true;
        state.combat = {
            attackerIds: [attacker.id],
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: false,
        };
        return state;
    }

    it("lowers, and the rebuilt combat has the same attacker", () => {
        const live = secondBearsAttacking();
        const defenderId = live.players[1].id;

        const outcome = lowerDecision(live, defenderId, "no blocks");

        expect(outcome.ok ? "lowered" : outcome.kind).toBe("lowered");
        if (!outcome.ok) return;
        const rebuilt = buildStateFromScenario(
            buildBladeBaseState(),
            outcome.lowered.spec
        );
        // The defender is `"me"` in the spec's frame: the attacker is
        // players[1] on the rebuild.
        const attackers = rebuilt.players[1].battlefield.filter(
            (card) => card.isAttacking
        );
        expect(attackers.map((card) => card.id)).toEqual(
            rebuilt.combat?.attackerIds
        );
        expect(attackers).toHaveLength(1);
        expect(attackers[0].counters?.["+1/+1"]).toBe(1);
        expect(attackers[0].isTapped).toBe(true);
        // The per-turn attacked record stays on the same copy.
        expect(
            rebuilt.players[1].battlefield
                .filter((card) => card.hasAttackedThisTurn)
                .map((card) => card.id)
        ).toEqual(attackers.map((card) => card.id));
        // `ok` already means the rebuilt candidate list matched the live one
        // move for move (`lowerDecision`'s `different-decision` check); the
        // count is the part a renamed seat cannot blur.
        expect(outcome.lowered.candidates).toHaveLength(
            movesFor(live, defenderId).length
        );
    });
});

/** `me`'s Grizzly Bears attacking (blocks confirmed, none declared) into an
 *  opponent with a planeswalker and a Hill Giant; `me` holds priority with a
 *  Bolt and a Terror so the decision has more than one candidate. */
function attackingBoard(phase: ScenarioSpec["phase"]): GameState {
    return buildBladeState({
        label: "combat live-state lowering fixture",
        spec: {
            cards: [
                { name: "Mountain", owner: "me" },
                { name: "Swamp", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Terror", owner: "me", zone: "hand" },
                { name: grizzlyBears().name, owner: "me" },
                { name: PLANESWALKER, owner: "opp" },
                { name: "Hill Giant", owner: "opp" },
            ],
            phase,
            activePlayer: "me",
            priority: "me",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            combat: {
                attackers: [grizzlyBears().name],
                confirmed: true,
                blockersConfirmed: true,
            },
        },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
}

const PLANESWALKER = "Wrenn and Six";

/** The lowering the verdict pipeline runs, refusing loudly. */
function loweredSpec(live: GameState): {
    spec: ScenarioSpec;
    candidates: number;
} {
    const botId = live.players[0].id;
    const outcome = lowerDecision(
        structuredClone(live),
        botId,
        describeMove(enumerateMoves(live, botId)[0], live)
    );
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    return {
        spec: outcome.lowered.spec,
        candidates: outcome.lowered.candidates.length,
    };
}

describe("live combat state the spec carries (CR 508.1b / 510.2)", () => {
    it("lowers an attack on a planeswalker and rebuilds it against the same permanent (CR 508.1b)", () => {
        const live = attackingBoard("DECLARE_BLOCKERS");
        const bears = live.players[0].battlefield.find(
            (c) => cardNameOf(c) === grizzlyBears().name
        )!;
        const walker = live.players[1].battlefield.find(
            (c) => cardNameOf(c) === PLANESWALKER
        )!;
        live.combat!.attackTargets = { [bears.id]: walker.id };
        stampAttackedPlayers(live);

        const { spec, candidates } = loweredSpec(live);
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);

        const rebuiltBears = rebuilt.players[0].battlefield.find(
            (c) => cardNameOf(c) === grizzlyBears().name
        )!;
        const rebuiltWalker = rebuilt.players[1].battlefield.find(
            (c) => cardNameOf(c) === PLANESWALKER
        )!;
        expect(rebuilt.combat?.attackTargets).toEqual({
            [rebuiltBears.id]: rebuiltWalker.id,
        });
        // CR 508.1b — the attack is on the planeswalker, so no player was
        // attacked: the record follows the target, not the default.
        expect(rebuilt.combat?.attackedPlayerIds).toEqual(
            live.combat?.attackedPlayerIds
        );
        expect(candidates).toBe(movesFor(live, live.players[0].id).length);
    });

    it("lowers a damage step whose damage is dealt, with the same candidate list (CR 510.2)", () => {
        const live = attackingBoard("COMBAT_DAMAGE");
        const bears = live.players[0].battlefield.find(
            (c) => cardNameOf(c) === grizzlyBears().name
        )!;
        // What a confirmed manual assignment leaves on the combat: the split
        // it dealt and the confirmation, nothing any later window reads.
        live.combat!.damageAssignments = {
            [bears.id]: { [live.players[1].id]: 2 },
        };
        live.combat!.damageConfirmed = true;

        const { spec, candidates } = loweredSpec(live);
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);

        expect(rebuilt.phase).toBe("COMBAT_DAMAGE");
        expect(candidates).toBe(movesFor(live, live.players[0].id).length);
        expect(movesFor(rebuilt, rebuilt.players[0].id)).toHaveLength(
            candidates
        );
    });

    it("lowers an OPEN damage assignment: the assigner owes the same decision (CR 510.1)", () => {
        const live = attackingBoard("COMBAT_DAMAGE");
        const botId = live.players[0].id;
        const bears = live.players[0].battlefield.find(
            (c) => cardNameOf(c) === grizzlyBears().name
        )!;
        live.combat!.damageAssignments = {
            [bears.id]: { [live.players[1].id]: 2 },
        };
        live.combat!.damageConfirmed = false;
        live.combat!.damageAssignerIds = { [bears.id]: botId };
        live.combat!.damageAssignmentConfirmedBy = [];

        const { spec } = loweredSpec(live);
        const rebuilt = buildStateFromScenario(buildBladeBaseState(), spec);
        const rebuiltBears = rebuilt.players[0].battlefield.find(
            (c) => cardNameOf(c) === grizzlyBears().name
        )!;

        expect(rebuilt.combat?.damageConfirmed).toBe(false);
        expect(rebuilt.combat?.damageAssignments).toEqual({
            [rebuiltBears.id]: { [rebuilt.players[1].id]: 2 },
        });
        expect(rebuilt.combat?.damageAssignerIds).toEqual({
            [rebuiltBears.id]: rebuilt.players[0].id,
        });
        expect(movesFor(rebuilt, rebuilt.players[0].id)).toEqual(
            movesFor(live, botId)
        );
    });
});
