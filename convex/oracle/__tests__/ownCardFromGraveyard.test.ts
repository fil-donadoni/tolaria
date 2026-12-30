// A graveyard trigger moves its OWN card (CR 603.6c): "When this card is put
// into your graveyard from your library, you may exile it", "… you may put
// it onto the battlefield", "When this artifact is put into a graveyard from
// the battlefield, its owner shuffles it into their library".
//
// The shared piece is the head's antecedent: a self head that put the source
// into a graveyard makes "it" name a card in that graveyard, `$source`, which
// the `moveZone` target shape re-finds there by id (and leaves alone once it
// has moved on, CR 400.7). Three layers:
//
//  1. GOLDEN — the three corpus cards compiled whole.
//  2. POSITIONS — each body behind each head that puts the source into a
//     graveyard: from the library, from the battlefield, from anywhere.
//  3. REFUSALS — the same bodies where no head put the source into a
//     graveyard, another object's card, and the controls the frame does not
//     read.

import { describe, expect, it } from "vitest";
import type { EffectOp } from "../../cards/types";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

const CREEPING_CHILL_TEXT =
    "Creeping Chill deals 3 damage to each opponent and you gain 3 life.\nWhen Creeping Chill is put into your graveyard from your library, you may exile it. If you do, Creeping Chill deals 3 damage to each opponent and you gain 3 life.";
const CREEPING_CHILL_TRIGGER = CREEPING_CHILL_TEXT.split("\n")[1]!;
const NARCOMOEBA_TEXT =
    "Flying\nWhen this card is put into your graveyard from your library, you may put it onto the battlefield.";
const NARCOMOEBA_TRIGGER = NARCOMOEBA_TEXT.split("\n")[1]!;

const DRAIN: EffectOp[] = [
    { op: "dealDamage", amount: 3, to: { player: "opponent" } },
    { op: "gainLife", player: "controller", amount: 3 },
];

function ready(card: Parameters<typeof compileCard>[0]) {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(
            `${card.name} is ${outcome.state}: ${JSON.stringify(
                outcome.state === "unparsed" ? outcome.gaps : outcome.reasons
            )}`
        );
    return outcome.definition;
}

