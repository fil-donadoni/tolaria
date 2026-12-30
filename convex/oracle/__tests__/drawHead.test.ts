// The draw head — "whenever [you / an opponent / a player] draws a card" and
// "when[ever] … draws [your / their] <Nth> card (each turn | in a turn)"
// (`grammar/shared/drawnHead.ts`).
//
// CR 121.1 + CR 121.2 — cards are drawn one at a time, so the plain head fires
// once per card; the ordinal is the drawing player's own tally this turn. CR
// 109.5 + CR 102.2 — the drawer reads as the head's scope, relative to the
// ability's controller, and behind "an opponent" / "a player" it is "that
// player" of the body (`CARD_DRAWN.playerId`).
//
//  1. GOLDENS — real corpus rows, compiled whole and compared with `sortKeys`
//     equality, one per accepted form.
//  2. THE HEAD — each drawer and each ordinal wording read as one head, behind
//     four positions: a battlefield trigger, a graveyard trigger, the second
//     condition of a conjunction, and a granted ability.
//  3. REFUSALS — the neighbours this head must NOT read.
//
// The engine half of the graveyard position is
// `cards/__tests__/drawnHeadFromGraveyard.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { triggerHeadRule } from "../grammar/shared/triggerHead";
import type { OracleCard } from "../types";
import { oracleCard, parseContext } from "./oracle.fixture";

const SCRAWLING_CRAWLER: OracleCard = {
    oracleId: "1d60c80d-9a95-4051-bbf7-02ca51ee1be2",
    name: "Scrawling Crawler",
    manaCost: "{3}",
    typeLine: "Artifact Creature — Phyrexian Construct",
    oracleText:
        "At the beginning of your upkeep, each player draws a card.\nWhenever an opponent draws a card, that player loses 1 life.",
    power: "3",
    toughness: "2",
    layout: "normal",
};

const UNDERWORLD_DREAMS: OracleCard = {
    oracleId: "967cf377-ae26-464d-85ac-8448b5a911f7",
    name: "Underworld Dreams",
    manaCost: "{B}{B}{B}",
    typeLine: "Enchantment",
    oracleText:
        "Whenever an opponent draws a card, this enchantment deals 1 damage to that player.",
    layout: "normal",
};

const LAT_NAM_ADEPT: OracleCard = {
    oracleId: "0d5a1870-6d26-47e7-a86c-f3ff15cb0707",
    name: "Lat-Nam Adept",
    manaCost: "{3}{U}",
    typeLine: "Creature — Human Wizard",
    oracleText:
        "Whenever you draw your second card each turn, put a +1/+1 counter on this creature.",
    power: "3",
    toughness: "3",
    layout: "normal",
};

const SNEAKY_SNACKER: OracleCard = {
    oracleId: "f255492e-4e12-48b4-9c19-8a2a2780a1b7",
    name: "Sneaky Snacker",
    manaCost: "{U}{B}",
    typeLine: "Creature — Faerie Rogue",
    oracleText:
        "Flying\nWhen you draw your third card in a turn, return this card from your graveyard to the battlefield tapped.",
    power: "2",
    toughness: "1",
    layout: "normal",
};

/** Spiteful Visions' draw line alone: its draw-step line is another gap. */
const SPITEFUL_VISIONS_LINE =
    "Whenever a player draws a card, this enchantment deals 1 damage to that player.";

/** Krang's draw line alone: its trigger-doubling static is another gap. */
const KRANG_LINE =
    "Whenever a player draws their second card each turn, put a +1/+1 counter on this creature.";

const CRAWLER_LINE =
    "Whenever an opponent draws a card, that player loses 1 life.";
const DREAMS_LINE = UNDERWORLD_DREAMS.oracleText;
const ADEPT_LINE = LAT_NAM_ADEPT.oracleText;
const SNACKER_LINE =
    "When you draw your third card in a turn, return this card from your graveyard to the battlefield tapped.";

const DRAWER = { ref: "$event.playerId" } as const;
const PLUS_ONE_ON_SOURCE = {
    op: "counters",
    action: "add",
    counter: "+1/+1",
    target: { ref: "$source" },
    count: 1,
} as const;

/** The head a span compiles to, or `null` when the head rule refuses it. */
function head(span: string) {
    const parsed = triggerHeadRule.run(span, parseContext());
    return parsed.ok ? parsed.value : null;
}

function readyDefinition(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(
            `${card.name}: ${outcome.state} ${JSON.stringify(outcome.state === "unparsed" ? outcome.gaps : outcome.reasons)}`
        );
    return sortKeys(outcome.definition);
}

