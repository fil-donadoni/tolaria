// "Whenever a spell or ability an opponent controls destroys a noncreature
// permanent you control" — the destroyed-by-an-opponent departure head
// (issue #12815).
//
//  1. GOLDEN — Karmic Justice, compiled whole: the corpus's one printer.
//  2. REFUSED — the neighbours no reading spells.
//  3. ENGINE — the compiled ability's answer to `PERMANENT_LEFT` events.

import { describe, expect, it } from "vitest";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import type {
    CardType,
    PermanentLeftEvent,
    PermanentView,
} from "../../cards/types";
import { PERMANENT_TYPES } from "../../cards/types";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const KARMIC_TEXT =
    "Whenever a spell or ability an opponent controls destroys a noncreature permanent you control, you may destroy target permanent that opponent controls.";

const KARMIC_JUSTICE: OracleCard = {
    oracleId: "9ea58595-fcb9-455c-9558-b6a3fb2b83c5",
    name: "Karmic Justice",
    manaCost: "{2}{W}",
    typeLine: "Enchantment",
    oracleText: KARMIC_TEXT,
    layout: "normal",
};

function karmicJustice() {
    const outcome = compileCard(KARMIC_JUSTICE);
    if (outcome.state === "unparsed")
        throw new Error(outcome.gaps.map((gap) => gap.reason).join("; "));
    return outcome.definition;
}

describe("destroyed-by-an-opponent departure head (CR 701.8a, CR 603.10a)", () => {
    it("Karmic Justice compiles whole", () => {
        expect(sortKeys(karmicJustice())).toEqual(
            sortKeys({
                name: "Karmic Justice",
                types: ["Enchantment"],
                manaCost: { X: 2, W: 1 },
                oracleText: KARMIC_TEXT,
                triggerDescriptors: [
                    {
                        id: "karmic-justice-trigger",
                        oracleText: KARMIC_TEXT,
                        head: {
                            kind: "left",
                            scope: "yours",
                            filter: { excludeTypes: ["Creature"] },
                            destroyedBy: "opponent",
                        },
                        targetRequirement: {
                            type: [...PERMANENT_TYPES],
                            count: 1,
                            controller: "opponent",
                        },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                prompt: "Destroy target permanent that opponent controls?",
                                bind: "$may1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$may1" },
                                then: [
                                    { op: "destroy", target: { target: 0 } },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it.each([
        // Another destroyer: any player's, or the controller's own.
        "Whenever a spell or ability destroys a noncreature permanent you control, draw a card.",
        "Whenever a spell or ability you control destroys a noncreature permanent you control, draw a card.",
        // One of the two kinds of destroyer, which the event does not tell apart.
        "Whenever a spell an opponent controls destroys a noncreature permanent you control, draw a card.",
        // Another victim.
        "Whenever a spell or ability an opponent controls destroys a creature you control, draw a card.",
        "Whenever a spell or ability an opponent controls destroys a noncreature permanent, draw a card.",
        "Whenever a spell or ability an opponent controls destroys another noncreature permanent you control, draw a card.",
        // CR 701.8b — another way to leave is not a destruction.
        "Whenever a spell or ability an opponent controls exiles a noncreature permanent you control, draw a card.",
        // "it" names the permanent the event picked, never the source.
        "Whenever a spell or ability an opponent controls destroys a noncreature permanent you control, exile it.",
        // CR 608.2h — "that opponent" needs a head that named one.
        "When this enchantment enters, destroy target permanent that opponent controls.",
        "Whenever a noncreature permanent you control leaves the battlefield, destroy target permanent that opponent controls.",
    ])("refuses %s", (oracleText) => {
        expect(
            compileCard(
                oracleCard({
                    name: "Grudge Keeper",
                    manaCost: "{2}{W}",
                    typeLine: "Enchantment",
                    power: undefined,
                    toughness: undefined,
                    oracleText,
                })
            ).state
        ).toBe("unparsed");
    });

    it("the compiled ability fires on an opponent's destruction alone", () => {
        const ability = resolveCompiledTrigger(
            karmicJustice().triggerDescriptors![0]!
        );
        expect(ability.event).toBe("PERMANENT_LEFT");
        const self = { id: "src", controllerId: "p1" } as PermanentView;
        const left = (
            overrides: Partial<PermanentLeftEvent>
        ): PermanentLeftEvent => ({
            type: "PERMANENT_LEFT",
            instanceId: "victim",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Artifact"] as CardType[],
            wasAura: false,
            toZone: "graveyard",
            cause: "destroy",
            causerControllerId: "p2",
            ...overrides,
        });
        expect(ability.matches(left({}), self)).toBe(true);
        expect(ability.matches(left({ types: ["Creature"] }), self)).toBe(
            false
        );
        expect(ability.matches(left({ controllerId: "p2" }), self)).toBe(false);
        expect(ability.matches(left({ cause: "sacrifice" }), self)).toBe(false);
    });
});
