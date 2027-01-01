// "Look at the top N cards of your library. You may reveal up to K | any
// number of <kind> cards from among them and put them into your hand. Put the
// rest …" and its revealed-window siblings — the PLURAL pick into the hand
// (`lookDistribute` with `take` > 1, `optional: true`).
//
//  1. GOLDENS — one per accepted form, real corpus rows.
//  2. POSITIONS — the shared pick read behind a spell, a trigger and an
//     activated ability.
//  3. REFUSALS — the neighbours this rule must NOT read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const compile = (
    name: string,
    manaCost: string,
    typeLine: string,
    oracleText: string,
    power?: string,
    toughness?: string
) =>
    compileCard(
        oracleCard({ name, manaCost, typeLine, oracleText, power, toughness })
    );

const effectsOf = (outcome: ReturnType<typeof compileCard>) =>
    outcome.state !== "unparsed" ? outcome.definition.effects : outcome;

const LEAD_THE_STAMPEDE =
    "Look at the top five cards of your library. You may reveal any number of creature cards from among them and put the revealed cards into your hand. Put the rest on the bottom of your library in any order.";
const KRUPHIXS_INSIGHT =
    "Reveal the top six cards of your library. Put up to three enchantment cards from among them into your hand and the rest of the revealed cards into your graveyard.";

