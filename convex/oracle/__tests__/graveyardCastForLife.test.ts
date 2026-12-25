// "[During your turn, ]you may cast <card type> spells from your graveyard by
// paying N life in addition to their other costs" (CR 601.3, CR 601.2b,
// CR 119.4), with the finality rider of CR 122.1h. Golden on Festival of Embers
// and Noctis, refusals on the neighbours.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const FESTIVAL =
    "During your turn, you may cast instant and sorcery spells from your graveyard by paying 1 life in addition to their other costs.";
const NOCTIS =
    "You may cast artifact spells from your graveyard by paying 3 life in addition to paying their other costs.";
const FINALITY =
    " If you cast a spell this way, that artifact enters with a finality counter on it.";

const permissionOf = (name: string, oracleText: string) => {
    const outcome = compileCard(
        oracleCard({
            name,
            manaCost: "{4}{R}",
            typeLine: "Enchantment",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
    if (outcome.state !== "ready") throw new Error(JSON.stringify(outcome));
    return sortKeys(outcome.definition);
};

const definition = (
    name: string,
    oracleText: string,
    graveyardPlayPermission: object
) =>
    sortKeys({
        name,
        types: ["Enchantment"],
        manaCost: { X: 4, R: 1 },
        oracleText,
        graveyardPlayPermission,
    });

describe("graveyard cast for life — golden fixtures", () => {
    it("Festival of Embers: a union of card types, on your turn", () => {
        expect(permissionOf("Festival of Embers", FESTIVAL)).toEqual(
            definition("Festival of Embers", FESTIVAL, {
                actions: ["cast"],
                cardTypes: ["Instant", "Sorcery"],
                yourTurnOnly: true,
                additionalLife: 1,
            })
        );
    });

    it("Noctis, Prince of Lucis: any turn, with the finality rider", () => {
        const text = `${NOCTIS}${FINALITY}`;
        expect(permissionOf("Noctis", text)).toEqual(
            definition("Noctis", text, {
                actions: ["cast"],
                cardTypes: ["Artifact"],
                additionalLife: 3,
                entersWithCounter: "finality",
            })
        );
    });
});

describe("graveyard cast for life — refused neighbours (fail-closed)", () => {
    it.each([
        ["no cost at all", "You may cast artifact spells from your graveyard."],
        ["no life", FESTIVAL.replace("1 life", "0 life")],
        [
            "another cost beside the life",
            NOCTIS.replace("3 life", "3 life and discarding a card"),
        ],
        [
            "life instead of the other costs",
            NOCTIS.replace(
                "in addition to paying their other costs",
                "rather than paying their mana costs"
            ),
        ],
        [
            "once each turn",
            "Once during each of your turns, you may cast an instant or sorcery spell from your graveyard by paying 1 life in addition to its other costs.",
        ],
        ["a subtype", NOCTIS.replace("artifact", "Goblin")],
        ["every spell", NOCTIS.replace("artifact spells", "spells")],
        [
            "a rider naming another type",
            `${NOCTIS}${FINALITY.replace("artifact", "creature")}`,
        ],
        [
            "a finality rider on a spell that enters nothing",
            `${FESTIVAL.replace("instant and sorcery", "sorcery")}${FINALITY.replace("artifact", "sorcery")}`,
        ],
        [
            "the card itself (Demonic Embrace's frame)",
            "You may cast this card from your graveyard by paying 3 life in addition to paying its other costs.",
        ],
    ])("%s", (_label, line) => {
        expect(staticSlot.run(line, parseContext()).ok).toBe(false);
    });

    it("beside a land permission: one record holds one set of terms (ADR 0093)", () => {
        expect(() =>
            permissionOf(
                "Both",
                `You may play lands from your graveyard.\n${NOCTIS}`
            )
        ).toThrow(/ADR 0093/);
    });
});
