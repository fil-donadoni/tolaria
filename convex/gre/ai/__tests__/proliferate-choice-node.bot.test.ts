/**
 * Proliferate's pick (CR 701.34a, issue #10532) as an in-tree choice node.
 *
 * The `choose-permanents` generator learned two things for it, both pinned
 * here by SHAPE (which answer is best is the search's to score and the blade
 * entries' to assert):
 *   - the PLAYERS a pick admits (`candidatePlayerIds`) ride every acting set
 *     when their counters favour the chooser, and a players-only answer is
 *     offered; the decline stays empty;
 *   - an "any number" pick spanning both sides offers each side whole.
 * Every emitted answer is one the submit validator accepts.
 */

import { describe, expect, it } from "vitest";
import {
    CHOICE_CANDIDATE_GENERATORS,
    isSearchableChoiceNode,
} from "../choiceCandidates";
import { getCardByName, registerTokenDefinition } from "../../../cards";
import type { EffectOp } from "../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { cloneGameState } from "../../clone";
import { resolveTopOfStack } from "../../state";
import type { CardInstanceState, GameState } from "../../state";
import { applyPendingChoiceSubmit } from "../../pendingChoiceSubmit";

const generate = CHOICE_CANDIDATE_GENERATORS["choose-permanents"]!;
const BEARS = getCardByName("Grizzly Bears").id;

const SPELL = "test-proliferate-bot-spell";
registerTokenDefinition({
    id: SPELL,
    name: SPELL,
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Sorcery"],
    effects: [{ op: "proliferate", player: "controller" }] satisfies EffectOp[],
});

function bears(
    id: string,
    owner: string,
    counters: Record<string, number>
): CardInstanceState {
    return makeInstance(BEARS, {
        id,
        controllerId: owner,
        ownerId: owner,
        zone: "battlefield",
        counters,
    });
}

/** p1 (the chooser): a +1/+1 Bears, energy. p2: a -1/-1 Bears, poison. */
function raised(): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [bears("mine", "p1", { "+1/+1": 1 })],
                energyCounters: 1,
            }),
            makePlayer("p2", {
                battlefield: [bears("theirs", "p2", { "-1/-1": 1 })],
                poisonCounters: 2,
            }),
        ],
    });
    pushSpell(state, SPELL, "p1");
    resolveTopOfStack(state);
    return state;
}

function answers(state: GameState): string[][] {
    return generate(state, state.pendingChoices![0]!).map((c) =>
        (
            (c.move as { cardInstanceIds?: string[] }).cardInstanceIds ?? []
        ).slice()
    );
}

const key = (ids: string[]) => ids.slice().sort().join(",");

describe("proliferate pick — choose-permanents candidates (CR 701.34a)", () => {
    it("is a searchable node", () => {
        const state = raised();
        expect(isSearchableChoiceNode(state.pendingChoices![0]!)).toBe(true);
    });

    it("the decline is empty; acting sets carry the favoured players", () => {
        const keys = answers(raised()).map(key);
        expect(keys[0]).toBe("");
        // CR 122.1 — the chooser's energy and the opponent's poison both
        // favour the chooser: the players-only answer names both.
        expect(keys).toContain("p1,p2");
        expect(keys).toContain("mine,p1,p2,theirs");
    });

    it("offers each side whole on an any-number pick spanning both sides", () => {
        // Equal worth on both sides (a -1/-1 Bears each): every worth-ordered
        // prefix of size one leads with the chooser's own (ownership breaks
        // the tie) and the max prefix is both, so "theirs alone" exists only
        // as the side-whole candidate.
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [bears("mine", "p1", { "-1/-1": 1 })],
                }),
                makePlayer("p2", {
                    battlefield: [bears("theirs", "p2", { "-1/-1": 1 })],
                }),
            ],
        });
        pushSpell(state, SPELL, "p1");
        resolveTopOfStack(state);
        const keys = answers(state).map(key);
        expect(keys).toContain("mine");
        expect(keys).toContain("theirs");
    });

    it("never favours the chooser's own poison or the opponent's energy", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { poisonCounters: 3 }),
                makePlayer("p2", { energyCounters: 3 }),
            ],
        });
        pushSpell(state, SPELL, "p1");
        resolveTopOfStack(state);
        const keys = answers(state).map(key);
        // The decline, then every player for the search to score — no set
        // that names a player is built from the favoured list.
        expect(keys).toEqual(["", "p1,p2"]);
    });

    it("every emitted answer passes the submit validator", () => {
        const state = raised();
        const head = state.pendingChoices![0]!;
        for (const ids of answers(state)) {
            const probe = cloneGameState(state);
            expect(() =>
                applyPendingChoiceSubmit(probe, {
                    playerId: head.playerId,
                    stackItemId: head.stackItemId,
                    step: head.step,
                    choiceId: head.choiceId,
                    cardInstanceIds: ids,
                })
            ).not.toThrow();
        }
    });
});
