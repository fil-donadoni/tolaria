// The per-category pick of a revealed window (CR 608.2c, CR 701.20a): the
// Grammar Rule that lowers it to `revealAndCategorize`, one form per category
// axis —
//   - card type (CR 205.2a): "For each card type, you may put a card of that
//     type from among the revealed cards into your hand" (Atraxa, Grand
//     Unifier);
//   - color pair (CR 105.5): "For each color pair, choose a card that's
//     exactly those colors from among them. Put the chosen cards into your
//     hand and the rest …" (Niv-Mizzet Reborn).
//
//  1. GOLDENS — each form's effect body compiled whole.
//  2. REFUSALS — the neighbours the rule does not read.
//  3. BEHAVIOUR — the compiled color-pair script runs through the real
//     interpreter: a category admits exactly its two colours.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import { CARD_TYPES, type CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const PICK =
    "For each card type, you may put a card of that type from among the revealed cards into your hand.";
const REST = "Put the rest on the bottom of your library in a random order.";
const PAIR_PICK =
    "For each color pair, choose a card that's exactly those colors from among them.";
const CHOSEN_REST =
    "Put the chosen cards into your hand and the rest on the bottom of your library in a random order.";
const WINDOW = "Reveal the top ten cards of your library.";

/** CR 105.5 — the ten color pairs, in the rule's order, as compiled. */
const PAIRS: [string, string, string][] = [
    ["White and blue", "W", "U"],
    ["White and black", "W", "B"],
    ["Blue and black", "U", "B"],
    ["Blue and red", "U", "R"],
    ["Black and red", "B", "R"],
    ["Black and green", "B", "G"],
    ["Red and green", "R", "G"],
    ["Red and white", "R", "W"],
    ["Green and white", "G", "W"],
    ["Green and blue", "G", "U"],
];

function sorcery(oracleText: string) {
    return oracleCard({
        name: "Window Test",
        manaCost: "{2}{U}",
        oracleText,
        typeLine: "Sorcery",
        power: undefined,
        toughness: undefined,
    });
}

describe("revealAndCategorize — golden (CR 205.2a, CR 701.20a)", () => {
    it("reveal ten + one pick per card type + the rest in a random order: Atraxa's ETB", () => {
        const text = `Reveal the top ten cards of your library. ${PICK} ${REST}`;
        const outcome = compileCard(sorcery(text));
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Window Test",
                types: ["Sorcery"],
                manaCost: { U: 1, X: 2 },
                oracleText: text,
                effects: [
                    {
                        op: "revealAndCategorize",
                        player: "controller",
                        look: 10,
                        reveal: "window",
                        optional: true,
                        randomBottom: true,
                        categories: CARD_TYPES.map((type) => ({
                            label: type,
                            filter: { type },
                        })),
                        prompt: "Put up to one card of each card type into your hand.",
                    },
                ],
            })
        );
    });
});

describe("revealAndCategorize — golden (CR 105.5, CR 701.20a)", () => {
    it("reveal ten + one choice per color pair + the chosen to hand, the rest in a random order: Niv-Mizzet Reborn's ETB", () => {
        const text = `${WINDOW} ${PAIR_PICK} ${CHOSEN_REST}`;
        const outcome = compileCard(sorcery(text));
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Window Test",
                types: ["Sorcery"],
                manaCost: { U: 1, X: 2 },
                oracleText: text,
                effects: [
                    {
                        // "choose", not "you may": no `optional`.
                        op: "revealAndCategorize",
                        player: "controller",
                        look: 10,
                        reveal: "window",
                        randomBottom: true,
                        categories: PAIRS.map(([label, a, b]) => ({
                            label,
                            filter: {
                                excludeColor: ["W", "U", "B", "R", "G"].filter(
                                    (c) => c !== a && c !== b
                                ),
                                colorCountAtLeast: 2,
                            },
                        })),
                        prompt: "Choose a card of each color pair to put into your hand.",
                    },
                ],
            })
        );
    });
});

