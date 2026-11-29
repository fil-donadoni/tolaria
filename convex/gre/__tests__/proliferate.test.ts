// Proliferate (CR 701.34, issue #10532) — the whole mechanic in one file:
//   - GRE unit: the `proliferate` Op (CR 701.34a) — the candidate set over
//     every battlefield and every player with a counter, one more counter of
//     each kind on each chosen one, the "any number" decline, the no-candidate
//     no-op, and the submit validator over the widened `choose-permanents`
//     pick (`candidatePlayerIds`).
//   - Legal actions: the enumerator offers the players beside the permanents.
//   - Integration: `submitResolutionChoice`'s exact sequence on a state that
//     crossed the persistence boundary between the raise and the answer.
//   - Wire format: the projected pick carries its player allow-list, and the
//     added counters ride the projected permanents.
// CR 701.34b (Two-Headed Giant shared poison) has no shipped team variant.
// The Bot seam is `proliferate.bot.test.ts`.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "../../cards";
import type { EffectOp } from "../../cards/types";
import { resolveTopOfStack } from "../state";
import type { CardInstanceState, GameState } from "../state";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { legalActions } from "../legalActions";
import { assertExpectedInput, refreshExpectedInput } from "../expectedInput";
import { compactState, expandState } from "../serialize";
import { sweepUnlessResolutionSuspended } from "../pendingChoiceResume";
import { projectPublicState } from "../../gameProjections";
import { validateEffectScript } from "../effects/validate";

const BEARS = getCardByName("Grizzly Bears").id; // {1}{G} 2/2

/** A DSL-only sorcery whose whole script is `proliferate` for its caster. */
const PROLIFERATE_SPELL = "test-proliferate-spell";
const SCRIPT: EffectOp[] = [{ op: "proliferate", player: "controller" }];
registerTokenDefinition({
    id: PROLIFERATE_SPELL,
    name: PROLIFERATE_SPELL,
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    effects: SCRIPT,
});

function permanent(
    id: string,
    owner: string,
    counters?: Record<string, number>
): CardInstanceState {
    return makeInstance(BEARS, {
        id,
        controllerId: owner,
        ownerId: owner,
        zone: "battlefield",
        ...(counters ? { counters } : {}),
    });
}

/** p1: a Bears with two +1/+1 and one charge counter, a bare Bears, two
 *  energy. p2: a Bears with a -1/-1 counter, three poison counters. */
function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    permanent("mine", "p1", { "+1/+1": 2, charge: 1 }),
                    permanent("bare", "p1"),
                ],
                energyCounters: 2,
            }),
            makePlayer("p2", {
                battlefield: [permanent("theirs", "p2", { "-1/-1": 1 })],
                poisonCounters: 3,
            }),
        ],
    });
}

function counters(state: GameState, id: string): Record<string, number> {
    const card = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === id)!;
    return card.counters ?? {};
}

function submit(state: GameState, ids: string[]): void {
    const head = state.pendingChoices![0];
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: ids,
    });
}

function castProliferate(state: GameState): void {
    pushSpell(state, PROLIFERATE_SPELL, "p1");
    expect(resolveTopOfStack(state)).toBeNull(); // suspended on the pick
}

