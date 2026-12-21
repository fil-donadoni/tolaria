// The SPLIT CARD as one combined definition with two registered half twins
// (CR 709.1–709.4, ADR 0121).
//
// The design makes two claims that pull in opposite directions, and shipping
// either one alone is a silent bug:
//
//   * CR 709.4 — off the stack the card IS its two halves combined, and the
//     combination is DERIVED, never authored. A wrong hand-typed sum is
//     undetectable by anything but a re-derivation.
//   * CR 709.3b — on the stack only the chosen half exists, and it exists as a
//     real definition the registry resolves. A twin nothing can resolve makes
//     the cast unresolvable; a twin the catalogue can SEE makes Wax // Wane two
//     cards for deck legality, the Limited pool and `check:index`, which
//     CR 709.2 forbids.

import { describe, expect, it } from "vitest";
import {
    getAllCardNames,
    getAllCards,
    getAllCatalogueCards,
    getCardByName,
    tryGetCardByName,
    tryGetDefinition,
} from "../index";
import {
    getChooseableCardNames,
    tryGetPlaceableCardByName,
} from "../catalogue";
import { chooseableNamesOf, hasName } from "../cardNames";
import {
    combineSplitManaCosts,
    deriveSplitCombination,
    deriveUnlockedCharacteristics,
    isPermanentSplitCard,
    isSplitCard,
    lockStateDefinitionId,
    lockStateOfDefinitionId,
    offersPrintedCast,
    SPLIT_HALF_SIDES,
    splitHalfDefinitionId,
    splitSideOfDefinitionId,
    type SplitHalfSide,
} from "../splitCard";
import {
    catalogueDefinitions,
    registeredDefinitions,
    residentDefinitionIds,
} from "../registry";
import { registerTestRoom, TEST_ROOM } from "./permanentSplitCard.fixture";
import { getColorsFromCost } from "../colors";
import { manaValue } from "../../gre/constants";
import type { SplitHalf } from "../types";
import { isLegalNamedCard } from "../../gre/pendingChoiceSubmit";
import type { PendingChoice } from "../../gre/state";
import type { GameState } from "../../gre/state";

const CARD = "Stand // Deliver";
const LEFT = "Stand";
const RIGHT = "Deliver";

describe("the two half twins are REGISTERED (CR 709.3b)", () => {
    it("each resolves by its derived id, with that half's own characteristics", () => {
        const parent = getCardByName(CARD);
        const left = tryGetDefinition(splitHalfDefinitionId(parent.id, "left"));
        const right = tryGetDefinition(
            splitHalfDefinitionId(parent.id, "right")
        );
        expect(left?.name).toBe(LEFT);
        expect(right?.name).toBe(RIGHT);
        // CR 709.3b — "the other half's characteristics are treated as though
        // they didn't exist", and neither half's cost is the combined one.
        expect(left!.manaCost).toEqual({ W: 1 });
        expect(right!.manaCost).toEqual({ X: 2, U: 1 });
        expect(left!.types).toEqual(["Instant"]);
        expect(left!.oracleText).not.toContain(RIGHT);
        expect(right!.oracleText).not.toContain("Prevent");
    });

    it("neither twin carries the combined name, cost or type line", () => {
        const parent = getCardByName(CARD);
        for (const side of SPLIT_HALF_SIDES) {
            const twin = tryGetDefinition(
                splitHalfDefinitionId(parent.id, side)
            )!;
            expect(twin.name).not.toBe(parent.name);
            expect(twin.manaCost).not.toEqual(parent.manaCost);
            expect(twin.splitHalves).toBeUndefined();
        }
    });

    it("the twin's art is the PARENT's print, never its own `#` id", () => {
        // Issue #3321 — a `#`-bearing id reaching the Scryfall URL builder
        // truncates at the fragment delimiter into a 404. One card is one
        // printing (CR 709.2 / 111.1).
        const parent = getCardByName(CARD);
        for (const side of SPLIT_HALF_SIDES) {
            const twin = tryGetDefinition(
                splitHalfDefinitionId(parent.id, side)
            )!;
            expect(twin.imagePrintId).toBe(parent.imagePrintId ?? parent.id);
            expect(twin.imagePrintId).not.toContain("#");
        }
    });
});

