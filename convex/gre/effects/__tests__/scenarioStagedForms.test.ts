// Script forms the canned smoke scenario stages (issue #15157): a mill sized
// by a count beside a life change, an Op on the creature that dealt combat
// damage, a count set and a pick controlled by the firing event's player, an
// Op on the source behind "if you do", a combat restriction on every target,
// an attach to a token the script made, and a source that comes back
// transformed. Each plan is resolved through the real engine, once with the
// script it was derived from and once with a wrong one it must catch.

import { describe, it, expect } from "vitest";
import type { EffectOp, EffectValue } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    abilityHost,
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
    planSmokeTest,
    SMOKE_SKIP_CLASS,
    SPELL_HOST,
    type Plan,
    type SmokeHost,
} from "../scenarioGenerator";
import {
    runAbilitySite,
    runSpellSite,
} from "../../../cards/__tests__/smokeRun.helper";
import type { DslSite } from "../../../cards/__tests__/smokeSites.helper";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type RunPlan = Extract<Plan, { kind: "run" }>;

const CREATURE = {
    types: ["Creature" as const],
    subtypes: ["Zombie"],
    power: 2,
    toughness: 2,
};
const EQUIPMENT = {
    types: ["Artifact" as const],
    subtypes: ["Equipment"],
};
const trigger = (
    event: Parameters<typeof abilityHost>[3],
    definition: Parameters<typeof abilityHost>[0] = CREATURE
): SmokeHost => abilityHost(definition, true, false, event);

/** The one plan that runs, over every branch the script has. */
function runPlan(effects: EffectOp[], host: SmokeHost): RunPlan {
    const { plans, skipped } = planSmokeBranches(effects, host);
    const run = plans.find((plan): plan is RunPlan => plan.kind === "run");
    if (run === undefined)
        throw new Error(
            plans
                .flatMap((plan) => (plan.kind === "skip" ? plan.skips : []))
                .concat(skipped)
                .map((s) => s.reason)
                .join("; ")
        );
    return run;
}

let runs = 0;
/** Labels of the assertions that fail when `resolved` is what the stack item
 *  carries, against the plan derived from `authored`. */
function failures(
    authored: EffectOp[],
    host: SmokeHost,
    resolved: EffectOp[] = authored
): string[] {
    const plan = runPlan(authored, host);
    const id = `staged-form-${runs++}`;
    const site = {} as DslSite;
    if (host.site === "spell") runSpellSite(plan, resolved, id, site);
    else runAbilitySite(plan, resolved, id, site);
    return plan.assertions
        .filter((a) => !a.check(plan.scenario.state).ok)
        .map((a) => a.label);
}

const skipsOf = (effects: EffectOp[], host: SmokeHost) => {
    const plan = planSmokeTest(effects, host);
    return plan.kind === "skip" ? plan.skips : [];
};

const cardDependent = (effects: EffectOp[], host: SmokeHost): string[] =>
    skipsOf(effects, host)
        .filter((s) => SMOKE_SKIP_CLASS[s.code] === "card-dependent")
        .map((s) => s.reason);

describe("a mill sized by a count (CR 701.17a)", () => {
    const zombies: EffectValue = {
        count: {
            zone: "battlefield",
            controller: "controller",
            filter: { subtype: "Zombie" },
        },
    };
    const mill = (count: EffectValue): EffectOp => ({
        op: "mill",
        player: { target: 0 },
        count,
    });
    const lose: EffectOp = {
        op: "loseLife",
        player: { target: 0 },
        amount: zombies,
    };
    const host = abilityHost(CREATURE, true, true);

    it("runs beside a life loss reading the same count", () => {
        const script = [lose, mill(zombies)];
        expect(failures(script, host)).toEqual([]);
        expect(failures(script, host, [lose, mill(1)])).toEqual([
            expect.stringContaining("mill 3"),
        ]);
    });

    it("runs an announced X beside a life gain (CR 107.3a)", () => {
        const gain: EffectOp = {
            op: "gainLife",
            player: "controller",
            amount: { X: true },
        };
        const script = [mill({ X: true }), gain];
        expect(failures(script, SPELL_HOST)).toEqual([]);
        expect(failures(script, SPELL_HOST, [mill(1), gain])).toEqual([
            expect.stringContaining("mill 4"),
        ]);
    });

    it("withholds a count that would also see another Op's target", () => {
        const script: EffectOp[] = [
            { op: "dealDamage", to: { target: 0 }, amount: 1 },
            {
                op: "mill",
                player: "opponent",
                count: {
                    count: {
                        zone: "battlefield",
                        controller: "opponent",
                        filter: { type: "Creature" },
                    },
                },
            },
        ];
        expect(cardDependent(script, SPELL_HOST)).toEqual([
            expect.stringContaining("would also see a permanent"),
        ]);
    });

    it("keeps the Op's skip beside an Op that moves library cards", () => {
        const draw: EffectOp = { op: "draw", player: "opponent", count: 1 };
        expect(
            skipsOf([mill(zombies), draw], host).map((s) => s.op?.op)
        ).toContain("mill");
    });

    it("keeps the Op's skip beside a read of the graveyard it fills", () => {
        const gain: EffectOp = {
            op: "gainLife",
            player: "controller",
            amount: { count: { zone: "graveyard", controller: "opponent" } },
        };
        expect(skipsOf([mill(2), gain], host).map((s) => s.op?.op)).toContain(
            "mill"
        );
    });
});

