/**
 * Blade-scenario suite — the shared runner behind the shard spec files
 * (issue #1427, PRD #1423; sharded by issue #4482).
 *
 * NOT part of `bun run test:app`. Run the suite with:
 *   bun run test:blade           → `must` tier, real assertions, BLOCKING
 *   bun run test:blade:stretch   → `stretch` tier, report-only, manual. Every
 *                                   scenario's own verdict is printed, never
 *                                   asserted (only that it ran: one result
 *                                   row per declared seed, issue #4769) —
 *                                   with one exception: a
 *                                   `beyondBudget` entry's claim ("still fails
 *                                   at its declared budget") IS asserted here,
 *                                   so a bot improvement surfaces as a red
 *                                   stretch check plus a promotion hint, never
 *                                   as a red `must` check (issue #1517).
 *
 * The tier is selected by the `BLADE_TIER` env var (default `must`) so both
 * modes share one runner and one config — see `vitest.blade.config.ts`.
 *
 * Each `blade.shard-N.spec.ts` calls `registerBladeShard(N)`: shard N runs the
 * entries `bladeShardOf` assigns it (`../shard.ts`), so the tier spreads over
 * the config's workers instead of running serially in one file. Shard 0 also
 * carries the registry-integrity and determinism suites — they are cheap and
 * need to run exactly once.
 */

import { describe, expect, it } from "vitest";
import {
    BLADE_SCENARIOS,
    bladeScenarioSeeds,
    bladeScenariosForTier,
    describeBeyondBudget,
    findBladeScenario,
    runBladeScenario,
    type BladeTier,
} from "..";
import { BLADE_SHARDS, bladeShardSlice } from "../shard";
import { resolveBladeVariant } from "../variant";
import { playbookOfEnv } from "./playbookFiles.helper";
import { mustTierSidesOf, type MustTierSide } from "../../playbook/split";

const TIER = (process.env.BLADE_TIER ?? "must") as BladeTier;

if (TIER !== "must" && TIER !== "stretch") {
    throw new Error(
        `BLADE_TIER must be "must" or "stretch" (got "${process.env.BLADE_TIER}").`
    );
}

// Optional SEARCH-VARIANT leg (issue #2684):
//   BLADE_VARIANT=<name from LADDER_VARIANTS> bun run test:blade
// runs every entry of the tier with that variant installed. This is how a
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
// turns the named root rules off for every entry of the tier. That is half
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
// pull off the store's fitted curve (issue #12048); with none they pull nothing.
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
    (TIER !== "must" || (MUST_SIDE !== "held-out" && MUST_SIDE !== "store"))
) {
    throw new Error(
        `BLADE_MUST_SIDE must be "held-out" or "store", on the must tier (got "${MUST_SIDE}", tier "${TIER}").`
    );
}
const MUST_SIDES = MUST_SIDE ? mustTierSidesOf(BLADE_SCENARIOS) : null;

const tierScenarios = bladeScenariosForTier(TIER).filter(
    (s) => MUST_SIDES === null || MUST_SIDES.get(s.label) === MUST_SIDE
);