describe("one card is ONE card (CR 709.2)", () => {
    const parent = getCardByName(CARD);
    const twinIds = SPLIT_HALF_SIDES.map((s) =>
        splitHalfDefinitionId(parent.id, s)
    );

    it("no twin reaches any ENUMERATED population", () => {
        // The populations deck legality, the Limited pool, `check:index` and
        // the deck-builder search index are all built from.
        for (const id of twinIds) {
            expect(getAllCards().some((c) => c.id === id)).toBe(false);
            expect(getAllCatalogueCards().some((c) => c.id === id)).toBe(false);
        }
        expect(getAllCardNames()).toContain(CARD);
        expect(getAllCardNames()).not.toContain(LEFT);
        expect(getAllCardNames()).not.toContain(RIGHT);
    });

    it("a half name is NOT placeable into a zone (CR 709.4)", () => {
        // A scenario spec, cube list or banlist row naming a half binds to
        // nothing: off the stack there is no such object, only the combined
        // card.
        expect(tryGetPlaceableCardByName(LEFT)).toBeNull();
        expect(tryGetPlaceableCardByName(RIGHT)).toBeNull();
        expect(tryGetPlaceableCardByName(CARD)?.name).toBe(CARD);
    });

    it("a half name still RESOLVES, to the twin", () => {
        expect(tryGetCardByName(LEFT)?.id).toBe(twinIds[0]);
        expect(tryGetCardByName(RIGHT)?.id).toBe(twinIds[1]);
    });
});

describe("off the stack the card is its halves COMBINED (CR 709.4)", () => {
    it("is a two-colour card with the summed mana value (CR 709.4b)", () => {
        // The ADR's worked example, and what every tutor, deck-legality check
        // and Bot valuation sees: Stand {W} + Deliver {2}{U} = {2}{W}{U}.
        const card = getCardByName(CARD);
        expect(card.manaCost).toEqual({ X: 2, W: 1, U: 1 });
        expect(manaValue(card.manaCost)).toBe(4);
        expect([...getColorsFromCost(card.manaCost)].sort()).toEqual([
            "U",
            "W",
        ]);
    });

    it("carries every card type on either half (CR 709.4c)", () => {
        const wax = getCardByName("Wax // Wane");
        expect(wax.types).toEqual(["Instant"]);
        // A union, not a concatenation — both halves are Instants and the
        // combined type line says "Instant" once.
        expect(
            deriveSplitCombination([
                { name: "A", types: ["Instant"], oracleText: "" },
                { name: "B", types: ["Sorcery"], oracleText: "" },
            ] as [SplitHalf, SplitHalf]).types
        ).toEqual(["Instant", "Sorcery"]);
    });

    it("sums generic mana out of BOTH of ManaCost's generic slots", () => {
        // `X` doubles as the generic slot when it is a number (`types.ts`), so
        // a combination reading only `generic` would turn Fire {1}{R} + Ice
        // {1}{U} into {U}{R}.
        expect(combineSplitManaCosts({ X: 1, R: 1 }, { X: 1, U: 1 })).toEqual({
            X: 2,
            U: 1,
            R: 1,
        });
        expect(
            combineSplitManaCosts({ X: "X", B: 1 }, { generic: 2, R: 1 })
        ).toEqual({ X: "X", generic: 2, B: 1, R: 1 });
    });

    it("refuses two VARIABLE {X} halves rather than inventing a reading", () => {
        expect(() => combineSplitManaCosts({ X: "X" }, { X: "X" })).toThrow(
            /variable \{X\}/
        );
    });

    it("every shipped split card's combination IS the derivation", () => {
        // The guard that makes ADR 0121 §1 a rule rather than a convention.
        // Duplicated deliberately from `cardDataConformance.test.ts`, which
        // reaches it through MTGJSON: this one holds even for a split card
        // whose home set is not vendored.
        const split = getAllCards().filter((c) => c.splitHalves);
        expect(split.length).toBeGreaterThan(0);
        for (const card of split) {
            const derived = deriveSplitCombination(card.splitHalves!);
            expect({
                name: card.name,
                manaCost: card.manaCost,
                types: card.types,
            }).toEqual({
                name: derived.name,
                manaCost: derived.manaCost,
                types: derived.types,
            });
        }
    });
});

