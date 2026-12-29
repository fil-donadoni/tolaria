// "If a creature card was exiled this way, …" / "For each creature card exiled
// this way, …" / "If it was a creature card, …" and the keyword lines Daybound
// / Nightbound (CR 608.2c, 608.2h, 702.145).
//
//  1. GRAMMAR — a golden per form, beside the golden fixture of Graveyard
//     Trespasser: "it was" (Scavenging Ooze, General's Enforcer), and two
//     gates over one optional exile (Deathgorge Scavenger).
//  2. REFUSALS — neighbours the rule must NOT read.
//  3. ENGINE — the compiled script, resolved: what was exiled decides.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const sorcery = (oracleText: string) =>
    compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{B}",
            typeLine: "Sorcery",
            oracleText,
        })
    );

const IF_ONE =
    "Exile up to one target card from a graveyard. If a creature card was exiled this way, each opponent loses 1 life and you gain 1 life.";
const FOR_EACH =
    "Exile up to two target cards from graveyards. For each creature card exiled this way, each opponent loses 1 life and you gain 1 life.";

const testId = (id: string) => `test-exiled-this-way-${id}`;

function register(id: string, oracleText: string): string {
    const outcome = sorcery(oracleText);
    if (outcome.state === "unparsed") throw new Error("unparsed");
    const defId = testId(id);
    registerTokenDefinition({
        ...outcome.definition,
        id: defId,
        rarity: "common",
    } as unknown as CardDefinition);
    return defId;
}

for (const [id, types] of [
    ["body", ["Creature"]],
    ["land", ["Land"]],
] as const)
    registerTokenDefinition({
        id: testId(id),
        name: `Test ${id}`,
        rarity: "common",
        manaCost: {},
        types,
        ...(id === "body" ? { power: 1, toughness: 1 } : {}),
    } as unknown as CardDefinition);

describe("the keyword lines (CR 702.145)", () => {
    it.each(["Daybound", "Nightbound"])("%s is one static ability", (word) => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe",
                manaCost: "{G}",
                typeLine: "Creature — Werewolf",
                oracleText: word,
                power: "2",
                toughness: "2",
            })
        );
        expect(
            outcome.state !== "unparsed" && outcome.definition.staticAbilities
        ).toEqual([word.toLowerCase()]);
    });
});

/** A gate on the card `bind` exiled. */
const gate = (bind: string, filter: object, then: object[]) => ({
    op: "if",
    predicate: { boundMatchesFilter: { ref: bind }, filter },
    then,
});
const exileInto = (bind: string) => ({
    op: "moveZone",
    target: { target: 0 },
    to: "exile",
    bind,
});
const ANY_GRAVEYARD_CARD = {
    type: "card",
    count: 1,
    zone: "graveyard",
    controller: "any",
};

