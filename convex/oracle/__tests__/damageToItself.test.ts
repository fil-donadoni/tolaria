// "<creature> deals damage to itself equal to its power" — the dealer is also
// the recipient (Justice Strike), and "If that creature has flying, it deals
// twice that much damage to itself instead" scales the same read amount (Cut
// Propulsion). CR 120.1 (the dealer is the source), CR 208.1 (power),
// CR 608.2c (the instead), CR 608.2h (read as the damage is dealt).
//
//  1. GOLDENS — real corpus cards compiled whole: a spell, the instead, and
//     the same sentence behind an activated ability.
//  2. REFUSALS — the neighbours the rule must not read.
//  3. BEHAVIOUR — the compiled scripts through the real interpreter.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards/catalogue";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    getPlayer,
    resolveTopOfStack,
    type CardInstanceState,
} from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const JUSTICE_STRIKE = oracleCard({
    oracleId: "bc63e7ca-e62a-4026-803d-eecdbbedf3c6",
    name: "Justice Strike",
    manaCost: "{R}{W}",
    typeLine: "Instant",
    oracleText: "Target creature deals damage to itself equal to its power.",
    power: undefined,
    toughness: undefined,
});
const CUT_PROPULSION = oracleCard({
    oracleId: "cf3234f2-09d7-4d8b-b871-3bf0fcb75b6d",
    name: "Cut Propulsion",
    manaCost: "{2}{R}",
    typeLine: "Instant",
    oracleText:
        "Target creature deals damage to itself equal to its power. If that creature has flying, it deals twice that much damage to itself instead.",
    power: undefined,
    toughness: undefined,
});
const KIKU = oracleCard({
    oracleId: "98d68954-bffe-460e-ab83-6a4bbb59cc13",
    name: "Kiku, Night's Flower",
    manaCost: "{B}{B}",
    typeLine: "Legendary Creature — Human Assassin",
    oracleText:
        "{2}{B}{B}, {T}: Target creature deals damage to itself equal to its power.",
    power: "1",
    toughness: "1",
});

const SELF_DAMAGE = {
    op: "dealDamage",
    amount: { ref: "$target0.power" },
    to: { target: 0 },
    source: { target: 0 },
};

function ready(card: OracleCard): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name}: ${JSON.stringify(outcome)}`);
    return outcome.definition as unknown as CardDefinition;
}

function golden(card: OracleCard, expected: Record<string, unknown>) {
    expect(sortKeys(ready(card))).toEqual(sortKeys(expected));
}

function refused(oracleText: string, typeLine = "Instant") {
    const outcome = compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{2}{R}",
            typeLine,
            oracleText,
            power: undefined,
            toughness: undefined,
        })
    );
    expect(outcome.state).toBe("unparsed");
}

describe("damage a creature deals to itself (CR 120.1, CR 208.1)", () => {
    it("golden — Justice Strike: the target is dealer and recipient", () => {
        golden(JUSTICE_STRIKE, {
            name: "Justice Strike",
            types: ["Instant"],
            manaCost: { R: 1, W: 1 },
            oracleText: JUSTICE_STRIKE.oracleText,
            effects: [SELF_DAMAGE],
            targetRequirement: { type: "Creature", count: 1 },
        });
    });

    it("golden — Cut Propulsion: twice that much instead, on flying (CR 608.2c)", () => {
        golden(CUT_PROPULSION, {
            name: "Cut Propulsion",
            types: ["Instant"],
            manaCost: { X: 2, R: 1 },
            oracleText: CUT_PROPULSION.oracleText,
            effects: [
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { target: 0 },
                        filter: { hasAbility: "flying" },
                    },
                    then: [
                        {
                            ...SELF_DAMAGE,
                            amount: {
                                scaled: {
                                    value: { ref: "$target0.power" },
                                    times: 2,
                                },
                            },
                        },
                    ],
                    else: [SELF_DAMAGE],
                },
            ],
            targetRequirement: { type: "Creature", count: 1 },
        });
    });

    it("golden — Kiku, Night's Flower: the same sentence behind an activated ability", () => {
        const definition = ready(KIKU);
        expect(definition.activatedAbilities).toHaveLength(1);
        const [ability] = definition.activatedAbilities!;
        expect(sortKeys(ability!.effects)).toEqual(sortKeys([SELF_DAMAGE]));
        expect(ability!.targetRequirement).toEqual({
            type: "Creature",
            count: 1,
        });
    });
});

describe("damage a creature deals to itself — refusals", () => {
    it("another characteristic in the to-itself order has no fixture", () => {
        refused(
            "Target creature deals damage to itself equal to its toughness."
        );
    });

    it("the amount printed before the recipient is another form", () => {
        refused("Target creature deals damage equal to its power to itself.");
    });

    it("twice that much upgrades only a creature's damage to itself", () => {
        refused(
            "Target creature you control deals damage equal to its power to target creature you don't control. If that creature has flying, it deals twice that much damage to itself instead."
        );
    });

    it("twice that much upgrades only the plain amount", () => {
        refused(
            "Target creature deals damage to itself equal to its power. If that creature has flying, it deals three times that much damage to itself instead."
        );
    });

    it("the source dealing damage to itself is no announced dealer", () => {
        refused(
            "This creature deals damage to itself equal to its power.",
            "Creature — Bear"
        );
    });
});

const BEAR = getCardByName("Grizzly Bears")!;

function cast(card: OracleCard, target: CardInstanceState) {
    const definition = {
        ...ready(card),
        id: "damage-to-itself-probe",
        rarity: "common",
    } as CardDefinition;
    return withTemporaryDefinition(definition, () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [target] }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, definition.id, "p1", [
            { type: "permanent", id: target.id, playerId: "p1" },
        ]);
        resolveTopOfStack(state);
        return getPlayer(state, "p1")!.battlefield.find((c) => c.id === "t");
    });
}

const bear = (overrides: Partial<CardInstanceState> = {}) =>
    makeInstance(BEAR.id, { id: "t", toughness: 9, ...overrides });

describe("damage a creature deals to itself — behaviour", () => {
    it("the target is dealt damage equal to its own power", () => {
        expect(cast(JUSTICE_STRIKE, bear())!.damageMarked).toBe(2);
        expect(cast(JUSTICE_STRIKE, bear({ power: 5 }))!.damageMarked).toBe(5);
    });

    it("a flier is dealt twice that much instead, never both", () => {
        expect(cast(CUT_PROPULSION, bear())!.damageMarked).toBe(2);
        expect(
            cast(CUT_PROPULSION, bear({ staticAbilities: ["flying"] }))!
                .damageMarked
        ).toBe(4);
    });
});
