/**
 * The step tables of the health runs, and the derived-state grace.
 *
 * The runner that lived here (issue #3487) drove `health-main.ts`'s steps;
 * issue #12440 deleted both with the rest of the switched-off pipeline
 * (ADR 0191 §9). What stays is data its readers still need:
 * `HEALTH_GUARD_STEPS` (Scheduled Health's `guards` job), the guard tiers
 * the lane classifier and the censuses read, and `DERIVED_GRACE_MS`
 * (`derive:sync`).
 */

/**
 * The full gate, in series, stopping at the first red — the name of the
 * failing entry is what the RED verdict records as `failedStep`.
 *
 * `smoke:browser` (issue #12426) is the one step that is not offline: it
 * needs the local deployment and a browser, which is why it is not in
 * `check:all`. It is LAST, after every offline verdict, and it is a RELEASE
 * step: `bun run release` (`--release`) runs it, batch health never does
 * (issue #5378). It runs OUTSIDE the heavy-mutex hold, in its
 * own worktree when the offline half already stands. The verdict is still ONE
 * record per tip: offline green + browser green = GREEN. A browser step the
 * environment cut short is `infra` (`lib/health-verdict.ts`); one the tree
 * failed is RED.
 *
 * `check:ui --all`, the every-surface walk, is in NO automated run: 52 walks over three weeks found zero tree defects, and a layout
 * change comes only from a `src/**` diff, which pays its own scoped walk. It
 * stays a command run by hand (`PR_RECEIPT_GUARDS` below).
 *
 * THE RULE IS COST, NOT PHASE: a guard whose measured cost is
 * ≤ 10 s on the heavy tier belongs in a lane (the classifier's plan,
 * `check-lane.ts`); health-only is for guards that cost more, and each one is named in
 * `HEALTH_ONLY_GUARDS` below with its measured cost. A new guard states its
 * measured cost in its PR. The rule it replaced — "a new guard goes on
 * `health`, never on a PR-phase gate" — protected PRs from
 * COST, and applied to guards that cost nothing it only moved their failure
 * to the most expensive place: 19 of 40 RED tips in 14 days were violations
 * a 3-second check would have refused at `land`.
 *
 * `check:gaps`, `check:targets` and `check:test-hygiene` are the script
 * cheap guards (`CHEAP_GUARDS` in `check-lane.ts`, with their measured costs
 * and admission paths). They run in the lane on every diff that can move them
 * AND stay here, because health is the full gate — the lane is only where a
 * violation is first seen. The fourth row, `blade-index`, is a
 * bot-node vitest file, not a script: health runs it in the `test` step
 * (`test:bot`), never as an entry of this list. Here they run AFTER `check:all`, which holds
 * `check:oracle`: an un-regenerated lockfile is lockfile DRIFT, and that is
 * the error a reader must see, not a census computed off a stale file.
 * `check:targets` reads the same lockfile and allowlist as `check:gaps`, and
 * follows it.
 *
 * Exported so `check-gaps.test.ts` can assert the membership rather than
 * re-derive it from a regex over `health-main.ts` (which carries the gate's
 * zero-import constraint and cannot be imported by a test — it runs `main()`
 * on load).
 */
export const HEALTH_SCRIPTS: readonly string[] = [
    "worktree:init",
    "check:all",
    "check:gaps",
    "check:targets",
    "check:cube-ratings",
    "check:test-hygiene",
    "check:issue-log-comments",
    "check:duplicate-test-blocks",
    "test",
    "smoke:browser",
];

/**
 * The guards that are not vitest, run by Scheduled Health's `guards` job
 * (`scripts/health-guards.ts`, issue #12436): the whole-tree scans, ratchets
 * and censuses, and `check:ts` over the test files too — the Batch Gate
 * type-checks product code only. Each runs whatever the one before said and
 * reports through `health:report`; none blocks. A row that was a lane guard
 * (`CHEAP_GUARDS`, `check:all:inner`) and is not in `GUARD_TABLE` must be
 * here — `health-guards.test.ts` refuses the gap. Formatting is not a guard
 * (ADR 0191 §7, issue #12438): Prettier formats at commit and nothing checks
 * it. The diff-only guards
 * (`check:baseline-shrink`, `check:derived-in-diff`, `check:weight-noise`)
 * compare a PR to its merge base: on the base tip they have nothing to read.
 */
export const HEALTH_GUARD_STEPS: readonly string[] = [
    "lint",
    "check:ts",
    "check:index",
    "check:stubs",
    "check:oracle",
    "check:bundle",
    "check:convex-bundle",
    "check:gaps",
    "check:targets",
    "check:cube-ratings",
    "check:test-hygiene",
    "check:issue-log-comments",
    "check:duplicate-test-blocks",
    "cr:lint",
];

/**
 * The guards no SCOPED lane (`engine`, `skin`, `cards`, `docs`) runs, each
 * with its MEASURED cost — the only legal reason to keep a guard out of
 * a lane plan (issue #4963: ≤ 10 s on the heavy tier belongs in the lane;
 * ADR 0154 §3). The `full` lane is `check:pr` verbatim but its bot half
 * (ADR 0154 §11) and may still compose one of them. `check-lane.test.ts`'s census reds on a `check:*` package
 * script that is in neither a lane plan nor this list, and on an entry here
 * whose measured cost is within the lane budget or that a scoped lane runs.
 */
export const LANE_COST_BUDGET_S = 10;

export const HEALTH_ONLY_GUARDS: Readonly<
    Record<string, { measuredCostS: number; measured: string }>
