// "You may play lands and cast spells from the top of your library" as a
// static clause (CR 305.1 land play, CR 601.3 casting permission) — Future
// Sight, Magus of the Future, Experimental Frenzy, One with the Multiverse.
//
//  1. GOLDEN — the sentence reads to `play-from-library-top`, lowers to the
//     two card-level permissions, and compiles whole on a card printing only it.
//  2. CLASSES — "cast <class> spells from the top of your library", one golden
//     per accepted class shape, with and without the land half.
//  3. REFUSALS — the land-only wording (Courser of Kruphix), the pay-life
//     rider (Bolas's Citadel) and classes the filter cannot say.

import { describe, expect, it } from "vitest";
import type { SpellFilter } from "../../cards/filters";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { lowerStaticClause } from "../lowerStatic";
import { oracleCard, parseContext } from "./oracle.fixture";

const SENTENCE =
    "You may play lands and cast spells from the top of your library.";

describe("play lands and cast spells from the top of your library (CR 305.1, CR 601.3)", () => {
    it("the sentence reads to the permission clause", () => {
        const parsed = staticSlot.run(SENTENCE, parseContext());
        expect(parsed.ok).toBe(true);
        if (!parsed.ok || parsed.value.kind !== "static")
            throw new Error("not a static clause");
        expect(parsed.value.clause).toEqual({ kind: "play-from-library-top" });
    });

    it("lowers to the land and spell permissions with no cost replacement", () => {
        expect(
            lowerStaticClause(
                { kind: "play-from-library-top" },
                SENTENCE,
                (suffix) => `x-${suffix}`
            )
        ).toEqual({
            ok: true,
            lowered: { playsFromLibraryTop: { lands: true } },
        });
    });

    it("compiles whole on a card printing only the sentence (Future Sight's line)", () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "93a0e938-b916-47ec-9803-369e885e253c",
                name: "Future Sight",
                manaCost: "{2}{U}{U}{U}",
                typeLine: "Enchantment",
                oracleText: SENTENCE,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        const def = sortKeys(outcome.definition) as Record<string, unknown>;
        expect(def.playsLandsFromTopOfLibrary).toBe(true);
        expect(def.castsSpellsFromTopOfLibrary).toEqual({});
    });

    // [card, printed line, plays lands, filter]
    it.each<[string, string, boolean, SpellFilter]>([
        [
            "Glarb, Calamity's Augur",
            "You may play lands and cast spells with mana value 4 or greater from the top of your library.",
            true,
            { manaValueAtLeast: 4 },
        ],
        [
            "All-You-Can-Eat Buffet",
            "You may play lands and cast creature spells from the top of your library.",
            true,
            { types: "Creature" },
        ],
        [
            "Conspicuous Snoop",
            "You may cast Goblin spells from the top of your library.",
            false,
            { subtypes: "Goblin" },
        ],
        [
            "Precognition Field",
            "You may cast instant and sorcery spells from the top of your library.",
            false,
            { types: ["Instant", "Sorcery"] },
        ],
        [
            "Sigarda, Font of Blessings",
            "You may cast Angel spells and Human spells from the top of your library.",
            false,
            { subtypes: ["Angel", "Human"] },
        ],
        [
            "Madame Web, Clairvoyant",
            "You may cast Spider spells and noncreature spells from the top of your library.",
            false,
            { any: [{ subtypes: "Spider" }, { excludeTypes: "Creature" }] },
        ],
    ])(
        "GOLDEN: %s's class of spells",
        (name, oracleText, lands, spellFilter) => {
            const outcome = compileCard(
                oracleCard({
                    name,
                    manaCost: "{4}",
                    typeLine: "Enchantment",
                    oracleText,
                    power: undefined,
                    toughness: undefined,
                })
            );
            if (outcome.state !== "ready")
                throw new Error(JSON.stringify(outcome));
            expect(sortKeys(outcome.definition)).toEqual(
                sortKeys({
                    name,
                    types: ["Enchantment"],
                    manaCost: { X: 4 },
                    oracleText,
                    ...(lands ? { playsLandsFromTopOfLibrary: true } : {}),
                    castsSpellsFromTopOfLibrary: { spellFilter },
                })
            );
        }
    );

    it("refuses two library-top permissions on one card", () => {
        expect(
            compileCard(
                oracleCard({
                    name: "Two Permissions",
                    manaCost: "{4}",
                    typeLine: "Enchantment",
                    oracleText: `${SENTENCE}\nYou may cast Goblin spells from the top of your library.`,
                    power: undefined,
                    toughness: undefined,
                })
            ).state
        ).toBe("unparsed");
    });

    it.each([
        [
            "land-only wording (Courser of Kruphix)",
            "You may play lands from the top of your library.",
        ],
        [
            "pay-life rider (Bolas's Citadel)",
            "You may play lands and cast spells from the top of your library. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost.",
        ],
        [
            "an opponent's library",
            "You may play lands and cast spells from the top of target opponent's library.",
        ],
        [
            "a power bound (Thundermane Dragon)",
            "You may cast creature spells with power 4 or greater from the top of your library.",
        ],
        [
            "the chosen type (Realmwalker)",
            "You may cast creature spells of the chosen type from the top of your library.",
        ],
        [
            "a class with keywords (Errant and Giada)",
            "You may cast spells with flash or flying from the top of your library.",
        ],
        [
            "a colour class (Mystic Forge)",
            "You may cast artifact spells and colorless spells from the top of your library.",
        ],
        [
            "a supertype (Isu the Abominable)",
            "You may cast snow spells from the top of your library.",
        ],
        [
            "two types on one noun, which are not a union",
            "You may cast artifact creature spells from the top of your library.",
        ],
        [
            "an added cost (Falco Spara)",
            "You may cast spells from the top of your library by removing a counter from a creature you control in addition to paying their other costs.",
        ],
        [
            "a rider (Elsha of the Infinite)",
            "You may cast noncreature spells from the top of your library. If you cast a spell this way, you may cast it as though it had flash.",
        ],
    ])("refuses %s", (_label, line) => {
        expect(staticSlot.run(line, parseContext()).ok).toBe(false);
    });
});
