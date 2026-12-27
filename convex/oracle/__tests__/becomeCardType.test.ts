// "it becomes an enchantment" / "Until your next turn, he becomes a land and
// gains "{T}: Add {U}."" — the source's card types replaced by ONE noncreature
// type (CR 205.1a, CR 613.1d), so it stops being a creature and loses its
// creature types with it.
import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const SOURCE = { ref: "$source" };
const UNTIL_YOUR_NEXT_TURN = { phase: "untap", player: "controller" };

const hydroMan = (oracleText: string) =>
    compileCard(
        oracleCard({
            name: "Hydro-Man, Fluid Felon",
            manaCost: "{U}{U}",
            typeLine: "Legendary Creature — Elemental Villain",
            oracleText,
            power: "2",
            toughness: "2",
        })
    );

const definitionOf = (outcome: ReturnType<typeof compileCard>) => {
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
};

const END_STEP = "At the beginning of your end step, untap Hydro-Man.";
const LAND = `${END_STEP} Until your next turn, he becomes a land and gains "{T}: Add {U}."`;

describe("become a noncreature card type (CR 205.1a, CR 613.1d)", () => {
    it("Hydro-Man: a land until your next turn, with the quoted mana ability", () => {
        const definition = definitionOf(
            hydroMan(`${LAND} (He's not a creature during that time.)`)
        );
        const [template] = definition.grantTemplates ?? [];
        expect(definition.grantTemplates).toHaveLength(1);
        expect(template).toMatchObject({
            oracleText: "{T}: Add {U}.",
            cost: { tap: true },
            manaProduced: { U: 1 },
            useStack: false,
        });
        expect(definition.triggerDescriptors).toHaveLength(1);
        expect(definition.triggerDescriptors![0]).toMatchObject({
            head: { kind: "phase", phase: "END_STEP", scope: "your" },
            effects: [
                { op: "tapUntap", action: "untap", target: SOURCE },
                {
                    op: "setSubtype",
                    target: SOURCE,
                    subtypes: [],
                    duration: UNTIL_YOUR_NEXT_TURN,
                },
                {
                    op: "setCardTypes",
                    target: SOURCE,
                    types: ["Land"],
                    duration: UNTIL_YOUR_NEXT_TURN,
                },
                {
                    op: "grantAbility",
                    target: SOURCE,
                    grantedActivatedId: template!.id,
                    duration: UNTIL_YOUR_NEXT_TURN,
                },
            ],
        });
    });

    it("Hydro-Man: 'if {self} is a creature, he gets +1/+1' pumps the source", () => {
        const definition = definitionOf(
            hydroMan(
                "Whenever you cast a blue spell, if Hydro-Man is a creature, he gets +1/+1 until end of turn."
            )
        );
        expect(definition.triggerDescriptors).toHaveLength(1);
        expect(definition.triggerDescriptors![0]).toMatchObject({
            head: { kind: "spell-cast" },
            condition: { kind: "self-has-type", type: "Creature" },
            effects: [
                {
                    op: "pump",
                    target: SOURCE,
                    power: 1,
                    toughness: 1,
                    duration: { phase: "end-of-turn" },
                },
            ],
        });
    });

    it("Opal Acrolith: 'This permanent becomes an enchantment' has no duration", () => {
        const definition = definitionOf(
            compileCard(
                oracleCard({
                    name: "Opal Acrolith",
                    manaCost: "{2}{W}",
                    typeLine: "Enchantment",
                    oracleText:
                        "Whenever an opponent casts a creature spell, if this permanent is an enchantment, it becomes a 2/4 Soldier creature.\n{0}: This permanent becomes an enchantment.",
                    power: undefined,
                    toughness: undefined,
                })
            )
        );
        expect(definition.activatedAbilities![0]!.effects).toEqual([
            { op: "setSubtype", target: SOURCE, subtypes: [] },
            { op: "setCardTypes", target: SOURCE, types: ["Enchantment"] },
        ]);
    });

    it("refuses the neighbours", () => {
        for (const text of [
            // The pronoun with no sentence on the source before it.
            'At the beginning of your end step, until your next turn, he becomes a land and gains "{T}: Add {U}."',
            // An announced target is the nearer antecedent (CR 608.2c).
            'At the beginning of your end step, untap target creature. Until your next turn, he becomes a land and gains "{T}: Add {U}."',
            // Another type, another duration, no duration, a non-mana quote.
            `${END_STEP} Until your next turn, he becomes an artifact and gains "{T}: Add {U}."`,
            `${END_STEP} Until end of turn, he becomes a land and gains "{T}: Add {U}."`,
            `${END_STEP} He becomes a land and gains "{T}: Add {U}."`,
            `${END_STEP} Until your next turn, he becomes a land and gains "{T}: Draw a card."`,
            `${END_STEP} Until your next turn, he becomes a land and gains flying.`,
            // CR 205.1b — the retaining form keeps the other types.
            `${END_STEP} Until your next turn, he becomes a land in addition to its other types and gains "{T}: Add {U}."`,
            "At the beginning of your end step, target creature becomes an enchantment.",
            "Whenever you cast a blue spell, if Hydro-Man is a creature, he deals 1 damage to target player.",
        ])
            expect(hydroMan(text).state, text).toBe("unparsed");
    });
});