describe("goldens (CR 608.2c, 608.2h)", () => {
    it("Scavenging Ooze — “If it was a creature card”, two instructions", () => {
        const line =
            "{G}: Exile target card from a graveyard. If it was a creature card, put a +1/+1 counter on this creature and you gain 1 life.";
        const outcome = compileCard(
            oracleCard({
                name: "Scavenging Ooze",
                manaCost: "{1}{G}",
                typeLine: "Creature — Ooze",
                oracleText: line,
                power: "2",
                toughness: "2",
            })
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(outcome.state !== "unparsed" && outcome.definition).toEqual({
            name: "Scavenging Ooze",
            types: ["Creature"],
            subtypes: ["Ooze"],
            manaCost: { X: 1, G: 1 },
            power: 2,
            toughness: 2,
            oracleText: line,
            activatedAbilities: [
                {
                    id: "scavenging-ooze-ability",
                    oracleText: line,
                    cost: { mana: { G: 1 } },
                    useStack: true,
                    targetRequirement: ANY_GRAVEYARD_CARD,
                    effects: [
                        exileInto("$exiled1"),
                        gate("$exiled1", { type: "Creature" }, [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$source" },
                                count: 1,
                            },
                            { op: "gainLife", player: "controller", amount: 1 },
                        ]),
                    ],
                },
            ],
        });
    });

    it("General's Enforcer — “If it was a creature card” makes a token", () => {
        const line =
            "{2}{W}{B}: Exile target card from a graveyard. If it was a creature card, create a 1/1 white Human Soldier creature token.";
        const outcome = compileCard(
            oracleCard({
                name: "General's Enforcer",
                manaCost: "{W}{B}",
                typeLine: "Creature — Human Soldier",
                oracleText: `Legendary Humans you control have indestructible.\n${line}`,
                power: "2",
                toughness: "3",
            })
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(
            outcome.state !== "unparsed" &&
                outcome.definition.activatedAbilities
        ).toEqual([
            {
                id: "general-s-enforcer-ability",
                oracleText: line,
                cost: { mana: { X: 2, W: 1, B: 1 } },
                useStack: true,
                targetRequirement: ANY_GRAVEYARD_CARD,
                effects: [
                    exileInto("$exiled1"),
                    gate("$exiled1", { type: "Creature" }, [
                        {
                            op: "createToken",
                            token: {
                                name: "Human Soldier",
                                types: ["Creature"],
                                subtypes: ["Human", "Soldier"],
                                power: 1,
                                toughness: 1,
                                colors: ["W"],
                            },
                            controller: "controller",
                        },
                    ]),
                ],
            },
        ]);
    });

    it("Deathgorge Scavenger — two gates over one optional exile", () => {
        const line =
            "Whenever this creature enters or attacks, you may exile target card from a graveyard. If a creature card is exiled this way, you gain 2 life. If a noncreature card is exiled this way, this creature gets +1/+1 until end of turn.";
        const outcome = compileCard(
            oracleCard({
                name: "Deathgorge Scavenger",
                manaCost: "{2}{G}",
                typeLine: "Creature — Dinosaur",
                oracleText: line,
                power: "3",
                toughness: "2",
            })
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(
            outcome.state !== "unparsed" &&
                outcome.definition.triggerDescriptors
        ).toEqual([
            {
                id: "deathgorge-scavenger-trigger",
                oracleText: line,
                head: { kind: "enters-or-attacks" },
                targetRequirement: ANY_GRAVEYARD_CARD,
                effects: [
                    {
                        op: "mayPay",
                        player: "controller",
                        prompt: "Exile target card from a graveyard?",
                        bind: "$may1",
                    },
                    {
                        op: "if",
                        predicate: { binding: "$may1" },
                        then: [
                            exileInto("$exiled2"),
                            gate("$exiled2", { type: "Creature" }, [
                                {
                                    op: "gainLife",
                                    player: "controller",
                                    amount: 2,
                                },
                            ]),
                            gate("$exiled2", { excludeType: "Creature" }, [
                                {
                                    op: "pump",
                                    target: { ref: "$source" },
                                    power: 1,
                                    toughness: 1,
                                    duration: { phase: "end-of-turn" },
                                },
                            ]),
                        ],
                    },
                ],
            },
        ]);
    });
});

describe("refusals (fail-closed)", () => {
    it.each([
        // No exile before it.
        "If a creature card was exiled this way, you gain 1 life.",
        "You gain 1 life. If a creature card was exiled this way, you gain 1 life.",
        // Exiled from the battlefield, so not a card in a graveyard.
        "Exile target creature. If a creature card was exiled this way, you gain 1 life.",
        // "If" over two cards would run the effect twice.
        "Exile up to two target cards from graveyards. If a creature card was exiled this way, you gain 1 life.",
        // A second announced target behind the gate.
        "Exile up to one target card from a graveyard. If a creature card was exiled this way, destroy target land.",
        // Another quality than "creature card".
        "Exile up to one target card from a graveyard. If a land card was exiled this way, you gain 1 life.",
        "Exile target card from a graveyard. If it was a land card, you gain 1 life.",
        // Two noncreature wordings no corpus card prints.
        "Exile target card from a graveyard. If it was a noncreature card, you gain 1 life.",
        "Exile target card from a graveyard. If a noncreature card was exiled this way, you gain 1 life.",
        // "It" is not a card a graveyard exile announced.
        "If it was a creature card, you gain 1 life.",
        "Exile target creature. If it was a creature card, you gain 1 life.",
        "Exile up to two target cards from graveyards. If it was a creature card, you gain 1 life.",
        // The other branch of the gate has no reading yet.
        "Exile target card from a graveyard. If it was a creature card, you gain 3 life. Otherwise, you draw a card.",
        // A second gate behind the "for each" form, which already ran per card.
        "Exile up to two target cards from graveyards. For each creature card exiled this way, you gain 1 life. If a noncreature card is exiled this way, you gain 1 life.",
    ])("%s", (text) => {
        expect(sorcery(text).state).toBe("unparsed");
    });
});

describe("what was exiled decides (CR 608.2c, 608.2h)", () => {
    const IF = register("if", IF_ONE);
    const EACH = register("each", FOR_EACH);

    const cast = (
        defId: string,
        mine: string[],
        theirs: string[],
        targets: string[]
    ) => {
        const pile = (owner: string, kinds: string[]) =>
            kinds.map((kind, i) => ({
                ...makeInstance(testId(kind), {
                    id: `${owner}-${kind}${i}`,
                    controllerId: owner,
                    ownerId: owner,
                }),
                zone: "graveyard" as const,
            }));
        const state = makeState({
            players: [
                makePlayer("p1", { graveyard: pile("p1", mine) }),
                makePlayer("p2", { graveyard: pile("p2", theirs) }),
            ],
        });
        pushSpell(
            state,
            defId,
            "p1",
            targets.map((id) => ({
                type: "graveyard-card" as const,
                id,
                playerId: id.slice(0, 2),
            }))
        );
        resolveTopOfStack(state);
        const [p1, p2] = state.players;
        return {
            life: [p1.life, p2.life],
            exiled: [...p1.exile, ...p2.exile].map((c) => c.id),
        };
    };

    it.each([
        ["a creature card", ["body"], ["p2-body0"], [21, 19], ["p2-body0"]],
        ["a land card", ["land"], ["p2-land0"], [20, 20], ["p2-land0"]],
        ["no target", ["body"], [], [20, 20], []],
        ["a target already gone", [], ["p2-body0"], [20, 20], []],
    ] as const)("if — %s", (_, pile, targets, life, exiled) => {
        expect(cast(IF, [], [...pile], [...targets])).toEqual({ life, exiled });
    });

    // CR 608.2h — the second gate reads the same card as the first, and a card
    // that was never exiled is not a noncreature card. Registered inside the
    // test: a rule that stops reading the text reds these rows, not the file.
    const BOTH =
        "Exile up to one target card from a graveyard. If it was a creature card, you gain 1 life. If a noncreature card is exiled this way, each opponent loses 1 life.";
    it.each([
        ["a creature card", ["body"], ["p2-body0"], [21, 20]],
        ["a land card", ["land"], ["p2-land0"], [20, 19]],
        ["no target", ["land"], [], [20, 20]],
    ] as const)("two gates — %s", (kind, pile, targets, life) => {
        const defId = register(`both-${kind}`, BOTH);
        expect(cast(defId, [], [...pile], [...targets]).life).toEqual(life);
    });

    it("for each — two creature cards from two graveyards count twice", () => {
        expect(
            cast(EACH, ["body"], ["body"], ["p1-body0", "p2-body0"])
        ).toEqual({ life: [22, 18], exiled: ["p1-body0", "p2-body0"] });
    });

    it("for each — only the creature card counts, whichever slot it is in", () => {
        for (const targets of [
            ["p2-body0", "p2-land1"],
            ["p2-land1", "p2-body0"],
        ])
            expect(cast(EACH, [], ["body", "land"], targets).life).toEqual([
                21, 19,
            ]);
    });
});
