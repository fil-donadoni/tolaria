// "The number of permanents you've sacrificed this turn" (CR 701.21a), the
// "if X is three or more" gate over it, and "you lose N life and create …"
// (issue #14319).

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

const CLUE_LINE =
    "When this enchantment enters and at the beginning of your upkeep, you lose 1 life and create a Clue token.";
const ATTACK_LINE =
    "Whenever you attack, put X +1/+1 counters on target attacking creature, where X is the number of permanents you've sacrificed this turn. If X is three or more, that creature gains lifelink until end of turn.";

const enchantment = (oracleText: string, name = "Obsessive Pursuit") =>
    oracleCard({
        name,
        manaCost: "{1}{B}",
        typeLine: "Enchantment",
        power: undefined,
        toughness: undefined,
        oracleText,
    });

const effectsOf = (oracleText: string) => {
    const compiled = compileCard(enchantment(oracleText));
    if (compiled.state !== "ready")
        throw new Error(`${compiled.state}: ${JSON.stringify(compiled)}`);
    return compiled.definition.triggerDescriptors![0]!.effects;
};

const SACRIFICED = { sacrificedThisTurn: { of: "controller" } };

describe("sacrificed-this-turn count (CR 701.21a, CR 608.2h)", () => {
    it("counts the controller's sacrifices and gates lifelink on three", () => {
        expect(sortKeys(effectsOf(ATTACK_LINE))).toEqual(
            sortKeys([
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { target: 0 },
                    count: SACRIFICED,
                },
                {
                    op: "if",
                    predicate: { left: SACRIFICED, op: "ge", right: 3 },
                    then: [
                        {
                            op: "grantAbility",
                            target: { target: 0 },
                            ability: "lifelink",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ])
        );
    });

    // The one corpus card printing the Foods noun keeps an unreadable first
    // line, so no golden fixture clears its form: quarantine, filtered.
    it("narrows the count to Foods (The Vegetable Car)", () => {
        const compiled = compileCard(
            enchantment(
                "At the beginning of your end step, put X +1/+1 counters on target creature you control, where X is the number of Foods you've sacrificed this turn."
            )
        );
        expect(compiled.state).toBe("quarantine");
        expect(JSON.stringify(compiled)).toContain(
            '"count":{"sacrificedThisTurn":{"of":"controller","filter":{"subtype":"Food"}}}'
        );
    });

    it("reads it as damage (Pyre-Sledge Arsonist)", () => {
        const compiled = compileCard(
            oracleCard({
                name: "Pyre-Sledge Arsonist",
                typeLine: "Creature — Human Shaman",
                oracleText:
                    "{1}, {T}: This creature deals X damage to any target, where X is the number of permanents you've sacrificed this turn.",
            })
        );
        expect(compiled.state).toBe("ready");
        expect(JSON.stringify(compiled)).toContain(
            '"amount":{"sacrificedThisTurn":{"of":"controller"}}'
        );
    });

    it.each([
        ["another noun", ATTACK_LINE.replace("permanents", "creatures")],
        [
            "every player's sacrifices",
            ATTACK_LINE.replace("permanents you've", "permanents"),
        ],
        [
            "a threshold on an X counted from the board",
            ATTACK_LINE.replace(
                "permanents you've sacrificed this turn",
                "creatures you control"
            ),
        ],
    ])("refuses %s", (_, text) => {
        expect(compileCard(enchantment(text)).state).toBe("unparsed");
    });
});

describe("lose life and create (CR 608.2c)", () => {
    it("lowers the life loss, then the token (Bitterblossom)", () => {
        const effects = effectsOf(
            "At the beginning of your upkeep, you lose 1 life and create a 1/1 black Faerie Rogue creature token with flying."
        );
        expect(effects!.map((e) => e.op)).toEqual(["loseLife", "createToken"]);
    });

    it("compiles Obsessive Pursuit whole", () => {
        const compiled = compileCard(
            enchantment(`${CLUE_LINE}\n${ATTACK_LINE}`)
        );
        expect(compiled.state).toBe("ready");
    });

    it("refuses another verb behind the life loss", () => {
        expect(
            compileCard(
                enchantment(
                    "At the beginning of your upkeep, you lose 1 life and draw a card."
                )
            ).state
        ).toBe("unparsed");
    });
});
