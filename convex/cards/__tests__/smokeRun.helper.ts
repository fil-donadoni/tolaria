// Pushes and resolves one planned smoke run through the REAL resolution path
// (`resolveTopOfStack`): shared by the catalogue sweep
// (`effectScriptSmoke.test.ts`) and the generator's own unit tests, so both
// put the same stack item behind a scenario.

import { registerTokenDefinition } from "..";
import type { EffectOp, TargetRequirement } from "../types";
import { CASTER_ID, type Plan } from "../../gre/effects/scenarioGenerator";
import type { DslSite } from "./smokeSites.helper";
import { makeInstance } from "./setup.helper";
import { resolveAnsweringChoices } from "./smokeChoices.helper";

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

/** Runs one spell-site script through resolution; the plan's
 *  scenario state is the post-state. */
export function runSpellSite(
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
        ...notedManaSpentOf(plan),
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

/** The mana a converge script's cast paid, snapshotted onto the stack item
 *  where `{ colorsSpentToCast }` reads it (CR 207.2c). */
function notedManaSpentOf(plan: Extract<Plan, { kind: "run" }>): {
    notedManaSpent?: Record<string, number>;
} {
    const paid = plan.scenario.notedManaSpent;
    return paid === undefined ? {} : { notedManaSpent: { ...paid } };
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
export function runAbilitySite(
    plan: Extract<Plan, { kind: "run" }>,
    effects: EffectOp[],
    id: string,
    site: Pick<DslSite, "targetRequirement">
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
                  // CR 611.2c — the players the trigger's grant froze.
                  ...(plan.scenario.grantPayload === undefined
                      ? {}
                      : { delayedPayload: { ...plan.scenario.grantPayload } }),
              }),
        targets: plan.scenario.targets,
        ...chosenXOf(plan),
        ...kickerPaymentsOf(plan),
        ...notedManaSpentOf(plan),
        ...additionalSacrificeSnapshotOf(plan),
    });
    resolveAnsweringChoices(state, plan.scenario);
}
