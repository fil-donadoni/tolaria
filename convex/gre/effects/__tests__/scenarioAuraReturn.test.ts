// Unit tests for the smoke generator's three forms of an Aura that outlives
// its host: the counter its own trigger puts on the enchanted creature
// (CR 303.4), its return once that creature has died — attached to a creature
// that creature's controller chooses, or as a non-Aura enchantment
// (CR 303.4f, CR 205.1a) — and the granted trigger naming a player frozen when
// the grant was created (CR 611.2c). The catalogue sweep is
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp, ExpandedCardDefinition } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import { expandDefinition } from "../../../cards/registry";
import {
    collectDslSites,
    type DslSite,
} from "../../../cards/__tests__/smokeSites.helper";
import { runAbilitySite } from "../../../cards/__tests__/smokeRun.helper";
import {
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    OPPONENT_ID,
    planSmokeBranches,
    SOURCE_PERMANENT_ID,
    type Plan,
} from "../scenarioGenerator";

registerTokenDefinition(FILLER_CARD_DEFINITION);

type RunPlan = Extract<Plan, { kind: "run" }>;

const DEAD_CONTROLLER = { ref: "$event.controllerId" };

function returnScript(
    over: { choice?: object; attach?: object; entry?: object } = {}
): EffectOp[] {
    return [
        {
            op: "choice",
            kind: "choose-permanents",
            zone: "battlefield",
            player: DEAD_CONTROLLER,
            allControllers: true,
            filter: { type: "Creature" },
            count: { min: 0, max: 1 },
            prompt: "Choose a creature",
            bind: "$next",
            ...over.choice,
        },
        {
            op: "if",
            predicate: { picksNonEmpty: { ref: "$next" } },
            then: [
                {
                    op: "forEach",
                    select: { set: "bound", ref: "$next" },
                    effects: [
                        {
                            op: "moveZone",
                            target: { ref: "$source" },
                            from: "graveyard",
                            to: "battlefield",
                            controller: "controller",
                            attachTo: { ref: "$each" },
                            ...over.attach,
                        },
                    ],
                },
            ],
            else: [
                {
                    op: "moveZone",
                    target: { ref: "$source" },
                    from: "graveyard",
                    to: "battlefield",
                    controller: "controller",
                    entersAs: { types: ["Enchantment"], subtypes: [] },
                    bind: "$back",
                    ...over.entry,
                },
                {
                    op: "grantAbility",
                    target: { ref: "$back" },
                    grantedTriggeredId: "bound-ping",
                    capture: { $p: DEAD_CONTROLLER },
                },
            ],
        },
    ] as unknown as EffectOp[];
}

/** The sites of a synthetic Aura carrying all three scripts. */
function auraSites(
    dies: EffectOp[] = returnScript(),
    subtypes: string[] = ["Aura"]
): Record<"upkeep" | "dies" | "bound-ping", DslSite> {
    const card = expandDefinition({
        id: "smoke-returning-aura",
        name: "Smoke Returning Aura",
        rarity: "rare",
        manaCost: { B: 1 },
        types: [subtypes.includes("Aura") ? "Enchantment" : "Artifact"],
        subtypes,
        triggerGrantDescriptors: [
            {
                id: "bound-ping",
                oracleText: "At the beginning of that player's upkeep, …",
                head: {
                    kind: "phase",
                    phase: "UPKEEP",
                    scope: { boundPlayer: "$p" },
                },
                effects: [
                    {
                        op: "dealDamage",
                        amount: 1,
                        to: { player: { ref: "$p" } },
                    },
                ],
            },
        ],
        triggerDescriptors: [
            {
                id: "upkeep",
                oracleText: "… put a -0/-1 counter on that creature.",
                head: {
                    kind: "phase",
                    phase: "UPKEEP",
                    scope: "host-controller",
                },
                effects: [
                    {
                        op: "counters",
                        action: "add",
                        counter: "-0/-1",
                        target: { ref: "$host" },
                        count: 1,
                    },
                ],
            },
            {
                id: "dies",
                oracleText: "When enchanted creature dies, …",
                head: { kind: "died", scope: "host" },
                effects: dies,
            },
        ],
    } as Parameters<typeof expandDefinition>[0]) as ExpandedCardDefinition;
    const sites = collectDslSites([card]);
    const of = (id: string) =>
        sites.find((s) => s.label.endsWith(`ability "${id}"`))!;
    return {
        upkeep: of("upkeep"),
        dies: of("dies"),
        "bound-ping": of("bound-ping"),
    };
}

function plansOf(site: DslSite): Plan[] {
    return planSmokeBranches(site.effects, site.host).plans;
}