> = {
    // The browser smoke (issue #12426, ADR 0191 §2): a `vite build`, then a
    // Solo and a Bot game in Chromium against the deployment — log in, Start
    // match, the board, one move, the Bot's answer — each game's card-data
    // download measured on the way (issue #5618). A browser step, so no
    // offline lane runs it: the Batch Gate runs it on a Mergify batch, and
    // `release` before a promotion.
    "smoke:browser": {
        measuredCostS: 149,
        measured:
            "`bun run smoke:browser` 149 s at load ~29 (2026-12-12; build 42 s, two games, one move and the Bot's answer)",
    },
    // The client bundle build (ADR 0154 §3, issue #5464): a full `vite build`
    // every lane paid for the duplicate-import class, now health's
    // `check:all`. `check:convex-bundle` is NOT here — 2 s, it rides the lane.
    "check:bundle": {
        measuredCostS: 24,
        measured:
            "`bun run check:bundle` 24 s at load ~10 (2026-10-12); 12.2/12.4/12.5/20.7 s in land logs land-4954/-4983/-5170/-4775",
    },
    // The bot fast lane (ADR 0154 §3, issue #5464): `TOLARIA_BOT_FAST=1` over
    // `bot-node` + `bot-dom` — `test:bot` with `HEAVY_BOT_GLOB` empty since
    // issue #2436. Its byte-identity pins (mana census, forced-pass pins) were
    // 29 of 34 vitest reds at `land` in 14 days, all base drift. Health runs
    // it as `test` → `test:bot`; the `full` lane runs the files a diff
    // reaches as `vitest(bot)`, whole on a Bot input (issue #6149).
    "test:bot": {
        measuredCostS: 100,
        measured:
            "bot fast lane in land logs: 99.6/100.1/107.8/176.2 s (land-4954/-4983/-5170/-4775, 2026-10)",
    },
};

/**
 * The third tier: `check:*` scripts that are NEVER GATED (issue #5458) — a
 * diagnostic report whose verdict no tip waits for. `bun run maintenance`
 * runs them by hand (`scripts/maintenance.ts`) and prints each report; no
 * lane, no health run and no `release` composes them. `check-lane.test.ts`'s
 * census accepts a `check:*` script here as placed, and reds on one that is
 * also in a lane or in `HEALTH_ONLY_GUARDS`.
 *
 * Membership is a JUDGMENT, not a cost: the report measures a capacity the
 * tree is not yet asked to hold, so a red one is a planning input, not a
 * broken tip. A guard that protects the tree as it is belongs in a lane or in
 * health, whatever it costs.
 */
export const MAINTENANCE_SCRIPTS: Readonly<
    Record<string, { measuredCostS: number; measured: string; why: string }>
> = {
    // The heap of one call per isolate module, today and at 35k cards (issue
    // #4853), armed by issue #4862: ~480 bundles + node probes, exit 1 on a
    // module over budget at TARGET scale, the client catalogue included. It
    // was 9–17 min of every health run (issue #5458).
    "check:convex-heap": {
        measuredCostS: 753,
        measured:
            "`bun run check:convex-heap` full walk, 478 modules: 753 s, load ~2-4 (2026-10-04)",
        why: "a 35k-card capacity analysis: over budget at target scale is a plan, not a red tip",
    },
};

/**
 * The `check:*` scripts a PR pays BY HAND and proves with a pasted receipt
 * that `land` re-derives — never a lane step (it needs a deployment and a
 * browser; a lane is offline), never a health or `release` step (issue
 * #6143). `check-lane.test.ts`'s census accepts a `check:*` script here as
 * placed, and reds on one that is also in a lane, in `HEALTH_ONLY_GUARDS` or
 * among `HEALTH_SCRIPTS`.
 */
export const PR_RECEIPT_GUARDS: Readonly<
    Record<string, { measuredCostS: number; measured: string; why: string }>
> = {
    // The browser lane (issue #2580): `--surface=` by hand to see a change,
    // `--all` once a night on a hosted runner (`ui-nightly.yml`, issue #12435).
    "check:ui": {
        measuredCostS: 879,
        measured:
            "`check:ui --all` in health: 14m39s green, 45m37s red (detach.log, 2026-10); 39 green full walks 2026-09-30..10-20, mean ~17 min",
        why: "needs a deployment and a browser, so never a lane step; no PR owes it — the nightly walk files issues (ADR 0191 §6, issue #12435)",
    },
    // The Draft Table Audit (issue #8895, PRD #8772): over 10 s, so not a lane
    // step. A diff touching the drafter, Auto-Build, the Card Profiles, the
    // Archetype Catalogue or the Capability registry pastes one `draft:audit:`
    // line per scope and `pr:checks draft-audit` re-derives it.
    "draft:audit": {
        measuredCostS: 14,
        measured:
            "`draft:audit --scope vintage-cube` 9 s + `--scope lea` 5 s, eight seeds each, 14 s for the pair a receipt re-derives (2026-11-10, load ~40); baseline 8.9 s + 10.1 s (docs/research/draft-table-audit-baseline.md, issue #8894)",
        why: "the pair is above the 10 s lane ceiling (issue #4963); the receipt keeps the cost off every diff that cannot move a build",
    },
};

/**
 * The grace a LATE Bot state gets before `derive:sync --settled` files its
 * issue (ADR 0159): one housekeeping period. `derive:sync` runs in
 * `post-merge.yml`'s `housekeeping` on every push and hourly at `:17` (its
 * backstop for a coalesced push), so a tip still late an hour after its
 * commit has outlived the backstop. It decides a filing, never a verdict.
 */
export const DERIVED_GRACE_MS = 60 * 60 * 1000;
