// Four script forms the canned smoke scenario runs (issue #13653): attaching
// one announced Equipment to an announced creature, a per-member pump plus
// keyword grant, a token copy of the source, and a board count read after a
// mill-and-pick. The catalogue sweep that resolves every such card lives in
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type {
    EffectOp,
    EffectValue,
    TargetRequirement,
} from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    announcesEquipmentThenCreature,
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
    planSmokeTest,
    SMOKE_SKIP_CLASS,
    SPELL_HOST,
    type SmokeHost,
} from "../scenarioGenerator";

registerTokenDefinition(FILLER_CARD_DEFINITION);

const creatureHost: SmokeHost = {
    site: "ability",
    source: {
        types: ["Creature"],
        subtypes: ["Rat"],
        power: 4,
        toughness: 3,
        onBattlefieldAtResolution: true,
    },
    xAnnounced: false,
};

const labelsOf = (effects: EffectOp[], host: SmokeHost): string => {
    const plan = planSmokeTest(effects, host);
    return plan.kind === "run"
        ? plan.assertions.map((a) => a.label).join("|")
        : `skip: ${plan.reason}`;
};

describe("attach an announced Equipment to an announced creature (CR 701.3a)", () => {
    const equipment: TargetRequirement = {
        type: "Artifact",
        count: 1,
        controller: "you",
        subtypeFilter: "Equipment",
    };
    const creature: TargetRequirement = {
        type: "Creature",
        count: { min: 0, max: 1 },
        controller: "you",
    };
    const effects: EffectOp[] = [
        { op: "attach", target: { target: 1 }, attachment: { target: 0 } },
    ];

    it("reads the pair off the two requirements", () => {
        expect(announcesEquipmentThenCreature(equipment, [creature])).toBe(
            true
        );
        expect(
            announcesEquipmentThenCreature(equipment, [
                { ...creature, controller: undefined },
            ])
        ).toBe(false);
        expect(
            announcesEquipmentThenCreature(
                { ...equipment, subtypeFilter: undefined },
                [creature]
            )
        ).toBe(false);
    });

    it("runs at a host announcing the pair, and skips at any other", () => {
        expect(
            labelsOf(effects, {
                ...creatureHost,
                announcesEquipmentThenCreature: true,
            })
        ).toContain("attach gen-tgt-0 to permanent gen-tgt-1");
        expect(labelsOf(effects, creatureHost)).toMatch(/^skip: /);
    });

    it("seeds a real Equipment in the first slot, on the caster's board", () => {
        const plan = planSmokeTest(effects, {
            ...creatureHost,
            announcesEquipmentThenCreature: true,
        });
        if (plan.kind !== "run") throw new Error("expected a run plan");
        const equip = plan.scenario.state.players[0]!.battlefield.find(
            (card) => card.id === "gen-tgt-0"
        );
        expect(equip?.subtypes).toContain("Equipment");
    });
});

describe("per-member pump and keyword grants (CR 613.1f / 613.4c)", () => {
    const pump: EffectOp = {
        op: "pump",
        target: { ref: "$each" },
        power: 1,
        toughness: 0,
        duration: { phase: "end-of-turn" },
    };
    const grant = (ability: string): EffectOp => ({
        op: "grantAbility",
        ability,
        target: { ref: "$each" },
        duration: { phase: "end-of-turn" },
    });
    const sweep = (body: EffectOp[]): EffectOp[] => [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                controller: "controller",
                filter: { type: "Creature", subtype: "Bat" },
            },
            effects: body,
        },
    ];

    it.each([
        ["a pump and a grant", [pump, grant("deathtouch")]],
        ["two grants", [grant("flying"), grant("vigilance")]],
        ["a pump among grants", [grant("flying"), pump, grant("haste")]],
    ])("runs %s on every member", (_name, body) => {
        expect(labelsOf(sweep(body), SPELL_HOST)).toContain("forEach all hits");
    });

    it.each([
        ["two pumps", [pump, pump]],
        ["one keyword twice", [grant("flying"), grant("flying")]],
    ])("does not predict %s", (_name, body) => {
        expect(planSmokeBranches(sweep(body)).plans).toEqual([
            expect.objectContaining({ kind: "skip" }),
        ]);
    });
});

