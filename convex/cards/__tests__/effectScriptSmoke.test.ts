// Catalogue-wide DSL smoke sweep (ADR 0045 testing regime, issue #804). For
// EVERY DSL-only Effect Script in the catalogue — spell sites (`card.effects`)
// and ability sites (activated / triggered `effects[]`) — this derives a canned
// scenario from the script (via `planSmokeTest`), executes it through the REAL
// resolution path (`resolveTopOfStack`), and asserts the outcomes the script
// itself declares. Zero authoring cost per card: a new DSL card is picked up
// automatically.
//
// A script the generator cannot faithfully scenario-ize is reported as an
// explicit SKIP with a reason (collected and printed) — never silently green
// (issue #804 acceptance criteria). The sweep also fails if it becomes vacuous
// (no DSL card ran), so deleting the last DSL card can't hide a regression.
//
// A skip is only as good as the guard its reason names. An `op-covered` skip
// leans on the Op's own test, and the sweep checks one exists; a
// `card-dependent` one leans on a per-card test the per-Op regime never owes,
// so every such site is UNGUARDED and listed in a baseline that only shrinks
// (`effectScriptSmoke.baseline.ts`) — a new one reds the sweep. A skipped
// script still runs the top-level Ops the planner can model
// (`planSmokePartial`), so one unmodelled Op no longer hides its siblings.
//
// The generator's own construction / derivation / skip-reporting logic is unit
// tested in `convex/gre/effects/__tests__/scenarioGenerator.test.ts`; this file
// is only the end-to-end wiring over the live catalogue.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import { getAllCards, registerTokenDefinition } from "..";
import type { EffectOp, TargetRequirement } from "../types";
import {
    announcedSlotController,
    announcedSlotZone,
    announcedSpellRequirement,
    announcedTargetTypes,
    CASTER_ID,
    FILLER_CARD_DEFINITION,
    planSmokeBranches,
    planSmokePartial,
    SMOKE_SKIP_CLASS,
    smokeSkipGuard,
    SOURCE_PERMANENT_ID,
    type Plan,
    type SmokeSkip,
} from "../../gre/effects/scenarioGenerator";
import { expandModular, MODULAR_TRIGGER_ID } from "../abilities/modular";
import { collectDslSites, type DslSite } from "./smokeSites.helper";
import { makeInstance } from "./setup.helper";
import { resolveAnsweringChoices } from "./smokeChoices.helper";
import { UnsupportedEffectShapeError } from "../../gre/effects/unsupportedShape";
import {
    UNGUARDED_SMOKE_SITES,
    UNGUARDED_SMOKE_SITES_CEILING,
} from "./effectScriptSmoke.baseline";

// The filler card the generated scenarios use for targets / library / zones.
// Register the ONE canonical definition (`scenarioGenerator.ts`) — do not
// hand-copy this literal (issue #926 test-isolation postmortem: a divergent
// copy in `scenarioGenerator.test.ts` used to race this one under the node
// project's `isolate: false`, last-registration-wins).
registerTokenDefinition(FILLER_CARD_DEFINITION);

/** Builds the `targetRequirement` a synthetic host needs so the announced
 *  targets in the plan are legal at cast. Derived from the scenario's target
 *  kind — a single slot in the catalogue today. A spell slot carries the
 *  site's OWN requirement: the seeded spell was built to meet it, and a spell
 *  re-checks it on resolution (CR 608.2b), so a seed it refuses fizzles the
 *  run instead of passing. */
function requirementFor(
    plan: Extract<Plan, { kind: "run" }>,
    site: Pick<DslSite, "targetRequirement">
): TargetRequirement | undefined {
    const kind = plan.scenario.targetKind;
    if (kind === "none") return undefined;
    if (kind === "spell") return site.targetRequirement;
    if (kind === "player") return { type: "player", count: 1 };
    if (kind === "graveyard-card")
        return { type: "card", count: 1, zone: "graveyard" };
    return { type: "any", count: 1 };
}

