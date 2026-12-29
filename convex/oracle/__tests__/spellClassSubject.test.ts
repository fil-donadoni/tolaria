// A class of spells as the subject of a static (issue #14402), read once by
// `readSpellFilter` (`grammar/shared/spellClass.ts`) behind every frame that
// names one: "can't be countered" (CR 101.2), a cost reduction, a cost increase
// (CR 601.2f) and the floating "this turn" reduction (CR 611.2a).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import type { OracleCard } from "../types";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCostModifiers } from "../../gre/state";
import { spellCounterImmunitySource } from "../../gre/spellCounterImmunity";
import { oracleCard } from "./oracle.fixture";

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const statics = (oracleText: string) =>
    compiled(oracleCard({ name: "Probe", oracleText })).compiledStaticEffects;

const ANARCHOMANCER = oracleCard({
    name: "Goblin Anarchomancer",
    manaCost: "{R}{G}",
    typeLine: "Creature — Goblin Shaman",
    oracleText:
        "Each spell you cast that's red or green costs {1} less to cast.",
});

describe("spell class subject — golden fixtures", () => {
    it("Goblin Anarchomancer, whole: 'each spell … that's <colour> or <colour>'", () => {
        expect(compiled(ANARCHOMANCER)).toEqual({
            name: "Goblin Anarchomancer",
            types: ["Creature"],
            subtypes: ["Goblin", "Shaman"],
            manaCost: { R: 1, G: 1 },
            power: 2,
            toughness: 2,
            oracleText: ANARCHOMANCER.oracleText,
            compiledStaticEffects: [
                {
                    kind: "cost-modifier",
                    spells: { colors: ["R", "G"], controller: "you" },
                    reduction: 1,
                },
            ],
        });
    });

    it.each([
        [
            "two colours: Thornscape Familiar",
            "Red spells and white spells you cast cost {1} less to cast.",
            { spells: { colors: ["R", "W"], controller: "you" }, reduction: 1 },
        ],
        [
            "two creature types: Bosk Banneret",
            "Treefolk spells and Shaman spells you cast cost {1} less to cast.",
            {
                spells: {
                    subtypes: ["Treefolk", "Shaman"],
                    controller: "you",
                },
                reduction: 1,
            },
        ],
        [
            "two colours of one card type: High Seas",
            "Red creature spells and green creature spells cost {1} more to cast.",
            {
                spells: { types: ["Creature"], colors: ["R", "G"] },
                increase: 1,
            },
        ],
        [
            "an enchantment and an artifact type: Danitha Capashen, Paragon",
            "Aura and Equipment spells you cast cost {1} less to cast.",
            {
                spells: { subtypes: ["Aura", "Equipment"], controller: "you" },
                reduction: 1,
            },
        ],
        [
            "a spell type: Long-Forgotten Gohei",
            "Arcane spells you cast cost {1} less to cast.",
            {
                spells: { subtypes: ["Arcane"], controller: "you" },
                reduction: 1,
            },
        ],
        [
            "a coloured increase: Jade Leech",
            "Green spells you cast cost {G} more to cast.",
            {
                spells: { colors: ["G"], controller: "you" },
                increase: { G: 1 },
            },
        ],
    ])("cost modifier — %s", (_label, oracleText, expected) => {
        expect(statics(oracleText)).toEqual([
            { kind: "cost-modifier", ...expected },
        ]);
    });

    it.each([
        [
            "one colour: Allosaurus Shepherd",
            "Green spells you control can't be countered.",
            { colors: ["G"] },
        ],
        [
            "a negated card type: Benevolent Geist",
            "Noncreature spells you control can't be countered.",
            { excludeTypes: ["Creature"] },
        ],
    ])("can't be countered — %s", (_label, oracleText, spells) => {
        expect(statics(oracleText)).toEqual([
            {
                kind: "spell-counter-immunity",
                id: "probe-spell-counter-immunity",
                oracleText,
                spells,
                controlledBy: "controller",
            },
        ]);
    });

    it("one class phrase reads the same behind four frames", () => {
        const phrase = "Red spells and white spells";
        const filter = { colors: ["R", "W"] };
        expect(
            statics(`${phrase} you control can't be countered.`)
        ).toMatchObject([{ spells: filter }]);
        expect(
            statics(`${phrase} you cast cost {1} less to cast.`)
        ).toMatchObject([{ spells: filter, reduction: 1 }]);
        expect(statics(`${phrase} cost {1} more to cast.`)).toMatchObject([
            { spells: filter, increase: 1 },
        ]);
        expect(
            compiled(
                oracleCard({
                    name: "Probe",
                    typeLine: "Sorcery",
                    power: undefined,
                    toughness: undefined,
                    oracleText: `${phrase} you cast this turn cost {1} less to cast.`,
                })
            ).effects
        ).toMatchObject([{ op: "reduceSpellCostThisTurn", filter }]);
    });
});

