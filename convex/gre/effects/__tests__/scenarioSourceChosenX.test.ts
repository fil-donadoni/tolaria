// The X a permanent was cast with, read by its own triggered ability through
// `{ ref: "$source.chosenXOnCast" }` (CR 107.3m, CR 400.7d): the canned
// scenario stamps that snapshot on the seeded source and predicts the amount
// from it. The catalogue sweep lives in
// `convex/cards/__tests__/effectScriptSmoke.test.ts`.

import { describe, it, expect } from "vitest";
import type { EffectOp } from "../../../cards/types";
import { registerTokenDefinition } from "../../../cards";
import {
    abilityHost,
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    planSmokeTest,
    SOURCE_PERMANENT_ID,
    SPELL_HOST,
    type Plan,
} from "../scenarioGenerator";
import { runAbilitySite } from "../../../cards/__tests__/smokeRun.helper";

registerTokenDefinition(FILLER_CARD_DEFINITION);

const X_REF = { ref: "$source.chosenXOnCast" } as const;

/** "When this creature enters, create X 2/2 white Dinosaur Soldier creature
 *  tokens." */
const createX: EffectOp[] = [
    {
        op: "createToken",
        token: {
            name: "Dinosaur Soldier",
            types: ["Creature"],
            subtypes: ["Dinosaur", "Soldier"],
            power: 2,
            toughness: 2,
            colors: ["W"],
        },
        controller: "controller",
        count: X_REF,
    },
];

/** "When this creature enters, search your library for up to X basic land
 *  cards, put them onto the battlefield tapped, then shuffle." */
const searchX: EffectOp[] = [
    {
        op: "choice",
        kind: "search-library",
        player: "controller",
        zone: "library",
        filter: { type: "Land", supertype: "Basic" },
        count: { min: 0, max: X_REF },
        prompt: "Search your library for up to X basic land cards.",
        bind: "$found1",
    },
    {
        op: "moveZone",
        cards: { ref: "$found1" },
        player: "controller",
        from: "library",
        to: "battlefield",
        tapped: true,
    },
    { op: "libraryLook", action: "shuffle", player: "controller" },
];

const ENTERS_HOST = abilityHost(
    {
        types: ["Creature"],
        subtypes: ["Dinosaur"],
        power: 2,
        toughness: 2,
        manaCost: { X: "X", xFactor: 2, W: 2 },
    },
    true,
    false,
    "PERMANENT_ENTERED"
);

function runPlan(plan: Plan): Extract<Plan, { kind: "run" }> {
    expect(plan.kind, plan.kind === "skip" ? plan.reason : "").toBe("run");
    return plan as Extract<Plan, { kind: "run" }>;
}

function seededSource(plan: Extract<Plan, { kind: "run" }>) {
    return plan.scenario.state.players
        .find((p) => p.id === CASTER_ID)!
        .battlefield.find((c) => c.id === SOURCE_PERMANENT_ID);
}

function failed(plan: Extract<Plan, { kind: "run" }>): string[] {
    return plan.assertions
        .map((a) => ({ a, r: a.check(plan.scenario.state) }))
        .filter(({ r }) => !r.ok)
        .map(({ a, r }) => `${a.label}: ${r.detail ?? ""}`);
}

describe("$source.chosenXOnCast amounts — the X the source was cast with (CR 107.3m)", () => {
    it("stamps the snapshot on the seeded source and predicts that many tokens", () => {
        const plan = runPlan(planSmokeTest(createX, ENTERS_HOST));
        const x = seededSource(plan)?.chosenXOnCast;
        expect(x).toBeGreaterThan(0);
        expect(plan.assertions.map((a) => a.label).join("\n")).toContain(
            String(x)
        );
        runAbilitySite(plan, createX, "smoke-chosen-x-tokens", {});
        expect(failed(plan)).toEqual([]);
    });

    it("a source cast with a different X fails the token assertion", () => {
        const plan = runPlan(planSmokeTest(createX, ENTERS_HOST));
        const source = seededSource(plan)!;
        source.chosenXOnCast = source.chosenXOnCast! + 1;
        runAbilitySite(plan, createX, "smoke-chosen-x-tokens-off", {});
        expect(failed(plan)).not.toEqual([]);
    });

    it("bounds a library search by the snapshot and finds that many", () => {
        const plan = runPlan(planSmokeTest(searchX, ENTERS_HOST));
        expect(seededSource(plan)?.chosenXOnCast).toBeGreaterThan(0);
        runAbilitySite(plan, searchX, "smoke-chosen-x-search", {});
        expect(failed(plan)).toEqual([]);
    });

    it("a source cast with a smaller X refuses the canned answer", () => {
        const plan = runPlan(planSmokeTest(searchX, ENTERS_HOST));
        const source = seededSource(plan)!;
        const x = source.chosenXOnCast!;
        source.chosenXOnCast = x - 1;
        expect(() =>
            runAbilitySite(plan, searchX, "smoke-chosen-x-search-off", {})
        ).toThrow(`at most ${x - 1}`);
    });

    it("stays a skip at a spell, which has no source permanent", () => {
        const plan = planSmokeTest(createX, SPELL_HOST);
        expect(plan.kind).toBe("skip");
        if (plan.kind !== "skip") return;
        expect(plan.reason).toContain("$source.chosenXOnCast");
    });
});