/** Runs one spell-site script through resolution and returns the post-state. */
function runSpellSite(
    plan: Extract<Plan, { kind: "run" }>,
    effects: EffectOp[],
    id: string,
    site: DslSite
): void {
    const targetRequirement = requirementFor(plan, site);
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
        types: ["Sorcery"],
        effects,
        ...(targetRequirement ? { targetRequirement } : {}),
    });
    const state = plan.scenario.state;
    state.stack.push({
        ...makeInstance(id, {
            controllerId: CASTER_ID,
            ownerId: CASTER_ID,
            zone: "hand",
        }),
        castById: CASTER_ID,
        targets: plan.scenario.targets,
        ...chosenXOf(plan),
        ...kickerPaymentsOf(plan),
        ...additionalSacrificeSnapshotOf(plan),
    });
    resolveAnsweringChoices(state, plan.scenario);
}

/** The announced {X} the plan's assertions were derived from, snapshotted onto
 *  the stack item where `getX()` reads it (CR 107.3a, issue #4022). */
function chosenXOf(plan: Extract<Plan, { kind: "run" }>): {
    chosenX?: number;
} {
    const x = plan.scenario.chosenX;
    return x === undefined ? {} : { chosenX: x };
}

/** The Kickers the branch plan paid, snapshotted onto the stack item where
 *  `{ kickerCount }` / `{ additionalCostPaid }` read them (CR 702.33). */
function kickerPaymentsOf(plan: Extract<Plan, { kind: "run" }>): {
    kickerPayments?: Record<string, number>;
} {
    const paid = plan.scenario.kickerPayments;
    return paid === undefined ? {} : { kickerPayments: { ...paid } };
}

/** The last-known characteristics of the permanent sacrificed to pay the
 *  host's cost, snapshotted onto the stack item where `{ sacrificed }` reads
 *  them (CR 608.2h). */
function additionalSacrificeSnapshotOf(plan: Extract<Plan, { kind: "run" }>): {
    additionalSacrificeSnapshot?: {
        mv: number;
        power: number;
        toughness: number;
    };
} {
    const snap = plan.scenario.additionalSacrificeSnapshot;
    return snap === undefined
        ? {}
        : { additionalSacrificeSnapshot: { ...snap } };
}

/** The kicker payments of another run plan of the same script, when this
 *  plan's differ — the opposite world to probe a branch run against. */
function flippedPayments(
    plans: Plan[],
    plan: Extract<Plan, { kind: "run" }>
): Record<string, number> | undefined {
    const mine = JSON.stringify(plan.scenario.kickerPayments ?? {});
    for (const other of plans) {
        if (other.kind !== "run") continue;
        const theirs = other.scenario.kickerPayments ?? {};
        if (JSON.stringify(theirs) !== mine) return { ...theirs };
    }
    return undefined;
}

/** Runs one ability-site script through resolution: registers a synthetic
 *  creature carrying the ability, drops the source permanent on the caster's
 *  battlefield (so `$source` binds — CR 608.2h), and pushes an activated-ability
 *  stack item. When the script acts on `$source` the generator has already
 *  seeded that permanent (`scenario.sourcePermanentId`, issue #3831) and the
 *  assertions were derived from it, so the stack item is pushed under ITS id —
 *  the id `$source` binds to (CR 113.7) — instead of a second source.
 *
 *  A plan carrying a `triggerEvent` (a script acting on an `$event` subject)
 *  is pushed as a TRIGGERED ability's item instead, with that event on it:
 *  the interpreter reads `$event` refs off the firing event (ADR 0049), which
 *  an activated item never carries. */
