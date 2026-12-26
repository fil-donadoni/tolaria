// "A deck can have any number of cards named <self>." — a deck-construction
// ability (CR 113.6n) that lifts the four-copy limit of CR 100.2a, declared on
// the card as `deckConstructionAbility` (issue #14789).
//
//  1. GOLDEN — Rat Colony, whole; the line on a sorcery (Dragon's Approach)
//     no longer refuses.
//  2. DECK LEGALITY — the compiled ability reaches the format validators.
//  3. REFUSALS — the capped neighbour and another card's name stay unparsed.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import { makeResolveCardFromRows } from "../../cards/printRows";
import { validateDeck } from "../../formats";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { SELF_MARKER } from "../normalize";
import { oracleCard, parseContext } from "./oracle.fixture";

const RAT_COLONY_TEXT =
    "This creature gets +1/+0 for each other Rat you control.\nA deck can have any number of cards named Rat Colony.";

const ratColony = () =>
    compileCard(
        oracleCard({
            name: "Rat Colony",
            manaCost: "{1}{B}",
            typeLine: "Creature — Rat",
            oracleText: RAT_COLONY_TEXT,
            power: "2",
            toughness: "1",
        })
    );

describe("a deck can have any number of copies — golden (CR 113.6n)", () => {
    it("Rat Colony compiles whole and declares the ability", () => {
        const outcome = ratColony();
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        const { compiledStaticEffects, ...rest } = outcome.definition;
        expect(compiledStaticEffects).toHaveLength(1);
        expect(sortKeys(rest)).toEqual(
            sortKeys({
                name: "Rat Colony",
                types: ["Creature"],
                subtypes: ["Rat"],
                manaCost: { X: 1, B: 1 },
                power: 2,
                toughness: 1,
                oracleText: RAT_COLONY_TEXT,
                deckConstructionAbility: "any-number-of-copies",
            })
        );
    });

    it("the line on a sorcery is no gap: Dragon's Approach keeps only its other one", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Dragon's Approach",
                manaCost: "{2}{R}",
                typeLine: "Sorcery",
                oracleText:
                    "Dragon's Approach deals 3 damage to each opponent. You may exile this spell and four cards named Dragon's Approach from your graveyard. If you do, search your library for a Dragon creature card, put it onto the battlefield, then shuffle.\nA deck can have any number of cards named Dragon's Approach.",
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("unparsed");
        if (outcome.state !== "unparsed") return;
        const fragments = outcome.gaps.map((g) => g.fragment);
        expect(fragments).toHaveLength(1);
        expect(fragments[0]).not.toContain("A deck can have");
    });
});

describe("a deck can have any number of copies — deck legality", () => {
    const legality = (
        ability: CardDefinition["deckConstructionAbility"],
        printId?: string
    ) => {
        const id = "00000000-0000-4000-8000-000000014789";
        const def = {
            id,
            name: "Swarm Test Rat",
            rarity: "common",
            manaCost: { B: 1 },
            types: ["Creature"],
            subtypes: ["Rat"],
            power: 1,
            toughness: 1,
            ...(ability && { deckConstructionAbility: ability }),
        } as CardDefinition;
        return withTemporaryDefinition(def, () => {
            const resolve = makeResolveCardFromRows(
                new Map(
                    printId === undefined
                        ? []
                        : [
                              [
                                  printId,
                                  {
                                      printId,
                                      cardId: id,
                                      set: "lea",
                                      rarity: "common",
                                  },
                              ],
                          ]
                ) as never
            );
            const { reasons } = validateDeck(
                {
                    cards: Array.from({ length: 60 }, () => ({
                        cardId: printId ?? id,
                        cardName: def.name,
                    })),
                },
                "old-school",
                resolve
            );
            return reasons.map((r) => r.code).includes("copy-limit");
        });
    };

    it.each([
        ["its own printing", undefined],
        ["a reprint's row", "swarm-print"],
    ])("sixty copies pass the copy limit by %s", (_, printId) => {
        expect(legality("any-number-of-copies", printId)).toBe(false);
        expect(legality(undefined, printId)).toBe(true);
        expect(legality("can-be-your-commander", printId)).toBe(true);
    });
});

describe("a deck can have any number of copies — refusals", () => {
    it.each([
        `A deck can have up to seven cards named ${SELF_MARKER}.`,
        "A deck can have any number of cards named Rat Colony.",
        `A deck can have any number of cards named ${SELF_MARKER} you own.`,
    ])("refuses %s", (line) => {
        expect(staticSlot.run(line, parseContext()).ok).toBe(false);
    });
});