describe("draw head — goldens (CR 121.1 + CR 121.2)", () => {
    it("an opponent's draw: that player loses life (Scrawling Crawler)", () => {
        expect(readyDefinition(SCRAWLING_CRAWLER)).toEqual(
            sortKeys({
                name: "Scrawling Crawler",
                types: ["Artifact", "Creature"],
                subtypes: ["Phyrexian", "Construct"],
                manaCost: { X: 3 },
                power: 3,
                toughness: 2,
                oracleText: SCRAWLING_CRAWLER.oracleText,
                triggerDescriptors: [
                    {
                        id: "scrawling-crawler-trigger",
                        oracleText:
                            "At the beginning of your upkeep, each player draws a card.",
                        head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                        effects: [
                            {
                                op: "forEach",
                                select: { set: "players" },
                                effects: [
                                    {
                                        op: "draw",
                                        player: { ref: "$each" },
                                        count: 1,
                                    },
                                ],
                            },
                        ],
                    },
                    {
                        id: "scrawling-crawler-trigger-2",
                        oracleText: CRAWLER_LINE,
                        head: { kind: "card-drawn", scope: "opponents" },
                        effects: [
                            { op: "loseLife", player: DRAWER, amount: 1 },
                        ],
                    },
                ],
            })
        );
    });

    it("an opponent's draw: damage to that player (Underworld Dreams)", () => {
        expect(readyDefinition(UNDERWORLD_DREAMS)).toEqual(
            sortKeys({
                name: "Underworld Dreams",
                types: ["Enchantment"],
                manaCost: { B: 3 },
                oracleText: DREAMS_LINE,
                triggerDescriptors: [
                    {
                        id: "underworld-dreams-trigger",
                        oracleText: DREAMS_LINE,
                        head: { kind: "card-drawn", scope: "opponents" },
                        effects: [
                            {
                                op: "dealDamage",
                                amount: 1,
                                to: { player: DRAWER },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("your second draw each turn (Lat-Nam Adept)", () => {
        expect(readyDefinition(LAT_NAM_ADEPT)).toEqual(
            sortKeys({
                name: "Lat-Nam Adept",
                types: ["Creature"],
                subtypes: ["Human", "Wizard"],
                manaCost: { X: 3, U: 1 },
                power: 3,
                toughness: 3,
                oracleText: ADEPT_LINE,
                triggerDescriptors: [
                    {
                        id: "lat-nam-adept-trigger",
                        oracleText: ADEPT_LINE,
                        head: {
                            kind: "card-drawn",
                            scope: "your",
                            nthDrawThisTurn: 2,
                        },
                        effects: [PLUS_ONE_ON_SOURCE],
                    },
                ],
            })
        );
    });

    it("your third draw in a turn, from the graveyard (Sneaky Snacker, CR 113.6m)", () => {
        expect(readyDefinition(SNEAKY_SNACKER)).toEqual(
            sortKeys({
                name: "Sneaky Snacker",
                types: ["Creature"],
                subtypes: ["Faerie", "Rogue"],
                manaCost: { U: 1, B: 1 },
                power: 2,
                toughness: 1,
                oracleText: SNEAKY_SNACKER.oracleText,
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "sneaky-snacker-trigger",
                        oracleText: SNACKER_LINE,
                        head: {
                            kind: "card-drawn",
                            scope: "your",
                            nthDrawThisTurn: 3,
                        },
                        zone: "graveyard",
                        effects: [
                            {
                                op: "moveZone",
                                target: { ref: "$source" },
                                to: "battlefield",
                                tapped: true,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it.each([
        [
            "a player's draw: damage to that player (Spiteful Visions)",
            SPITEFUL_VISIONS_LINE,
            { kind: "card-drawn", scope: "each" },
            [{ op: "dealDamage", amount: 1, to: { player: DRAWER } }],
        ],
        [
            "a player's second draw each turn (Krang, the All-Powerful)",
            KRANG_LINE,
            { kind: "card-drawn", scope: "each", nthDrawThisTurn: 2 },
            [PLUS_ONE_ON_SOURCE],
        ],
    ])("%s", (_name, line, expectedHead, effects) => {
        const card = oracleCard({
            typeLine: "Enchantment Creature — Spirit",
            oracleText: line,
        });
        const definition = readyDefinition(card) as {
            triggerDescriptors: unknown[];
        };
        expect(definition.triggerDescriptors).toEqual([
            sortKeys({
                id: "test-card-trigger",
                oracleText: line,
                head: expectedHead,
                effects,
            }),
        ]);
    });
});

describe("draw head — one reader, every drawer and ordinal wording", () => {
    it.each([
        ["Whenever you draw a card", { scope: "you" }],
        ["Whenever an opponent draws a card", { scope: "opponents" }],
        ["Whenever a player draws a card", { scope: "any" }],
        [
            "Whenever you draw your second card each turn",
            { scope: "you", nthDrawThisTurn: 2 },
        ],
        [
            "When you draw your third card in a turn",
            { scope: "you", nthDrawThisTurn: 3 },
        ],
        [
            "Whenever you draw your fifth card each turn",
            { scope: "you", nthDrawThisTurn: 5 },
        ],
        [
            "Whenever an opponent draws their second card each turn",
            { scope: "opponents", nthDrawThisTurn: 2 },
        ],
        [
            "Whenever a player draws their second card each turn",
            { scope: "any", nthDrawThisTurn: 2 },
        ],
    ])("%s", (span, expected) => {
        expect(head(span)).toEqual({ kind: "card-drawn", ...expected });
    });
});

describe("draw head — the shared piece behind every position", () => {
    it("a battlefield trigger: no zone on the descriptor", () => {
        const definition = readyDefinition(LAT_NAM_ADEPT) as {
            triggerDescriptors: { zone?: string }[];
        };
        expect(definition.triggerDescriptors[0]!.zone).toBeUndefined();
    });

    it("a graveyard trigger: the return names the zone (CR 113.6m)", () => {
        const definition = readyDefinition(SNEAKY_SNACKER) as {
            triggerDescriptors: { zone?: string }[];
        };
        expect(definition.triggerDescriptors[0]!.zone).toBe("graveyard");
    });

    it("the second condition of a conjunction (CR 603.1b — Mindless Conscription)", () => {
        expect(
            head(
                "When this enchantment enters and whenever you draw your third card each turn"
            )
        ).toEqual({
            kind: "union",
            heads: [
                expect.objectContaining({ kind: "enters" }),
                { kind: "card-drawn", scope: "you", nthDrawThisTurn: 3 },
            ],
        });
    });

    it("a granted ability, as one half of a conjunction (Astrologian's Planisphere)", () => {
        const outcome = compileCard({
            oracleId: "4dcd0583-cee0-46a6-ba43-93bca5eb0428",
            name: "Astrologian's Planisphere",
            manaCost: "{1}{U}",
            typeLine: "Artifact — Equipment",
            oracleText:
                'Job select (When this Equipment enters, create a 1/1 colorless Hero creature token, then attach this to it.)\nEquipped creature is a Wizard in addition to its other types and has "Whenever you cast a noncreature spell and whenever you draw your third card each turn, put a +1/+1 counter on this creature."\nDiana — Equip {2}',
            layout: "normal",
        });
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        const [granted] = outcome.definition.triggerGrantDescriptors ?? [];
        expect(granted?.head).toEqual({
            kind: "union",
            heads: [
                expect.objectContaining({ kind: "spell-cast" }),
                { kind: "card-drawn", scope: "your", nthDrawThisTurn: 3 },
            ],
        });
    });
});

describe("draw head — refused neighbours (ADR 0105 § 2)", () => {
    it.each([
        // The CARD_DRAWN event carries no characteristic of the card drawn.
        ["a narrowed card", "Whenever you draw a Dragon card"],
        // A turn window is a second gate the head does not carry (Troi).
        ["a turn window", "Whenever you draw a card during an opponent's turn"],
        // An enchanted player is a host relation, no drawer word.
        ["an enchanted player", "Whenever enchanted player draws a card"],
        // "a card" or an ordinal: a count of cards is another head.
        ["a count of cards", "Whenever you draw two cards"],
        // An ordinal past the printed words is no row.
        [
            "an unprinted ordinal word",
            "Whenever you draw your eleventh card each turn",
        ],
    ])("%s: %s", (_form, span) => {
        expect(head(span)).toBeNull();
        expect(
            compileCard(oracleCard({ oracleText: `${span}, you gain 1 life.` }))
                .state
        ).toBe("unparsed");
    });

    it("an Aura returned from the graveyard owes a host the effect leaves open (CR 303.4f)", () => {
        const outcome = compileCard(
            oracleCard({
                typeLine: "Enchantment — Aura",
                oracleText: `Enchant creature\n${SNACKER_LINE}`,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("unparsed");
        expect(JSON.stringify(outcome)).toContain("names no host for an Aura");
    });

    it("the hostless return stays refused behind another head (no fixture there)", () => {
        const outcome = compileCard(
            oracleCard({
                oracleText:
                    "Whenever another creature enters, return this card from your graveyard to the battlefield tapped.",
            })
        );
        expect(outcome.state).toBe("unparsed");
        expect(JSON.stringify(outcome)).toContain("names no host for an Aura");
    });
});
