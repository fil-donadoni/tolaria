// Issue #12475 — a Bot decision on a board where a token is linked to the
// permanent that created it lowers instead of refusing `state-not-captured`:
//
//  - `createdBy` (CR 111.1) — the token's provenance link to its creator,
//    lowered as `ScenarioCard.zoneChange.createdBy`;
//  - `linkedTokenId` (CR 603.10) — the creator's reverse link to the token,
//    read by its "when the token leaves the battlefield" trigger after the
//    token is gone, lowered as `ScenarioCard.zoneChange.linkedToken`.
//
// Both are zone references (zone, name, seat, `nth`) because the rebuild
// reassigns every instance id. The live position: `me` controls Dance of
// Many, whose enter trigger made a token copy of `me`'s Grizzly Bears through
// the engine's own token-copy path, which stamps both links.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import {
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../state";
import { normalizeScenarioSpec } from "../../../debugScenarioSpec";

const DANCE = "Dance of Many";
const BEARS = "Grizzly Bears";
const SHIVAN = "Shivan Dragon";

/** `me`'s precombat main: Dance of Many's enter trigger has made a token copy
 *  of `me`'s Grizzly Bears, so the token names Dance as its creator and Dance
 *  names the token as its linked token. */
function linkedTokenBoard(): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "token link lowering fixture",
        spec: {
            cards: [
                { name: DANCE, owner: "me" },
                { name: BEARS, owner: "me" },
                { name: "Island", owner: "me" },
                { name: "Opt", owner: "me", zone: "hand" },
                { name: SHIVAN, owner: "opp", faceDown: true },
            ],
            phase: "PRECOMBAT_MAIN",
            activePlayer: "me",
            priority: "me",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    const dance = nontoken(state, DANCE);
    // CR 603.3d / 707.2 — Dance's own enter trigger, its sole legal target
    // (the Bears) locked as it resolves.
    state.stack.push({
        ...dance,
        zone: "stack",
        castById: dance.controllerId,
        triggeredAbilityId: "dance-of-many-etb",
        triggerSourceId: dance.id,
        targets: [{ type: "permanent", id: nontoken(state, BEARS).id }],
        triggerEvent: {
            type: "PERMANENT_ENTERED",
            instanceId: dance.id,
            controllerId: dance.controllerId,
            types: dance.types,
        },
    } as GameState["stack"][number]);
    resolveTopOfStack(state);
    const made = token(state);
    if (made.createdBy !== dance.id || dance.linkedTokenId !== made.id) {
        throw new Error("the token copy was not linked to Dance of Many");
    }
    return { state, botId: state.players[0].id };
}

function nontoken(state: GameState, name: string): CardInstanceState {
    const found = state.players[0].battlefield.find(
        (c) => !c.isToken && cardNameOf(c) === name
    );
    if (!found) throw new Error(`no nontoken ${name} on the battlefield`);
    return found;
}