describe("token copy of the source (CR 707.2)", () => {
    const effects: EffectOp[] = [
        {
            op: "createTokenCopy",
            source: { ref: "$source" },
            controller: "controller",
            except: { basePower: 1, baseToughness: 1 },
        },
    ];

    it("runs with a creature source and predicts the excepted P/T", () => {
        expect(labelsOf(effects, creatureHost)).toContain(
            "createTokenCopy of $source: one 1/1 token"
        );
    });

    it("skips a source whose own death fired the script (CR 603.10a)", () => {
        expect(
            labelsOf(effects, {
                ...creatureHost,
                triggerEvents: ["CREATURE_DIED"],
            })
        ).toMatch(/^skip: /);
    });

    it("skips with no source permanent", () => {
        expect(labelsOf(effects, SPELL_HOST)).toMatch(/^skip: /);
    });
});

describe("a board count read after mill-and-pick (CR 608.2c)", () => {
    const effects: EffectOp[] = [
        { op: "mill", player: "controller", count: 4, bindAll: "$milled" },
        {
            op: "choice",
            kind: "choose-graveyard-card",
            player: "controller",
            zone: "graveyard",
            candidates: [{ ref: "$milled" }],
            count: { min: 0, max: 1 },
            prompt: "Pick one.",
            bind: "$picked",
        },
        {
            op: "moveZone",
            cards: { ref: "$picked" },
            player: "controller",
            from: "graveyard",
            to: "hand",
        },
        {
            op: "if",
            predicate: {
                left: {
                    count: {
                        zone: "battlefield",
                        controller: "controller",
                        filter: { subtype: "Squirrel" },
                    },
                },
                op: "ge",
                right: 1,
            },
            then: [{ op: "gainLife", player: "controller", amount: 1 }],
            else: [{ op: "gainLife", player: "controller", amount: 2 }],
        },
    ];

    it("runs a branch instead of skipping the whole script", () => {
        const { plans } = planSmokeBranches(effects);
        expect(plans.some((plan) => plan.kind === "run")).toBe(true);
    });
});

describe("a pick from the announced opponent's revealed hand (CR 701.20a)", () => {
    const effects: EffectOp[] = [
        { op: "reveal", player: { target: 0 }, zone: "hand" },
        {
            op: "choice",
            kind: "choose-hand-card",
            player: "controller",
            zoneOwnerId: { target: 0 },
            zone: "hand",
            filter: { excludeType: "Land" },
            count: 1,
            prompt: "Pick one.",
            bind: "$picked",
        },
        {
            op: "moveZone",
            cards: { ref: "$picked" },
            player: { target: 0 },
            from: "hand",
            to: "exile",
        },
    ];

    it("seeds that hand and asserts the exile", () => {
        expect(labelsOf(effects, SPELL_HOST)).toContain(
            "from player p2's hand to exile"
        );
    });
});

describe("mana for each permanent destroyed this way (CR 701.8a / 106.4)", () => {
    const sweep = (gate: "Land" | "Artifact"): EffectOp[] => [
        {
            op: "forEach",
            select: {
                set: "permanents",
                zone: "battlefield",
                filter: { excludeType: "Land", manaValueAtMost: 2 },
            },
            effects: [
                { op: "destroy", target: { ref: "$each" } },
                {
                    op: "if",
                    predicate: {
                        objectMatchesFilter: { ref: "$each" },
                        filter: { excludeType: gate },
                    },
                    then: [],
                    else: [
                        {
                            op: "optionChoice",
                            prompt: "Add {B} or {G}.",
                            modes: (["B", "G"] as const).map((color) => ({
                                id: color,
                                label: color,
                                effects: [
                                    { op: "addMana", mana: { [color]: 1 } },
                                ],
                            })),
                        },
                    ],
                },
            ],
        },
    ];

    it("counts one mana per destroyed member", () => {
        expect(labelsOf(sweep("Land"), SPELL_HOST)).toMatch(/adds \d+ G to/);
    });

    it("skips a gate the selector does not spell: a survivor could pay", () => {
        expect(labelsOf(sweep("Artifact"), SPELL_HOST)).toMatch(/^skip: /);
    });
});