describe("the creature that dealt the damage (CR 510.2)", () => {
    const counter = (ref: string): EffectOp => ({
        op: "counters",
        action: "add",
        counter: "+1/+1",
        target: { ref },
        count: 1,
    });

    it("is seeded, and takes the counter", () => {
        const script = [counter("$event.damageSource")];
        const host = trigger("DAMAGE_DEALT");
        expect(failures(script, host)).toEqual([]);
        expect(failures(script, host, [counter("$source")])).toHaveLength(1);
    });
});

describe("the firing event's player", () => {
    const damaged = { ref: "$event.damagedPlayer" };
    const damageByHand = (controller: typeof damaged | "controller") => [
        {
            op: "dealDamage",
            to: { player: damaged },
            amount: { count: { zone: "hand", controller } },
        } as EffectOp,
    ];

    it("controls a count set: the cards in that player's hand", () => {
        const host = trigger("DAMAGE_DEALT", EQUIPMENT);
        const script = damageByHand(damaged);
        expect(failures(script, host)).toEqual([]);
        expect(failures(script, host, damageByHand("controller"))).toHaveLength(
            1
        );
    });

    it("counts that player's permanents, never beside one another Op seeds", () => {
        const host = trigger("PHASE_BEGIN");
        const count: EffectOp = {
            op: "dealDamage",
            to: { player: { ref: "$event.activePlayerId" } },
            amount: {
                count: {
                    zone: "battlefield",
                    controller: { ref: "$event.activePlayerId" },
                    filter: { type: "Creature" },
                },
            },
        };
        expect(failures([count], host)).toEqual([]);
        const tap: EffectOp = {
            op: "tapUntap",
            action: "tap",
            target: { target: 0 },
        };
        expect(cardDependent([count, tap], host)).toEqual([
            expect.stringContaining("would also see a permanent"),
        ]);
    });

    it("withholds a count another Op's token or count set would join", () => {
        const host = trigger("PHASE_BEGIN");
        const player = { ref: "$event.activePlayerId" };
        const lose = (
            controller: typeof player | "opponent",
            filter?: { type: string }
        ): EffectOp => ({
            op: "loseLife",
            player,
            amount: {
                count: {
                    zone: "battlefield",
                    controller,
                    ...(filter ? { filter } : {}),
                },
            } as EffectValue,
        });
        const token = (controller: "controller" | "opponent"): EffectOp => ({
            op: "createToken",
            token: {
                name: "Ox",
                types: ["Creature"],
                subtypes: ["Ox"],
                power: 2,
                toughness: 4,
            },
            controller,
        });
        const creatures = lose(player, { type: "Creature" });
        expect(cardDependent([token("opponent"), creatures], host)).toEqual([
            expect.stringContaining("would also see a permanent"),
        ]);
        expect(failures([token("controller"), creatures], host)).toEqual([]);
        expect(
            cardDependent(
                [lose(player, { type: "Artifact" }), lose("opponent")],
                host
            )
        ).toEqual([expect.stringContaining("would also see a permanent")]);
    });

    it("a ref no firing event names keeps its skip", () => {
        const script = damageByHand(damaged);
        expect(cardDependent(script, trigger("PHASE_BEGIN"))).toContain(
            'count set controller is a ref "$event.damagedPlayer"'
        );
    });

    it("sacrifices and loses life after searching a library (CR 701.23a)", () => {
        const player = { ref: "$event.playerId" };
        const pick: EffectOp = {
            op: "choice",
            kind: "sacrifice-permanents",
            player,
            zone: "battlefield",
            filter: { type: "Creature" },
            count: 1,
            prompt: "Sacrifice a creature.",
            bind: "$sacrifice1",
        };
        const sacrifice: EffectOp = {
            op: "sacrifice",
            permanents: { ref: "$sacrifice1" },
        };
        const lose = (amount: number): EffectOp => ({
            op: "loseLife",
            player,
            amount,
        });
        const host = trigger("LIBRARY_SEARCHED");
        const script = [pick, sacrifice, lose(10)];
        expect(failures(script, host)).toEqual([]);
        expect(failures(script, host, [pick, sacrifice, lose(1)])).toEqual([
            expect.stringContaining("loseLife 10"),
        ]);
        expect(failures(script, host, [lose(10)])).toHaveLength(1);
    });
});