function runPlans(site: DslSite): RunPlan[] {
    return plansOf(site).map((plan) => {
        if (plan.kind !== "run") throw new Error(plan.reason);
        return plan;
    });
}

function failed(plan: RunPlan): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

describe("an Aura's counter on the creature it enchants (CR 303.4, CR 122.1)", () => {
    it("lands on the seeded host, never on the Aura", () => {
        const site = auraSites().upkeep;
        const [plan] = runPlans(site);
        expect(failed(plan)).toHaveLength(1);
        runAbilitySite(plan, site.effects, "smoke-aura-counter", site);
        expect(failed(plan)).toEqual([]);
    });
});

describe("a granted trigger naming a frozen player (CR 611.2c)", () => {
    it("acts on the player the grant froze, not on its controller", () => {
        const site = auraSites()["bound-ping"];
        const [plan] = runPlans(site);
        expect(plan.scenario.grantPayload).toEqual({ p: OPPONENT_ID });
        expect(failed(plan)).toHaveLength(1);
        runAbilitySite(plan, site.effects, "smoke-bound-ping", site);
        expect(failed(plan)).toEqual([]);
    });

    it("a player ref the template's payload does not name keeps its skip", () => {
        const site = auraSites()["bound-ping"];
        const effects = [
            { op: "loseLife", player: { ref: "$other" }, amount: 1 },
        ] as EffectOp[];
        expect(planSmokeBranches(effects, site.host).plans[0].kind).toBe(
            "skip"
        );
    });
});

describe("an Aura returning after its host died (CR 303.4f, CR 205.1a)", () => {
    it("runs the chosen and the declined return, each through the real submit path", () => {
        const site = auraSites().dies;
        const plans = runPlans(site);
        expect(plans.map((p) => p.branch)).toEqual(["[0:true]", "[0:false]"]);
        plans.forEach((plan, i) => {
            // CR 704.5m — the Aura is in its owner's graveyard by now.
            expect(
                plan.scenario.state.players
                    .find((p) => p.id === CASTER_ID)!
                    .graveyard.map((c) => c.id)
            ).toEqual([SOURCE_PERMANENT_ID]);
            expect(failed(plan)).toHaveLength(plan.assertions.length);
            runAbilitySite(plan, site.effects, `smoke-aura-return-${i}`, site);
            expect(plan.scenario.state.pendingChoices).toBeUndefined();
            expect(failed(plan)).toEqual([]);
        });
    });

    it("each branch's assertions fail on the other branch's outcome", () => {
        const site = auraSites().dies;
        const [chosen, declined] = runPlans(site);
        const [otherChosen, otherDeclined] = runPlans(site);
        runAbilitySite(chosen, site.effects, "smoke-aura-swap-0", site);
        runAbilitySite(declined, site.effects, "smoke-aura-swap-1", site);
        for (const a of otherDeclined.assertions)
            expect(a.check(chosen.scenario.state).ok, a.label).toBe(false);
        for (const a of otherChosen.assertions)
            expect(a.check(declined.scenario.state).ok, a.label).toBe(false);
    });

    it("a pick asked of the Aura's controller instead stays unanswered", () => {
        const site = auraSites().dies;
        const [chosen] = runPlans(site);
        const wrong = returnScript({ choice: { player: "controller" } });
        runAbilitySite(chosen, wrong, "smoke-aura-wrong-seat", site);
        expect(chosen.scenario.state.pendingChoices).toHaveLength(1);
        expect(failed(chosen)).toHaveLength(1);
    });

    it("a pick over the chooser's own creatures alone never reaches the seeded one", () => {
        const site = auraSites().dies;
        const [chosen] = runPlans(site);
        const wrong = returnScript({ choice: { allControllers: undefined } });
        runAbilitySite(chosen, wrong, "smoke-aura-wrong-pool", site);
        expect(failed(chosen)).toHaveLength(1);
    });

    it.each<[string, EffectOp[], string[]]>([
        [
            "a filter the canned board does not model",
            returnScript({
                choice: { filter: { type: "Creature", power: 2 } },
            }),
            ["Aura"],
        ],
        [
            "a return under another player's control",
            returnScript({ attach: { controller: "opponent" } }),
            ["Aura"],
        ],
        [
            "a declined return that stays an Aura",
            returnScript({
                entry: {
                    entersAs: { types: ["Enchantment"], subtypes: ["Aura"] },
                },
            }),
            ["Aura"],
        ],
        [
            "an Equipment, which stays on the battlefield (CR 704.5n)",
            returnScript(),
            ["Equipment"],
        ],
    ])("%s keeps its skip", (_name, effects, subtypes) => {
        const site = auraSites(effects, subtypes).dies;
        expect(plansOf(site).every((p) => p.kind === "skip")).toBe(true);
    });
});
