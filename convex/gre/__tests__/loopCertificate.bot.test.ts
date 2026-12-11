// Loop recognition on a real engine iteration (CR 732.1b). The sequence is
// driven through the search's own move path (`enumerateMoves` /
// `applyMoveInSearch`), the way the Bot's consumer will observe it: activate
// the granted Splinter Twin ability on Deceiver Exarch, the opponent passes,
// the copy's ETB trigger untaps the original, both pass to resolve. The
// certificate must come out of that real state, not a hand-built one.
import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { buildPositionFromSpec } from "../ai/blade/build";
import { cloneGameState } from "../clone";
import {
    detectLoop,
    DEFAULT_LOOP_REPEAT_CAP,
    newLoopProbeMeter,
    type LoopStep,
} from "../loopCertificate";
import { enumerateMoves, type Move } from "../moves";
import { applyMoveInSearch } from "../search";
import type { GameState } from "../state";
import type { ScenarioSpec } from "../../debugScenarioSpec";

const TWIN_ABILITY = "splinter-twin-copy";

function twinSpec(host: string): ScenarioSpec {
    return {
        cards: [
            {
                name: host,
                owner: "me",
                zone: "battlefield",
                summoningSick: false,
            },
            {
                name: "Splinter Twin",
                owner: "me",
                zone: "battlefield",
                attachedTo: host,
            },
            {
                name: "Grizzly Bears",
                owner: "opp",
                zone: "battlefield",
                summoningSick: false,
            },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 4,
        libraryCount: 20,
        landCount: 4,
    } as ScenarioSpec;
}

function stepKind(move: Move): LoopStep<Move>["kind"] {
    if (move.kind === "pass") return "pass";
    if (move.kind === "activate-ability") return "activate";
    if (move.kind === "cast-spell") return "cast";
    return "choice";
}

/** Activate the Twin ability, then answer every prompt with its first
 *  candidate and pass until the stack is empty and priority is back. */
function runOneIteration(state: GameState): LoopStep<Move>[] {
    const me = state.players[0].id;
    const sequence: LoopStep<Move>[] = [];
    const twin = enumerateMoves(state, me).find(
        (m) => m.kind === "activate-ability" && m.abilityId === TWIN_ABILITY
    );
    if (!twin) throw new Error("the Twin activation is not enumerated");
    applyMoveInSearch(state, me, twin);
    sequence.push({ actorId: me, kind: "activate", move: twin });
    for (let guard = 0; guard < 20; guard++) {
        if (state.stack.length === 0 && !state.pendingChoices?.length) break;
        const actor =
            state.pendingChoices?.[0]?.playerId ?? state.priorityPlayerId!;
        const moves = enumerateMoves(state, actor);
        const move =
            moves.find((m) => m.kind !== "pass") ??
            moves.find((m) => m.kind === "pass")!;
        applyMoveInSearch(state, actor, move);
        sequence.push({ actorId: actor, kind: stepKind(move), move });
    }
    return sequence;
}

function sameActivationLegal(state: GameState, step: LoopStep<Move>): boolean {
    const want = step.move;
    if (want.kind !== "activate-ability") return false;
    return enumerateMoves(state, step.actorId).some(
        (m) =>
            m.kind === "activate-ability" &&
            m.cardInstanceId === want.cardInstanceId &&
            m.abilityId === want.abilityId
    );
}

describe("loop certificate on a real Twin iteration (CR 732.1b / 732.2a)", () => {
    it("Splinter Twin + Deceiver Exarch certifies an advantage loop: one new token per iteration, N = the declared cap", () => {
        const state = buildPositionFromSpec(twinSpec("Deceiver Exarch"));
        const me = state.players[0].id;
        const anchor = cloneGameState(state);
        const sequence = runOneIteration(state);
        expect(state.stack).toHaveLength(0);
        expect(state.priorityPlayerId).toBe(me);

        const meter = newLoopProbeMeter();
        const cert = detectLoop(
            {
                proposerId: me,
                anchor,
                current: state,
                sequence,
                isLegalAgain: sameActivationLegal,
            },
            meter
        );

        expect(cert).not.toBeNull();
        expect(cert!.kind).toBe("advantage");
        expect(cert!.delta.tokens).toBe(1);
        expect(cert!.repetitions).toBe(DEFAULT_LOOP_REPEAT_CAP);
        expect(cert!.sequence[0].move).toMatchObject({
            kind: "activate-ability",
            abilityId: TWIN_ABILITY,
        });
        expect(meter.fingerprintComparisons).toBe(1);
    });

    it("the same activation on a host with no untap is not a loop — the gate stops before any fingerprint comparison", () => {
        const state = buildPositionFromSpec(twinSpec("Grizzly Bears"));
        const me = state.players[0].id;
        const anchor = cloneGameState(state);
        const sequence = runOneIteration(state);

        const meter = newLoopProbeMeter();
        const cert = detectLoop(
            {
                proposerId: me,
                anchor,
                current: state,
                sequence,
                isLegalAgain: sameActivationLegal,
            },
            meter
        );

        expect(cert).toBeNull();
        expect(meter.legalityProbes).toBe(1);
        expect(meter.fingerprintComparisons).toBe(0);
    });

    it("CR 602.5b — a per-turn activation cap keeps the tally in the shape: the loop is missed, never certified", () => {
        const twinDef = getDefinition(getCardByName("Splinter Twin").id);
        const capped: CardDefinition = {
            ...twinDef,
            grantTemplates: (twinDef.grantTemplates ?? []).map((t) =>
                t.id === TWIN_ABILITY ? { ...t, maxActivationsPerTurn: 5 } : t
            ),
        };
        withTemporaryDefinition(capped, () => {
            const state = buildPositionFromSpec(twinSpec("Deceiver Exarch"));
            const me = state.players[0].id;
            const anchor = cloneGameState(state);
            const sequence = runOneIteration(state);

            const meter = newLoopProbeMeter();
            const cert = detectLoop(
                {
                    proposerId: me,
                    anchor,
                    current: state,
                    sequence,
                    isLegalAgain: sameActivationLegal,
                },
                meter
            );

            // Legal again (1 of 5 used), so the comparison runs — and the
            // advanced tally makes the shapes differ.
            expect(meter.fingerprintComparisons).toBe(1);
            expect(cert).toBeNull();
        });
    });
});
