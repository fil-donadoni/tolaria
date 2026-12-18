// M10 — colorless cards, split by colour per ADR 0043. The set barrel
// (`index.cards.ts`) re-exports this module. Lands live here.
//
// Reference: set code m10, Magic 2010.

import { defineCard } from "../../types";

// Glacial Fortress — Land (check land, issue #11584, parent PRD #11555).
// "This land enters tapped unless you control a Plains or an Island.\n{T}: Add
// {W} or {U}." The entry clause is the CR 614.1d self-replacement the shipped
// check lands use (`entersTappedUnlessControls`, Dalkovan Encampment): the
// entering land is not yet on the battlefield while the condition is read
// (CR 614.12), so only OTHER lands count. The land is typeless, so the mana
// ability is the Birds-of-Paradise choice shape (`manaChoices`, CR 605.1a).
// hand-tail: This land enters tapped unless you control a Plains or an Island. (#11584)
export const glacialFortress = defineCard(() => ({
    id: "ee834e27-595d-4d12-8e69-e94e84ef337a",
    name: "Glacial Fortress",
    rarity: "rare",
    oracleText:
        "This land enters tapped unless you control a Plains or an Island.\n{T}: Add {W} or {U}.",
    types: ["Land"],
    entersTappedUnlessControls: {
        kind: "controls",
        filter: { types: ["Land"], subtypes: ["Plains", "Island"] },
        atLeast: 1,
    },
    activatedAbilities: [
        {
            id: "glacial-fortress-mana",
            oracleText: "{T}: Add {W} or {U}.",
            cost: { tap: true },
            useStack: false,
            manaChoices: [{ W: 1 }, { U: 1 }],
        },
    ],
}));