describe('"you may sacrifice another … If you do" acting on the source (CR 608.2c)', () => {
    const script = (reward: EffectOp[], excludeSource: boolean): EffectOp[] => [
        {
            op: "mayPay",
            player: "controller",
            prompt: "Sacrifice?",
            bind: "$may1",
        },
        {
            op: "if",
            predicate: { binding: "$may1" },
            then: [
                {
                    op: "choice",
                    kind: "sacrifice-permanents",
                    player: "controller",
                    zone: "battlefield",
                    filter: {
                        type: ["Artifact", "Creature"],
                        ...(excludeSource ? { excludeSource: true } : {}),
                    },
                    count: 1,
                    prompt: "Sacrifice one.",
                    bind: "$pick2",
                },
                {
                    op: "sacrifice",
                    permanents: { ref: "$pick2" },
                    bind: "$did3",
                },
                {
                    op: "if",
                    predicate: {
                        boundMatchesFilter: { ref: "$did3" },
                        filter: {},
                    },
                    then: reward,
                },
            ],
        },
    ];
    const counter: EffectOp = {
        op: "counters",
        action: "add",
        counter: "+1/+1",
        target: { ref: "$source" },
        count: 1,
    };
    const menace: EffectOp = {
        op: "grantAbility",
        target: { ref: "$source" },
        ability: "menace",
        duration: { phase: "end-of-turn" },
    };
    const host = trigger("ATTACKERS_DECLARED", {
        types: ["Artifact"],
        subtypes: ["Vehicle"],
    });

    it("runs the reward on the source beside a pick of another", () => {
        const authored = script([counter, menace], true);
        expect(failures(authored, host)).toEqual([]);
        expect(failures(authored, host, script([counter], true))).toEqual([
            expect.stringContaining("menace"),
        ]);
    });

    it("does not run where the pick could take the source itself", () => {
        const { plans } = planSmokeBranches(script([counter], false), host);
        expect(plans.every((plan) => plan.kind === "skip")).toBe(true);
    });
});

describe("a body of several Ops on every target (CR 601.2c)", () => {
    const each = { ref: "$each" };
    const pump: EffectOp = {
        op: "pump",
        target: each,
        power: 1,
        toughness: 0,
        duration: { phase: "end-of-turn" },
    };
    const restrict = (
        restriction: "cant-attack" | "cant-block" | "cant-be-blocked"
    ): EffectOp => ({ op: "restrictCombat", restriction, target: each });
    const counters: EffectOp = {
        op: "counters",
        action: "add",
        counter: "+1/+1",
        target: each,
        count: 1,
    };
    const grant: EffectOp = {
        op: "grantAbility",
        target: each,
        ability: "trample",
        duration: { phase: "end-of-turn" },
    };
    const sweep = (effects: EffectOp[]): EffectOp[] => [
        { op: "forEach", select: { set: "targets" }, effects },
    ];

    it.each([
        ["cant-attack" as const],
        ["cant-block" as const],
        ["cant-be-blocked" as const],
    ])("reads %s back off each member (CR 508.1c, 509.1b)", (restriction) => {
        const script = sweep([pump, restrict(restriction)]);
        expect(failures(script, SPELL_HOST)).toEqual([]);
        expect(failures(script, SPELL_HOST, sweep([pump]))).toHaveLength(1);
    });

    it("reads a counter beside a grant", () => {
        const script = sweep([counters, grant]);
        expect(failures(script, SPELL_HOST)).toEqual([]);
        expect(failures(script, SPELL_HOST, sweep([grant]))).toHaveLength(1);
    });

    it.each([
        [
            "one restriction twice",
            [restrict("cant-block"), restrict("cant-block")],
        ],
        ["a counter beside a pump, both read off P/T", [counters, pump]],
    ])("does not predict %s", (_name, body) => {
        expect(planSmokeTest(sweep(body), SPELL_HOST).kind).toBe("skip");
    });
});

