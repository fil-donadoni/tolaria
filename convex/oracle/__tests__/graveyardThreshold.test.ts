// Threshold — the graveyard count behind an intervening-if and in front of a
// static ability (CR 207.2c, CR 603.4, CR 611.3a; issue #10360).
//
// Threshold is an ability word (CR 207.2c): no rules meaning of its own, it
// heads the count "there are seven or more cards in your graveyard". Two
// placements of that count, each pinned four ways:
//
//  1. GOLDEN fixtures — real corpus cards compiled whole (or a real corpus line
//     when the rest of its card is another gap's).
//  2. REFUSALS — the neighbours the rules must NOT read.
//  3. ENGINE — the compiled trigger gate reads the ability controller's
//     graveyard as it would trigger and again as it resolves (CR 603.4).
//  4. ENGINE — the gated statics: the buff, "can't be blocked" (CR 509.1b) and
//     the anthem exist only while the count holds, and survive the wire.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards/catalogue";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import { withTemporaryDefinition } from "../../cards/registry";
import type {
    CompiledTriggeredAbility,
    PermanentView,
    TriggerStateView,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { validateBlockerEligibility } from "../../gre/combat";
import { getEffectivePower } from "../../gre/layers";
import { recomputeContinuousEffects } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

const TIDECALLER_MENTOR: OracleCard = {
    oracleId: "e75e40a5-a9ae-4789-96c1-0e19d1ce59c5",
    name: "Tidecaller Mentor",
    manaCost: "{1}{U}{B}",
    typeLine: "Creature — Rat Wizard",
    oracleText:
        "Menace\nThreshold — When this creature enters, if there are seven or more cards in your graveyard, return up to one target nonland permanent to its owner's hand.",
    power: "3",
    toughness: "3",
    layout: "normal",
};

const NIGHTWHORL_HERMIT: OracleCard = {
    oracleId: "99007c40-1eb5-4c3a-9889-6d12417d8191",
    name: "Nightwhorl Hermit",
    manaCost: "{2}{U}",
    typeLine: "Creature — Rat Rogue",
    oracleText:
        "Vigilance\nThreshold — As long as there are seven or more cards in your graveyard, this creature gets +1/+0 and can't be blocked.",
    power: "1",
    toughness: "4",
    layout: "normal",
};

/** Mind Drill Assailant's Threshold line alone: its "{2}{U/B}: Surveil 1."
 *  line is another gap's. */
const MIND_DRILL_ASSAILANT_THRESHOLD: OracleCard = {
    oracleId: "3b10ab39-3050-475c-af8b-f293794d498c",
    name: "Mind Drill Assailant",
    manaCost: "{2}{U/B}{U/B}",
    typeLine: "Creature — Rat Warlock",
    oracleText:
        "Threshold — As long as there are seven or more cards in your graveyard, this creature gets +3/+0.",
    power: "2",
    toughness: "5",
    layout: "normal",
};

/** Mindwhisker's Threshold line alone: its upkeep surveil is another gap's. */
const MINDWHISKER_THRESHOLD: OracleCard = {
    oracleId: "f823b122-94ac-42ba-b511-9e54d64db112",
    name: "Mindwhisker",
    manaCost: "{2}{U}",
    typeLine: "Creature — Rat Wizard",
    oracleText:
        "Threshold — As long as there are seven or more cards in your graveyard, creatures your opponents control get -1/-0.",
    power: "3",
    toughness: "2",
    layout: "normal",
};

const THRESHOLD = { kind: "graveyard-count", atLeast: 7 } as const;

describe("graveyard count intervening-if — grammar (CR 603.4, CR 404.1)", () => {
    const read = (span: string) => conditionRule.run(span, parseContext());

    it("reads the Threshold count as the controller's graveyard", () => {
        const parsed = read(
            "if there are seven or more cards in your graveyard"
        );
        expect(parsed.ok && parsed.value).toEqual(THRESHOLD);
    });

    it.each([
        ["a numeral", "if there are 7 or more cards in your graveyard"],
        [
            "an opponent's graveyard",
            "if there are seven or more cards in an opponent's graveyard",
        ],
        [
            "a typed count",
            "if there are seven or more creature cards in your graveyard",
        ],
        [
            "a threshold of one",
            "if there are one or more cards in your graveyard",
        ],
        [
            "a second clause",
            "if there are seven or more cards in your graveyard and you control a Rat",
        ],
    ])("refuses %s", (_form, span) => {
        expect(read(span).ok).toBe(false);
    });
});

describe("graveyard count intervening-if — golden fixture", () => {
    it("Tidecaller Mentor — an ETB bounce gated on the count", () => {
        expect(sortKeys(compiled(TIDECALLER_MENTOR))).toEqual(
            sortKeys({
                name: "Tidecaller Mentor",
                types: ["Creature"],
                subtypes: ["Rat", "Wizard"],
                manaCost: { X: 1, U: 1, B: 1 },
                power: 3,
                toughness: 3,
                oracleText: TIDECALLER_MENTOR.oracleText,
                staticAbilities: ["menace"],
                compiledTriggeredAbilities: [
                    {
                        id: "tidecaller-mentor-trigger",
                        oracleText:
                            "Threshold — When this creature enters, if there are seven or more cards in your graveyard, return up to one target nonland permanent to its owner's hand.",
                        head: { kind: "entered", scope: "self" },
                        condition: THRESHOLD,
                        targetRequirement: {
                            type: [
                                "Artifact",
                                "Battle",
                                "Creature",
                                "Enchantment",
                                "Land",
                                "Planeswalker",
                            ],
                            count: { min: 0, max: 1 },
                            excludeTypes: ["Land"],
                        },
                        effects: [
                            {
                                op: "moveZone",
                                target: { target: 0 },
                                to: "hand",
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("the compiled graveyard-count gate (CR 603.4)", () => {
    const descriptor = {
        id: "probe-graveyard-count",
        oracleText: "probe",
        head: { kind: "entered", scope: "self" },
        condition: THRESHOLD,
        effects: [],
    } as unknown as CompiledTriggeredAbility;

    function gateWith(own: number, theirs = 0) {
        const bears = getCardByName("Grizzly Bears")!.id;
        const source = makeInstance(bears, {
            id: "src",
            controllerId: "p1",
            ownerId: "p1",
        });
        const pile = (owner: string, n: number) =>
            Array.from({ length: n }, (_, i) =>
                makeInstance(bears, { id: `${owner}-gy-${i}`, ownerId: owner })
            );
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [source],
                    graveyard: pile("p1", own),
                }),
                makePlayer("p2", { graveyard: pile("p2", theirs) }),
            ],
        });
        // CR 603.4 — the factory folds the same predicate into `matches` (the
        // trigger-time check); `interveningIf` is the resolution-time one.
        return resolveCompiledTrigger(descriptor).interveningIf!(
            { type: "PERMANENT_ENTERED" } as never,
            source as unknown as PermanentView,
            state as unknown as TriggerStateView
        );
    }

    it("is shut at six cards and open at seven", () => {
        expect(gateWith(6)).toBe(false);
        expect(gateWith(7)).toBe(true);
    });

    it("counts the ability controller's graveyard, not an opponent's", () => {
        expect(gateWith(0, 7)).toBe(false);
    });
});

describe("Threshold static — golden fixtures (CR 207.2c, CR 611.3a)", () => {
    it("Nightwhorl Hermit — the gated buff and can't be blocked (CR 509.1b)", () => {
        expect(sortKeys(compiled(NIGHTWHORL_HERMIT))).toEqual(
            sortKeys({
                name: "Nightwhorl Hermit",
                types: ["Creature"],
                subtypes: ["Rat", "Rogue"],
                manaCost: { X: 2, U: 1 },
                power: 1,
                toughness: 4,
                oracleText: NIGHTWHORL_HERMIT.oracleText,
                staticAbilities: ["vigilance"],
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        appliesTo: "self",
                        power: 1,
                        toughness: 0,
                        condition: THRESHOLD,
                    },
                    {
                        kind: "keyword-grant",
                        appliesTo: "self",
                        keyword: "unblockable",
                        condition: THRESHOLD,
                    },
                ],
            })
        );
    });

    it("Mind Drill Assailant's line — the gated self buff alone", () => {
        expect(sortKeys(compiled(MIND_DRILL_ASSAILANT_THRESHOLD))).toEqual(
            sortKeys({
                name: "Mind Drill Assailant",
                types: ["Creature"],
                subtypes: ["Rat", "Warlock"],
                manaCost: {
                    X: 2,
                    hybrid: [
                        ["U", "B"],
                        ["U", "B"],
                    ],
                },
                power: 2,
                toughness: 5,
                oracleText: MIND_DRILL_ASSAILANT_THRESHOLD.oracleText,
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        appliesTo: "self",
                        power: 3,
                        toughness: 0,
                        condition: THRESHOLD,
                    },
                ],
            })
        );
    });

    it("Mindwhisker's line — the anthem over the opponents' creatures, gated", () => {
        expect(compiled(MINDWHISKER_THRESHOLD).compiledStaticEffects).toEqual([
            {
                kind: "pt-buff",
                filter: {
                    types: ["Creature"],
                    controllerRelation: "opponents",
                },
                power: -1,
                toughness: 0,
                condition: THRESHOLD,
            },
        ]);
    });
});

describe("Threshold static — refused neighbours (fail-closed)", () => {
    const state = (text: string) =>
        compileCard({ ...NIGHTWHORL_HERMIT, oracleText: text }).state;

    it.each([
        [
            "a keyword grant beside the buff (its own key)",
            "Threshold — As long as there are seven or more cards in your graveyard, this creature gets +1/+1 and has flying.",
        ],
        [
            "can't block, the blocker-side restriction",
            "Threshold — As long as there are seven or more cards in your graveyard, this creature gets +2/+2 and can't block.",
        ],
        [
            "an attack requirement",
            "Threshold — As long as there are seven or more cards in your graveyard, this creature gets +3/+3 and attacks each combat if able.",
        ],
        [
            "a quoted grant",
            'Threshold — As long as there are seven or more cards in your graveyard, this creature has "When this creature enters, it deals 3 damage to any target."',
        ],
        [
            "a lure",
            "Threshold — As long as there are seven or more cards in your graveyard, all creatures able to block this creature do so.",
        ],
        [
            "another condition behind the ability word",
            "Threshold — As long as you control a Swamp, this creature gets +1/+1.",
        ],
        [
            "the count without the ability word (nobody prints it)",
            "As long as there are seven or more cards in your graveyard, this creature gets +1/+1.",
        ],
        [
            "can't be blocked without the buff",
            "Threshold — As long as there are seven or more cards in your graveyard, this creature can't be blocked.",
        ],
        [
            "a subject that is not the permanent itself",
            "Threshold — As long as there are seven or more cards in your graveyard, target creature gets +1/+0 and can't be blocked.",
        ],
    ])("refuses %s", (_form, text) => {
        expect(state(text)).toBe("unparsed");
    });

    it('refuses the "Then discard a card unless <count>" rider (Shoreline Looter)', () => {
        expect(
            compileCard({
                ...NIGHTWHORL_HERMIT,
                oracleText:
                    "Threshold — Whenever this creature deals combat damage to a player, draw a card. Then discard a card unless there are seven or more cards in your graveyard.",
            }).state
        ).toBe("unparsed");
    });
});

describe("Threshold statics in the engine (CR 611.3a, CR 509.1b)", () => {
    // Built per test, so a refused line reds its own test, not the file.
    const hermit = () => ({
        ...compiled(NIGHTWHORL_HERMIT),
        id: "compiled-nightwhorl-hermit-10360",
        rarity: "common" as const,
    });
    const whisker = () => ({
        ...compiled(MINDWHISKER_THRESHOLD),
        id: "compiled-mindwhisker-10360",
        rarity: "common" as const,
    });
    const bears = getCardByName("Grizzly Bears")!.id;

    function board(source: string, graveyardSize: number) {
        // CR 613.7a — a static ability's effect carries the timestamp of the
        // object it is on; the entry paths stamp one, a hand-built fixture
        // must.
        const permanent = makeInstance(source, {
            id: "source",
            controllerId: "p1",
            ownerId: "p1",
            staticSeq: 1,
        });
        const blocker = makeInstance(bears, {
            id: "blocker",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [permanent],
                    graveyard: Array.from({ length: graveyardSize }, (_, i) =>
                        makeInstance(bears, { id: `gy-${i}`, ownerId: "p1" })
                    ),
                }),
                makePlayer("p2", { battlefield: [blocker] }),
            ],
        });
        recomputeContinuousEffects(state);
        const live = (id: string) =>
            state.players
                .flatMap((p) => p.battlefield)
                .find((c) => c.id === id)!;
        return { state, source: live("source"), blocker: live("blocker") };
    }

    it("Nightwhorl Hermit: blockable and 1 power at six, unblockable and 2 power at seven", () => {
        const card = hermit();
        withTemporaryDefinition(card, () => {
            const six = board(card.id, 6);
            expect(getEffectivePower(six.state, six.source)).toBe(1);
            expect(
                validateBlockerEligibility(
                    six.source,
                    six.blocker,
                    [six.blocker],
                    six.state
                ).eligible
            ).toBe(true);
            const seven = board(card.id, 7);
            expect(getEffectivePower(seven.state, seven.source)).toBe(2);
            expect(
                validateBlockerEligibility(
                    seven.source,
                    seven.blocker,
                    [seven.blocker],
                    seven.state
                ).eligible
            ).toBe(false);
        });
    });

    it("Nightwhorl Hermit wire format: the gated buff and grant survive projectPublicState", () => {
        const card = hermit();
        withTemporaryDefinition(card, () => {
            const { state } = board(card.id, 7);
            const projected = projectPublicState(state, 1, "p2");
            const slim = projected.players[0]?.battlefield.find(
                (c) => c.id === "source"
            );
            expect(slim).toBeDefined();
            expect(getEffectivePower(projected, slim!)).toBe(2);
            expect(slim!.staticAbilities).toContain("unblockable");
        });
    });

    it("Mindwhisker: the opponents' creatures lose a power only at seven", () => {
        const card = whisker();
        withTemporaryDefinition(card, () => {
            const six = board(card.id, 6);
            expect(getEffectivePower(six.state, six.blocker)).toBe(2);
            const seven = board(card.id, 7);
            expect(getEffectivePower(seven.state, seven.blocker)).toBe(1);
            // CR 109.5 — "your opponents": the source's own side is untouched.
            expect(getEffectivePower(seven.state, seven.source)).toBe(3);
        });
    });
});
