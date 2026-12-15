// "If you haven't added mana with this ability this turn" — the intervening-if
// of a once-per-turn mana trigger (CR 603.4), read as a condition on the
// source's record of mana THIS ability added, never as a count of triggerings.
//
//  1. GOLDEN — Carpet of Flowers' head and condition, in front of a body that
//     compiles today.
//  2. REFUSALS — neighbours the rule must not read: a different subject, a
//     different quantifier, and a head with no fixture behind the condition.

import { describe, expect, it } from "vitest";
import type { TriggerDescriptor } from "../../cards/compiledTriggers";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import type { PermanentView } from "../../cards/types";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

// Carpet of Flowers' trigger line with its effect clause swapped for one the
// grammar reads today: the printed "add X mana of any one color, where X is the
// number of Islands target opponent controls" is a separate effect-clause gap,
// so the condition is pinned in front of a body that compiles.
const CARPET =
    "At the beginning of each of your main phases, if you haven't added mana with this ability this turn, add {G}.";

function enchantment(oracleText: string) {
    return oracleCard({
        name: "Quota Garden",
        manaCost: "{G}",
        typeLine: "Enchantment",
        oracleText,
    });
}

function abilitiesOf(oracleText: string): readonly TriggerDescriptor[] {
    const outcome = compileCard(enchantment(oracleText));
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition.triggerDescriptors ?? [];
}

const refused = (oracleText: string) =>
    compileCard(enchantment(oracleText)).state === "unparsed";

describe("mana-added condition (CR 603.4)", () => {
    it("Carpet of Flowers head + condition: a condition on mana added, not a trigger cap", () => {
        const [ability] = abilitiesOf(CARPET);
        expect(ability!.maxTriggersPerTurn).toBeUndefined();
        expect(ability!.condition).toEqual({
            kind: "no-mana-added-by-this-ability-this-turn",
        });
        expect(sortKeys(ability!.head)).toEqual(
            sortKeys({
                kind: "phase",
                phase: "PRECOMBAT_MAIN",
                phases: ["PRECOMBAT_MAIN", "POSTCOMBAT_MAIN"],
                scope: "your",
            })
        );
    });

    it("the built ability reads the source's record of THIS ability, checked at trigger and at resolution", () => {
        const [descriptor] = abilitiesOf(CARPET);
        const ability = resolveCompiledTrigger(descriptor!);
        expect(ability.maxTriggersPerTurn).toBeUndefined();
        const self = (added: string[]) =>
            ({
                id: "src",
                controllerId: "p1",
                ownerId: "p1",
                types: ["Enchantment"],
                subtypes: [],
                isTapped: false,
                manaAddedByAbilitiesThisTurn: added,
            }) as PermanentView;
        const event = {
            type: "PHASE_BEGIN",
            phase: "POSTCOMBAT_MAIN",
            activePlayerId: "p1",
        } as never;
        expect(ability.interveningIf!(event, self([]), undefined)).toBe(true);
        expect(
            ability.interveningIf!(event, self([descriptor!.id]), undefined)
        ).toBe(false);
        expect(
            ability.interveningIf!(event, self(["another-ability"]), undefined)
        ).toBe(true);
    });

    it("refuses another subject (a player other than you)", () => {
        expect(
            refused(CARPET.replace("if you haven't", "if an opponent hasn't"))
        ).toBe(true);
    });

    it("refuses 'with a spell' in place of 'with this ability'", () => {
        expect(
            refused(CARPET.replace("with this ability", "with a spell"))
        ).toBe(true);
    });

    it("refuses on an ability that functions from the graveyard", () => {
        expect(
            refused(
                "At the beginning of your upkeep, if you haven't added mana with this ability this turn, return this card from your graveyard to your hand."
            )
        ).toBe(true);
    });

    it("refuses behind a head other than 'at the beginning of'", () => {
        expect(
            refused(
                "Whenever you cast a spell, if you haven't added mana with this ability this turn, add {G}."
            )
        ).toBe(true);
    });
});