describe("golden — the trigger's own card leaves its graveyard", () => {
    it("Creeping Chill: library head, optional exile, the drain gated on it (CR 603.6c)", () => {
        const definition = ready(
            oracleCard({
                oracleId: "dc0d4e58-db39-4a05-b27c-452180c86d47",
                name: "Creeping Chill",
                manaCost: "{3}{B}",
                typeLine: "Sorcery",
                oracleText: CREEPING_CHILL_TEXT,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Creeping Chill",
                types: ["Sorcery"],
                manaCost: { X: 3, B: 1 },
                oracleText: CREEPING_CHILL_TEXT,
                effects: DRAIN,
                triggerDescriptors: [
                    {
                        id: "creeping-chill-trigger",
                        oracleText: CREEPING_CHILL_TRIGGER,
                        head: { kind: "library-to-graveyard" },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                prompt: "Exile it?",
                                bind: "$may1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$may1" },
                                then: [
                                    {
                                        op: "moveZone",
                                        target: { ref: "$source" },
                                        to: "exile",
                                        bind: "$did2",
                                    },
                                    {
                                        op: "if",
                                        predicate: {
                                            boundMatchesFilter: {
                                                ref: "$did2",
                                            },
                                            filter: {},
                                        },
                                        then: DRAIN,
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Narcomoeba: library head, optional return to the battlefield under its owner (CR 110.2a, CR 113.8)", () => {
        const definition = ready(
            oracleCard({
                oracleId: "dc65bb62-4ba2-4ec1-b3b9-9c51e64cbfc8",
                name: "Narcomoeba",
                manaCost: "{1}{U}",
                typeLine: "Creature — Illusion",
                oracleText: NARCOMOEBA_TEXT,
                power: "1",
                toughness: "1",
            })
        );
        expect(sortKeys(definition)).toEqual(
            sortKeys({
                name: "Narcomoeba",
                types: ["Creature"],
                subtypes: ["Illusion"],
                manaCost: { X: 1, U: 1 },
                power: 1,
                toughness: 1,
                oracleText: NARCOMOEBA_TEXT,
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "narcomoeba-trigger",
                        oracleText: NARCOMOEBA_TRIGGER,
                        head: { kind: "library-to-graveyard" },
                        effects: [
                            {
                                op: "mayPay",
                                player: "controller",
                                prompt: "Put it onto the battlefield?",
                                bind: "$may1",
                            },
                            {
                                op: "if",
                                predicate: { binding: "$may1" },
                                then: [
                                    {
                                        op: "moveZone",
                                        target: { ref: "$source" },
                                        to: "battlefield",
                                    },
                                ],
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Lembas: battlefield head, its owner shuffles it into their library (CR 701.24a)", () => {
        const fixture = GOLDEN_FIXTURES.find((f) => f.card.name === "Lembas");
        expect(fixture).toBeDefined();
        expect(sortKeys(ready(fixture!.card))).toEqual(
            sortKeys(fixture!.expected)
        );
    });
});

/** The heads that put the source itself into a graveyard. */
const HEADS = [
    {
        position: "library to graveyard",
        head: "When this card is put into your graveyard from your library",
        compiled: { kind: "library-to-graveyard" },
    },
    {
        position: "battlefield to graveyard",
        head: "When this creature is put into a graveyard from the battlefield",
        compiled: { kind: "left-to-graveyard", scope: "self" },
    },
    {
        position: "dies",
        head: "When this creature dies",
        compiled: { kind: "died", scope: "self" },
    },
    {
        position: "from anywhere",
        head: "When {self} is put into a graveyard from anywhere",
        compiled: { kind: "graveyard-entry", scope: "self" },
    },
] as const;

/** The bodies that move that card, and what each lowers to. */
const BODIES: readonly {
    readonly body: string;
    readonly ops: (position: string) => EffectOp[];
}[] = [
    {
        body: "exile it",
        ops: () => [
            { op: "moveZone", target: { ref: "$source" }, to: "exile" },
        ],
    },
    {
        // CR 113.8 — fired from the graveyard, the ability's controller is
        // the owner; behind a battlefield departure it is whoever controlled
        // the permanent, who puts it onto the battlefield (CR 110.2a).
        body: "return it to the battlefield",
        ops: (position) => [
            {
                op: "moveZone",
                target: { ref: "$source" },
                to: "battlefield",
                ...(position === "battlefield to graveyard" ||
                position === "dies"
                    ? { controller: "controller" as const }
                    : {}),
            },
        ],
    },
    {
        body: "shuffle it into its owner's library",
        ops: () => [
            {
                op: "moveZone",
                target: { ref: "$source" },
                to: "library",
                bind: "$shuffled1",
            },
            {
                op: "libraryLook",
                action: "shuffle",
                player: { ref: "$shuffled1.owner" },
            },
        ],
    },
    {
        body: "its owner shuffles it into their library",
        ops: () => [
            {
                op: "moveZone",
                target: { ref: "$source" },
                to: "library",
                bind: "$shuffled1",
            },
            {
                op: "libraryLook",
                action: "shuffle",
                player: { ref: "$shuffled1.owner" },
            },
        ],
    },
];

describe("positions — one antecedent behind every head that put the card there", () => {
    for (const { position, head, compiled } of HEADS)
        for (const { body, ops } of BODIES)
            it(`${position}: "${body}" moves $source out of the graveyard`, () => {
                const text = `${head}, ${body}.`;
                const outcome = compileCard(
                    oracleCard({ name: "Probe", oracleText: text })
                );
                expect(outcome.state).not.toBe("unparsed");
                if (outcome.state === "unparsed") return;
                const [trigger] = outcome.definition.triggerDescriptors ?? [];
                expect(trigger?.head).toEqual(compiled);
                expect(sortKeys(trigger?.effects)).toEqual(
                    sortKeys(ops(position))
                );
            });
});

describe("refusals — no head put the card there, or another object", () => {
    const refused = [
        // The source is on the battlefield: no graveyard holds it.
        "When this creature enters, shuffle it into its owner's library.",
        "When this creature enters, exile it.",
        "When this creature enters, return it to the battlefield.",
        // "it" is another object's card, not the trigger's own.
        "Whenever another creature dies, shuffle it into its owner's library.",
        "Whenever a creature you control dies, shuffle it into its owner's library.",
        // A self head calls its card "it": "that card" names no other card.
        "When {self} is put into a graveyard from anywhere, exile that card.",
        "When this card is put into your graveyard from your library, return that card to the battlefield.",
        // An announced object: the frame shuffles only the source's own card.
        "{1}: Shuffle target creature into its owner's library.",
        // CR 110.2a — "under your control" is read on an announced card only.
        "When this creature dies, return it to the battlefield under your control.",
    ];
    for (const text of refused)
        it(text, () => {
            expect(
                compileCard(oracleCard({ name: "Probe", oracleText: text }))
                    .state
            ).toBe("unparsed");
        });

    it("the resolving spell's \"Shuffle {self} into its owner's library\" keeps its own reader", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe",
                typeLine: "Instant",
                power: undefined,
                toughness: undefined,
                oracleText:
                    "Draw a card. Shuffle Probe into its owner's library.",
            })
        );
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        expect(outcome.definition.effects).toContainEqual({
            op: "shuffleSelfIntoLibrary",
        });
    });
});
