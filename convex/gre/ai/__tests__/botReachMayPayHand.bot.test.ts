// Bot-play sweep — a card whose script offers a may-pay HAND leg ("you may
// discard two cards. If you do, draw three cards") is posed with enough other
// cards in the holder's hand to pay it once the card itself has left the hand.
// Verdicts go through the real `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { withTemporaryDefinition } from "../../../cards/registry";
import type { CardDefinition } from "../../../cards/types";
import { botReachSpec, playBotReach } from "../botReach";
import { mayPayHandCount } from "../botReachMayPayHand";

/** "You gain 2 life. Then you may discard N cards. If you do, draw N+1." */
function discardToDrawSorcery(discards: number): CardDefinition {
    return {
        id: `test:may-pay-discard-${discards}-sorcery`,
        rarity: "common",
        name: `May-Pay Discard ${discards} Probe`,
        oracleText: `You gain 2 life. Then you may discard ${discards} cards. If you do, draw ${discards + 1} cards.`,
        types: ["Sorcery"],
        manaCost: { W: 1, R: 1 },
        effects: [
            { op: "gainLife", player: "controller", amount: 2 },
            {
                op: "mayPay",
                player: "controller",
                cost: {
                    hand: {
                        action: "discard",
                        requirements: [{ filter: {}, count: discards }],
                    },
                },
                prompt: "Discard cards?",
                bind: "$paid1",
            },
            {
                op: "if",
                predicate: { binding: "$paid1" },
                then: [
                    {
                        op: "draw",
                        player: "controller",
                        count: discards + 1,
                    },
                ],
            },
        ],
    } as CardDefinition;
}

describe("mayPayHandCount", () => {
    it("reads the cards a may-pay hand leg spends, at any count", () => {
        expect(mayPayHandCount(discardToDrawSorcery(2))).toBe(2);
        expect(mayPayHandCount(discardToDrawSorcery(3))).toBe(3);
    });

    it("reads zero for a hand leg the opponent pays", () => {
        const probe = discardToDrawSorcery(2);
        const opponentPays = {
            ...probe,
            effects: probe.effects!.map((op) =>
                op.op === "mayPay" ? { ...op, player: "opponent" } : op
            ),
        } as CardDefinition;
        expect(mayPayHandCount(opponentPays)).toBe(0);
    });

    it("reads zero for a card with no hand leg", () => {
        expect(mayPayHandCount(getCardByName("Lightning Bolt")!)).toBe(0);
    });
});

describe("botReachSpec on a may-pay hand leg", () => {
    it("holds enough other cards to pay the leg", () => {
        expect(botReachSpec(discardToDrawSorcery(3)).hiddenHand?.me).toBe(3);
        expect(
            botReachSpec(getCardByName("Lightning Bolt")!).hiddenHand?.me
        ).toBe(1);
    });
});

describe("playBotReach on a may-pay hand leg", () => {
    it("plays a discard-two-to-draw-three spell", () => {
        const probe = discardToDrawSorcery(2);
        withTemporaryDefinition(probe, () => {
            expect(playBotReach(probe).outcome).toBe("played");
        });
    });
});
