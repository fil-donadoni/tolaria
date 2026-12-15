// CR 602.2 — only an object's controller activates its activated ability
// unless the object says otherwise, so an ability whose script costs that
// controller more than it gives is an option they decline: it reads nothing
// in its permanent's worth, never a debt (issue #7485, Chronatog). A trigger
// fires whether its controller wants it or not, and an ability another player
// activates is theirs to use against the controller: both keep their sign.

import { describe, expect, it } from "vitest";
import type {
    ExpandedCardDefinition,
    ActivatedAbility,
    EffectOp,
    TriggeredAbility,
} from "../../../cards/types";
import {
    dslAbilityScriptOpValue,
    dslRealizedAbilityScriptValue,
} from "../cardScriptValue";

/** "You skip your next turn" — a script that reads as a loss to the
 *  controller of the ability. */
const SKIP_OWN_TURN: EffectOp[] = [
    { op: "skipNextTurn", player: "controller" },
];

function activated(extra: Partial<ActivatedAbility> = {}): ActivatedAbility {
    return {
        id: "declinable-test-ability",
        oracleText: "{0}: You skip your next turn.",
        cost: { mana: {} },
        useStack: true,
        effects: SKIP_OWN_TURN,
        ...extra,
    } as ActivatedAbility;
}

function creatureWith(
    abilities: Pick<
        ExpandedCardDefinition,
        "activatedAbilities" | "triggeredAbilities"
    >
): ExpandedCardDefinition {
    return {
        id: "declinable-test-creature",
        name: "Declinable Test Creature",
        manaCost: { generic: 1, U: 1 },
        types: ["Creature"],
        power: 1,
        toughness: 2,
        ...abilities,
    } as ExpandedCardDefinition;
}

describe("a declinable activated ability never lowers its permanent's worth (CR 602.2)", () => {
    it("reads a controller-only ability whose script is a net loss as nothing", () => {
        const def = creatureWith({ activatedAbilities: [activated()] });
        expect(dslRealizedAbilityScriptValue(def)).toBe(0);
    });

    it("still READS the declined option, at zero, so the card keeps a reading", () => {
        const def: ExpandedCardDefinition = {
            ...creatureWith({ activatedAbilities: [activated()] }),
            types: ["Artifact"],
            power: undefined,
            toughness: undefined,
        };
        expect(dslAbilityScriptOpValue(def)).toEqual({ points: 0, tags: [] });
    });

    it("still charges an ability only the opponents may activate", () => {
        const def = creatureWith({
            activatedAbilities: [
                activated({ activatableByOpponentsOnly: true }),
            ],
        });
        expect(dslRealizedAbilityScriptValue(def)).toBeLessThan(0);
    });

    it("still charges a trigger, which its controller cannot decline", () => {
        const trigger = {
            id: "declinable-test-trigger",
            oracleText:
                "Whenever this creature attacks, you skip your next turn.",
            event: "ATTACKERS_DECLARED",
            effects: SKIP_OWN_TURN,
        } as unknown as TriggeredAbility;
        const def = creatureWith({ triggeredAbilities: [trigger] });
        expect(dslRealizedAbilityScriptValue(def)).toBeLessThan(0);
    });
});