describe("counters equal to the cards in hand (CR 122.1 / 608.2h)", () => {
    const counters: EffectOp = {
        op: "forEach",
        select: {
            set: "permanents",
            zone: "battlefield",
            controller: "controller",
            filter: { type: "Creature" },
        },
        effects: [
            {
                op: "counters",
                action: "add",
                counter: "+1/+1",
                target: { ref: "$each" },
                count: { count: { zone: "hand", controller: "controller" } },
            },
        ],
    };

    it("runs after the script's own draw, and not without one", () => {
        expect(
            labelsOf(
                [{ op: "draw", player: "controller", count: 3 }, counters],
                SPELL_HOST
            )
        ).toContain("forEach counters");
        expect(labelsOf([counters], SPELL_HOST)).toMatch(/^skip: /);
    });
});

describe("exile any number, return them next end step (CR 603.7a)", () => {
    const script = (destination: "battlefield" | "hand"): EffectOp[] => [
        {
            op: "choice",
            kind: "choose-permanents",
            player: "controller",
            zone: "battlefield",
            filter: { excludeType: "Land", excludeSource: true },
            count: { min: 0, max: Number.MAX_SAFE_INTEGER },
            prompt: "Exile any number.",
            bind: "$picked",
        },
        {
            op: "forEach",
            select: { set: "bound", ref: "$picked" },
            effects: [{ op: "exile", target: { ref: "$each" } }],
        },
        {
            op: "delayedTrigger",
            timing: "next-end-step",
            oracleText: "Return those cards.",
            capture: { $c: { select: { set: "bound", ref: "$picked" } } },
            effects: [
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$c" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$each" },
                            from: "exile",
                            to: destination,
                        },
                    ],
                },
            ],
        },
    ];

    it("pins the queued picks, and only for a plain return", () => {
        expect(labelsOf(script("battlefield"), creatureHost)).toContain(
            'delayedTrigger "next-end-step" queued'
        );
        expect(labelsOf(script("hand"), creatureHost)).toMatch(/^skip: /);
    });
});

describe("exile to a total mana value, cast from among them (CR 608.2g)", () => {
    const script = (free: boolean): EffectOp[] => [
        {
            op: "revealUntilMatch",
            player: "controller",
            filter: {},
            matchTotalManaValue: 4,
            match: "exile",
            rest: "exile",
            bind: "$exiled",
        },
        {
            op: "castDuringResolution",
            player: "controller",
            card: { ref: "$exiled" },
            source: "exile",
            free,
            anyNumber: true,
        },
    ];

    it("seeds a known library and reads the offer", () => {
        expect(labelsOf(script(true), SPELL_HOST)).toContain(
            "castDuringResolution offers the exiled cards"
        );
        expect(labelsOf(script(false), SPELL_HOST)).toMatch(/^skip: /);
    });
});

describe("a gate on the creatures' total power (CR 208.1)", () => {
    const gated = (then: EffectOp[]): EffectOp[] => [
        {
            op: "if",
            predicate: {
                left: { totalPower: { of: "controller" } },
                op: "ge",
                right: 10,
            },
            then,
        },
    ];
    const cardDependent = (effects: EffectOp[]): string[] =>
        planSmokeBranches(effects).plans.flatMap((plan) =>
            plan.kind === "skip"
                ? plan.skips
                      .filter(
                          (skip) =>
                              SMOKE_SKIP_CLASS[skip.code] === "card-dependent"
                      )
                      .map((skip) => skip.reason)
                : ["ran"]
        );

    it("is the value's own test's to prove", () => {
        expect(
            cardDependent(
                gated([{ op: "draw", player: "controller", count: 1 }])
            )
        ).toEqual([]);
    });

    it.each<[string, (amount: EffectValue) => EffectOp]>([
        [
            "an Op the board reads",
            (amount) => ({ op: "gainLife", player: "controller", amount }),
        ],
        [
            "an Op whose shield waits",
            (amount) => ({
                op: "preventDamage",
                mode: "next-n",
                to: { target: 0 },
                amount,
                duration: { phase: "end-of-turn" },
            }),
        ],
    ])("still names the total as the amount of %s", (_name, opOf) => {
        const op = opOf({ totalPower: { of: "controller" } });
        expect(cardDependent([op])).not.toEqual([]);
        expect(cardDependent(gated([op]))).not.toEqual([]);
    });
});