describe("revealAndCategorize — refusals (fail-closed)", () => {
    const refused = (text: string) =>
        expect(compileCard(sorcery(text)).state).toBe("unparsed");

    it("a look, not a reveal, has no revealed cards", () =>
        refused(`Look at the top ten cards of your library. ${PICK} ${REST}`));
    it("the pick without a window before it", () => refused(`${PICK} ${REST}`));
    it("the pick without the rest after it", () =>
        refused(`Reveal the top ten cards of your library. ${PICK}`));
    it("the rest in any order, a form no fixture pins", () =>
        refused(
            `Reveal the top ten cards of your library. ${PICK} Put the rest on the bottom of your library in any order.`
        ));
    it("the rest into the graveyard, a form no fixture pins", () =>
        refused(
            `Reveal the top ten cards of your library. ${PICK} Put the rest into your graveyard.`
        ));
    it("a different category list", () =>
        refused(
            `Reveal the top ten cards of your library. For each color, you may put a card of that color from among the revealed cards into your hand. ${REST}`
        ));
    it("a color-pair choice from a window that was only looked at", () =>
        refused(
            `Look at the top ten cards of your library. ${PAIR_PICK} ${CHOSEN_REST}`
        ));
    it("a color-pair choice followed by a rest that leaves the chosen cards nowhere", () =>
        refused(`${WINDOW} ${PAIR_PICK} ${REST}`));
    it("a per-type pick, which already put its cards in the hand, followed by the chosen route", () =>
        refused(`${WINDOW} ${PICK} ${CHOSEN_REST}`));
    it("the chosen route with no choice before it", () =>
        refused(`${WINDOW} ${CHOSEN_REST}`));
    it("the color-pair choice with no window before it", () =>
        refused(`${PAIR_PICK} ${CHOSEN_REST}`));
    it("the chosen route with the rest in any order, a form no fixture pins", () =>
        refused(
            `${WINDOW} ${PAIR_PICK} Put the chosen cards into your hand and the rest on the bottom of your library in any order.`
        ));
    it("an optional color-pair choice, a form no fixture pins", () =>
        refused(
            `${WINDOW} For each color pair, you may choose a card that's exactly those colors from among them. ${CHOSEN_REST}`
        ));
});

describe("revealAndCategorize — color pair behaviour (CR 105.2, CR 105.5)", () => {
    const card = (id: string, manaCost: CardDefinition["manaCost"]) =>
        registerTokenDefinition({
            id,
            name: id,
            rarity: "common",
            manaCost,
            types: ["Instant"],
        });
    card("test-5503-wu", { W: 1, U: 1 });
    card("test-5503-wug", { W: 1, U: 1, G: 1 });
    card("test-5503-w", { W: 2 });
    card("test-5503-colorless", { X: 2 });
    card("test-5503-br", { B: 1, R: 1 });

    it("a category admits only a card that is exactly its two colors", () => {
        const text = `${WINDOW} ${PAIR_PICK} ${CHOSEN_REST}`;
        const outcome = compileCard(sorcery(text));
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        const definition = {
            ...outcome.definition,
            id: "test-5503-niv-window",
            rarity: "common",
        } as unknown as CardDefinition;
        withTemporaryDefinition(definition, () => {
            const library = [
                ["wu", "test-5503-wu"],
                ["wug", "test-5503-wug"],
                ["w", "test-5503-w"],
                ["grey", "test-5503-colorless"],
                ["br", "test-5503-br"],
            ].map(([id, defId]) =>
                makeInstance(defId!, {
                    id,
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "library",
                })
            );
            const state = makeState({
                players: [makePlayer("p1", { library }), makePlayer("p2")],
            });
            pushSpell(state, definition.id, "p1");
            expect(resolveTopOfStack(state)).toBeNull();
            const head = state.pendingChoices![0]!;
            const filled = (head.categories ?? []).filter(
                (c) => c.cardIds.length > 0
            );
            // The three-colour card, the mono-coloured one and the colourless
            // one belong to no pair; each two-colour card to its own only.
            expect(filled).toEqual([
                { label: "White and blue", cardIds: ["wu"] },
                { label: "Black and red", cardIds: ["br"] },
            ]);
            // "choose", not "you may": every fillable pair is filled.
            expect(head.count).toEqual({ min: 2, max: 2 });
        });
    });
});