function runAbilitySite(
    plan: Extract<Plan, { kind: "run" }>,
    effects: EffectOp[],
    id: string,
    site: DslSite
): void {
    const abilityId = `${id}-ab`;
    const triggerEvent = plan.scenario.triggerEvent;
    const targetRequirement = requirementFor(plan, site);
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { R: 1 },
        types: ["Creature"],
        subtypes: ["Wizard"],
        power: 3,
        toughness: 3,
        ...(triggerEvent === undefined
            ? {
                  activatedAbilities: [
                      {
                          id: abilityId,
                          oracleText: "smoke",
                          cost: { tap: true },
                          useStack: true,
                          effects,
                          ...(targetRequirement ? { targetRequirement } : {}),
                      },
                  ],
              }
            : {
                  triggeredAbilities: [
                      {
                          id: abilityId,
                          oracleText: "smoke",
                          event: triggerEvent.type,
                          matches: () => true,
                          effects,
                          ...(targetRequirement ? { targetRequirement } : {}),
                      },
                  ],
              }),
    });
    const state = plan.scenario.state;
    const seeded = plan.scenario.sourcePermanentId;
    const source = makeInstance(id, {
        id: seeded ?? `${id}-src`,
        controllerId: CASTER_ID,
        ownerId: CASTER_ID,
        zone: "battlefield",
        isSummoningSick: false,
    });
    if (seeded === undefined)
        state.players.find((p) => p.id === CASTER_ID)!.battlefield.push(source);
    state.stack.push({
        ...source,
        zone: "stack",
        castById: CASTER_ID,
        ...(triggerEvent === undefined
            ? { abilityId }
            : {
                  triggeredAbilityId: abilityId,
                  triggerSourceId: source.id,
                  triggerEvent,
              }),
        targets: plan.scenario.targets,
        ...chosenXOf(plan),
        ...kickerPaymentsOf(plan),
        ...additionalSacrificeSnapshotOf(plan),
    });
    resolveAnsweringChoices(state, plan.scenario);
}

/** The planner's verdicts for one site: its plans, and the run its skipped
 *  script still gets when every plan is a skip. */
interface SiteVerdict {
    readonly site: DslSite;
    readonly plans: Plan[];
    readonly skipped: SmokeSkip[];
    readonly partial: ReturnType<typeof planSmokePartial>;
}

/** The card types the site's host announces targets of. */
function typesOf(site: DslSite): ReturnType<typeof announcedTargetTypes> {
    return announcedTargetTypes(
        site.targetRequirement,
        site.additionalTargetRequirements
    );
}

/** Where the site's announced slot object is, off its host's requirement. */
function slotZoneOf(site: DslSite): ReturnType<typeof announcedSlotZone> {
    return announcedSlotZone(
        site.targetRequirement,
        site.additionalTargetRequirements
    );
}

/** The spell the site's host announces as its target, when it names one. */
function spellOf(site: DslSite): ReturnType<typeof announcedSpellRequirement> {
    return announcedSpellRequirement(
        site.targetRequirement,
        site.additionalTargetRequirements
    );
}

/** Whose permanent the site's host announces as its target, when it says. */
function controllerOf(
    site: DslSite
): ReturnType<typeof announcedSlotController> {
    return announcedSlotController(
        site.targetRequirement,
        site.additionalTargetRequirements
    );
}

function verdictOf(site: DslSite): SiteVerdict {
    const slotZone = slotZoneOf(site);
    const types = typesOf(site);
    const spell = spellOf(site);
    const controller = controllerOf(site);
    const { plans, skipped } = planSmokeBranches(
        site.effects,
        site.host,
        slotZone,
        types,
        spell,
        controller
    );
    const partial = plans.every((plan) => plan.kind === "skip")
        ? planSmokePartial(
              site.effects,
              site.host,
              slotZone,
              types,
              spell,
              controller
          )
        : null;
    return { site, plans, skipped, partial };
}

/** Test files that are the sweep or the planner's own — a script they author
 *  is a planner fixture, not a test of the Op it names. */
const NOT_AN_OP_TEST = new Set([
    "effectScriptSmoke.test.ts",
    "scenarioGenerator.test.ts",
    "scenarioForEachSweep.test.ts",
    "scenarioCounter.test.ts",
    "scenarioZonePick.test.ts",
    "scenarioRuntimeForms.test.ts",
]);

/** Every Op name some test under `convex/` authors a script with
 *  (`op: "<name>"`) — what an `op-covered` skip's guard is checked against. */