describe("proliferate Op (CR 701.34a)", () => {
    it("validates as an Effect Script", () => {
        expect(
            validateEffectScript({
                id: "probe",
                name: "Probe",
                effects: SCRIPT,
            })
        ).toEqual([]);
    });

    it("offers every permanent and player that has a counter, any number of them", () => {
        const state = board();
        castProliferate(state);
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("choose-permanents");
        expect(head.playerId).toBe("p1");
        expect(head.allControllers).toBe(true);
        // CR 701.34a — "permanents and/or players that have a counter": both
        // sides; the bare Bears has none and is not offered.
        expect(head.candidateIds).toEqual(["mine", "theirs"]);
        expect(head.candidatePlayerIds).toEqual(["p1", "p2"]);
        // "any number" — none to all four.
        expect(head.count).toEqual({ min: 0, max: 4 });
    });

    it("gives each chosen permanent and player one more counter of EACH kind it has", () => {
        const state = board();
        castProliferate(state);
        submit(state, ["mine", "p2"]);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        // Two kinds on one permanent: one more of each.
        expect(counters(state, "mine")).toEqual({ "+1/+1": 3, charge: 2 });
        // Not chosen: unchanged.
        expect(counters(state, "theirs")).toEqual({ "-1/-1": 1 });
        expect(counters(state, "bare")).toEqual({});
        // CR 122.1 — a chosen player gets one more of each player-counter kind.
        expect(state.players[1].poisonCounters).toBe(4);
        expect(state.players[0].energyCounters).toBe(2);
        expect(state.stack).toHaveLength(0);
    });

    it("an opponent's permanent and the chooser's own energy are choosable too", () => {
        const state = board();
        castProliferate(state);
        submit(state, ["theirs", "p1"]);
        expect(counters(state, "theirs")).toEqual({ "-1/-1": 2 });
        expect(state.players[0].energyCounters).toBe(3);
        expect(state.players[1].poisonCounters).toBe(3);
    });

    it("choosing none is legal and changes nothing", () => {
        const state = board();
        castProliferate(state);
        submit(state, []);
        expect(counters(state, "mine")).toEqual({ "+1/+1": 2, charge: 1 });
        expect(counters(state, "theirs")).toEqual({ "-1/-1": 1 });
        expect(state.players[0].energyCounters).toBe(2);
        expect(state.players[1].poisonCounters).toBe(3);
        expect(state.stack).toHaveLength(0);
    });

    it("raises no choice when nothing has a counter", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [permanent("bare", "p1")] }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, PROLIFERATE_SPELL, "p1");
        resolveTopOfStack(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(counters(state, "bare")).toEqual({});
    });

    it("a player alone is a whole candidate set (no permanent has a counter)", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [permanent("bare", "p1")] }),
                makePlayer("p2", { poisonCounters: 9 }),
            ],
        });
        castProliferate(state);
        const head = state.pendingChoices![0];
        expect(head.candidateIds).toEqual([]);
        expect(head.candidatePlayerIds).toEqual(["p2"]);
        submit(state, ["p2"]);
        expect(state.players[1].poisonCounters).toBe(10);
    });

    it("refuses a permanent or a player without a counter", () => {
        const state = board();
        castProliferate(state);
        expect(() => submit(state, ["bare"])).toThrow(
            "Card is not an eligible choice"
        );
        const noCounters = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [permanent("mine", "p1", { "+1/+1": 1 })],
                }),
                makePlayer("p2"),
            ],
        });
        castProliferate(noCounters);
        expect(
            noCounters.pendingChoices![0].candidatePlayerIds
        ).toBeUndefined();
        expect(() => submit(noCounters, ["p2"])).toThrow(
            "Card not on battlefield"
        );
    });

    it("the legal-action enumerator offers the players beside the permanents", () => {
        const state = board();
        castProliferate(state);
        refreshExpectedInput(state);
        const offered = legalActions(state).map((a) =>
            a.expect === "choice" && a.action.kind === "submit-choice"
                ? a.action.cardInstanceIds.slice().sort().join(",")
                : ""
        );
        expect(offered).toContain("");
        expect(offered).toContain("p2");
        expect(offered).toContain("mine,p2");
        expect(offered).toContain("mine,p1,p2,theirs");
        // 2^4 subsets of four candidates.
        expect(offered).toHaveLength(16);
    });
});

// GRE → game.ts: the `submitResolutionChoice` handler's exact sequence, on a
// state saved at the stable point and re-read by the mutation.
describe("proliferate through the submitResolutionChoice path", () => {
    it("the player allow-list survives the save, passes the expected-input gate and lands its counters", () => {
        const state = board();
        castProliferate(state);
        refreshExpectedInput(state);
        const reread = expandState(
            JSON.parse(JSON.stringify(compactState(state)))
        );
        const head = reread.pendingChoices![0]!;
        expect(head.candidatePlayerIds).toEqual(["p1", "p2"]);

        assertExpectedInput(reread, { playerId: "p1", expect: "choice" });
        applyPendingChoiceSubmit(reread, {
            playerId: "p1",
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["mine", "p2"],
        });
        sweepUnlessResolutionSuspended(reread);
        expect(counters(reread, "mine")).toEqual({ "+1/+1": 3, charge: 2 });
        expect(reread.players[1].poisonCounters).toBe(4);
        expect(reread.stack).toHaveLength(0);
    });
});

describe("proliferate wire format", () => {
    it("the projected pick carries both allow-lists to the chooser", () => {
        const state = board();
        castProliferate(state);
        const pc = projectPublicState(state, 1, "p1").pendingChoices![0]!;
        expect(pc.kind).toBe("choose-permanents");
        expect(pc.candidateIds).toEqual(["mine", "theirs"]);
        expect(pc.candidatePlayerIds).toEqual(["p1", "p2"]);
        expect(pc.count).toEqual({ min: 0, max: 4 });
    });

    it("the added counters ride the projected permanents and players", () => {
        const state = board();
        castProliferate(state);
        submit(state, ["mine", "theirs", "p2"]);
        const view = projectPublicState(state, 2, "p2");
        const mine = view.players[0].battlefield.find((c) => c.id === "mine")!;
        const theirs = view.players[1].battlefield.find(
            (c) => c.id === "theirs"
        )!;
        expect(mine.counters).toEqual({ "+1/+1": 3, charge: 2 });
        expect(theirs.counters).toEqual({ "-1/-1": 2 });
        expect(view.players[1].poisonCounters).toBe(4);
    });
});
