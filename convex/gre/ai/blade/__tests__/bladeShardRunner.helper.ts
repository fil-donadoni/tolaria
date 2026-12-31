/**
 * Blade-scenario suite — the shared runner behind the shard spec files
 * (issue #1427, PRD #1423; sharded by issue #4482).
 *
 * NOT part of `bun run test:app`. Run the suite with `bun run test:blade`.
 * Every entry is asserted: one that is not in `knownFailures.ts` must pass at
 * its declared budget, one that is must fail, and is red with "delete its row"
 * the day it passes (ADR 0070 §2).
 *
 * Each `blade.shard-N.spec.ts` calls `registerBladeShard(N)`: shard N runs the
 * entries `bladeShardOf` assigns it (`../shard.ts`), so the registry spreads over
 * the config's workers instead of running serially in one file. Shard 0 also
 * carries the registry-integrity and determinism suites — they are cheap and
 * need to run exactly once.
 */

import { describe, expect, it } from "vitest";
import {
    BLADE_SCENARIOS,
    bladeScenariosForTier,
    findBladeScenario,
    runBladeScenario,
} from "..";
import {
    bladeVerdictProblem,
    isKnownFailure,
    knownFailureProblems,
} from "../knownFailures";
import { BLADE_LINES } from "../lines";
import { BLADE_SEQUENCES } from "../sequences";
import { BLADE_SHARDS, bladeShardSlice } from "../shard";
import { resolveBladeVariant } from "../variant";
import { playbookOfEnv } from "./playbookFiles.helper";
import { mustTierSidesOf, type MustTierSide } from "../../playbook/split";

// Optional SEARCH-VARIANT leg (issue #2684):
//   BLADE_VARIANT=<name from LADDER_VARIANTS> bun run test:blade
// runs every entry with that variant installed. This is how a
// ladder candidate answers "all `must` entries still green with the knob ON",
// which is an acceptance criterion of every strength experiment and was
// previously unanswerable without hand-editing the runner.
//
// An unknown name THROWS rather than falling back to "no variant" — the same
// fail-loud rule `resolveCorpusVariant` follows (`decisionCorpus.ts`): a
// typo'd variant that silently ran the baseline would report "the variant
// breaks nothing", which is indistinguishable from the real answer and wrong.
//
// One name is SYNTHETIC rather than a registry entry (issue #3399, the
// root-rule moratorium): `BLADE_VARIANT=no-rule:<mechanism>[,<mechanism>]`
// turns the named root rules off for every entry. That is half
// the moratorium's removal test — "`must` stays green without rule X" — and
// it deliberately does NOT live in `LADDER_VARIANTS`: that would be one
// registry entry per rule, each of which would then have to be remembered and
// deleted alongside its rule. An unknown or structural
// mechanism throws exactly as an unknown registry name does.
const VARIANT_NAME = process.env.BLADE_VARIANT;
const VARIANT = resolveBladeVariant(VARIANT_NAME);
// Optional PLAYBOOK leg (ADR 0187, issue #11347):
//   BLADE_PLAYBOOK=<entries.jsonl>[,…] BLADE_PLAYBOOK_CALIBRATION=<calibration.json> \
//     BLADE_VARIANT=playbook-calibrated-scale-1 bun run test:blade
// hands every entry's search an in-memory Playbook over those files — the
// `must` floor of a Playbook reading. Without a variant that weighs it the
// proposal is read and never steers.
// BLADE_PLAYBOOK_CALIBRATION=<calibration.json> gives the proposals their
// pull off the store's fitted curve; with none they pull nothing.
// BLADE_PLAYBOOK_POLICY=<dir> hands the Playbook the Policy the
// private export wrote in <dir>: the Brain + Policy `must` floor, read under
//   BLADE_VARIANT=playbook-policy-weight-1|2|4
// — a `playbook-policy-*` variant refuses to run without one, since the
// likeness reading would then steer under a Policy arm's name.
// BLADE_PLAYBOOK_CLASSES=<class>[,…] (issue #13712) keeps only the proposals
// whose move is in those Decision Classes.
if (
    VARIANT_NAME?.startsWith("playbook-policy-") &&
    !(process.env.BLADE_PLAYBOOK && process.env.BLADE_PLAYBOOK_POLICY)
) {
    throw new Error(
        `BLADE_VARIANT=${VARIANT_NAME} reads the Playbook Policy: name the store (BLADE_PLAYBOOK) and the Policy's directory (BLADE_PLAYBOOK_POLICY).`
    );
}
const { playbook: PLAYBOOK, line: PLAYBOOK_LINE } = await playbookOfEnv(
    process.env.BLADE_PLAYBOOK,
    process.env.BLADE_PLAYBOOK_CALIBRATION,
    process.env.BLADE_PLAYBOOK_POLICY,
    process.env.BLADE_PLAYBOOK_CLASSES
);
// Optional MUST-SIDE leg (issue #12050, ADR 0187 Amendment III point 5):
//   BLADE_MUST_SIDE=held-out|store BLADE_PLAYBOOK=… bun run test:blade
// runs only the `must` entries on that side of the must tier's own cut
// (`mustTierSidesOf`): the held-out fifth, which no export ever stores, reads
// whether the Playbook generalises; the store side, whether it holds what it
// was given. The suite's name says which, so the two are reported apart.
const MUST_SIDE = process.env.BLADE_MUST_SIDE as MustTierSide | undefined;
if (
    MUST_SIDE !== undefined &&
    MUST_SIDE !== "held-out" &&
    MUST_SIDE !== "store"
) {
    throw new Error(
        `BLADE_MUST_SIDE must be "held-out" or "store" (got "${MUST_SIDE}").`
    );
}
const MUST_SIDES = MUST_SIDE ? mustTierSidesOf(BLADE_SCENARIOS) : null;