function opsExercisedByTests(): ReadonlySet<string> {
    const root = fileURLToPath(new URL("../..", import.meta.url));
    const found = new Set<string>();
    const visit = (dir: string): void => {
        const entries = readdirSync(dir, { withFileTypes: true });
        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            const path = join(dir, entry.name);
            if (entry.isDirectory()) {
                if (
                    entry.name !== "_generated" &&
                    entry.name !== "node_modules"
                )
                    visit(path);
                continue;
            }
            if (!entry.name.endsWith(".test.ts")) continue;
            if (NOT_AN_OP_TEST.has(entry.name)) continue;
            const text = readFileSync(path, "utf8");
            const matches = text.matchAll(/\bop:\s*"([A-Za-z]+)"/g);
            for (const match of matches) found.add(match[1]!);
        }
    };
    visit(root);
    return found;
}

/** Whether a skip's guard exists: an `op-covered` skip raised by an Op some
 *  test exercises. A card-dependent skip, or an op-covered one with no Op or
 *  no test, is unguarded. */
function skipIsGuarded(
    skip: SmokeSkip,
    exercised: ReadonlySet<string>
): boolean {
    return (
        smokeSkipGuard(skip.code) === "op-test" &&
        skip.op !== undefined &&
        exercised.has(skip.op.op)
    );
}

/** A site every plan of which is a skip, with at least one unguarded skip. */
function isUnguarded(
    verdict: SiteVerdict,
    exercised: ReadonlySet<string>
): boolean {
    return verdict.plans.every(
        (plan) =>
            plan.kind === "skip" &&
            plan.skips.some((skip) => !skipIsGuarded(skip, exercised))
    );
}

/** Pushes and resolves one run plan at its site. */
function resolveSite(
    site: DslSite,
    plan: Extract<Plan, { kind: "run" }>,
    effects: EffectOp[],
    id: string
): void {
    if (site.pushes === "spell") runSpellSite(plan, effects, id, site);
    else runAbilitySite(plan, effects, id, site);
}

/** Pushes and resolves one run plan at its site, then checks each assertion. */
function runAndAssert(
    site: DslSite,
    plan: Extract<Plan, { kind: "run" }>,
    effects: EffectOp[],
    id: string,
    label: string
): void {
    resolveSite(site, plan, effects, id);
    const post = plan.scenario.state;
    for (const assertion of plan.assertions) {
        const result = assertion.check(post);
        expect(
            result.ok,
            `${label}: ${assertion.label} — ${result.detail ?? ""}`
        ).toBe(true);
    }
}

