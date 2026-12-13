// Bot-play sweep — a sorcery that pays a creature for damage a player can be
// dealt (CR 118.8 additional cost, CR 120.3a damage to a player) is posed with
// the opponent at that damage, where the body buys the game (CR 704.5a). On
// the generated board the only trade is a spare 1/1 and the card for a 2/2,
// priced below holding the card, and the Bot rightly kept it. Verdicts go
// through the real `playBotReach` pipeline.

import { describe, expect, it } from "vitest";
import { preloadDefinitions } from "../../../cards/registry";
import type { CardDefinition } from "../../../cards/types";
import { botReachSpec, playBotReach } from "../botReach";
import { sorceryBodyBurnRace } from "../botReachBodyBurn";

/** "As an additional cost to cast this spell, sacrifice a creature. ~ deals
 *  4 damage to any target." — the compiled script. */
const BODY_BURN: CardDefinition = {
    id: "bot-reach-test:body-burn",
    name: "Bot Reach Body Burn",
    rarity: "common",
    oracleText: "",
    types: ["Sorcery"],
    manaCost: { R: 1 },
    effects: [{ op: "dealDamage", amount: 4, to: { target: 0 } }],
    targetRequirement: { type: "any", count: 1 },
    additionalCosts: { sacrificeFilter: { types: ["Creature"] } },
} as CardDefinition;

describe("sorceryBodyBurnRace (CR 118.8, CR 120.3a)", () => {
    it("puts the opponent at the damage a creature-paid sorcery deals", () => {
        expect(sorceryBodyBurnRace(BODY_BURN)?.life).toEqual({ opp: 4 });
        expect(botReachSpec(BODY_BURN).life).toEqual({ opp: 4 });
    });

    it("leaves an instant of the same shape to the generated position", () => {
        expect(
            sorceryBodyBurnRace({ ...BODY_BURN, types: ["Instant"] })
        ).toBeNull();
    });

    it("leaves a spell that cannot hit a player to the generated position", () => {
        expect(
            sorceryBodyBurnRace({
                ...BODY_BURN,
                targetRequirement: { type: "Creature", count: 1 },
            })
        ).toBeNull();
    });

    it("leaves a sorcery that pays no creature to the generated position", () => {
        expect(
            sorceryBodyBurnRace({ ...BODY_BURN, additionalCosts: undefined })
        ).toBeNull();
    });

    it("leaves a script that does more than the damage to the generated position", () => {
        expect(
            sorceryBodyBurnRace({
                ...BODY_BURN,
                effects: [
                    ...BODY_BURN.effects!,
                    { op: "draw", count: 1, player: "controller" },
                ],
            } as CardDefinition)
        ).toBeNull();
    });
});

describe("playBotReach — a creature-paid burn sorcery (CR 704.5a)", () => {
    it("plays it where the damage wins the game", () => {
        preloadDefinitions([BODY_BURN]);
        expect(playBotReach(BODY_BURN).outcome).toBe("played");
    });
});
