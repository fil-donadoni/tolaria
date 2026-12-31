// The player an Aura enchants, read by the Bot's valuation (CR 303.4 /
// CR 702.5d). "Enchanted player" / "enchanted opponent" lowers to the player
// ref `{ ref: "$host" }`; the context-free grounding read every opaque `ref`
// as the valuing player, so an "Enchant opponent" Aura's ETB that hands that
// opponent tokens priced as tokens for the caster, and a Curse whose
// "enchanted player loses life" priced as the caster losing it.

import { describe, expect, it } from "vitest";
import type {
    CardDefinition,
    EffectOp,
    EffectPlayerRef,
} from "../../../cards/types";
import { expandCompiledTriggers } from "../../../cards/compiledTriggers";
import { CLUE_TOKEN_SPEC } from "../../../cards/abilities/tokens/clueToken";
import { overencumbered } from "../../../cards/sets/pip/white.cards";
import {
    dslAbilityScriptOpValue,
    dslEtbAbilityInFlightValue,
    dslEtbAbilityScriptValue,
} from "../cardScriptValue";

/** An Aura enchanting a player — any player, or an opponent only. */
function playerAura(
    enchant: "player" | "opponent",
    trigger: "etb" | "upkeep",
    effects: EffectOp[]
): CardDefinition {
    return {
        id: `test-host-aura-${enchant}-${trigger}`,
        name: "Test Host Aura",
        rarity: "common",
        manaCost: { X: 1, B: 1 },
        types: ["Enchantment"],
        subtypes: ["Aura"],
        targetRequirement: {
            type: "player",
            count: 1,
            ...(enchant === "opponent" ? { controller: "opponent" } : {}),
        },
        triggerDescriptors: [
            {
                id: "host",
                oracleText: "host",
                head:
                    trigger === "etb"
                        ? { kind: "entered", scope: "self" }
                        : {
                              kind: "phase",
                              phase: "UPKEEP",
                              scope: "enchanted-player",
                          },
                effects,
            },
        ],
    } as CardDefinition;
}

const clueFor = (controller: EffectPlayerRef): EffectOp[] => [
    { op: "createToken", token: CLUE_TOKEN_SPEC, controller },
];
const loseTwo = (player: EffectPlayerRef): EffectOp[] => [
    { op: "loseLife", player, amount: 2 },
];

describe("$host as a player ref (CR 702.5d)", () => {
    it("an Enchant-opponent ETB that gives the enchanted player a token reads as a gift", () => {
        const host = expandCompiledTriggers(
            playerAura("opponent", "etb", clueFor({ ref: "$host" }))
        );
        const opponent = expandCompiledTriggers(
            playerAura("opponent", "etb", clueFor("opponent"))
        );
        expect(dslEtbAbilityScriptValue(host)).toBeLessThan(0);
        expect(dslEtbAbilityScriptValue(host)).toBe(
            dslEtbAbilityScriptValue(opponent)
        );
    });

    it("the ETB in flight on the stack reads the same sign", () => {
        const def = expandCompiledTriggers(
            playerAura("opponent", "etb", clueFor({ ref: "$host" }))
        );
        expect(dslEtbAbilityInFlightValue(def, "host")).toBeLessThan(0);
    });

    it("an Enchant-player Curse reads its harm on the player the caster would enchant", () => {
        const host = expandCompiledTriggers(
            playerAura("player", "upkeep", loseTwo({ ref: "$host" }))
        );
        const opponent = expandCompiledTriggers(
            playerAura("player", "upkeep", loseTwo("opponent"))
        );
        const hostValue = dslAbilityScriptOpValue(host)?.points ?? 0;
        expect(hostValue).toBeGreaterThan(0);
        expect(hostValue).toBe(dslAbilityScriptOpValue(opponent)?.points);
    });

    it("Overencumbered's tokens are the enchanted opponent's", () => {
        expect(
            dslEtbAbilityScriptValue(expandCompiledTriggers(overencumbered()))
        ).toBeLessThan(0);
    });
});