describe("DSL Effect Script smoke sweep (ADR 0045, issue #804)", () => {
    const sites = collectDslSites(getAllCards());
    const skips: string[] = [];
    const branchSkips: string[] = [];

    it("every DSL-only Effect Script's declared outcomes hold under canned resolution", () => {
        const exercised = opsExercisedByTests();
        let ran = 0;
        let skipped = 0;
        let partiallyRan = 0;
        let unguarded = 0;
        let plansRan = 0;
        let branchesRan = 0;
        sites.forEach((s, i) => {
            const verdict = verdictOf(s);
            const { plans } = verdict;
            for (const skip of verdict.skipped)
                branchSkips.push(`SKIP-BRANCH ${s.label}: ${skip.reason}`);
            plans.forEach((plan, p) => {
                if (plan.kind === "skip") {
                    skips.push(`SKIP ${s.label}: ${plan.reason}`);
                    return;
                }
                const id = `smoke-${s.pushes}-${i}-${p}`;
                runAndAssert(
                    s,
                    plan,
                    s.effects,
                    id,
                    `${s.label}${plan.branch ? ` ${plan.branch}` : ""}`
                );
                if (plan.branch !== undefined) {
                    branchesRan++;
                    const flipped = flippedPayments(plans, plan);
                    if (flipped !== undefined) {
                        // A branch run must tell its branch from the other:
                        // re-run the original script in the opposite kicker
                        // world on a fresh scenario; if every assertion still
                        // holds, the run proves nothing about the branch.
                        const fresh = planSmokeBranches(
                            s.effects,
                            s.host,
                            slotZoneOf(s),
                            typesOf(s),
                            spellOf(s),
                            controllerOf(s)
                        ).plans[p];
                        if (fresh?.kind === "run") {
                            const probe = {
                                ...fresh,
                                scenario: {
                                    ...fresh.scenario,
                                    kickerPayments: flipped,
                                },
                            };
                            const pid = `${id}-flip`;
                            if (s.pushes === "spell")
                                runSpellSite(probe, s.effects, pid, s);
                            else runAbilitySite(probe, s.effects, pid, s);
                            const stillHolds = fresh.assertions.every(
                                (a) => a.check(fresh.scenario.state).ok
                            );
                            if (stillHolds)
                                branchSkips.push(
                                    `SKIP-BRANCH ${s.label}: branch ${plan.branch} — its assertions also hold in the opposite kicker world, so the run does not tell the branches apart`
                                );
                        }
                    }
                }
                plansRan++;
            });
            if (plans.some((plan) => plan.kind === "run")) {
                ran++;
                return;
            }
            skipped++;
            if (isUnguarded(verdict, exercised)) unguarded++;
            // A skipped script's modelled Ops still run, as a script of
            // their own; the site stays counted as skipped.
            if (verdict.partial !== null) {
                partiallyRan++;
                runAndAssert(
                    s,
                    verdict.partial.plan,
                    verdict.partial.effects,
                    `smoke-${s.pushes}-${i}-partial`,
                    `${s.label} (without ${verdict.partial.dropped.map((op) => op.op).join(", ")})`
                );
            }
        });
        // Report the coverage on every run, and each skip explicitly — never
        // silently green (issue #804). A script whose `if` branches only
        // partly ran is listed per branch.
        console.info(
            `[DSL smoke sweep] ${sites.length} sites: ${ran} ran / ${skipped} skipped (${partiallyRan} of them partially ran) / ${unguarded} unguarded — ${plansRan} plans ran (${branchesRan} as an \`if\` branch), ${branchSkips.length} branches skipped` +
                (skips.length + branchSkips.length > 0
                    ? `:\n${[...skips, ...branchSkips].join("\n")}`
                    : "")
        );
    });

    it("no unguarded skipped site outside the shrink-only baseline (issue #11077)", () => {
        // An unguarded site is a script the sweep cannot run whose skip names
        // no guard that exists. The baseline lists each one by label; it may
        // only shrink: a new unguarded site reds here (model its form in the
        // generator), and a listed site that runs or became guarded is a
        // stale row to delete.
        const exercised = opsExercisedByTests();
        const found = new Set<string>();
        for (const s of sites)
            if (isUnguarded(verdictOf(s), exercised)) found.add(s.label);
        const baseline = new Set(UNGUARDED_SMOKE_SITES);
        expect(
            [...found].filter((label) => !baseline.has(label)).sort(),
            "unguarded smoke sites missing from the baseline — the baseline never grows (effectScriptSmoke.baseline.ts)"
        ).toEqual([]);
        expect(
            [...baseline].filter((label) => !found.has(label)).sort(),
            "stale baseline rows: these sites now run or are guarded — delete them and lower UNGUARDED_SMOKE_SITES_CEILING"
        ).toEqual([]);
        expect(UNGUARDED_SMOKE_SITES.length).toBeLessThanOrEqual(
            UNGUARDED_SMOKE_SITES_CEILING
        );
        expect(baseline.size).toBe(UNGUARDED_SMOKE_SITES.length);
    });

    it("the pre-fix Wandering Emperor −2 — `moveZone` to exile on a battlefield slot — is RED in the sweep (issue #10978)", () => {
        // CR 701.13a — exiling a permanent is the `exile` Op; the
        // announced-slot `moveZone` executor takes a battlefield permanent
        // only to a hand or a library, so this script gained 2 life and
        // exiled nothing. The sweep now models the slot (a tapped-creature
        // requirement names no zone: a battlefield permanent) and resolves
        // it, and the executor refuses the shape out loud under test.
        const emperor = getAllCards().find(
            (card) => card.id === "fab2d8a9-ab4c-4225-a570-22636293c17d"
        )!;
        const preFix = {
            ...emperor,
            activatedAbilities: emperor.activatedAbilities!.map((ability) =>
                ability.id === "the-wandering-emperor-minus2"
                    ? {
                          ...ability,
                          effects: [
                              {
                                  op: "moveZone",
                                  target: { target: 0 },
                                  to: "exile",
                              },
                              {
                                  op: "gainLife",
                                  player: "controller",
                                  amount: 2,
                              },
                          ] as EffectOp[],
                      }
                    : ability
            ),
        };
        const site = collectDslSites([preFix]).find((s) =>
            s.label.endsWith('"the-wandering-emperor-minus2"')
        )!;
        const [plan] = verdictOf(site).plans;
        expect(plan?.kind).toBe("run");
        if (plan?.kind !== "run") return;
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringMatching(/^moveZone moves target .* to exile$/),
            expect.stringMatching(/^gainLife 2/),
        ]);
        expect(() =>
            resolveSite(site, plan, site.effects, "smoke-emperor-pre-fix")
        ).toThrow(UnsupportedEffectShapeError);
    });

    it("a kicker-gated `if` script runs both its branches (issue #1707)", () => {
        // A comparison over the kicker payments is read off the canned
        // scenario: the script is cast unkicked AND kicked, and each cast
        // asserts the branch the interpreter really took.
        const both = sites.filter(
            (s) =>
                verdictOf(s).plans.filter(
                    (plan) => plan.kind === "run" && plan.branch !== undefined
                ).length >= 2
        );
        expect(both.length).toBeGreaterThan(0);
    });

    it("is not vacuous — at least one DSL script ran end-to-end", () => {
        // Recompute independently so this assertion doesn't depend on test
        // ordering (vitest may isolate `it` state).
        const runnable = sites.filter((s) =>
            verdictOf(s).plans.some((plan) => plan.kind === "run")
        );
        expect(runnable.length).toBeGreaterThanOrEqual(1);
    });

    it("every skip carries a non-empty reason and a known class (never silently green)", () => {
        for (const s of sites) {
            const { plans, skipped } = verdictOf(s);
            for (const plan of plans)
                if (plan.kind === "skip") {
                    expect(plan.reason.length, s.label).toBeGreaterThan(0);
                    for (const skip of plan.skips)
                        expect(
                            SMOKE_SKIP_CLASS[skip.code],
                            s.label
                        ).toBeDefined();
                }
            for (const skip of skipped)
                expect(skip.reason.length, s.label).toBeGreaterThan(0);
        }
    });
});

