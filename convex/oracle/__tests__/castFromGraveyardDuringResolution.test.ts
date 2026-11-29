// Cast from another zone during resolution — the Bloomburrow cluster of issue
// #10359.
//
//  1. GOLDENS, whole card, over the real corpus rows:
//     - "you may cast target <card> from your graveyard without paying its
//       mana cost" + its exile rider (CR 608.2g, CR 118.9, CR 614.1a) — the
//       `castDuringResolution` verb frame, two argument classes: an or-list of
//       types with a mana-value ceiling (Daring Waverider) and one type with
//       none (Torrential Gearhulk);
//     - "Look at twice X cards from the top of your library. Put X cards from
//       among them …" (CR 107.3, CR 401.4) — Stargaze, the scaled window and
//       the "cards from among them" spelling of the take.
//  2. REFUSALS — the neighbours neither rule reads (ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { sortKeys } from "../gates";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const RIDER =
    "If that spell would be put into your graveyard, exile it instead.";

function compile(typeLine: string, oracleText: string, manaCost = "{2}") {
    return compileCard(
        oracleCard({
            name: "Probe",
            manaCost,
            typeLine,
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
}

describe("free graveyard cast during resolution (CR 608.2g, CR 118.9)", () => {
    it("Daring Waverider: an instant or sorcery card with mana value 4 or less", () => {
        const oracleText = `When this creature enters, you may cast target instant or sorcery card with mana value 4 or less from your graveyard without paying its mana cost. ${RIDER}`;
        const outcome = compileCard(
            oracleCard({
                oracleId: "e4d52559-7624-48b2-96ba-e52ada6c507a",
                name: "Daring Waverider",
                manaCost: "{4}{U}{U}",
                typeLine: "Creature — Otter Wizard",
                oracleText,
                power: "4",
                toughness: "4",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Daring Waverider",
                types: ["Creature"],
                subtypes: ["Otter", "Wizard"],
                manaCost: { X: 4, U: 2 },
                power: 4,
                toughness: 4,
                oracleText,
                compiledTriggeredAbilities: [
                    {
                        id: "daring-waverider-trigger",
                        oracleText,
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: {
                            type: ["Instant", "Sorcery"],
                            count: 1,
                            mvFilter: { max: 4 },
                            zone: "graveyard",
                            controller: "you",
                        },
                        effects: [
                            {
                                op: "castDuringResolution",
                                card: { target: 0 },
                                player: "controller",
                                source: "graveyard",
                                free: true,
                                exilesOnResolve: true,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Torrential Gearhulk: one card type, no ceiling", () => {
        const ability = `When this creature enters, you may cast target instant card from your graveyard without paying its mana cost. ${RIDER}`;
        const oracleText = `Flash\n${ability}`;
        const outcome = compileCard(
            oracleCard({
                oracleId: "a6395447-677d-4c39-8eda-2d57e527c94e",
                name: "Torrential Gearhulk",
                manaCost: "{4}{U}{U}",
                typeLine: "Artifact Creature — Construct",
                oracleText,
                power: "5",
                toughness: "6",
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Torrential Gearhulk",
                types: ["Artifact", "Creature"],
                subtypes: ["Construct"],
                manaCost: { X: 4, U: 2 },
                power: 5,
                toughness: 6,
                oracleText,
                staticAbilities: ["flash"],
                compiledTriggeredAbilities: [
                    {
                        id: "torrential-gearhulk-trigger",
                        oracleText: ability,
                        head: { kind: "entered", scope: "self" },
                        targetRequirement: {
                            type: "Instant",
                            count: 1,
                            zone: "graveyard",
                            controller: "you",
                        },
                        effects: [
                            {
                                op: "castDuringResolution",
                                card: { target: 0 },
                                player: "controller",
                                source: "graveyard",
                                free: true,
                                exilesOnResolve: true,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("without the rider the spell is not exiled", () => {
        const outcome = compile(
            "Artifact",
            "{T}: You may cast target sorcery card from your graveyard without paying its mana cost."
        );
        if (outcome.state === "unparsed")
            throw new Error(JSON.stringify(outcome.gaps));
        expect(outcome.definition.activatedAbilities?.[0]?.effects).toEqual([
            {
                op: "castDuringResolution",
                card: { target: 0 },
                player: "controller",
                source: "graveyard",
                free: true,
            },
        ]);
    });
});

describe("a look twice X wide (CR 107.3, CR 401.4)", () => {
    it("Stargaze: twice X looked at, X kept, the rest milled, X life lost", () => {
        const oracleText =
            "Look at twice X cards from the top of your library. Put X cards from among them into your hand and the rest into your graveyard. You lose X life.";
        const outcome = compileCard(
            oracleCard({
                oracleId: "db8b4869-f898-40ad-bbad-62390a02d1b1",
                name: "Stargaze",
                manaCost: "{X}{B}{B}",
                typeLine: "Sorcery",
                oracleText,
                power: undefined,
                toughness: undefined,
            })
        );
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Stargaze",
                types: ["Sorcery"],
                manaCost: { X: "X", B: 2 },
                oracleText,
                effects: [
                    {
                        op: "lookDistribute",
                        keepTo: "hand",
                        player: "controller",
                        look: { scaled: { value: { X: true }, times: 2 } },
                        take: { X: true },
                        destination: "graveyard",
                    },
                    {
                        op: "loseLife",
                        player: "controller",
                        amount: { X: true },
                    },
                ],
            })
        );
    });
});

describe("refused neighbours (ADR 0105 § 2)", () => {
    const refused = (oracleText: string, typeLine = "Artifact") =>
        expect(compile(typeLine, oracleText).state).toBe("unparsed");

    it("a turn-scoped free grant is another effect (Sins of the Past)", () => {
        refused(
            `Until end of turn, you may cast target instant or sorcery card from your graveyard without paying its mana cost. ${RIDER}`,
            "Sorcery"
        );
    });
    it("a rider scoped to the spell's types is another replacement (Scholar of the Lost Trove)", () => {
        refused(
            "{T}: You may cast target instant, sorcery, or artifact card from your graveyard without paying its mana cost. If an instant or sorcery spell cast this way would be put into your graveyard, exile it instead."
        );
    });
    it("a PLAY permission reaches lands, which this frame never casts (CR 305.1)", () => {
        refused(
            "{T}: You may play target Elemental card from your graveyard without paying its mana cost."
        );
        refused(
            "{T}: You may cast target land card from your graveyard without paying its mana cost."
        );
    });
    it("another player's graveyard is not the controller's own", () => {
        refused(
            "{T}: You may cast target instant card from an opponent's graveyard without paying its mana cost."
        );
    });
    it("a paid cast during resolution is not read (Chandra, Acolyte of Flame)", () => {
        refused(
            `{T}: You may cast target instant or sorcery card with mana value 3 or less from your graveyard. ${RIDER}`
        );
    });
    it('"twice X" on a source that announces no {X}', () => {
        refused(
            "{T}: Look at twice X cards from the top of your library. Put X cards from among them into your hand and the rest into your graveyard."
        );
    });
    it("a twice-X window revealed, or of another player's library", () => {
        refused(
            "Reveal twice X cards from the top of your library. Put X cards from among them into your hand and the rest into your graveyard.",
            "Sorcery"
        );
        refused(
            "Look at twice X cards from the top of target player's library. Put X cards from among them into your hand and the rest into your graveyard.",
            "Sorcery"
        );
    });
});
