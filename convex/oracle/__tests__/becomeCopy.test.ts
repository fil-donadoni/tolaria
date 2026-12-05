// The `becomeCopy` Verb Frame (issue #7370, CR 707.2, CR 611.2a, CR 115.3):
// "<this permanent|target X> becomes a copy of <target Y>[ until end of turn]".
//
//  1. GOLDEN — one real corpus card per accepted form: the source as
//     recipient behind an activation cost with a duration (Mirage Mirror), and
//     two announced targets, the second "another", indefinite (True Polymorph).
//     The attached form (CR 611.2b + CR 607.2a): "for as long as this
//     Equipment remains attached to it, that creature becomes a copy of a
//     creature card exiled with this Equipment" (Assimilation Aegis).
//  2. REFUSALS — the neighbours the frame must not read: the CR 707.9 "except"
//     clause, a card in a graveyard as the copied object, a pronoun recipient,
//     and beside the attached form a "you may have" with an announced copied
//     object (Blade of Shared Souls), a chosen card name (Killer Cosplay), and
//     a linked copy with no single exile instruction to name.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function definitionOf(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const MIRAGE =
    "{2}: This artifact becomes a copy of target artifact, creature, enchantment, or land until end of turn.";

describe("becomeCopy frame", () => {
    it("Mirage Mirror — the source becomes a copy of a target until end of turn", () => {
        const definition = definitionOf(
            oracleCard({
                name: "Mirage Mirror",
                manaCost: "{3}",
                typeLine: "Artifact",
                oracleText: MIRAGE,
            })
        );
        expect(sortKeys(definition.activatedAbilities![0]!.effects)).toEqual(
            sortKeys([
                {
                    op: "becomeCopy",
                    target: { ref: "$source" },
                    source: { target: 0 },
                    duration: { phase: "end-of-turn" },
                },
            ])
        );
    });

    it("True Polymorph — two announced targets, the copied one 'another' (CR 115.3)", () => {
        const definition = definitionOf(
            oracleCard({
                name: "True Polymorph",
                manaCost: "{3}{U}",
                typeLine: "Sorcery",
                oracleText:
                    "Target artifact or creature becomes a copy of another target artifact or creature.",
            })
        );
        expect(sortKeys(definition.effects)).toEqual(
            sortKeys([
                {
                    op: "becomeCopy",
                    target: { target: 0 },
                    source: { target: 1 },
                },
            ])
        );
        expect(definition.additionalTargetRequirements).toEqual([
            {
                type: ["Artifact", "Creature"],
                count: 1,
                excludePriorTargets: true,
            },
        ]);
    });

    const AEGIS_ATTACH =
        "Whenever this Equipment becomes attached to a creature, for as long as this Equipment remains attached to it, that creature becomes a copy of a creature card exiled with this Equipment.";

    it("Assimilation Aegis — the attach host copies a linked exile card while the Equipment stays attached", () => {
        const definition = definitionOf(
            oracleCard({
                name: "Assimilation Aegis",
                manaCost: "{1}{W}{U}",
                typeLine: "Artifact — Equipment",
                oracleText: `When this Equipment enters, exile up to one target creature until this Equipment leaves the battlefield.\n${AEGIS_ATTACH}\nEquip {2}`,
            })
        );
        const [exile, attach] = definition.triggerDescriptors!;
        // CR 607.2a — the until-exile is the one instruction the copy names,
        // so its host is stamped for the reader.
        expect(sortKeys(exile!.effects)).toEqual(
            sortKeys([
                {
                    op: "exileWithAttachments",
                    target: { target: 0 },
                    linkToSource: true,
                },
            ])
        );
        expect(sortKeys(attach!.effects)).toEqual(
            sortKeys([
                {
                    op: "becomeCopy",
                    target: { ref: "$event.hostPermanent" },
                    source: { exiledWithSource: true, types: ["Creature"] },
                    forAsLongAs: "source-remains-attached",
                },
            ])
        );
    });

    const refused = (text: string, typeLine = "Artifact") =>
        compileCard(
            oracleCard({
                name: "Refused Card",
                manaCost: "{3}",
                typeLine,
                oracleText: text,
            })
        ).state;

    it("refuses the CR 707.9 'except' clause", () => {
        expect(
            refused(
                "{1}{U}{R}: This artifact becomes a copy of target artifact, except it has this ability."
            )
        ).toBe("unparsed");
    });

    it("refuses a card in a graveyard as the copied object", () => {
        expect(
            refused(
                "{2}: This artifact becomes a copy of target permanent card in your graveyard until end of turn."
            )
        ).toBe("unparsed");
    });

    it("refuses a copied object that is not an announced target", () => {
        expect(
            refused(
                "{2}: This artifact becomes a copy of this artifact until end of turn."
            )
        ).toBe("unparsed");
    });

    it("refuses Blade of Shared Souls — a 'you may have' copy of another announced target (CR 115.3)", () => {
        expect(
            refused(
                "Whenever this Equipment becomes attached to a creature, for as long as this Equipment remains attached to it, you may have that creature become a copy of another target creature you control.\nEquip {2}",
                "Artifact — Equipment"
            )
        ).toBe("unparsed");
    });

    it("refuses Killer Cosplay — a copy of a chosen card name", () => {
        expect(
            refused(
                "Whenever this Equipment becomes attached to a creature, choose a creature card name with an identical mana cost. That creature becomes a copy of the card with the chosen name until this Equipment becomes unattached from it.\nEquip {3}",
                "Artifact — Equipment"
            )
        ).toBe("unparsed");
    });

    it("refuses the attached form copying an announced target", () => {
        expect(
            refused(
                "Whenever this Equipment becomes attached to a creature, for as long as this Equipment remains attached to it, that creature becomes a copy of target creature.\nEquip {2}",
                "Artifact — Equipment"
            )
        ).toBe("unparsed");
    });

    it("refuses a linked copy with no exile instruction to name (CR 607.2a)", () => {
        expect(
            refused(`${AEGIS_ATTACH}\nEquip {2}`, "Artifact — Equipment")
        ).toBe("unparsed");
    });

    it("refuses a pronoun recipient", () => {
        expect(
            refused(
                "{2}: That creature becomes a copy of target creature until end of turn."
            )
        ).toBe("unparsed");
    });
});
