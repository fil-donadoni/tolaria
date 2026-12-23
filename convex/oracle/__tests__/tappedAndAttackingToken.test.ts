// "Create a P/T <colour> <Subtype> creature token[ with <keyword>] that's
// tapped and attacking" (CR 508.4, CR 111.1).
//
//  1. GOLDEN — a real corpus card per accepted form: the bare token
//     (Skyknight Vanguard) and the token with a keyword (Falconer Adept). The
//     token enters tapped AND attacking: CR 508.4 puts it into combat without
//     declaring it, and "tapped" is its own word, so both flags are written.
//  2. REFUSALS — the neighbours this rule must not read: the plural "tokens
//     that are tapped and attacking" (no fixture pins it), a token attacking a
//     NAMED player ("… that player", CR 508.4's choice taken away), and a
//     count other than one.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome.definition;
}

function attacker(name: string, oracleText: string): OracleCard {
    return oracleCard({
        oracleId: `test-${name}`,
        name,
        manaCost: "{3}{W}",
        typeLine: "Creature — Human Soldier",
        oracleText,
        power: "2",
        toughness: "3",
    });
}

const ATTACK_TOKEN = (
    subtype: string,
    color: string,
    extra: Record<string, unknown> = {}
) => ({
    op: "createToken",
    token: {
        name: subtype,
        types: ["Creature"],
        subtypes: [subtype],
        power: 1,
        toughness: 1,
        colors: [color],
        entersTapped: true,
        entersAttacking: true,
        ...extra,
    },
    controller: "controller",
});

describe("a token that's tapped and attacking — golden fixtures (CR 508.4)", () => {
    it("the bare token: Skyknight Vanguard", () => {
        const def = compiled({
            oracleId: "9180f77f-c288-4a24-a35d-a16270b3d737",
            name: "Skyknight Vanguard",
            manaCost: "{R}{W}",
            typeLine: "Creature — Human Knight",
            oracleText:
                "Flying\nWhenever this creature attacks, create a 1/1 white Soldier creature token that's tapped and attacking.",
            power: "1",
            toughness: "2",
            layout: "normal",
        });
        const TEXT =
            "Whenever this creature attacks, create a 1/1 white Soldier creature token that's tapped and attacking.";
        expect(sortKeys(def)).toEqual(
            sortKeys({
                name: "Skyknight Vanguard",
                types: ["Creature"],
                subtypes: ["Human", "Knight"],
                manaCost: { W: 1, R: 1 },
                power: 1,
                toughness: 2,
                oracleText: `Flying\n${TEXT}`,
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "skyknight-vanguard-trigger",
                        oracleText: TEXT,
                        head: { kind: "attacks" },
                        effects: [ATTACK_TOKEN("Soldier", "W")],
                    },
                ],
            })
        );
    });

    it("the token with a keyword: Falconer Adept", () => {
        const def = compiled({
            oracleId: "e2106eba-15f5-42b5-b797-6582ae94f3de",
            name: "Falconer Adept",
            manaCost: "{3}{W}",
            typeLine: "Creature — Human Soldier",
            oracleText:
                "Whenever this creature attacks, create a 1/1 white Bird creature token with flying that's tapped and attacking.",
            power: "2",
            toughness: "3",
            layout: "normal",
        });
        expect(sortKeys(def.triggerDescriptors?.[0]?.effects)).toEqual(
            sortKeys([
                ATTACK_TOKEN("Bird", "W", { staticAbilities: ["flying"] }),
            ])
        );
    });
});

describe("a token that's tapped and attacking — refused neighbours", () => {
    const refused = (text: string) =>
        compileCard(attacker("Refused", text)).state;

    it("refuses the plural form (no fixture pins it)", () => {
        expect(
            refused(
                "Whenever this creature attacks, create two 1/1 red Human creature tokens that are tapped and attacking."
            )
        ).toBe("unparsed");
    });

    it("refuses a token attacking a named player", () => {
        expect(
            refused(
                "Whenever this creature attacks, create a 1/1 white Soldier creature token that's tapped and attacking that player."
            )
        ).toBe("unparsed");
    });

    it("refuses a plural count with the singular rider", () => {
        expect(
            refused(
                "Whenever this creature attacks, create two 1/1 white Soldier creature tokens that's tapped and attacking."
            )
        ).toBe("unparsed");
    });
});
