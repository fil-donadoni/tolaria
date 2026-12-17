// The token-count replacement read by the Bot's token valuers (CR 614.1a,
// CR 111.1, issue #11273): "If an effect would create one or more tokens under
// your control, it creates twice that many of those tokens instead." The
// engine doubles at `createTokenPermanents`; a valuation that has a board
// asks the engine's own replacement loop how many tokens a creation would
// actually yield, so a token spell beside its caster's doubler reads twice
// the tokens, and beside the opponent's doubler reads them once (CR 111.2 —
// the doubler scopes on the tokens' controller). With no board, ×1.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import type { EffectOp } from "../../../cards/types";
import type { ScenarioCard } from "../../../debugScenarioSpec";
import { dslLatentPiecesById } from "../../cardValue";
import { handLatentLens } from "../../evaluate";
import { buildStateFromScenario } from "../../scenarioBuilder";
import type { GameState } from "../../state";
import { buildBladeBaseState } from "../blade/baseState";
import { contextAwareGroundingForChoice } from "../candidateValue";
import { contextFreeGrounding } from "../grounding";
import { valueOp } from "../opValuers";

const SPELL = "Raise the Alarm";
const DOUBLER = "Anointed Procession";

/** A board with the token spell in the holder's hand and, optionally, the
 *  doubler on `doublerSide`'s battlefield. */
function board(doublerSide?: "me" | "opp"): {
    state: GameState;
    holderId: string;
} {
    const base = buildBladeBaseState();
    const holderId = base.players[0]!.id;
    const cards: ScenarioCard[] = [
        { name: SPELL, owner: "me", zone: "hand" },
        { name: "Plains", owner: "me", zone: "battlefield" },
        { name: "Plains", owner: "me", zone: "battlefield" },
        ...(doublerSide
            ? [
                  {
                      name: DOUBLER,
                      owner: doublerSide,
                      zone: "battlefield",
                  } satisfies ScenarioCard,
              ]
            : []),
    ];
    const state = buildStateFromScenario(
        base,
        { cards, phase: "PRECOMBAT_MAIN", libraryCount: 20 },
        holderId
    );
    return { state, holderId };
}

/** The hand term's reading of the spell's own script on `doublerSide`'s
 *  board. */
function spellInHand(doublerSide?: "me" | "opp"): number {
    const { state, holderId } = board(doublerSide);
    const cardId = getCardByName(SPELL).id;
    const card = state.players
        .find((p) => p.id === holderId)!
        .hand.find((c) => c.card.id === cardId)!;
    const lens = handLatentLens(state, holderId, card);
    return dslLatentPiecesById(cardId, lens).dslSpellValue ?? 0;
}

/** The spell's `createToken` Op, priced by `ground`. */
function createTokenOp(): EffectOp {
    const effects = getCardByName(SPELL).effects ?? [];
    const op = effects.find((e) => e.op === "createToken");
    if (!op) throw new Error(`${SPELL} has no createToken Op`);
    return op;
}

describe("createToken sees a token-count doubler (CR 614.1a, CR 111.2)", () => {
    it("context-aware, the caster's doubler doubles the tokens priced", () => {
        const op = createTokenOp();
        const plain = board();
        const doubled = board("me");
        const without = valueOp(
            op,
            contextAwareGroundingForChoice(plain.state, plain.holderId)
        ).points;
        const withDoubler = valueOp(
            op,
            contextAwareGroundingForChoice(doubled.state, doubled.holderId)
        ).points;
        expect(without).toBeGreaterThan(0);
        expect(withDoubler).toBeCloseTo(without * 2, 6);
    });

    it("context-aware, the opponent's doubler does not double the caster's tokens", () => {
        const op = createTokenOp();
        const plain = board();
        const opp = board("opp");
        expect(
            valueOp(op, contextAwareGroundingForChoice(opp.state, opp.holderId))
                .points
        ).toBeCloseTo(
            valueOp(
                op,
                contextAwareGroundingForChoice(plain.state, plain.holderId)
            ).points,
            6
        );
    });

    it("context-free stays ×1", () => {
        const op = createTokenOp();
        const plain = board();
        expect(valueOp(op, contextFreeGrounding()).points).toBeCloseTo(
            valueOp(
                op,
                contextAwareGroundingForChoice(plain.state, plain.holderId)
            ).points,
            6
        );
    });

    it("context-aware, a token copy is doubled by the caster's doubler and not by the opponent's", () => {
        const op: EffectOp = {
            op: "createTokenCopy",
            source: { ref: "$source" },
            controller: "controller",
            count: 2,
        };
        const points = (side?: "me" | "opp") => {
            const { state, holderId } = board(side);
            return valueOp(op, contextAwareGroundingForChoice(state, holderId))
                .points;
        };
        const plain = points();
        expect(plain).toBeGreaterThan(0);
        expect(points("me")).toBeCloseTo(plain * 2, 6);
        expect(points("opp")).toBeCloseTo(plain, 6);
    });

    it("the hand term reads the spell above its doubler-less worth beside the caster's doubler, and unchanged beside the opponent's", () => {
        const plain = spellInHand();
        expect(plain).toBeGreaterThan(0);
        expect(spellInHand("me")).toBeGreaterThan(plain);
        expect(spellInHand("opp")).toBeCloseTo(plain, 6);
    });
});
