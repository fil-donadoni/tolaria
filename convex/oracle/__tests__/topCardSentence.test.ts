// The top card of the controller's library as an object the next sentences
// read (CR 701.20, CR 608.2c): optionally revealed, then asked its type, a
// shared creature type or its mana value.
//
//  1. ONE READER — the same run compiles to the same Ops in every slot.
//  2. FORMS — what each accepted form lowers to, beside the whole cards in
//     `grammar/fixtures.ts`.
//  3. REFUSALS — the neighbour of each form.
//
// The Ops run for real in `gre/__tests__/topCardRuns.test.ts`.

import { describe, expect, it } from "vitest";
import type { EffectOp } from "../../cards/types";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const compile = (oracleText: string, typeLine: string) =>
    compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{1}{U}",
            typeLine,
            ...(typeLine.startsWith("Creature")
                ? { power: "1", toughness: "1" }
                : { power: undefined, toughness: undefined }),
            oracleText,
        })
    );
function definitionOf(oracleText: string, typeLine: string) {
    const outcome = compile(oracleText, typeLine);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}
const spell = (text: string) => definitionOf(text, "Sorcery").effects;
const trigger = (text: string) =>
    definitionOf(text, "Creature — Human").triggerDescriptors![0]!.effects;
const activated = (text: string) =>
    definitionOf(text, "Creature — Human").activatedAbilities![0]!.effects;
const refused = (text: string, typeLine = "Creature — Human") =>
    compile(text, typeLine).state === "unparsed";
const opNames = (ops: readonly EffectOp[] | undefined) =>
    (ops ?? []).map((op) => op.op);

const inTheLibrary = (ref: string, type: string | string[]) => ({
    picksMatchFilter: { ref },
    player: "controller",
    zone: "library",
    filter: { type },
});

describe("one reader behind every slot", () => {
    it.each([
        [
            "a mandatory reveal",
            "eveal the top card of your library. If it's an artifact card, draw a card.",
        ],
        [
            "a look and the offer to reveal",
            "ook at the top card of your library. You may reveal that card. If an instant or sorcery card is revealed this way, draw a card.",
        ],
        [
            "an offer to the hand",
            "ook at the top card of your library. If it's a land card, you may reveal it and put it into your hand.",
        ],
    ])("%s", (_name, rest) => {
        const upper = `${rest.startsWith("e") ? "R" : "L"}${rest}`;
        const lower = upper[0]!.toLowerCase() + upper.slice(1);
        const onSpell = spell(upper);
        expect(onSpell).not.toEqual([]);
        for (const other of [
            trigger(`At the beginning of your upkeep, ${lower}`),
            trigger(`Whenever an opponent casts a spell, ${lower}`),
            trigger(`When this creature enters, ${lower}`),
            activated(`{T}: ${upper}`),
        ])
            expect(other).toEqual(onSpell);
    });

    it("an optional reveal, on a spell and at both triggers", () => {
        const run =
            "ou may reveal the top card of your library. If a creature card is revealed this way, draw a card.";
        const onSpell = spell(`Y${run}`);
        expect(opNames(onSpell)).toEqual(["mayPay", "if"]);
        expect(trigger(`At the beginning of your upkeep, y${run}`)).toEqual(
            onSpell
        );
        expect(trigger(`Whenever an opponent casts a spell, y${run}`)).toEqual(
            onSpell
        );
    });
});