describe("a self leaves-the-battlefield trigger in the sweep — Modular (CR 702.43a, CR 603.10a)", () => {
    // A hand-written card carrying "modular 2": the injected trigger reads the
    // +1/+1 counters its source LEFT with, off the departure event (CR
    // 608.2h), asks its controller "you may" (CR 608.2d), and puts that many
    // on the announced artifact creature.
    const modularCard = expandModular({
        id: "smoke-modular-host",
        name: "Smoke Modular Host",
        rarity: "common",
        manaCost: { generic: 2 },
        types: ["Artifact", "Creature"],
        power: 0,
        toughness: 0,
        staticAbilities: ["modular 2"],
    });
    const site = collectDslSites([modularCard]).find((s) =>
        s.label.endsWith(`ability "${MODULAR_TRIGGER_ID}"`)
    )!;

    it("runs and asserts the counters moved — no unguarded site", () => {
        expect(site).toBeDefined();
        const verdict = verdictOf(site);
        expect(isUnguarded(verdict, opsExercisedByTests())).toBe(false);
        const runs = verdict.plans.filter(
            (plan): plan is Extract<Plan, { kind: "run" }> =>
                plan.kind === "run"
        );
        expect(runs).toHaveLength(1);
        const [plan] = runs;
        // The departed source is on no board: the event carries its counters.
        expect(plan.scenario.triggerEvent).toMatchObject({
            type: "PERMANENT_LEFT",
            instanceId: SOURCE_PERMANENT_ID,
            toZone: "graveyard",
        });
        expect(
            plan.scenario.state.players.some((p) =>
                p.battlefield.some((c) => c.id === SOURCE_PERMANENT_ID)
            )
        ).toBe(false);
        expect(plan.assertions.map((a) => a.label)).toEqual([
            expect.stringMatching(/^add 6 \+1\/\+1 counter\(s\) to permanent /),
        ]);
        runAndAssert(
            site,
            plan,
            site.effects,
            "smoke-modular-departure",
            site.label
        );
    });
});
