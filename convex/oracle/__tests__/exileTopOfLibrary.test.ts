// Exile the top of a library (CR 701.13a) and the impulse-play tail that
// grants the exiled card or cards (CR 601.2 + CR 305.1) — issue #5171.
//
// Three layers:
//
//  1. GOLDENS over real corpus cards: one per impulse window, whole card
//     compiled. The pair is a form the smoke planner reads as covered by its
//     Ops' own tests, so it needs no `GOLDEN_FIXTURES` row.
//  2. The bare exile, probed on a synthetic spell: no corpus card prints a
//     bare "Exile the top N cards of <library>" as its only line.
//  3. REFUSALS — the neighbours these rules do not read stay `unparsed`
//     (fail-closed, ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

function effectsOf(oracleText: string) {
    const outcome = compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{R}",
            typeLine: "Sorcery",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
    if (outcome.state === "unparsed")
        throw new Error(`unparsed: ${JSON.stringify(outcome.gaps)}`);
    return outcome.definition.effects;
}

function expectUnparsed(oracleText: string) {
    const outcome = compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{R}",
            typeLine: "Sorcery",
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
    expect(outcome.state).toBe("unparsed");
}

describe("exile the top of a library — bare exile (CR 701.13a)", () => {
    it("your library, one card", () => {
        expect(effectsOf("Exile the top card of your library.")).toEqual([
            { op: "exileTopOfLibrary", player: "controller", count: 1 },
        ]);
    });

    it("an announced player's library, several cards", () => {
        expect(
            effectsOf("Exile the top three cards of target player's library.")
        ).toEqual([
            { op: "exileTopOfLibrary", player: { target: 0 }, count: 3 },
        ]);
    });
});

describe("exile the top, then play that card (CR 601.2 + CR 305.1)", () => {
    const grant = (window: string) => ({
        op: "grantCastFromExile",
        card: { ref: "$exiled1" },
        player: "controller",
        window,
        includesLand: true,
    });
    const exile = {
        op: "exileTopOfLibrary",
        player: "controller",
        count: 1,
        bindAll: "$exiled1",
    };

    it("trailing 'this turn' window: Dark-Dweller Oracle", () => {
        const outcome = compileCard({
            oracleId: "17917b7a-2b2b-4a96-a21e-10cd91375660",
            name: "Dark-Dweller Oracle",
            manaCost: "{1}{R}",
            typeLine: "Creature — Goblin Shaman",
            oracleText:
                "{1}, Sacrifice a creature: Exile the top card of your library. You may play that card this turn. (You still pay its costs. You can play a land this way only if you have an available land play remaining.)",
            power: "2",
            toughness: "2",
            layout: "normal",
        });
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.activatedAbilities?.[0]?.effects).toEqual([
            exile,
            grant("this-turn"),
        ]);
    });

    it("leading 'until end of turn' window", () => {
        expect(
            effectsOf(
                "Exile the top card of your library. Until end of turn, you may play that card."
            )
        ).toEqual([exile, grant("this-turn")]);
    });

    it("leading 'until the end of your next turn' window: Blazing Crescendo", () => {
        expect(
            effectsOf(
                "Exile the top card of your library. Until the end of your next turn, you may play that card."
            )
        ).toEqual([exile, grant("until-end-of-your-next-turn")]);
    });

    it("'it' names the card as 'that card' does", () => {
        expect(
            effectsOf(
                "Exile the top card of your library. You may play it this turn."
            )
        ).toEqual([exile, grant("this-turn")]);
    });
});

describe("exile the top, then play those cards (CR 601.2 + CR 305.1 + CR 608.2c)", () => {
    const grant = {
        op: "grantCastFromExile",
        card: { ref: "$exiled1" },
        player: "controller",
        window: "until-end-of-your-next-turn",
        includesLand: true,
    };

    it("a printed count: Reckless Impulse", () => {
        expect(
            effectsOf(
                "Exile the top two cards of your library. Until the end of your next turn, you may play those cards."
            )
        ).toEqual([
            {
                op: "exileTopOfLibrary",
                player: "controller",
                count: 2,
                bindAll: "$exiled1",
            },
            grant,
        ]);
    });

    it("the spell's X: Commune with Lava", () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "f4aa0f64-d202-42a1-af62-0e53bbe87782",
                name: "Commune with Lava",
                manaCost: "{X}{R}{R}",
                typeLine: "Instant",
                oracleText:
                    "Exile the top X cards of your library. Until the end of your next turn, you may play those cards.",
                power: undefined,
                toughness: undefined,
            })
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.effects).toEqual([
            {
                op: "exileTopOfLibrary",
                player: "controller",
                count: { X: true },
                bindAll: "$exiled1",
            },
            grant,
        ]);
    });
});

