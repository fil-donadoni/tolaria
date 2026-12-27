// CR 701.68a / 118.8b — "As an additional cost to cast this spell, you may
// blight N" and its linked "if this spell's additional cost was paid" (issue
// #14307). Goldens are real corpus cards; every neighbour the rules must not
// read is pinned as a refusal.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { activationCostRule } from "../grammar/shared/cost";
import {
    kickedConditionRule,
    kickedTriggerConditionRule,
} from "../grammar/shared/condition";
import { oracleCard } from "./oracle.fixture";

const LINE = "As an additional cost to cast this spell, you may blight 1.";
const REMINDER = "(You may put a -1/-1 counter on a creature you control.)";
const HEX_BODY =
    "Destroy target creature with mana value 2 or less. If this spell's additional cost was paid, you gain 2 life.";

function compile(oracleText: string, typeLine = "Instant", name = "Probe") {
    return compileCard(
        oracleCard({ name, manaCost: "{B}", oracleText, typeLine })
    );
}

describe("Optional blight N (CR 701.68a / 118.8b)", () => {
    it("golden: Requiting Hex", () => {
        const oracleText = `${LINE} ${REMINDER}\n${HEX_BODY}`;
        const out = compile(oracleText, "Instant", "Requiting Hex");
        expect(out.state).not.toBe("unparsed");
        if (out.state === "unparsed") return;
        expect(out.definition).toEqual({
            name: "Requiting Hex",
            types: ["Instant"],
            manaCost: { B: 1 },
            oracleText,
            kickers: [
                {
                    id: "blight",
                    description: "Blight 1",
                    keyword: "blight",
                    permanent: {
                        action: "blight",
                        filter: { types: ["Creature"] },
                        count: 1,
                        counters: 1,
                    },
                },
            ],
            effects: [
                { op: "destroy", target: { target: 0 } },
                {
                    op: "if",
                    predicate: {
                        left: { additionalCostPaid: "blight" },
                        op: "ge",
                        right: 1,
                    },
                    then: [{ op: "gainLife", player: "controller", amount: 2 }],
                },
            ],
            targetRequirement: {
                type: "Creature",
                count: 1,
                mvFilter: { max: 2 },
            },
        });
    });

    it("reads N: blight 2 puts two counters", () => {
        const out = compile(
            "As an additional cost to cast this spell, you may blight 2.\nDestroy target creature."
        );
        if (out.state === "unparsed") throw new Error("unparsed");
        expect(out.definition.kickers?.[0]?.permanent).toMatchObject({
            action: "blight",
            counters: 2,
        });
    });

    it("refuses an optional cost whose leg no entry pays (Voltage Surge's sacrifice)", () => {
        expect(
            compile(
                "As an additional cost to cast this spell, you may sacrifice an artifact.\nDestroy target creature."
            ).state
        ).toBe("unparsed");
    });

    it("refuses blight X, which announces an X no cost site reads", () => {
        expect(
            compile(
                "As an additional cost to cast this spell, you may blight X.\nDestroy target creature."
            ).state
        ).toBe("unparsed");
    });

    it("refuses the mandatory disjunction (Bogslither's Embrace)", () => {
        expect(
            compile(
                "As an additional cost to cast this spell, blight 1 or pay {3}.\nExile target creature.",
                "Sorcery"
            ).state
        ).toBe("unparsed");
    });

    it("refuses blight as an activation cost, which has no leg to pay it", () => {
        expect(
            compile("{T}, Blight 1: Surveil 1.", "Creature — Goblin Scout")
                .state
        ).toBe("unparsed");
    });

    it("refuses the paid gate on a card that prints no optional cost: it could never open", () => {
        expect(compile(HEX_BODY).state).toBe("unparsed");
    });

    it("refuses the paid gate beside a kicker, which is not this spell's plain additional cost", () => {
        expect(compile(`Kicker {1}\n${HEX_BODY}`).state).toBe("unparsed");
    });

    it("refuses the paid gate beside a keyword action that names its own payment (collect evidence)", () => {
        expect(
            compile(
                `As an additional cost to cast this spell, you may collect evidence 6.\n${HEX_BODY}`
            ).state
        ).toBe("unparsed");
    });

    it("refuses a possessive naming another object", () => {
        expect(
            compile(
                `${LINE}\nDestroy target creature. If that creature's additional cost was paid, you gain 2 life.`
            ).state
        ).toBe("unparsed");
    });
});

describe("the shared pieces behind two positions", () => {
    it("blight N is one cost atom, at a spell's cost and at an activation's", () => {
        const atoms = activationCostRule.run("{T}, Blight 2", {});
        expect(atoms.ok && atoms.value.atoms).toEqual([
            { kind: "tap" },
            { kind: "blight", amount: 2 },
        ]);
        const spell = compile(
            "As an additional cost to cast this spell, you may blight 2.\nDestroy target creature."
        );
        expect(spell.state).not.toBe("unparsed");
    });

    it("the paid condition is one reading, in a spell's sentence and a trigger's intervening if", () => {
        expect(
            kickedConditionRule.run(
                "if this spell's additional cost was paid",
                {}
            )
        ).toMatchObject({ ok: true, value: { kind: "additional-cost" } });
        expect(
            kickedTriggerConditionRule.run(
                "if its additional cost was paid",
                {}
            )
        ).toMatchObject({
            ok: true,
            value: {
                kind: "kicked-permanent",
                kicked: { kind: "additional-cost" },
            },
        });
    });
});