describe("two names, and not both (CR 709.4a)", () => {
    it("the choice domain offers the two HALF names, never the combined one", () => {
        const card = getCardByName(CARD);
        expect(chooseableNamesOf(card)).toEqual([LEFT, RIGHT]);
        const domain = getChooseableCardNames();
        expect(domain).toContain(LEFT);
        expect(domain).toContain(RIGHT);
        expect(domain).not.toContain(CARD);
    });

    it("`hasName` matches either half and never the combined string", () => {
        const card = getCardByName(CARD);
        expect(hasName(card, LEFT)).toBe(true);
        expect(hasName(card, RIGHT)).toBe(true);
        expect(hasName(card, CARD)).toBe(false);
        expect(hasName(card, "Boomerang")).toBe(false);
    });

    it("the SERVER refuses the combined name too — the gate matches the list", () => {
        // A gate that accepted a name the button never offers is the exact
        // asymmetry PR #3302 review finding 4 closed for Adventure. Reachable
        // without a hand-crafted mutation: the Bot's `firstLegalRegisteredName`
        // walks the registry filtered only by `isLegalNamedCard`.
        const head = {
            kind: "name-card",
            playerId: "p1",
            stackItemId: "s1",
            step: 0,
            choiceId: "c1",
        } as unknown as PendingChoice;
        const empty = {} as Pick<GameState, "stagedEntries">;
        expect(isLegalNamedCard(empty, head, LEFT)).toBe(true);
        expect(isLegalNamedCard(empty, head, RIGHT)).toBe(true);
        expect(isLegalNamedCard(empty, head, CARD)).toBe(false);
        // An ordinary card and an Adventure's alternative name are untouched.
        expect(isLegalNamedCard(empty, head, "Boomerang")).toBe(true);
        expect(isLegalNamedCard(empty, head, "Petty Theft")).toBe(true);
        expect(isLegalNamedCard(empty, head, "Brazen Borrower")).toBe(true);
    });

    it("`hasName` still answers CR 715.5 and the ordinary one-name case", () => {
        // One predicate, two rules — the reason it is not `def.name ===`.
        const plain = getCardByName("Boomerang");
        expect(hasName(plain, "Boomerang")).toBe(true);
        expect(hasName(plain, "Stand")).toBe(false);
        const adventurer = getCardByName("Brazen Borrower");
        expect(hasName(adventurer, "Brazen Borrower")).toBe(true);
        expect(hasName(adventurer, "Petty Theft")).toBe(true);
    });
});

describe("a split card offers no printed cast (CR 709.3)", () => {
    it("`offersPrintedCast` is false for it and true for everything else", () => {
        expect(isSplitCard(getCardByName(CARD))).toBe(true);
        expect(offersPrintedCast(getCardByName(CARD))).toBe(false);
        expect(offersPrintedCast(getCardByName("Wax // Wane"))).toBe(false);
        // An adventurer card DOES offer one (CR 715.3), which is the one place
        // the two mechanics differ.
        expect(offersPrintedCast(getCardByName("Brazen Borrower"))).toBe(true);
        expect(offersPrintedCast(getCardByName("Boomerang"))).toBe(true);
        expect(offersPrintedCast(undefined)).toBe(true);
    });
});

