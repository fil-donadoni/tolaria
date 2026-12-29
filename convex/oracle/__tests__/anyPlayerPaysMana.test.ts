// "{T}: Choose a color. Add one mana of that color unless any player pays {N}.
// Activate only as an instant." (CR 605.1a / 608.2d / 118.12a) — Rhystic Cave.
//
// 1. GOLDEN — the real corpus row compiled whole.
// 2. REFUSALS — each neighbouring sentence stays `unparsed` (ADR 0105 § 2).

import { describe, expect, it } from "vitest";
import { colorChoiceModes } from "../../cards/abilities/chooseColor";
import type { EffectOp } from "../../cards/types";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const CAVE_TEXT =
    "{T}: Choose a color. Add one mana of that color unless any player pays {1}. Activate only as an instant.";

const compileLand = (oracleText: string) =>
    compileCard(
        oracleCard({
            name: "Rhystic Cave",
            manaCost: "",
            typeLine: "Land",
            power: undefined,
            toughness: undefined,
            oracleText,
        })
    );

/** The definition Rhystic Cave compiles to, its payment and mana cost legs
 *  open. */
const expected = (oracleText: string, payment: object, paid: string) => ({
    name: "Rhystic Cave",
    types: ["Land"],
    oracleText,
    activatedAbilities: [
        {
            id: "rhystic-cave-mana",
            oracleText,
            cost: { tap: true },
            useStack: false,
            instantSpeedOnly: true,
            effects: [
                {
                    op: "optionChoice",
                    player: "controller",
                    prompt: "Choose a color",
                    modes: colorChoiceModes((color): EffectOp[] => [
                        {
                            op: "mayPay",
                            player: "any-player",
                            cost: { mana: payment },
                            prompt: `Pay ${paid}? If no player does, {${color}} is added.`,
                            bind: "$anyPlayerPaid",
                        },
                        {
                            op: "if",
                            predicate: { not: { binding: "$anyPlayerPaid" } },
                            then: [{ op: "addMana", mana: { [color]: 1 } }],
                        },
                    ]),
                },
            ],
        },
    ],
});

describe("one mana of a chosen color unless any player pays (CR 118.12a)", () => {
    it.each([
        ["{1}", { X: 1 }],
        ["{2}{U}", { X: 2, U: 1 }],
    ])(
        "the color, the offer of %s to every player, then the mana",
        (paid, payment) => {
            const text = CAVE_TEXT.replace("{1}", paid);
            const outcome = compileLand(text);
            expect(outcome.state).toBe("ready");
            if (outcome.state !== "ready") return;
            expect(sortKeys(outcome.definition)).toEqual(
                sortKeys(expected(text, payment, paid))
            );
        }
    );
});

describe("one mana of a chosen color unless any player pays — refusals", () => {
    it.each([
        ["no instant-speed rider", " Activate only as an instant.", ""],
        ["another rider", "as an instant", "once each turn"],
        ["another payer", "any player pays", "an opponent pays"],
        ["a life payment", "pays {1}", "pays 5 life"],
        ["a payment no one announced", "pays {1}", "pays {X}"],
        ["another amount of mana", "Add one mana", "Add two mana"],
        ["mana nobody chose the color of", "Choose a color. ", ""],
        ["the condition reversed", "unless any", "if any"],
        ["a cost beyond {T} and mana", "{T}:", "{T}, Sacrifice this land:"],
        ["no {T}", "{T}:", "{1}:"],
    ])("%s stays unparsed", (_label, from, to) => {
        expect(CAVE_TEXT).toContain(from);
        expect(compileLand(CAVE_TEXT.replace(from, to)).state).toBe("unparsed");
    });
});