const VARIANT_SUFFIX =
    (VARIANT ? ` [variant: ${VARIANT.name}]` : "") +
    (PLAYBOOK ? ` [${PLAYBOOK_LINE}]` : "") +
    (MUST_SIDE
        ? ` [must ${MUST_SIDE === "held-out" ? "held-out fifth" : "store side"}: ${tierScenarios.length} entries]`
        : "");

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

            it("no `must` entry claims to be beyond its budget (ADR 0070 §2)", () => {
                // A `must` entry passes at its declared, production-range budget by
                // definition. Recording a beyond-budget cause on one would mean the
                // blocking tier is green only above production — the exact thing the
                // budget rule exists to prevent.
                for (const s of BLADE_SCENARIOS) {
                    if (s.tier !== "must") continue;
                    expect(
                        s.beyondBudget,
                        `${s.label}: a beyond-budget entry belongs in the stretch tier`
                    ).toBeUndefined();
                }
            });

            it("a beyond-budget entry classifies its cause with a budget it actually exceeds", () => {
                // Shape only — cheap, no search. Safe to run in BOTH the blocking
                // `must` job and the report-only `stretch` job. The behavior-
                // dependent part (does it really still fail at `budget`?) lives in
                // the stretch-tier loop below (issue #1517) — running a real ISMCTS
                // search here, unconditionally, is what let a bot IMPROVEMENT redden
                // the blocking job.
                for (const s of BLADE_SCENARIOS) {
                    if (!s.beyondBudget) continue;
                    expect(
                        [
                            "branching",
                            "horizon",
                            "hidden-information",
                            "valuation",
                        ],
                        `${s.label}: unknown beyond-budget cause`
                    ).toContain(s.beyondBudget.cause);
                    if (s.beyondBudget.passesAt) {
                        expect(
                            s.beyondBudget.passesAt.iterations,
                            `${s.label}: passesAt must exceed the declared budget`
                        ).toBeGreaterThan(s.budget.iterations);
                    } else {
                        // Omitting `passesAt` is honest for exactly two causes.
                        // `valuation` (issue #1518): a mis-valued subtree converges
                        // AWAY from the right move as budget rises, so there is no
                        // passing budget to record — the type says so, no measurement
                        // could. `horizon` (ADR 0102, issue #3138): when the payoff
                        // sits behind a LOOP, ~40 plies of identical activations
                        // separate the position from lethal and what clears it is the
                        // CR 733 shortcut Move (PRD #2687), not more iterations.
                        // `branching` and `hidden-information` name a genuine compute
                        // shortfall that more search eventually clears, so they must
                        // carry the budget that clears it.
                        expect(
                            ["valuation", "horizon"],
                            `${s.label}: omitting passesAt is only valid for cause "valuation" or "horizon"`
                        ).toContain(s.beyondBudget.cause);
                        // ...and `horizon` still owes a NUMBER (issue #3138 review).
                        // "No budget clears this" is a claim about a search that was
                        // run; `valuation` is the one cause whose type doc discharges
                        // that claim a priori. Everything else must name the highest
                        // budget it actually swept, or an entry written with no sweep
                        // at all is green — `note` is the field this spec deliberately
                        // refuses to check, so it cannot be the evidence.
                        if (s.beyondBudget.cause !== "valuation") {
                            expect(
                                s.beyondBudget.sweptTo?.iterations,
                                `${s.label}: omitting passesAt on cause "${s.beyondBudget.cause}" requires sweptTo — the highest budget swept, which must exceed the declared budget`
                            ).toBeGreaterThan(s.budget.iterations);
                        }
                    }
                    // The `note` is deliberately left unasserted. No mechanical check
                    // distinguishes "names the missing knowledge" from 20+ characters
                    // of filler, and the old `note.length > 20` only pretended to —
                    // the honesty check below (stretch tier only) is what actually
                    // enforces the claim, not a string length.
                }
            });

            it("no entry's verdict carries a wall-clock ceiling (issue #6567)", ({
                task,
            }) => {
                const entries = task.file.tasks
                    .filter(
                        (t) =>
                            t.type === "suite" &&
                            t.name.includes(` ${TIER} tier`)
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

    describe(`blade suite — ${TIER} tier${VARIANT_SUFFIX} — shard ${shard + 1}/${BLADE_SHARDS}`, () => {
        if (scenarios.length === 0) {
            it(`has no ${TIER} scenarios in this shard`, () => {
                expect(scenarios).toHaveLength(0);
            });
        }

        for (const scenario of scenarios) {
            it(scenario.label, NO_WALL_CLOCK_CEILING, () => {
                const result = runBladeScenario(
                    scenario,
                    VARIANT,
                    "search",
                    PLAYBOOK
                );
                if (TIER === "stretch") {
                    // Report-only: a stretch entry documents a position the bot is
                    // not expected to solve yet. Print the verdict, never fail on
                    // it — the verdict is the report line, not the test status.
                    // What IS asserted is that the entry ran to completion: one
                    // result row per declared seed, in order (issue #4769). Every
                    // project runs with `requireAssertions`, so without this an
                    // entry with no `beyondBudget` claim failed whatever its
                    // verdict, and the tier's exit code carried no information.
                    expect(result.seeds.map((s) => s.seed)).toEqual(
                        bladeScenarioSeeds(scenario)
                    );
                    const verdict = result.ok ? "PASS" : "FAIL";
                    const detail = result.ok
                        ? result.seeds
                              .map(
                                  (s) => `seed ${s.seed}: ${s.moveDescription}`
                              )
                              .join("; ")
                        : result.failureMessage;
                    console.log(
                        `[blade:stretch] ${verdict} ${scenario.label} — ${detail}`
                    );
                    // ADR 0070 §2 — a beyond-budget entry names WHY it needs more
                    // than production search, and the report prints that cause.
                    // "needs more iterations" is never an accepted verdict; each
                    // cause names a missing piece of bot knowledge instead.
                    if (result.beyondBudget) {
                        console.log(
                            `[blade:stretch]   ↳ ${describeBeyondBudget(result.beyondBudget)}`
                        );
                    }
                    if (scenario.beyondBudget) {
                        // THE CLAIM ITSELF (issue #1487 review finding #2, moved
                        // off the blocking job by issue #1517). Reuses the
                        // `result` already computed above — no second search —
                        // and only ever runs here, in the report-only stretch
                        // job, never in the blocking must job.
                        //
                        // An entry the bot now solves at its declared budget
                        // means the stretch report would otherwise keep printing
                        // a FALSE "beyond budget [...]" verdict, destroying
                        // exactly the honesty the classification exists to
                        // provide — so surface it as a promotion signal, then
                        // assert the claim: at `budget`, the entry must
                        // genuinely FAIL. `continue-on-error` on the stretch job
                        // means this can go red here without ever blocking a
                        // merge. When it does, the BOT GOT BETTER — delete the
                        // entry's `beyondBudget` block (and consider promoting it
                        // to `must`); never relax this assertion or raise the
                        // budget to keep it green.
                        if (result.ok) {
                            console.log(
                                `[blade:stretch]   ↳ PROMOTION HINT — "${scenario.label}" now passes at its declared budget (${scenario.budget.iterations} iterations) — consider promoting it to \`must\` and deleting its \`beyondBudget\` block.`
                            );
                        }
                        expect(
                            result.ok,
                            `${scenario.label}: declares beyondBudget but PASSES at ${scenario.budget.iterations} iterations — the claim is stale, remove \`beyondBudget\``
                        ).toBe(false);
                    }
                    return;
                }
                expect(result.ok, result.failureMessage).toBe(true);
            });
        }
    });
}
