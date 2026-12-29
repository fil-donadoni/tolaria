// "You may <action>. If you do, <effect>." (CR 118.12): one list of optional
// actions, each leaving evidence that it was paid, in front of any effect the
// grammar reads.
import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";
import {
    OPTIONAL_ACTION_CARDS,
    OPTIONAL_ACTION_GOLDENS,
} from "./optionalActions.fixture";

type Name = keyof typeof OPTIONAL_ACTION_CARDS;
const names = Object.keys(OPTIONAL_ACTION_CARDS) as Name[];
const goldens = Object.keys(OPTIONAL_ACTION_GOLDENS) as Array<
    keyof typeof OPTIONAL_ACTION_GOLDENS
>;

const compiled = (name: Name) =>
    compileCard(oracleCard(OPTIONAL_ACTION_CARDS[name]));

/** An invented card printing `oracleText`, for the shapes no card isolates. */
const probe = (oracleText: string, typeLine = "Creature — Horror") =>
    compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{1}",
            typeLine,
            oracleText,
            ...(typeLine.startsWith("Creature")
                ? {}
                : { power: undefined, toughness: undefined }),
        })
    );

describe("the accepted actions", () => {
    it.each(names)("%s is ready", (name) => {
        expect(compiled(name)).toMatchObject({ state: "ready" });
    });

    it.each(goldens)("%s compiles to its golden definition", (name) => {
        expect(compiled(name)).toMatchObject({ state: "ready" });
        expect((compiled(name) as { definition: unknown }).definition).toEqual(
            OPTIONAL_ACTION_GOLDENS[name]
        );
    });

    it.each([
        "Temur Sabertooth",
        "Redcap Raiders",
        "Raff, Weatherlight Stalwart",
        "Ruin Processor",
        "Sourbread Auntie",
        "Manhole Missile",
    ])("%s has its golden in the fixture registry", (name) => {
        expect(GOLDEN_FIXTURES.some((f) => f.card.name === name)).toBe(true);
    });
});

describe("one reading, at every position", () => {
    const SENTENCE =
        "you may discard a card or sacrifice a land. If you do, draw two cards.";
    const OPENING = `Y${SENTENCE.slice(1)}`;
    /** Every effect list a compiled card holds that offers a payment. */
    const offers = (value: unknown): unknown[] => {
        if (value === null || typeof value !== "object") return [];
        const own =
            Array.isArray(value) &&
            (value[0] as { op?: string } | undefined)?.op === "mayPay"
                ? [value]
                : [];
        return own.length > 0 ? own : Object.values(value).flatMap(offers);
    };
    const spell = probe(OPENING, "Sorcery");

    it.each([
        ["a trigger", `Whenever this creature attacks, ${SENTENCE}`, undefined],
        ["an activated ability", `{2}, {T}: ${OPENING}`, undefined],
        ["a mode", `Choose one —\n• ${OPENING}\n• You gain 3 life.`, "Sorcery"],
    ])("%s reads what a spell reads", (_label, text, typeLine) => {
        const outcome = probe(text, typeLine);
        expect(spell.state).toBe("ready");
        expect(outcome.state).toBe("ready");
        const [expected] = offers(spell);
        expect(expected).toBeDefined();
        expect(offers(outcome)).toEqual([expected]);
    });
});

describe("what stays refused", () => {
    const attack = (rest: string) => `Whenever this creature attacks, ${rest}`;

    it.each([
        // Nothing says the action happened.
        [
            "a tap that may find it tapped",
            attack("you may tap target creature. If you do, draw a card."),
        ],
        [
            "a mill the library may not cover",
            attack("you may mill a card. If you do, draw a card."),
        ],
        [
            "several targets",
            attack(
                "you may destroy up to two target artifacts. If you do, draw a card."
            ),
        ],
        [
            "two announced targets",
            attack(
                "you may destroy target artifact. If you do, destroy target creature."
            ),
        ],
        // "When you do" needs the event, not the choice.
        [
            "a reflexive trigger behind a destruction that may not happen",
            attack(
                "you may destroy target artifact. When you do, draw a card."
            ),
        ],
        [
            "a reflexive trigger behind a draw",
            attack("you may draw a card. When you do, you gain 1 life."),
        ],
        // No such payment.
        [
            "an amount the player chooses",
            attack("you may pay X life. If you do, draw a card."),
        ],
        ["a blight of X", attack("you may blight X. If you do, draw a card.")],
        [
            "three alternatives",
            attack(
                "you may sacrifice an artifact, discard a card, or pay 1 life. If you do, draw a card."
            ),
        ],
        [
            "a count the noun denies",
            attack(
                "you may tap two untapped creature you control. If you do, draw a card."
            ),
        ],
        [
            "a tap that does not say untapped",
            attack(
                "you may tap a creature you control. If you do, draw a card."
            ),
        ],
        // "other than this card" is the exile payment's alone.
        [
            "the exclusion with nothing gated",
            attack(
                "you may exile a creature card other than this card from your graveyard."
            ),
        ],
        [
            "the exclusion on another move",
            attack(
                "you may return a creature card other than this card from your graveyard to your hand. If you do, draw a card."
            ),
        ],
        // An owner's exiled card goes to the graveyard only.
        [
            "a processed card sent elsewhere",
            attack(
                "you may put a card an opponent owns from exile into its owner's hand. If you do, draw a card."
            ),
        ],
        // The option alone, at a site that reads none.
        [
            "an option an activated ability gates nothing with",
            "{T}: You may draw a card.",
        ],
        [
            "a return an activated ability gates nothing with",
            "{T}: You may return another creature you control to its owner's hand.",
        ],
    ])("%s", (_label, text) => {
        expect(probe(text)).toMatchObject({ state: "unparsed" });
    });
});