describe("plural pick from among them into the hand — goldens (CR 608.2c, 701.20a)", () => {
    it("Lead the Stampede — any number, revealed as kept, the whole definition", () => {
        const outcome = compile(
            "Lead the Stampede",
            "{2}{G}",
            "Sorcery",
            LEAD_THE_STAMPEDE
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(outcome.state !== "unparsed" && outcome.definition).toEqual({
            name: "Lead the Stampede",
            types: ["Sorcery"],
            manaCost: { X: 2, G: 1 },
            oracleText: LEAD_THE_STAMPEDE,
            effects: [
                {
                    op: "lookDistribute",
                    keepTo: "hand",
                    player: "controller",
                    look: 5,
                    take: 5,
                    filter: { type: "Creature" },
                    optional: true,
                    reveal: "kept",
                },
            ],
        });
    });

    it("Kruphix's Insight — up to three of a revealed window, rest to the graveyard, the whole definition", () => {
        const outcome = compile(
            "Kruphix's Insight",
            "{2}{G}",
            "Sorcery",
            KRUPHIXS_INSIGHT
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(outcome.state !== "unparsed" && outcome.definition).toEqual({
            name: "Kruphix's Insight",
            types: ["Sorcery"],
            manaCost: { X: 2, G: 1 },
            oracleText: KRUPHIXS_INSIGHT,
            effects: [
                {
                    op: "lookDistribute",
                    keepTo: "hand",
                    player: "controller",
                    look: 6,
                    take: 3,
                    filter: { type: "Enchantment" },
                    optional: true,
                    reveal: "window",
                    destination: "graveyard",
                },
            ],
        });
    });

    it("Pieces of the Puzzle — an and/or kind is the union of its types", () => {
        const outcome = compile(
            "Pieces of the Puzzle",
            "{2}{U}",
            "Sorcery",
            "Reveal the top five cards of your library. Put up to two instant and/or sorcery cards from among them into your hand and the rest into your graveyard."
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(effectsOf(outcome)).toEqual([
            {
                op: "lookDistribute",
                keepTo: "hand",
                player: "controller",
                look: 5,
                take: 2,
                filter: { type: ["Instant", "Sorcery"] },
                optional: true,
                reveal: "window",
                destination: "graveyard",
            },
        ]);
    });

    it("Reality Heist's line — up to two, put them, rest in a random order", () => {
        const outcome = compile(
            "Reality Heist",
            "{5}{U}{U}",
            "Instant",
            "Look at the top seven cards of your library. You may reveal up to two artifact cards from among them and put them into your hand. Put the rest on the bottom of your library in a random order."
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(effectsOf(outcome)).toEqual([
            {
                op: "lookDistribute",
                keepTo: "hand",
                player: "controller",
                look: 7,
                take: 2,
                filter: { type: "Artifact" },
                optional: true,
                reveal: "kept",
                randomBottom: true,
            },
        ]);
    });
});

describe("the plural pick behind three positions", () => {
    const PICK = {
        op: "lookDistribute",
        keepTo: "hand",
        player: "controller",
        optional: true,
        reveal: "kept",
        randomBottom: true,
    };

    it("spell — Forging the Anchor", () => {
        const outcome = compile(
            "Forging the Anchor",
            "{2}{U}",
            "Sorcery",
            "Look at the top five cards of your library. You may reveal any number of artifact cards from among them and put the revealed cards into your hand. Put the rest on the bottom of your library in a random order."
        );
        expect(effectsOf(outcome)).toEqual([
            { ...PICK, look: 5, take: 5, filter: { type: "Artifact" } },
        ]);
    });

    it("triggered — Pictures of Spider-Man's enters trigger", () => {
        const outcome = compile(
            "Pictures of Spider-Man",
            "{2}{G}",
            "Artifact",
            'When this artifact enters, look at the top five cards of your library. You may reveal up to two creature cards from among them and put them into your hand. Put the rest on the bottom of your library in a random order.\n{1}, {T}, Sacrifice this artifact: Create a Treasure token. (It\'s an artifact with "{T}, Sacrifice this token: Add one mana of any color.")'
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(
            outcome.state !== "unparsed" &&
                outcome.definition.triggerDescriptors?.[0]?.effects
        ).toEqual([
            { ...PICK, look: 5, take: 2, filter: { type: "Creature" } },
        ]);
    });

    it("activated — Tazri's ability, a subtype and/or list", () => {
        const outcome = compile(
            "Tazri, Beacon of Unity",
            "{4}{W}",
            "Legendary Creature — Human Warrior",
            "{2/U}{2/B}{2/R}{2/G}: Look at the top six cards of your library. You may reveal up to two Cleric, Rogue, Warrior, Wizard, and/or Ally cards from among them and put them into your hand. Put the rest on the bottom of your library in a random order.",
            "4",
            "6"
        );
        expect(
            outcome.state !== "unparsed" &&
                outcome.definition.activatedAbilities?.[0]?.effects
        ).toEqual([
            {
                ...PICK,
                look: 6,
                take: 2,
                filter: {
                    subtype: ["Cleric", "Rogue", "Warrior", "Wizard", "Ally"],
                },
            },
        ]);
    });
});

const WINDING_WAY =
    "Choose creature or land. Reveal the top four cards of your library. Put all cards of the chosen type revealed this way into your hand and the rest into your graveyard.";

/** CR 701.20a — every card of `type` in the revealed window to the hand. */
const digAll = (look: number, type: string) => ({
    op: "digMatchingToHand",
    player: "controller",
    look,
    filter: { type },
    destination: "graveyard",
});

describe("all cards of a type revealed this way — goldens (CR 701.20a, 608.2d)", () => {
    it("Winding Way — the chosen type, chosen before the reveal, the whole definition", () => {
        const outcome = compile(
            "Winding Way",
            "{1}{G}",
            "Sorcery",
            WINDING_WAY
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(outcome.state !== "unparsed" && outcome.definition).toEqual({
            name: "Winding Way",
            types: ["Sorcery"],
            manaCost: { X: 1, G: 1 },
            oracleText: WINDING_WAY,
            effects: [
                {
                    op: "optionChoice",
                    prompt: "Choose creature or land (Winding Way).",
                    modes: [
                        {
                            id: "Creature",
                            label: "Creature",
                            effects: [digAll(4, "Creature")],
                        },
                        {
                            id: "Land",
                            label: "Land",
                            effects: [digAll(4, "Land")],
                        },
                    ],
                },
            ],
        });
    });

    it("Mulch — one printed card type", () => {
        const outcome = compile(
            "Mulch",
            "{1}{G}",
            "Sorcery",
            "Reveal the top four cards of your library. Put all land cards revealed this way into your hand and the rest into your graveyard."
        );
        expect(outcome).toMatchObject({ state: "ready" });
        expect(effectsOf(outcome)).toEqual([digAll(4, "Land")]);
    });
});

describe("refusals (fail-closed)", () => {
    const rest =
        "Put the rest on the bottom of your library in a random order.";
    it.each([
        // A count the printed word does not give.
        `Look at the top five cards of your library. You may reveal up to X creature cards from among them and put them into your hand. ${rest}`,
        // A reveal of a window already revealed (CR 701.20a).
        `Reveal the top five cards of your library. You may reveal any number of creature cards from among them and put them into your hand. ${rest}`,
        // A private look's pick that shows nothing it takes.
        "Look at the top five cards of your library. Put up to two creature cards from among them into your hand and the rest into your graveyard.",
        // A supertype the pick's filter does not read (Glacial Revelation).
        "Reveal the top six cards of your library. You may put any number of snow permanent cards from among them into your hand. Put the rest into your graveyard.",
        // One card of each of two kinds, not a plural pick (Kiora).
        "Reveal the top four cards of your library. You may put a creature card and/or a land card from among them into your hand. Put the rest into your graveyard.",
        // A plural pick of milled cards (Transwarp Hub).
        "Mill five cards. You may put up to two artifact cards from among them into your hand.",
        // A plural pick with no window in front of it.
        "You may put up to two artifact cards from among them into your hand.",
        // "the chosen type" with no choice in front of the window.
        "Reveal the top four cards of your library. Put all cards of the chosen type revealed this way into your hand and the rest into your graveyard.",
        // "revealed this way" after a private look (CR 701.20a).
        "Choose creature or land. Look at the top four cards of your library. Put all cards of the chosen type revealed this way into your hand and the rest into your graveyard.",
        "Look at the top four cards of your library. Put all land cards revealed this way into your hand and the rest into your graveyard.",
        // A chosen type whose window is never routed.
        "Choose creature or land. Reveal the top four cards of your library.",
        // A word that is not a card type.
        "Reveal the top four cards of your library. Put all snow cards revealed this way into your hand and the rest into your graveyard.",
    ])("%s", (oracleText) => {
        expect(compile("Probe", "{2}{G}", "Sorcery", oracleText).state).toBe(
            "unparsed"
        );
    });
});