describe("spell class subject — refused neighbours", () => {
    it.each([
        [
            "a union across two axes: Taigam, Ojutai Master",
            "Instant, sorcery, and Dragon spells you control can't be countered.",
        ],
        [
            "stacked card types, an intersection",
            "Artifact creature spells you cast cost {1} less to cast.",
        ],
        [
            "stacked creature types, an intersection",
            "Elf Warrior spells you control can't be countered.",
        ],
        [
            "a coloured reduction: Edgewalker",
            "Cleric spells you cast cost {W}{B} less to cast.",
        ],
        [
            "a mana-value floor: Krosan Drover",
            "Creature spells you cast with mana value 6 or greater cost {2} less to cast.",
        ],
        [
            "a power floor: Spellbreaker Behemoth",
            "Creature spells you control with power 5 or greater can't be countered.",
        ],
        [
            "colourless: Herald of Kozilek",
            "Colorless spells you cast cost {1} less to cast.",
        ],
        [
            "a trailing condition: Gran-Gran",
            "Noncreature spells you cast cost {1} less to cast as long as there are three or more Lesson cards in your graveyard.",
        ],
        [
            "the plural verb behind 'each'",
            "Each spell you cast that's red or green cost {1} less to cast.",
        ],
        [
            "'both' colours, an intersection",
            "Each spell you cast that's red and green costs {1} less to cast.",
        ],
    ])("%s", (_label, oracleText) => {
        expect(
            compileCard(oracleCard({ name: "Probe", oracleText })).state
        ).toBe("unparsed");
    });
});

// ── Behaviour through the engine's own readers ─────────────────────────────

const asDefinition = (card: OracleCard, id: string): CardDefinition => ({
    ...compiled(card),
    id,
    rarity: "common",
});

const sorcery = (
    id: string,
    manaCost: CardDefinition["manaCost"]
): CardDefinition => ({
    id,
    name: id,
    rarity: "common",
    types: ["Sorcery"],
    manaCost,
});
const RED_GREEN = sorcery("class-red-green", { X: 2, R: 1, G: 1 });
const GREEN = sorcery("class-green", { X: 1, G: 1 });
const BLUE = sorcery("class-blue", { X: 1, U: 1 });

function withDefinitions(defs: CardDefinition[], fn: () => void): void {
    const [head, ...rest] = defs;
    if (head === undefined) return fn();
    withTemporaryDefinition(head, () => withDefinitions(rest, fn));
}

function boardWith(sourceId: string) {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [makeInstance(sourceId, { id: "source" })],
            }),
            makePlayer("p2"),
        ],
    });
}

describe("spell class subject — behaviour", () => {
    it("reduces a spell of both colours once, and only yours (CR 601.2f)", () => {
        const source = asDefinition(ANARCHOMANCER, "class-anarchomancer");
        withDefinitions([source, RED_GREEN, BLUE], () => {
            const state = boardWith(source.id);
            const reduction = (id: string, controllerId: string) =>
                getCostModifiers(
                    state,
                    makeInstance(id, { zone: "hand", controllerId }),
                    "spell"
                ).reductionGeneric;
            expect(reduction(RED_GREEN.id, "p1")).toBe(1);
            expect(reduction(BLUE.id, "p1")).toBe(0);
            expect(reduction(RED_GREEN.id, "p2")).toBe(0);
        });
    });

    it("adds coloured mana to your green spells (CR 601.2f)", () => {
        const source = asDefinition(
            oracleCard({
                name: "Jade Leech",
                oracleText: "Green spells you cast cost {G} more to cast.",
            }),
            "class-jade-leech"
        );
        withDefinitions([source, GREEN, BLUE], () => {
            const state = boardWith(source.id);
            const increase = (id: string) =>
                getCostModifiers(
                    state,
                    makeInstance(id, { zone: "hand", controllerId: "p1" }),
                    "spell"
                ).increase;
            expect(increase(GREEN.id)).toEqual({ G: 1 });
            expect(increase(BLUE.id)).toEqual({});
        });
    });

    it("protects your green spells only (CR 101.2)", () => {
        const source = asDefinition(
            oracleCard({
                name: "Probe",
                oracleText: "Green spells you control can't be countered.",
            }),
            "class-green-shield"
        );
        withDefinitions([source, GREEN, BLUE], () => {
            const state = boardWith(source.id);
            const shieldOf = (id: string, caster: string) =>
                spellCounterImmunitySource(state, pushSpell(state, id, caster));
            expect(shieldOf(GREEN.id, "p1")).toBe("source");
            expect(shieldOf(BLUE.id, "p1")).toBeUndefined();
            expect(shieldOf(GREEN.id, "p2")).toBeUndefined();
        });
    });
});
