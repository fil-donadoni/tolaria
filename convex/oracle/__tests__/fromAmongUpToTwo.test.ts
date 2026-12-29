// "Look at the top N cards of your library. [You may] put up to two <kind>
// cards from among them onto the battlefield [tapped]. Put the rest …" — the
// PLURAL pick out of a looked-at window (`lookDistribute` with `take: 2`).
//
//  1. GOLDENS — the five corpus cards that print it, one per kind of card.
//  2. REFUSALS — the neighbours this rule must NOT read.
//  3. ENGINE — two, one or no card enters, and the rest are bottomed.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const spell = (
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string
) => {
    const outcome = compileCard(
        oracleCard({
            name,
            manaCost,
            typeLine,
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
    return outcome;
};

const PERMANENT_CARD = [
    "Artifact",
    "Battle",
    "Creature",
    "Enchantment",
    "Land",
    "Planeswalker",
];
const RANDOM_REST =
    "Put the rest on the bottom of your library in a random order.";
const COMPANY =
    "Look at the top six cards of your library. Put up to two creature cards with mana value 3 or less from among them onto the battlefield. Put the rest on the bottom of your library in any order.";

/** The one Op every card of the family compiles to. */
const pick = (look: number, filter: object, extra: object) => ({
    op: "lookDistribute",
    keepTo: "battlefield",
    player: "controller",
    look,
    take: 2,
    filter,
    optional: true,
    ...extra,
});

describe("up to two from among them onto the battlefield — goldens (CR 608.2c, 110.4a)", () => {
    it("Collected Company — the whole definition", () => {
        const outcome = spell(
            "Collected Company",
            "{3}{G}",
            "Instant",
            COMPANY
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(outcome.state !== "unparsed" && outcome.definition).toEqual({
            name: "Collected Company",
            types: ["Instant"],
            manaCost: { X: 3, G: 1 },
            oracleText: COMPANY,
            effects: [pick(6, { type: "Creature", manaValueAtMost: 3 }, {})],
        });
    });

    it.each([
        [
            "Storm the Festival",
            "five",
            "You may put up to two permanent cards with mana value 5 or less from among them onto the battlefield.",
            pick(
                5,
                { type: PERMANENT_CARD, manaValueAtMost: 5 },
                { randomBottom: true }
            ),
        ],
        [
            "United Battlefront",
            "seven",
            "Put up to two noncreature, nonland permanent cards with mana value 3 or less from among them onto the battlefield.",
            pick(
                7,
                {
                    type: PERMANENT_CARD,
                    excludeType: ["Creature", "Land"],
                    manaValueAtMost: 3,
                },
                { randomBottom: true }
            ),
        ],
        [
            "Cartographer's Survey",
            "seven",
            "Put up to two land cards from among them onto the battlefield tapped.",
            pick(7, { type: "Land" }, { tapped: true, randomBottom: true }),
        ],
        [
            "Deploy the Gatewatch",
            "seven",
            "Put up to two planeswalker cards from among them onto the battlefield.",
            pick(7, { type: "Planeswalker" }, { randomBottom: true }),
        ],
    ])("%s", (name, look, sentence, op) => {
        const outcome = spell(
            name,
            "{4}",
            "Sorcery",
            `Look at the top ${look} cards of your library. ${sentence} ${RANDOM_REST}`
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(
            outcome.state !== "unparsed" && outcome.definition.effects
        ).toEqual([op]);
    });
});

describe("refusals (fail-closed)", () => {
    const look = "Look at the top seven cards of your library.";
    it.each([
        // Another pick count.
        `${look} Put any number of land cards from among them onto the battlefield. ${RANDOM_REST}`,
        `${look} Put up to three land cards from among them onto the battlefield. ${RANDOM_REST}`,
        `${look} Put two land cards from among them onto the battlefield. ${RANDOM_REST}`,
        // A bound on the pair, not on each card.
        `${look} Put up to two creature cards with total mana value 6 or less from among them onto the battlefield. ${RANDOM_REST}`,
        // Not a permanent card (CR 110.4a), or no kind named.
        `${look} Put up to two instant cards from among them onto the battlefield. ${RANDOM_REST}`,
        `${look} Put up to two cards from among them onto the battlefield. ${RANDOM_REST}`,
        // Another destination.
        `${look} You may put up to two creature cards from among them into your hand. ${RANDOM_REST}`,
        // A revealed window, or none.
        `Reveal the top seven cards of your library. Put up to two land cards from among them onto the battlefield. ${RANDOM_REST}`,
        `Put up to two land cards from among them onto the battlefield. ${RANDOM_REST}`,
        // No word on where the rest go.
        `${look} Put up to two land cards from among them onto the battlefield.`,
    ])("%s", (text) => {
        expect(spell("Probe", "{4}", "Sorcery", text).state).toBe("unparsed");
    });
});

describe("what enters (CR 608.2c)", () => {
    const testId = (id: string) => `test-up-to-two-${id}`;
    for (const [id, types, generic] of [
        ["small", ["Creature"], 3],
        ["big", ["Creature"], 4],
        ["rock", ["Artifact"], 1],
    ] as const)
        registerTokenDefinition({
            id: testId(id),
            name: `Test ${id}`,
            rarity: "common",
            manaCost: { X: generic },
            types,
            ...(id === "rock" ? {} : { power: 1, toughness: 1 }),
        } as unknown as CardDefinition);

    /** Company resolving over small, big, rock, small, small, rock + one more. */
    const looking = () => {
        const outcome = spell("Probe", "{3}{G}", "Instant", COMPANY);
        if (outcome.state === "unparsed") throw new Error("unparsed");
        registerTokenDefinition({
            ...outcome.definition,
            id: testId("company"),
            rarity: "rare",
        } as unknown as CardDefinition);
        const library = [
            "small",
            "big",
            "rock",
            "small",
            "small",
            "rock",
            "small",
        ].map((kind, i) => ({
            ...makeInstance(testId(kind), {
                id: `l${i}`,
                controllerId: "p1",
                ownerId: "p1",
            }),
            zone: "library" as const,
        }));
        const state = makeState({
            players: [makePlayer("p1", { library }), makePlayer("p2")],
        });
        pushSpell(state, testId("company"), "p1");
        resolveTopOfStack(state);
        return state;
    };
    const ids = (cards: readonly { id: string }[]) => cards.map((c) => c.id);

    it("offers zero to two of the creature cards with mana value 3 or less", () => {
        const head = looking().pendingChoices![0]!;
        expect(head.candidateIds).toEqual(["l0", "l1", "l2", "l3", "l4", "l5"]);
        expect(head.eligibleIds).toEqual(["l0", "l3", "l4"]);
        expect(head.count).toEqual({ min: 0, max: 2 });
    });

    it.each([[["l0", "l3"]], [["l4"]], [[]]])(
        "%j enters, the rest go under the library",
        (picked: string[]) => {
            const state = looking();
            submitChoice(state, picked);
            const [p1] = state.players;
            expect(state.pendingChoices ?? []).toHaveLength(0);
            expect(ids(p1.battlefield)).toEqual(picked);
            expect(p1.library[0]!.id).toBe("l6");
            expect(ids(p1.library).slice(1).sort()).toEqual(
                ["l0", "l1", "l2", "l3", "l4", "l5"].filter(
                    (id) => !picked.includes(id)
                )
            );
        }
    );

    it("a third card, or one the text does not name, is refused", () => {
        const state = looking();
        expect(() => submitChoice(state, ["l0", "l3", "l4"])).toThrow(
            /Select at most 2/
        );
        expect(() => submitChoice(state, ["l1"])).toThrow(
            /not eligible to be kept/
        );
    });
});