// CR 709.5 — a PERMANENT split card's lock state rides the presented
// definition id (ADR 0123 §1). Built on a test Room through the real authoring
// and hydration seams: no Room ships until the last slice.
describe("CR 709.5 — the lock state is the presented definition id", () => {
    registerTestRoom();
    const P = TEST_ROOM.id;
    const halves = TEST_ROOM.splitHalves!;

    it("names each lock state: neither, left, right, and both = the parent", () => {
        expect(lockStateDefinitionId(P, [])).toBe(`${P}#room:`);
        expect(lockStateDefinitionId(P, ["left"])).toBe(`${P}#room:left`);
        expect(lockStateDefinitionId(P, ["right"])).toBe(`${P}#room:right`);
        expect(lockStateDefinitionId(P, ["right", "left"])).toBe(P);
        expect(lockStateOfDefinitionId(`${P}#room:right`)).toEqual({
            parentId: P,
            unlocked: ["right"],
        });
        expect(lockStateOfDefinitionId(`${P}#room:`)).toEqual({
            parentId: P,
            unlocked: [],
        });
        // The stack twin and the parent are not lock-state ids.
        expect(lockStateOfDefinitionId(`${P}#left`)).toBeUndefined();
        expect(lockStateOfDefinitionId(P)).toBeUndefined();
    });

    it("joins the twin namespace without its vocabulary — `splitSideOfDefinitionId` answers undefined", () => {
        for (const id of [`${P}#room:`, `${P}#room:left`, `${P}#room:right`]) {
            expect(splitSideOfDefinitionId(id)).toBeUndefined();
        }
        // The CR 709.3b twin helpers are unaffected.
        expect(splitSideOfDefinitionId(splitHalfDefinitionId(P, "left"))).toBe(
            "left"
        );
        expect(splitSideOfDefinitionId(splitHalfDefinitionId(P, "right"))).toBe(
            "right"
        );
    });

    it("the derivation takes the UNLOCKED set: name, cost and text of exactly those doors", () => {
        const neither = deriveUnlockedCharacteristics(halves, []);
        expect(neither.name).toBe("");
        expect(neither.manaCost).toBeUndefined();
        expect(neither.oracleText).toBe("");
        expect(neither.staticAbilities).toBeUndefined();

        const left = deriveUnlockedCharacteristics(halves, ["left"]);
        expect(left.name).toBe("Test Vestibule");
        expect(left.manaCost).toEqual({ X: 1, W: 1 });
        expect(left.oracleText).toBe("Hexproof");
        expect(left.staticAbilities).toEqual(["hexproof"]);

        const right = deriveUnlockedCharacteristics(halves, ["right"]);
        expect(right.name).toBe("Test Archive");
        expect(right.manaCost).toEqual({ X: 3, U: 1 });
        expect(right.oracleText).toBe("Indestructible");
        expect(right.staticAbilities).toEqual(["indestructible"]);

        // Both unlocked is CR 709.4's combination — the printed card.
        const both = deriveUnlockedCharacteristics(halves, ["right", "left"]);
        expect(both.name).toBe("Test Vestibule // Test Archive");
        expect(both.manaCost).toEqual({ X: 4, W: 1, U: 1 });
        expect(both.staticAbilities).toEqual(["hexproof", "indestructible"]);
        expect(TEST_ROOM.name).toBe(both.name);
        expect(TEST_ROOM.manaCost).toEqual(both.manaCost);
        expect(TEST_ROOM.staticAbilities).toEqual(both.staticAbilities);
    });

    it("types and subtypes are the SHARED type line in all four lock states (CR 709.5a)", () => {
        const states: SplitHalfSide[][] = [
            [],
            ["left"],
            ["right"],
            ["left", "right"],
        ];
        for (const unlocked of states) {
            const derived = deriveUnlockedCharacteristics(halves, unlocked);
            expect(derived.types).toEqual(["Enchantment"]);
            expect(derived.subtypes).toEqual(["Room"]);
        }
        expect(TEST_ROOM.types).toEqual(["Enchantment"]);
        expect(TEST_ROOM.subtypes).toEqual(["Room"]);
    });

    it("the three lock-state definitions are synthesized on lookup, carrying the parent's print", () => {
        const neither = tryGetDefinition(`${P}#room:`)!;
        const left = tryGetDefinition(`${P}#room:left`)!;
        const right = tryGetDefinition(`${P}#room:right`)!;
        expect(neither.id).toBe(`${P}#room:`);
        expect(neither.name).toBe("");
        expect(neither.manaCost).toBeUndefined();
        expect(left.name).toBe("Test Vestibule");
        expect(right.name).toBe("Test Archive");
        for (const def of [neither, left, right]) {
            expect(def.imagePrintId).toBe(TEST_ROOM.imagePrintId ?? P);
            expect(def.imagePrintId).not.toContain("#");
            // A locked door's name is not the object's (CR 709.5), so the
            // CR 709.4a name-choice reader must not see the halves.
            expect(def.splitHalves).toBeUndefined();
        }
        // The same object on a second lookup (memoised, never rebuilt).
        expect(tryGetDefinition(`${P}#room:left`)).toBe(left);
        // An id naming no lock state resolves to nothing.
        expect(tryGetDefinition(`${P}#room:both`)).toBeNull();
    });

    it("no lock-state definition is REGISTERED — absent from every enumerated population", () => {
        tryGetDefinition(`${P}#room:left`);
        const ids = [`${P}#room:`, `${P}#room:left`, `${P}#room:right`];
        const resident = [...residentDefinitionIds()];
        const registered = [...registeredDefinitions()].map((d) => d.id);
        const catalogue = [...catalogueDefinitions()].map((d) => d.id);
        for (const id of ids) {
            expect(resident).not.toContain(id);
            expect(registered).not.toContain(id);
            expect(catalogue).not.toContain(id);
            expect(getAllCards().some((c) => c.id === id)).toBe(false);
        }
    });

    it("an instant/sorcery split card has no lock states (ADR 0121 unchanged)", () => {
        const parent = getCardByName(CARD);
        expect(isPermanentSplitCard(parent)).toBe(false);
        expect(tryGetDefinition(`${parent.id}#room:left`)).toBeNull();
        // CR 709.4c's union and no subtype, exactly as before.
        expect(
            deriveSplitCombination(parent.splitHalves!).subtypes
        ).toBeUndefined();
    });
});
