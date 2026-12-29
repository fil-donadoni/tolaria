// CR 701.54a — the Bot can answer the Ring-bearer pick: the `ringTempts` Op's
// `choose-permanents` choice has a candidate generator, every candidate names
// exactly one creature the tempted player controls, and submitting one
// completes the temptation (no stall on the suspended resolution).
import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { ringTemptationsOf } from "../../cards/theRing";
import type { EffectOp } from "../../cards/types";
import { CHOICE_CANDIDATE_GENERATORS } from "../ai/choiceCandidates";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { resolveTopOfStack } from "../state";

const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const TEMPT_SPELL = "test-ring-tempts-bot-spell";
registerTokenDefinition({
    id: TEMPT_SPELL,
    name: TEMPT_SPELL,
    rarity: "common",
    types: ["Sorcery"],
    effects: [{ op: "ringTempts", player: "controller" }] satisfies EffectOp[],
});

describe("the Bot answers the Ring-bearer pick (CR 701.54a)", () => {
    it("offers one creature per candidate and completes the temptation", () => {
        const bear = (id: string, controllerId: string) =>
            makeInstance(BEARS, { id, controllerId, ownerId: controllerId });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [bear("a", "p1"), bear("b", "p1")],
                }),
                makePlayer("p2", { battlefield: [bear("x", "p2")] }),
            ],
        });
        pushSpell(state, TEMPT_SPELL, "p1");
        resolveTopOfStack(state);
        const choice = state.pendingChoices![0];
        const candidates = CHOICE_CANDIDATE_GENERATORS["choose-permanents"]!(
            state,
            choice
        );
        const picks = candidates.map(
            (c) =>
                (c.move as { cardInstanceIds?: string[] }).cardInstanceIds ?? []
        );
        expect(picks.length).toBeGreaterThan(0);
        for (const ids of picks) {
            expect(ids).toHaveLength(1);
            expect(["a", "b"]).toContain(ids[0]);
        }
        applyPendingChoiceSubmit(state, {
            playerId: choice.playerId,
            stackItemId: choice.stackItemId,
            step: choice.step,
            choiceId: choice.choiceId,
            cardInstanceIds: picks[0],
        });
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(ringTemptationsOf(state, "p1")).toBe(1);
        expect(
            state.players[0].battlefield.find((c) => c.id === picks[0][0])
                ?.ringBearerOf
        ).toBe("p1");
    });
});