describe("exile the top, then play those cards until your next end step (CR 513.1 + CR 305.1 + CR 608.2c)", () => {
    const spellText =
        "Exile the top two cards of your library. Until your next end step, you may play those cards.";

    it("Questing Druid // Seek the Beast compiles ready, the Adventure granting both cards", () => {
        const outcome = compileCard(
            oracleCard({
                oracleId: "555df32f-f8e9-49af-bc4a-1194ea325a97",
                name: "Questing Druid // Seek the Beast",
                manaCost: "{1}{G} // {1}{R}",
                typeLine: "Creature — Human Druid // Instant — Adventure",
                layout: "adventure",
                power: "1",
                toughness: "1",
                faces: [
                    {
                        name: "Questing Druid",
                        manaCost: "{1}{G}",
                        typeLine: "Creature — Human Druid",
                        oracleText:
                            "Whenever you cast a spell that's white, blue, black, or red, put a +1/+1 counter on this creature.",
                        power: "1",
                        toughness: "1",
                    },
                    {
                        name: "Seek the Beast",
                        manaCost: "{1}{R}",
                        typeLine: "Instant — Adventure",
                        oracleText: spellText,
                    },
                ],
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state !== "ready") return;
        expect(outcome.definition.insetSpell).toEqual({
            kind: "adventure",
            name: "Seek the Beast",
            manaCost: { X: 1, R: 1 },
            types: ["Instant"],
            subtypes: ["Adventure"],
            oracleText: spellText,
            effects: [
                {
                    op: "exileTopOfLibrary",
                    player: "controller",
                    count: 2,
                    bindAll: "$exiled1",
                },
                {
                    op: "grantCastFromExile",
                    card: { ref: "$exiled1" },
                    player: "controller",
                    window: "until-next-end-step",
                    includesLand: true,
                },
            ],
        });
    });
});

describe("exile the top of a library — refusals (fail-closed)", () => {
    it.each([
        // "those cards" is not read in the leading end-of-turn window, nor as
        // "them" in the trailing this-turn one
        "Exile the top two cards of your library. Until end of turn, you may play those cards.",
        "Exile the top two cards of your library. You may play them this turn.",
        // one card exiled, several named
        "Exile the top card of your library. You may play those cards this turn.",
        "Exile the top card of your library. Until the end of your next turn, you may play those cards.",
        // "those cards" with no exile before it
        "Until the end of your next turn, you may play those cards.",
        // a rider the grant does not read
        "Exile the top two cards of your library. Until the end of your next turn, you may play those cards without paying their mana costs.",
        // "that card" after an exile of several cards names no ONE card
        "Exile the top two cards of your library. You may play that card this turn.",
        // the next-end-step window is read only with the plural
        "Exile the top card of your library. You may play that card until your next end step.",
        "Exile the top card of your library. Until your next end step, you may play that card.",
        "Exile the top two cards of your library. Until your next end step, you may play them.",
        // one card exiled, several named
        "Exile the top card of your library. Until your next end step, you may play those cards.",
        // a rider the grant does not read
        "Exile the top two cards of your library. Until your next end step, you may play those cards, and mana of any type can be spent to cast those spells.",
        // a window no Op value names
        "Exile the top two cards of your library. Until your next upkeep, you may play those cards.",
        // "play that card" with no exile before it
        "You may play that card this turn.",
        // two exiles: "that card" is ambiguous between them
        "Exile the top card of your library, then exile the top card of target opponent's library. You may play that card this turn.",
        // an exile that is not of a library's top
        "Exile the top card of your graveyard. You may play that card this turn.",
        // a face-down exile is hidden information the Op does not model
        "Exile the top card of your library face down.",
    ])("%s", (text) => expectUnparsed(text));
});