function token(state: GameState): CardInstanceState {
    const found = state.players[0].battlefield.find((c) => c.isToken);
    if (!found) throw new Error("no token on the battlefield");
    return found;
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

/** `id` leaves the battlefield; every trigger its leaving fires goes on the
 *  stack and resolves. */
function leaveAndResolve(state: GameState, id: string): void {
    removePermanentTo(state, id, "graveyard");
    processPendingActionTriggers(state);
    expect(state.stack).toHaveLength(1);
    resolveTopOfStack(state);
}

describe("a token linked to its creator lowers (issue #12475)", () => {
    it("a token copy linked to Dance of Many lowers instead of refusing, both links naming the rebuilt objects, candidates unchanged (CR 111.1 / 603.10)", () => {
        const { state, botId } = linkedTokenBoard();
        const liveMoves = describedMoves(state, botId);

        const outcome = lowerDecision(
            withoutUncapturedState(structuredClone(state)),
            botId,
            describeMove(candidateMoves(state, botId)[0], state)
        );
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        const spec = outcome.lowered.spec;
        const danceEntry = spec.cards.find((c) => c.name === DANCE);
        const tokenEntry = spec.cards.find((c) => c.copyOf === BEARS);
        expect(danceEntry?.zoneChange).toEqual({
            linkedToken: {
                zone: "battlefield",
                name: BEARS,
                seat: "me",
                nth: 1,
            },
        });
        expect(tokenEntry?.zoneChange).toEqual({
            createdBy: { zone: "battlefield", name: DANCE, seat: "me" },
        });

        const rebuilt = buildVerdictPosition(spec);
        const rebuiltDance = nontoken(rebuilt, DANCE);
        const rebuiltToken = token(rebuilt);
        expect(rebuiltToken.createdBy).toBe(rebuiltDance.id);
        expect(rebuiltDance.linkedTokenId).toBe(rebuiltToken.id);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it("the token leaving sacrifices Dance of Many on the rebuild as on the live board: the creator's link names the rebuilt token (CR 603.10)", () => {
        const { state, botId } = linkedTokenBoard();
        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        const rebuilt = buildStateFromScenario(state, spec);
        for (const board of [state, rebuilt]) {
            leaveAndResolve(board, token(board).id);
            expect(
                board.players[0].battlefield.map((c) => cardNameOf(c))
            ).not.toContain(DANCE);
        }
    });

    it("Dance of Many leaving exiles its token on the rebuild as on the live board: the token's provenance names the rebuilt creator (CR 111.1 / 603.10)", () => {
        const { state, botId } = linkedTokenBoard();
        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        const rebuilt = buildStateFromScenario(state, spec);
        for (const board of [state, rebuilt]) {
            leaveAndResolve(board, nontoken(board, DANCE).id);
            expect(board.players[0].battlefield.some((c) => c.isToken)).toBe(
                false
            );
        }
    });

    it("a link to a token that ceased to exist is reported in dropped, not refused", () => {
        const { state, botId } = linkedTokenBoard();
        nontoken(state, DANCE).linkedTokenId = "a-token-gone-from-every-zone";

        const { spec, dropped, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(notCaptured).toEqual([]);
        expect(
            spec.cards.find((c) => c.name === DANCE)?.zoneChange
        ).toBeUndefined();
        expect(dropped.filter((d) => d.includes("linkedTokenId"))).toEqual([
            `${DANCE} (me): its linkedTokenId names an object in no zone the scenario spec can place (a token that ceased to exist, a library card) — not lowered`,
        ]);
    });

    it("a link to an object still in a zone but one the spec cannot name (a face-down permanent) refuses the position", () => {
        const { state, botId } = linkedTokenBoard();
        const faceDown = state.players[1].battlefield.find((c) => c.faceDown)!;
        token(state).createdBy = faceDown.id;

        const { spec, notCaptured } = specFromState(state, {
            mySeatId: botId,
        });
        expect(
            spec.cards.find((c) => c.copyOf === BEARS)?.zoneChange
        ).toBeUndefined();
        expect(notCaptured.map((n) => n.field)).toEqual(["createdBy"]);
    });

    it("a reference the rebuilt board does not hold throws rather than seeding a link that names nothing", () => {
        const { state, botId } = linkedTokenBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        spec.cards.find((c) => c.name === DANCE)!.zoneChange = {
            linkedToken: { zone: "graveyard", name: BEARS, seat: "me" },
        };
        expect(() => buildStateFromScenario(state, spec)).toThrow(
            /linkedToken names "Grizzly Bears"/
        );
    });

    it("a stored row keeps a well-formed link and drops a malformed one (ADR 0044 tolerant load)", () => {
        const ref = { zone: "battlefield", name: DANCE, seat: "me" };
        const tokenRef = {
            zone: "battlefield",
            name: BEARS,
            seat: "me",
            nth: 1,
        };
        const spec = normalizeScenarioSpec({
            cards: [
                {
                    name: BEARS,
                    owner: "me",
                    zoneChange: {
                        createdBy: ref,
                        linkedToken: { zone: "library", name: BEARS },
                    },
                },
                {
                    name: DANCE,
                    owner: "me",
                    zoneChange: {
                        createdBy: { zone: "stack", index: 0 },
                        linkedToken: tokenRef,
                    },
                },
            ],
        });
        expect(spec.cards[0].zoneChange).toEqual({ createdBy: ref });
        expect(spec.cards[1].zoneChange).toEqual({ linkedToken: tokenRef });
    });
});