describe("what each form lowers to", () => {
    it("a revealed card asked its type gates the effect, and stays on top", () => {
        expect(
            spell(
                "Reveal the top card of your library. If it's a creature or land card, draw a card."
            )
        ).toEqual([
            {
                op: "reveal",
                player: "controller",
                zone: "library",
                count: 1,
                bind: "$window1",
            },
            {
                op: "if",
                predicate: inTheLibrary("$window1", ["Creature", "Land"]),
                then: [{ op: "draw", player: "controller", count: 1 }],
            },
        ]);
    });

    it("a route with no Otherwise leaves the card on top", () => {
        expect(
            spell(
                "Scry 2, then reveal the top card of your library. If it's a creature card, put it into your hand."
            )
        ).toEqual([
            {
                op: "scryReorder",
                player: "controller",
                count: 2,
                destination: "library-bottom",
            },
            {
                op: "revealTopAndRoute",
                player: "controller",
                routes: [{ filter: { type: "Creature" }, to: "hand" }],
                fallback: "stay",
            },
        ]);
    });

    it('"If you do" reads the reveal: an empty library revealed nothing', () => {
        const [, gate] = trigger(
            "At the beginning of your end step, you may reveal the top card of your library. If you do, each opponent loses life equal to that card's mana value."
        )!;
        expect(gate).toMatchObject({
            predicate: { binding: "$may2" },
            then: [
                { op: "reveal", bind: "$window1" },
                {
                    predicate: { picksNonEmpty: { ref: "$window1" } },
                    then: [
                        {
                            op: "loseLife",
                            amount: {
                                sum: {
                                    of: { ref: "$window1" },
                                    read: "manaValue",
                                    zone: "library",
                                    player: "controller",
                                },
                            },
                        },
                    ],
                },
            ],
        });
    });

    it.each([
        "Destroy target creature.",
        "Exile target card from a graveyard.",
        "Target player reveals a card at random from their hand.",
    ])('"that card" is the revealed one, not the object of: %s', (before) => {
        const ops = spell(
            `${before} Reveal the top card of your library. You lose life equal to that card's mana value.`
        )!;
        expect(ops[ops.length - 1]).toMatchObject({
            op: "loseLife",
            amount: {
                sum: {
                    read: "manaValue",
                    zone: "library",
                    player: "controller",
                },
            },
        });
    });

    it("any permanent card is offered to the battlefield, else to the hand", () => {
        const ops = spell(
            "Look at the top card of your library. If it's a permanent card, you may put it onto the battlefield. If you don't put it onto the battlefield, put it into your hand."
        );
        expect(opNames(ops)).toEqual([
            "libraryLook",
            "choice",
            "moveZone",
            "moveZone",
        ]);
        expect(ops![1]).toMatchObject({
            filter: { type: expect.arrayContaining(["Artifact", "Land"]) },
            count: { min: 0, max: 1 },
        });
    });
});

const UPKEEP = "At the beginning of your upkeep, ";
describe("refused neighbours", () => {
    it.each([
        ["a window alone", "{T}: Reveal the top card of your library."],
        ["a look alone", "{T}: Look at the top card of your library."],
        [
            "a reveal the next sentence does not read",
            "{T}: Reveal the top card of your library. Draw a card.",
        ],
        [
            "a step with no window",
            "{T}: If it's a land card, put it into your hand.",
        ],
        [
            "a card only looked at, asked what it is in public",
            `${UPKEEP}look at the top card of your library. If it's a land card, draw a card.`,
        ],
        [
            "a card nobody offered to reveal",
            `${UPKEEP}look at the top card of your library. If an instant card is revealed this way, draw a card.`,
        ],
        [
            "an offer to reveal nothing reads",
            `${UPKEEP}look at the top card of your library. You may reveal that card.`,
        ],
        [
            "a mandatory reveal under 'If you do'",
            `${UPKEEP}reveal the top card of your library. If you do, draw a card.`,
        ],
        [
            "an effect whose pronoun may name the card",
            "{2}: Reveal the top card of your library. If it's a land card, untap this creature and it gets +1/+1 until end of turn.",
        ],
        [
            "a later sentence naming the card put onto the battlefield",
            `${UPKEEP}reveal the top card of your library. If it's a creature card, put it onto the battlefield. That creature gains haste until end of turn.`,
        ],
        [
            "a cast of the card",
            `${UPKEEP}you may reveal the top card of your library. If you do, you may cast that card without paying its mana cost.`,
        ],
        [
            "a characteristic other than the mana value",
            `${UPKEEP}you may reveal the top card of your library. If you do, you gain life equal to that card's power.`,
        ],
        [
            "another player's library",
            `${UPKEEP}look at the top card of target opponent's library. You may reveal that card. If a land card is revealed this way, draw a card.`,
        ],
        [
            "each player's reveal",
            `${UPKEEP}each player reveals the top card of their library. If a land card is revealed this way, draw a card.`,
        ],
        [
            "a fallback naming another move than the offer's",
            "{T}: Look at the top card of your library. If it's a land card, you may reveal it and put it into your hand. If you don't put the card onto the battlefield, put it into your graveyard.",
        ],
        [
            "a comparison with a spell where no spell triggered",
            `${UPKEEP}you may reveal the top card of your library. If you do, counter that spell if it has the same mana value as the revealed card.`,
        ],
        [
            "two stacked types, which a filter would read as either",
            "{T}: Reveal the top card of your library. If it's an artifact creature card, put it into your hand.",
        ],
        [
            "two stacked creature types",
            "{T}: Reveal the top card of your library. If it's an Elf Warrior card, put it into your hand.",
        ],
        [
            "another property than a type or a mana value",
            "Whenever another permanent you control enters, look at the top card of your library. If it shares a card type with that permanent, you may reveal that card and put it into your hand.",
        ],
    ])("%s", (_name, text) => {
        expect(refused(text)).toBe(true);
    });

    it("a creature type shared with a source that is no permanent", () => {
        expect(
            refused(
                "You may look at the top card of your library. If it shares a creature type with this creature, you may reveal it. If you do, draw a card.",
                "Sorcery"
            )
        ).toBe(true);
    });
});
