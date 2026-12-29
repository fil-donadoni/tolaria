// Mayhem (CR 702.187) — the keyword-line rule `mayhem` and the bare keyword.
//
//  1. GOLDEN — a real corpus card compiled whole: "Mayhem [cost]" lands on
//     `CardDefinition.mayhem` (CR 702.187b) beside the card's own spell text.
//  2. COSTLESS — a bare "Mayhem" line (CR 702.187c) is the registry keyword in
//     `staticAbilities`, and the card compiles READY now the row is
//     implemented (`gre/mayhem.ts`).
//  3. REFUSALS — a cost the rule must not read, and a second declaration.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { keywordLineSlot } from "../grammar/slots/keywordLine";
import { oracleCard, parseContext } from "./oracle.fixture";

const REMINDER =
    "(You may cast this card from your graveyard for {1}{B} if you discarded it this turn. Timing rules still apply.)";

describe("Mayhem (CR 702.187)", () => {
    it("Sadistic Slash: Mayhem {1}{B} lands on CardDefinition.mayhem", () => {
        const oracleText = `Target creature gets -5/-5 until end of turn.\nMayhem {1}{B} ${REMINDER}`;
        const outcome = compileCard(
            oracleCard({
                name: "Sadistic Slash",
                manaCost: "{3}{B}",
                typeLine: "Instant",
                oracleText,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.mayhem).toEqual({ X: 1, B: 1 });
        expect(outcome.definition.staticAbilities).toBeUndefined();
    });

    it("a costless Mayhem land carries the keyword and compiles READY", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Costless Mayhem Land",
                manaCost: "",
                typeLine: "Land",
                oracleText:
                    "{T}: Add {B}.\nMayhem (You may play this card from your graveyard if you discarded it this turn.)",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.staticAbilities).toEqual(["mayhem"]);
        expect(outcome.definition.mayhem).toBeUndefined();
    });

    it.each([
        ["a hybrid cost", "Mayhem {1}{B/R}"],
        ["a non-mana cost", "Mayhem—Pay 2 life"],
    ])("REFUSES %s", (_why, line) => {
        expect(keywordLineSlot.run(line, parseContext()).ok).toBe(false);
    });

    it("REFUSES a card declaring mayhem twice", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Double Mayhem",
                manaCost: "{B}",
                typeLine: "Instant",
                oracleText:
                    "Target creature gets -1/-1 until end of turn.\nMayhem {1}{B}\nMayhem {2}{B}",
            })
        );
        expect(outcome.state).toBe("unparsed");
    });
});