describe("attach to a token the script just made (CR 701.3a)", () => {
    const create = (
        over: Partial<Extract<EffectOp, { op: "createToken" }>> = {}
    ): EffectOp => ({
        op: "createToken",
        token: {
            name: "Robot",
            types: ["Artifact", "Creature"],
            subtypes: ["Robot"],
            power: 2,
            toughness: 2,
            colors: [],
        },
        controller: "controller",
        bind: "$that1",
        ...over,
    });
    const attach: EffectOp = { op: "attach", target: { ref: "$that1" } };
    const host = trigger("PERMANENT_ENTERED", EQUIPMENT);

    it("ends with the source Equipment on the token", () => {
        const script = [create(), attach];
        expect(failures(script, host)).toEqual([]);
        expect(failures(script, host, [create()])).toEqual([
            expect.stringContaining("attach source"),
        ]);
    });

    it.each([
        ["two tokens under one name", [create({ count: 2 }), attach], host],
        [
            "an opponent's token",
            [create({ controller: "opponent" }), attach],
            host,
        ],
        [
            "a source that is no Equipment",
            [create(), attach],
            trigger("PERMANENT_ENTERED"),
        ],
    ])("keeps its skip for %s", (_name, script, at) => {
        expect(cardDependent(script, at)).toContainEqual(
            expect.stringContaining('Op "attach"')
        );
    });
});

describe("the source comes back transformed (CR 712.11a, 400.7)", () => {
    const dfc = {
        ...CREATURE,
        backFace: {
            name: "Smoke Back",
            types: ["Enchantment" as const, "Creature" as const],
            subtypes: ["Nightmare"],
            power: 7,
            toughness: 7,
            colors: ["B" as const],
        },
    };
    const flip: EffectOp = {
        op: "exileAndReturnTransformed",
        target: { ref: "$source" },
    };
    const script: EffectOp[] = [
        { op: "mayPay", player: "controller", prompt: "Flip?", bind: "$may1" },
        { op: "if", predicate: { binding: "$may1" }, then: [flip] },
    ];

    it("shows its own back face on its owner's battlefield", () => {
        const host = trigger("DAMAGE_DEALT", dfc);
        expect(failures(script, host)).toEqual([]);
        expect(
            failures(script, host, [
                script[0]!,
                {
                    op: "if",
                    predicate: { binding: "$may1" },
                    then: [{ op: "exile", target: { ref: "$source" } }],
                },
            ])
        ).toEqual([expect.stringContaining("transformed")]);
    });

    it("is a new object, not the same one turned over (CR 400.7)", () => {
        const host = trigger("DAMAGE_DEALT", dfc);
        const turned: EffectOp = {
            op: "transform",
            target: { ref: "$source" },
        };
        expect(failures([flip], host, [turned])).toEqual([
            expect.stringContaining("transformed"),
        ]);
    });

    it("withholds a host with no back face, and a second read of the source", () => {
        expect(cardDependent([flip], trigger("DAMAGE_DEALT"))).toHaveLength(1);
        const counter: EffectOp = {
            op: "counters",
            action: "add",
            counter: "+1/+1",
            target: { ref: "$source" },
            count: 1,
        };
        expect(
            cardDependent([flip, counter], trigger("DAMAGE_DEALT", dfc))
        ).toHaveLength(1);
        const gain: EffectOp = {
            op: "gainLife",
            player: "controller",
            amount: {
                count: {
                    zone: "battlefield",
                    controller: "controller",
                    filter: { type: "Creature" },
                },
            },
        };
        expect(
            cardDependent([flip, gain], trigger("DAMAGE_DEALT", dfc))
        ).toHaveLength(1);
    });
});
