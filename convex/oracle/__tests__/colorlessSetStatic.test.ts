// "<set> are colorless" (CR 105.3 / 105.2c / 613.1e, issue #14430): the layer-5
// colour SET to no colour, over a described set of permanents or over every
// object in every zone ("All cards that aren't on the battlefield, spells, and
// permanents", CR 109.2a / 109.2b).
//
//  1. GOLDEN — each real corpus card printing the form, the whole Compiled
//     Definition compared.
//  2. REFUSALS — the neighbours the frame must not read, fail-closed.
//  3. EXPANSION — the descriptor rebuilds into the engine's `color-set`.

import { describe, expect, it } from "vitest";
import { expandCompiledStatics } from "../../cards/compiledStatics";
import type { CardDefinition } from "../../cards/types";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const THRAN_LENS = oracleCard({
    name: "Thran Lens",
    manaCost: "{2}",
    typeLine: "Artifact",
    power: undefined,
    toughness: undefined,
    oracleText: "All permanents are colorless.",
});

const GHOSTFLAME_SLIVER = oracleCard({
    name: "Ghostflame Sliver",
    manaCost: "{B}{R}",
    typeLine: "Creature — Sliver",
    power: "2",
    toughness: "2",
    oracleText: "All Slivers are colorless.",
});

const MYCOSYNTH_LATTICE = oracleCard({
    name: "Mycosynth Lattice",
    manaCost: "{6}",
    typeLine: "Artifact",
    power: undefined,
    toughness: undefined,
    oracleText:
        "All permanents are artifacts in addition to their other types.\nAll cards that aren't on the battlefield, spells, and permanents are colorless.\nPlayers may spend mana as though it were mana of any color.",
});

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome;
}

function unparsed(oracleText: string): boolean {
    return (
        compileCard(
            oracleCard({
                name: "Test Lens",
                manaCost: "{2}",
                typeLine: "Artifact",
                power: undefined,
                toughness: undefined,
                oracleText,
            })
        ).state === "unparsed"
    );
}

const ALL_PERMANENTS = {
    types: [
        "Artifact",
        "Battle",
        "Creature",
        "Enchantment",
        "Land",
        "Planeswalker",
    ],
};

describe("<set> are colorless — goldens (CR 105.3 / 613.1e)", () => {
    it("Thran Lens: a colour set to none over every permanent", () => {
        expect(compiled(THRAN_LENS).definition).toEqual({
            name: "Thran Lens",
            types: ["Artifact"],
            manaCost: { X: 2 },
            oracleText: "All permanents are colorless.",
            compiledStaticEffects: [
                { kind: "color-set", filter: ALL_PERMANENTS, colors: [] },
            ],
        });
    });

    it("Ghostflame Sliver: a colour set to none over every Sliver", () => {
        expect(compiled(GHOSTFLAME_SLIVER).definition).toEqual({
            name: "Ghostflame Sliver",
            types: ["Creature"],
            subtypes: ["Sliver"],
            manaCost: { B: 1, R: 1 },
            power: 2,
            toughness: 2,
            oracleText: "All Slivers are colorless.",
            compiledStaticEffects: [
                {
                    kind: "color-set",
                    filter: { types: ["Creature"], subtypes: ["Sliver"] },
                    colors: [],
                },
            ],
        });
    });

    it("Mycosynth Lattice: the every-object set beside the type grant and the each-player fixing (CR 109.2a / 109.2b)", () => {
        expect(compiled(MYCOSYNTH_LATTICE).definition).toEqual({
            name: "Mycosynth Lattice",
            types: ["Artifact"],
            manaCost: { X: 6 },
            oracleText: MYCOSYNTH_LATTICE.oracleText,
            compiledStaticEffects: [
                {
                    kind: "type-add",
                    filter: {
                        types: [
                            "Artifact",
                            "Battle",
                            "Creature",
                            "Enchantment",
                            "Land",
                            "Planeswalker",
                        ],
                    },
                    types: ["Artifact"],
                },
                { kind: "color-set", appliesTo: "every-object", colors: [] },
                {
                    kind: "mana-substitution",
                    breadth: "any-color",
                    grantee: "each-player",
                },
            ],
        });
    });
});

describe("<set> are colorless — refusals (fail-closed)", () => {
    it.each([
        // A colour, not colourlessness: another form.
        "All permanents are blue.",
        // A singular subject is not a set.
        "Target creature is colorless.",
        // The every-object subject with another colour word: Painter's
        // Servant's form, read by nothing here.
        "All cards that aren't on the battlefield, spells, and permanents are blue.",
        // The every-object subject narrowed: another description.
        "All cards that aren't on the battlefield and spells are colorless.",
        // A duration or condition after the predicate is another form.
        "All permanents are colorless until end of turn.",
    ])("%s", (line) => {
        expect(unparsed(line)).toBe(true);
    });
});

describe("<set> are colorless — expansion (CR 105.3)", () => {
    function staticEffects(card: OracleCard) {
        const definition = expandCompiledStatics(
            compiled(card).definition as unknown as CardDefinition
        );
        return definition.staticEffects ?? [];
    }

    it("the every-object descriptor is an every-zone `color-set` with no colour", () => {
        const set = staticEffects(MYCOSYNTH_LATTICE).find(
            (effect) => effect.kind === "color-set"
        );
        expect(set).toMatchObject({
            kind: "color-set",
            colors: [],
            affectsEveryZone: true,
        });
    });

    it("a described set's `color-set` stays on the battlefield", () => {
        const [set] = staticEffects(THRAN_LENS);
        expect(set).toMatchObject({ kind: "color-set", colors: [] });
        expect(set).not.toHaveProperty("affectsEveryZone");
    });

    it("the fixing descriptor is the engine's `mana-substitution`, every player", () => {
        const fixing = staticEffects(MYCOSYNTH_LATTICE).find(
            (effect) => effect.kind === "mana-substitution"
        );
        expect(fixing).toEqual({
            kind: "mana-substitution",
            breadth: "any-color",
            grantee: "each-player",
        });
    });
});