const tierScenarios = bladeScenariosForTier("must").filter(
    (s) => MUST_SIDES === null || MUST_SIDES.get(s.label) === MUST_SIDE
);

// Optional SEED leg (issue #13714):
//   BLADE_SEEDS=101,102,103,104,105 bun run test:blade
// runs every entry on these seeds in place of its own: how many verdicts move
// by chance alone, the noise a comparison between two arms is read against.
const SEEDS = process.env.BLADE_SEEDS?.split(",").map(Number);
if (SEEDS?.some((n) => !Number.isInteger(n))) {
    throw new Error(
        `BLADE_SEEDS must be integers separated by commas (got "${process.env.BLADE_SEEDS}").`
    );
}

const VARIANT_SUFFIX =
    (VARIANT ? ` [variant: ${VARIANT.name}]` : "") +
    (PLAYBOOK ? ` [${PLAYBOOK_LINE}]` : "") +
    (SEEDS ? ` [seeds ${SEEDS.join(",")}]` : "") +
    (MUST_SIDE
        ? ` [must ${MUST_SIDE === "held-out" ? "held-out fifth" : "store side"}: ${tierScenarios.length} entries]`
        : "");

/** A run under a variant, a Playbook or other seeds: the known-failures list
 *  claims what the production search does on an entry's own seeds, so it is
 *  not held to its rows here. */
const EXPERIMENT = Boolean(VARIANT || PLAYBOOK || SEEDS);

/**
 * vitest's "no timeout" (issue #6567): a blade verdict depends on `iterations`
 * and seeds, never on how long the machine took to compute it.
 *
 * `searchWithTrace` is synchronous, so a timeout cannot interrupt it: vitest
 * lets the body finish, then fails the test for having taken too long. That is
 * a wall-clock assertion on an already-computed verdict, and it catches no hang
 * (a loop in sync code never reaches the check). The project's `testTimeout`
 * stays the budget of health's headroom advisory (issue #5484), where an
 * entry's cost remains visible, and the ceiling of this suite's cheap tests.
 */
const NO_WALL_CLOCK_CEILING = { timeout: 0 } as const;

