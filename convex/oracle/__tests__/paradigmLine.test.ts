// Paradigm (CR 702.192a) — a keyword-line keyword, read off the Mechanics
// Registry (`keywordVocabulary`).
//
//  1. GOLDEN — a real corpus card compiled whole produces exactly this Compiled
//     Definition: the keyword lands in `staticAbilities`, beside the card's own
//     spell text, its reminder text read as nothing.
//  2. READY — the registry row is `implemented` (`gre/paradigm.ts`), so the
//     card compiles `ready` instead of being held back as `planned-mechanic`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const REMINDER =
    "(Then exile this spell. After you first resolve a spell with this name, you may cast a copy of it from exile without paying its mana cost at the beginning of each of your first main phases.)";

describe("Paradigm (CR 702.192a)", () => {
    it("Restoration Seminar: the keyword lands in staticAbilities, ready", () => {
        const oracleText = `Return target nonland permanent card from your graveyard to the battlefield.\nParadigm ${REMINDER}`;
        const outcome = compileCard(
            oracleCard({
                name: "Restoration Seminar",
                manaCost: "{5}{W}{W}",
                typeLine: "Sorcery — Lesson",
                oracleText,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition).toEqual({
            name: "Restoration Seminar",
            types: ["Sorcery"],
            subtypes: ["Lesson"],
            manaCost: { X: 5, W: 2 },
            oracleText,
            staticAbilities: ["paradigm"],
            effects: [
                { op: "moveZone", target: { target: 0 }, to: "battlefield" },
            ],
            targetRequirement: {
                type: [
                    "Artifact",
                    "Battle",
                    "Creature",
                    "Enchantment",
                    "Land",
                    "Planeswalker",
                ],
                count: 1,
                excludeTypes: ["Land"],
                zone: "graveyard",
                controller: "you",
            },
        });
    });
});