/** Register shard `shard` (0-based) of the blade suite in the calling spec file. */
export function registerBladeShard(shard: number): void {
    const scenarios = bladeShardSlice(tierScenarios, shard);

    if (shard === 0) {
        describe(`blade suite — registry integrity`, () => {
            it("every entry has a unique label", () => {
                const labels = BLADE_SCENARIOS.map((s) => s.label);
                expect(new Set(labels).size).toBe(labels.length);
            });

            it("every entry uses an iterations budget, never wall-clock", () => {
                for (const s of BLADE_SCENARIOS) {
                    expect(
                        s.budget.iterations,
                        `${s.label}: iterations must be positive`
                    ).toBeGreaterThan(0);
                    // A `timeMs` budget would make the chosen move machine-dependent.
                    expect(
                        Object.keys(s.budget),
                        `${s.label}: budget must declare iterations only`
                    ).toEqual(["iterations"]);
                }
            });

            it("every known failure names an entry, once, with its issue", () => {
                expect(
                    knownFailureProblems(
                        [
                            ...BLADE_SCENARIOS,
                            ...BLADE_LINES,
                            ...BLADE_SEQUENCES,
                        ].map((e) => e.label)
                    )
                ).toEqual([]);
            });

            it("no entry's verdict carries a wall-clock ceiling (issue #6567)", ({
                task,
            }) => {
                const entries = task.file.tasks
                    .filter(
                        (t) =>
                            t.type === "suite" && t.name.includes(" must tier")
                    )
                    .flatMap((t) => (t.type === "suite" ? t.tasks : []));
                expect(entries.length).toBeGreaterThan(0);
                for (const entry of entries) {
                    expect(
                        entry.type === "test" ? entry.timeout : undefined,
                        `${entry.name}: a sync search cannot be interrupted, a timeout only fails a finished verdict`
                    ).toBe(NO_WALL_CLOCK_CEILING.timeout);
                }
            });

            it("every discriminating-pair entry names its partner (issue #1487)", () => {
                // A pair half is only meaningful WITH its partner: a bot that never
                // casts passes the forbidden half, one that always casts passes the
                // expected half. Naming the partner in the note makes deleting one
                // half obvious in the diff instead of silently gutting the other.
                // A pair declared in data (`pairOf`, issue #4797) names its
                // partner by the link, in either direction.
                const pair = BLADE_SCENARIOS.filter((s) =>
                    s.label.startsWith("discriminating pair:")
                );
                expect(pair.length).toBeGreaterThanOrEqual(2);
                for (const s of pair) {
                    const partner = pair.find(
                        (o) =>
                            o !== s &&
                            (s.note?.includes(o.label) ||
                                s.pairOf?.anchor === o.label ||
                                o.pairOf?.anchor === s.label)
                    );
                    expect(
                        partner,
                        `${s.label}: its note must quote its partner entry's label, or a \`pairOf\` must link the two`
                    ).toBeDefined();
                }
            });
        });

        describe("blade suite — determinism (acceptance criterion, #1427)", () => {
            // The suite is only a metric if it is reproducible. Re-running an entry
            // with the same registry and the same seeds must produce the identical
            // chosen move — same machine, same run, and (because the base state, the
            // shuffle seed and the iteration budget are all fixed constants) any other
            // machine too.
            //
            // Probed across three SHAPES (issue #1522), not just the first registry
            // entry (`scenarios[0]`, which never happened to exercise `setup` or a
            // choice-node root): a PLAIN spec-only entry exercises the base build
            // path alone; a SETUP-BEARING entry exercises `applyBladeSetup`'s own
            // engine calls (`emitPermanentEntered` / `processPendingActionTriggers`,
            // CR 603.6/603.2); a CHOICE-NODE-ROOT entry exercises the search's
            // choice-candidate path (`choiceCandidates.ts`, the live search-library
            // choice of a cracked fetchland, CR 701.23). Each is a DIFFERENT place a
            // stray `Date.now()`/object-iteration-order/`Math.random` could leak in —
            // a regression confined to one shape would have stayed invisible behind
            // a single-entry probe.
            const PROBE_LABELS = [
                // Plain — no `setup`.
                "positive-control: plays its only land on an empty board",
                // Setup-bearing — an `etb-trigger` step walks the board forward.
                "charter: Stifles its own Phyrexian Dreadnought trigger",
                // Choice-node root — the chosen move IS a `resolution-choice`.
                "charter: fetches the land that makes its removal castable",
            ] as const;

            it.each(PROBE_LABELS)(
                "re-running %s yields the identical chosen move",
                NO_WALL_CLOCK_CEILING,
                (label) => {
                    const probe = findBladeScenario(label);
                    expect(
                        probe,
                        `registry entry "${label}" not found`
                    ).toBeDefined();
                    const first = runBladeScenario(
                        probe!,
                        VARIANT,
                        "search",
                        PLAYBOOK
                    );
                    const second = runBladeScenario(
                        probe!,
                        VARIANT,
                        "search",
                        PLAYBOOK
                    );
                    expect(second.seeds.map((s) => s.move)).toEqual(
                        first.seeds.map((s) => s.move)
                    );
                    expect(second.ok).toBe(first.ok);
                }
            );
        });
    }

    describe(`blade suite — must tier${VARIANT_SUFFIX} — shard ${shard + 1}/${BLADE_SHARDS}`, () => {
        if (scenarios.length === 0) {
            it("has no scenarios in this shard", () => {
                expect(scenarios).toHaveLength(0);
            });
        }

        for (const scenario of scenarios) {
            it(scenario.label, NO_WALL_CLOCK_CEILING, () => {
                const result = runBladeScenario(
                    SEEDS ? { ...scenario, seeds: SEEDS } : scenario,
                    VARIANT,
                    "search",
                    PLAYBOOK
                );
                const problem = bladeVerdictProblem(scenario.label, result, {
                    experiment: EXPERIMENT,
                });
                if (EXPERIMENT && isKnownFailure(scenario.label))
                    console.log(
                        `[blade:known-failure] ${result.ok ? "PASS" : "FAIL"} ${scenario.label}`
                    );
                expect(problem, problem).toBe("");
            });
        }
    });
}
