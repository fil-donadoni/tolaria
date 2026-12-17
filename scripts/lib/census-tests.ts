/**
 * Census TESTS: test files whose verdict depends on repo files they discover
 * through the filesystem — a `readdirSync` walk, a glob, `git ls-files` /
 * `git grep` — rather than import (issue #5535).
 *
 * The lane scopes vitest by the import graph (ADR 0154 §2, `test-reach.ts`),
 * and no import edge names a directory: a census was planned only when the
 * diff happened to touch a module it imports. A diff that changed only its
 * CORPUS passed the lane and turned the base red — PR #5534 added a
 * `.claude/` path to `dashboard-actions.test.ts`, `docs-lane.test.ts` (which
 * censuses every `scripts/__tests__` file naming `.claude/`) was not related,
 * and the next PR whose lane did reach it was refused for a violation it did
 * not introduce.
 *
 * ADMISSION, NOT SCOPING — the `CHEAP_GUARDS` shape (`check-lane.ts`) for a
 * census written as a vitest file: `relatedTests` adds each row's test to its
 * project whenever a changed path matches `admits`, so it rides the one
 * `vitest(related)` run and is never run twice. `admits` is the corpus the
 * test walks, wide on purpose: a census costs its file's runtime, a missed
 * input is a red base.
 *
 * A row over the lane's guard budget carries `healthOnly` with its measured
 * cost and is never admitted (the guard tier rule).
 *
 * `census-tests.test.ts` keeps the table honest: every test file a lane can
 * plan (`generalTests` ∪ `botTests` — `convex/`, `src/`, `scripts/`) matching `DIRECTORY_WALK` is a row here or in
 * `CENSUS_WALK_EXEMPT` with the reason its walk censuses no repo corpus. A
 * sweep of `src/` outside that census is never planned: a bare viewport
 * clamp under `src/` once landed past a lane that never ran
 * `cardSizingGuard`, and the base went RED. A `*.bot.test.ts` row is admitted
 * only into the `full` lane's bot half (`botRelatedTests`).
 */

export interface CensusTest {
    /** Repo-relative test file. */
    test: string;
    /** A changed repo-relative path the census reads. */
    admits: RegExp;
    /**
     * The measured cost of a census over the lane's ~10 s guard budget
     * (issue #4963's tier rule): declared, so the table stays whole, but never
     * admitted — health runs it with the full suite.
     */
    healthOnly?: string;
}

/** The source shapes that walk a directory or grep the tree. */
export const DIRECTORY_WALK =
    /\b(?:readdir|opendir|glob)(?:Sync)?\(|["']ls-files["']|\bgit (?:ls-files|grep)\b/;

export const CENSUS_TESTS: readonly CensusTest[] = [
    // vitest*.config.ts and package.json — every project a config declares must be reachable by the health retry
    {
        test: "scripts/__tests__/health-main-retry.test.ts",
        admits: /^(vitest(\..+)?\.config\.ts|package\.json)$/,
    },
    // scripts/__tests__/**/*.test.ts and the guard's own rule — no test pays the live lane-source walk unmarked
    {
        test: "scripts/__tests__/lane-sources-injected.test.ts",
        admits: /^scripts\/(__tests__\/.*\.test\.ts|lib\/live-lane-source-calls\.ts)$/,
    },
    // .claude/, docs/agents/ and CLAUDE.md — agent-facing names in resident docs
    {
        test: "scripts/__tests__/action-space.test.ts",
        admits: /^(\.claude|docs\/agents)\/|^CLAUDE\.md$/,
    },
    // scripts/**/*.ts and .claude/skills/**/*.md — banned data recipes
    {
        test: "scripts/__tests__/destructive-data-recipes.test.ts",
        admits: /^scripts\/|^\.claude\/skills\//,
    },
    // every tracked file — no text source reads as binary
    {
        test: "scripts/__tests__/source-control-bytes.test.ts",
        admits: /./,
    },
    // data/** and .gitattributes — every tracked artefact has ONE merge
    // classification across the registry, git and the planner (issue #6648)
    {
        test: "scripts/__tests__/artefact-classification.test.ts",
        admits: /^data\/|^\.gitattributes$/,
    },
    // data/card-profiles/residue/** — every Profile Census residue file
    // validates against the residue schema
    {
        test: "scripts/__tests__/profile-census.test.ts",
        admits: /^data\/card-profiles\/residue\//,
    },
    // docs, .claude, convex, src, scripts, GLOSSARY.md — no ADR 0001 beside an
    // ISMCTS/Brain word, no dead link into docs/adr/ (issue #8723); the guard
    // reads files through fs, so no import edge reaches it
    {
        test: "scripts/__tests__/adr-citation-drift.test.ts",
        admits: /^(docs|\.claude|convex|src|scripts)\/|^GLOSSARY\.md$/,
    },
    // docs/adr/ — every ADR has its index row
    { test: "scripts/__tests__/adr-index.test.ts", admits: /^docs\/adr\// },
    {
        test: "scripts/__tests__/research-banner.test.ts",
        admits: /^docs\/research\//,
    },
    // scripts/**/*.ts — no module but the lockfile's own reads the fragment table
    // (issue #6169); the file's other blocks are import-reached anyway
    {
        test: "scripts/__tests__/oracle-fragment-keys.test.ts",
        admits: /^scripts\/.*\.ts$/,
    },
    // src/, scripts/ — the accessibility-gate exemption attribute
    {
        test: "scripts/__tests__/axe-exemption-scope.test.ts",
        admits: /^(src|scripts)\//,
    },
    // every *.bot.test.ts under convex/, src/, scripts/
    {
        test: "scripts/__tests__/bot-fast-lane.test.ts",
        admits: /^(convex|src|scripts)\//,
    },
    // the bot-test boundary over convex/, src/, scripts/
    {
        test: "scripts/__tests__/bot-suite-boundary.test.ts",
        admits: /^(convex|src|scripts)\//,
    },
    // scripts/ and .claude/hooks/ — origin/<branch> literals
    {
        test: "scripts/__tests__/branches.test.ts",
        admits: /^(scripts|\.claude\/hooks)\//,
    },
    // the card sets' __tests__ files
    {
        test: "scripts/__tests__/card-test-seam-boundary.test.ts",
        admits: /^convex\/cards\/sets\//,
    },
    // every plannable test file — this table's own census (widened from
    // scripts/__tests__/ by issue #11465: a new sweep under src/ must be
    // refused at landing, not by the next health run)
    {
        test: "scripts/__tests__/census-tests.test.ts",
        admits: /^(convex|src|scripts)\/.*\.test\.tsx?$/,
    },
    // convex/ and src/ — nothing reaches the Combo Corpus; scripts/, .github/,
    // .husky/, .githooks/ and package.json — nothing runs its import (issue #8416)
    {
        test: "scripts/__tests__/combo-corpus-seam.test.ts",
        admits: /^(convex|src|scripts|\.github|\.husky|\.githooks)\/|^package\.json$/,
    },
    // src/ entries and their convex/ import closure
    {
        test: "scripts/__tests__/client-bundle-purity.test.ts",
        admits: /^(src|convex)\//,
    },
    // src/ imports of the bare `@convex/cards` vs the client entry Vite maps it to (issue #9206)
    {
        test: "scripts/__tests__/client-entry-imports.test.ts",
        admits: /^src\/|^convex\/cards\/(client|registry)\.ts$|^vite\.config\.ts$/,
    },
    // compiledPool imports over convex/, src/, scripts/
    {
        test: "scripts/__tests__/compiled-pool-client-seam.test.ts",
        admits: /^(convex|src|scripts)\//,
    },
    // convex/, src/, scripts/ — every importer of `setModules` (issue #5615)
    {
        test: "scripts/__tests__/set-modules-client-seam.test.ts",
        admits: /^(convex|src|scripts)\//,
    },
    // convex/ top-level game*/debug* modules and their bundled import closure
    {
        test: "scripts/__tests__/convex-card-free-seam.test.ts",
        admits: /^convex\//,
    },
    // src/ tests mocking the cards barrel, resolved into convex/cards/
    {
        test: "scripts/__tests__/convex-cards-barrel-mock.test.ts",
        admits: /^(src|convex\/cards)\//,
    },
    // scripts/__tests__/ — every test that reads prose is classified
    {
        test: "scripts/__tests__/docs-lane.test.ts",
        admits: /^scripts\/__tests__\//,
    },
    // scripts/__tests__/ — a new test of a machinery family is on the Contained
    // RED grant's tooling list (issue #8079)
    {
        test: "scripts/__tests__/health-ladder.test.ts",
        admits: /^scripts\/__tests__\//,
    },
    // docs/findings/ — every drawer entry parses
    { test: "scripts/__tests__/findings.test.ts", admits: /^docs\/findings\// },
    // data/full-catalogue/ artefacts
    {
        test: "scripts/__tests__/full-catalogue-size.test.ts",
        admits: /^data\/full-catalogue\/|^(package\.json|scripts\/ensure-full-catalogue\.mjs|src\/lib\/fullCatalogue\.ts)$/,
    },
    // data/full-catalogue/ and the Bot's planeswalker names — every name has a planeswalker print
    {
        test: "convex/limited/__tests__/planeswalkerNames.test.ts",
        admits: /^data\/full-catalogue\/|^convex\/limited\/planeswalkerNames\.ts$/,
    },
    // .claude/hooks/ and their registration in .claude/settings.json
    {
        test: "scripts/__tests__/hook-policy.test.ts",
        admits: /^\.claude\/(hooks\/|settings\.json$)/,
    },
    // the card sets' test files
    {
        test: "scripts/__tests__/identity-only-card-tests.test.ts",
        admits: /^convex\/cards\/sets\//,
    },
    // vi.mock boundary over convex/, src/, scripts/
    {
        test: "scripts/__tests__/isolation-off-mock-boundary.test.ts",
        admits: /^(convex|src|scripts)\//,
    },
    // scripts/**/*.ts — every host-platform read is a pinned role or mechanics
    {
        test: "scripts/__tests__/machine-pins.test.ts",
        admits: /^scripts\/.*\.ts$|^vitest\.setup\.node\.ts$/,
    },
    // health-main.ts (spawned, never imported) and the /health-fix skill's
    // prose — the RED evidence is read from the store, never a log path
    // (issue #5589). Measured: 352 ms of tests, ~5.9 s wall-clock.
    {
        test: "scripts/__tests__/health-evidence-pivot.test.ts",
        admits: /^scripts\/health-main\.ts$|^\.claude\/skills\/health-fix\/SKILL\.md$/,
    },
    // convex/manual.ts and convex/manual/
    {
        test: "scripts/__tests__/manual-boundary.test.ts",
        admits: /^convex\/manual(\.ts$|\/)/,
    },
    // manual-* / useManual* modules under src/
    {
        test: "scripts/__tests__/manual-no-native-dialog.test.ts",
        admits: /^src\/(lib|components\/board|hooks)\//,
    },
    // scripts/merge-driver-*.ts
    {
        test: "scripts/__tests__/merge-driver-io.test.ts",
        admits: /^scripts\/merge-driver-[^/]+\.ts$/,
    },
    // perf tests over convex/, src/, scripts/ and the vitest projects
    {
        test: "scripts/__tests__/perf-test-boundary.test.ts",
        admits: /^(convex|src|scripts)\/|^vitest\.config\.ts$/,
    },
    // .claude/skills|rules|hooks/, every CLAUDE.md, scripts/
    {
        test: "scripts/__tests__/project-skills.test.ts",
        admits: /^\.claude\/(skills|rules|hooks)\/|(^|\/)CLAUDE\.md$|^scripts\//,
    },
    // .claude/rules|skills/ and every CLAUDE.md
    {
        test: "scripts/__tests__/resident-context-budget.test.ts",
        admits: /^\.claude\/(rules|skills)\/|(^|\/)CLAUDE\.md$/,
    },
    // every convex/ module
    {
        test: "scripts/__tests__/server-registry-enumerators.test.ts",
        admits: /^convex\//,
    },
    // .claude/skills/
    {
        test: "scripts/__tests__/skill-invocation.test.ts",
        admits: /^\.claude\/skills\/|^scripts\/lib\/afk-pass\.ts$/,
    },
    // every test file and the vitest project partition
    {
        test: "scripts/__tests__/src-test-env-split.test.ts",
        admits: /^(convex|src|scripts)\/|^vitest\.config\.ts$/,
    },
    // every __tests__/fixtures/ path
    {
        test: "scripts/__tests__/test-fixtures-tracked.test.ts",
        admits: /\/__tests__\/fixtures\/|^\.gitignore$/,
    },
    // the vitest project include globs, mirrored by test-reach
    {
        test: "scripts/__tests__/test-reach.test.ts",
        admits: /^(convex|src|scripts)\/|^vitest\.config\.ts$/,
    },
    // every tracked test file's tmp teardown
    {
        test: "scripts/__tests__/test-tmp-teardown.test.ts",
        admits: /^(convex|src|scripts)\//,
    },
    // convex/cards/abilities/triggers/
    {
        test: "scripts/__tests__/trigger-gate-marking.test.ts",
        admits: /^convex\/cards\/abilities\/triggers\//,
    },
    // the repo-root tsconfig*.json projects
    {
        test: "scripts/__tests__/tsconfig-convex-node-types.test.ts",
        admits: /^tsconfig[^/]*\.json$/,
    },
    // vacuous alias assertions over convex/, src/, scripts/
    {
        test: "scripts/__tests__/vacuous-alias-assertion.test.ts",
        admits: /^(convex|src|scripts)\//,
    },
    // scripts/, src/ — no file names the write credential
    {
        test: "scripts/__tests__/verdict-store-credentials.test.ts",
        admits: /^(scripts|src)\//,
    },
    // src/ screens and overlays vs the check:ui surfaces and design-system
    // specimens. Its walk lives in `lib/ui-census.ts`, so `DIRECTORY_WALK`
    // never saw this file: PR #6038's unmeasured dialog passed the lane and
    // turned the base red (issue #6066)
    {
        test: "scripts/__tests__/ui-census.test.ts",
        admits: /^(src|scripts\/ui-gate)\//,
    },
    // convex/, src/ — the catalogue is the only importer of a card Set module
    {
        test: "scripts/__tests__/vite-card-sets-dev-bundle.test.ts",
        admits: /^(convex|src)\//,
    },
    // weak sole assertions over convex/, src/, scripts/
    {
        test: "scripts/__tests__/weak-sole-assertion.test.ts",
        admits: /^(convex|src|scripts)\//,
    },
    // BOT census (issue #6149): the activation-cost leg claims name a file and
    // a symbol under convex/gre/ — read through `fs`, never imported. Rides
    // the `full` lane's bot half (`botRelatedTests`), never a general run.
    {
        test: "convex/gre/__tests__/costLegClaims.bot.test.ts",
        admits: /^convex\/gre\//,
    },
    // convex/**/*.test.ts — the DSL smoke sweep's ratchet reads every Op a
    // test authors a script with (`op: "<name>"`), the guard an op-covered
    // skip leans on; dropping the last such literal turns a site unguarded
    // (issue #11077). ~3 s for the file.
    {
        test: "convex/cards/__tests__/effectScriptSmoke.test.ts",
        admits: /^convex\/.*\.test\.ts$/,
    },
    // scripts/ci/*.sh — every CI shell script is named and parses (issue #12637)
    {
        test: "scripts/__tests__/ci-shell-syntax.test.ts",
        admits: /^scripts\/ci\//,
    },
    // .husky/ hooks, .github/ YAML, package.json — no gate verifies formatting
    {
        test: "scripts/__tests__/prettier-scope.test.ts",
        admits: /^(\.husky|\.github)\/|^package\.json$/,
    },
    // .github/ workflows and actions, .mergify.yml, the job harness (issue #5636)
    {
        test: "scripts/__tests__/workflow-structure.test.ts",
        admits: /^\.github\/|^\.mergify\.yml$|^scripts\/ci\//,
    },

    // ── Sweeps under convex/ and src/ (issue #11465). Declared once the guard
    // widened past scripts/__tests__; each `admits` is the tree its walk reads.
    // Measured 2026-12-01 (light tier, one vitest run of all 31 non-bot rows):
    // 1 ms – 1.3 s of tests per file, ~6.5 s summed — no row is healthOnly.
    // The two BOT rows ride the `full` lane's bot half only (header above).

    // convex/ — deckStore.ts is the only writer of games/matches (#2506)
    {
        test: "convex/__tests__/deckStore.test.ts",
        admits: /^convex\//,
    },
    // data/json/*.json — the MTGJSON card data conforms
    {
        test: "convex/cards/__tests__/cardDataConformance.test.ts",
        admits: /^data\/json\//,
    },
    // every convex/, src/, scripts/ test file — only registry-seam tests name
    // registeredDefinitions (issue #7873). 1.3 s.
    {
        test: "convex/cards/__tests__/catalogueDefinitions.test.ts",
        admits: /^(convex|src|scripts)\/.*\.test\.tsx?$/,
    },
    // convex/cards/sets/ — no raw ctx.drawCards in a resolve() closure
    {
        test: "convex/cards/__tests__/drawPrimitiveGuard.test.ts",
        admits: /^convex\/cards\/sets\//,
    },
    // convex/cards/abilities/triggers/ — every trigger factory module has a
    // Trigger Head table row (issue #9774)
    {
        test: "convex/cards/__tests__/triggerFactoryTable.test.ts",
        admits: /^convex\/cards\/abilities\/triggers\//,
    },
    // convex/cards/, data/targets.json, the two Target lists, the Oracle
    // lockfile — every trigger of a vintage-cube / modern-metagame card has a
    // Trigger Head (ADR 0182). Measured: 1.8 s of tests, ~25 s wall —
    // admitted, not healthOnly.
    {
        test: "convex/cards/__tests__/triggerHeadTargets.test.ts",
        admits: /^convex\/cards\/|^data\/(targets\.json|oracle-compiled\.json|modern-metagame-decks\.json|worklists\/vintage-cube\.txt)$/,
    },
    // convex/ — a registry row's engine wiring is self-verifying (issue #959)
    {
        test: "convex/cards/__tests__/mechanicsRegistry.test.ts",
        admits: /^convex\//,
    },
    // convex/ — every `requestChoice` that can raise a `search-library`
    // choice has an `isSearch` census row (issue #3753)
    {
        test: "convex/cards/__tests__/librarySearchRaiseSites.test.ts",
        admits: /^convex\//,
    },
    // convex/cards/ — no card file imports a trigger factory (ADR 0182 §8)
    {
        test: "convex/cards/__tests__/cardFilesImportNoTriggerFactory.test.ts",
        admits: /^convex\/cards\//,
    },
    // convex/cards/sets/ — no eager card definition
    {
        test: "convex/cards/__tests__/noEagerDefinition.test.ts",
        admits: /^convex\/cards\/sets\//,
    },
    // convex/gre/, convex/cards/ — shared lists replaced, never mutated (#10026)
    {
        test: "convex/gre/__tests__/clone.test.ts",
        admits: /^convex\/(gre|cards)\//,
    },
    // convex/gre/ — the engine never reads printed characteristics directly
    {
        test: "convex/gre/__tests__/enginePrintBlindness.test.ts",
        admits: /^convex\/gre\//,
    },
    // convex/, src/ — the three ADR 0100 battlefield-entry callers
    {
        test: "convex/gre/__tests__/entersBattlefieldReplacement.test.ts",
        admits: /^(convex|src)\//,
    },
    // convex/game.ts and convex/gre/ — one authority lowers a life total (#3237)
    {
        test: "convex/gre/__tests__/lifeLostThisTurn.test.ts",
        admits: /^convex\/(gre\/|game\.ts$)/,
    },
    // convex/, src/ — the targeting/protection source shape is built in one place
    {
        test: "convex/gre/__tests__/protectionQuality.test.ts",
        admits: /^(convex|src)\//,
    },
    // convex/ — sacrifice routes through the one guarded primitive
    {
        test: "convex/gre/__tests__/sacrificeGuard.test.ts",
        admits: /^convex\//,
    },
    // convex/ — PendingChoice.subjectCardId producer allowlist (#1982)
    {
        test: "convex/gre/__tests__/subjectCardIdProducers.test.ts",
        admits: /^convex\//,
    },
    // convex/gre/ — every ctx.triggerEvent read is accounted for
    {
        test: "convex/gre/__tests__/triggerEventVocabulary.test.ts",
        admits: /^convex\/gre\//,
    },
    // BOT: convex/, src/ test and helper files — points subtraction is rounded
    {
        test: "convex/gre/ai/__tests__/pointsSubtractionRounded.bot.test.ts",
        admits: /^(convex|src)\/.*\.(test|helper)\.tsx?$/,
    },
    // BOT: convex/gre/ai/capabilities/rules/ — every rule file reads structure only
    {
        test: "convex/gre/ai/capabilities/__tests__/ruleSource.bot.test.ts",
        admits: /^convex\/gre\/ai\/capabilities\/rules\//,
    },
    // BOT: data/capability-samples/ — every checked-in Capability Sample's
    // reviewed rows agree with the rules (ADR 0192)
    {
        test: "convex/gre/ai/capabilities/__tests__/reviewedRows.bot.test.ts",
        admits: /^data\/capability-samples\//,
    },
    // BOT: the blade/robustness shard spec files beside the test
    {
        test: "convex/gre/ai/blade/__tests__/bladeShard.bot.test.ts",
        admits: /^convex\/gre\/ai\/blade\/__tests__\//,
    },
    // src/ — no ring on a replaced element
    {
        test: "src/__tests__/card-ring-replaced-elements.test.ts",
        admits: /^src\//,
    },
    // src/ (`git ls-files`) — the info hue is banner-only (issue #11675)
    {
        test: "src/__tests__/banner-only-hue.test.ts",
        admits: /^src\//,
    },
    // src/ (`git ls-files`) — control-edge usage
    {
        test: "src/__tests__/control-edge-usage.test.ts",
        admits: /^src\//,
    },
    // src/, index.html, the check:ui probe — design-token recipes
    {
        test: "src/__tests__/design-tokens.test.ts",
        admits: /^src\/|^index\.html$|^scripts\/ui-gate\/probe\.js$/,
    },
    // src/index.css and the editing/deckbuilder/limited/lobby surfaces
    {
        test: "src/__tests__/focus-visibility.test.ts",
        admits: /^src\//,
    },
    // src/components/ and src/index.css — one modal scrim
    {
        test: "src/components/__tests__/modal-scrim.guard.test.ts",
        admits: /^src\//,
    },
    // src/components/board/ — the prompt banner's mobile position
    {
        test: "src/components/board/__tests__/prompt-banner-mobile-position.test.tsx",
        admits: /^src\/components\/board\//,
    },
    // src/ — the editing-surface census is closed (#2583)
    {
        test: "src/components/cards/__tests__/editing-surface-hold-preview.test.tsx",
        admits: /^src\//,
    },
    // src/ — viewport-height claims and route roots (#2274)
    {
        test: "src/components/chrome/__tests__/shell-height-claims.guard.test.tsx",
        admits: /^src\//,
    },
    // src/ — Draft Lab never calls a Convex mutation (ADR 0074)
    {
        test: "src/components/draft-lab/__tests__/draft-lab-no-mutation.test.ts",
        admits: /^src\//,
    },
    // src/ — every button meets the touch floor
    {
        test: "src/components/ui/__tests__/button-touch-floor.guard.test.ts",
        admits: /^src\//,
    },
    // src/ — one keycap source
    {
        test: "src/components/ui/__tests__/keycap-single-source.guard.test.ts",
        admits: /^src\//,
    },
    // src/ — no bare min(…vh) card-size clamp (#2056); the RED of issue #11465
    {
        test: "src/lib/__tests__/cardSizingGuard.test.ts",
        admits: /^src\//,
    },
    // src/ and index.html — no bare 100vh
    {
        test: "src/lib/__tests__/no-bare-100vh.guard.test.ts",
        admits: /^src\/|^index\.html$/,
    },
    // src/ — public-state args go through the one helper
    {
        test: "src/lib/__tests__/publicStateArgs.test.ts",
        admits: /^src\//,
    },
    // public/img/symbols/ — every mana symbol file is named
    {
        test: "src/lib/__tests__/symbol-names.test.ts",
        admits: /^public\/img\/symbols\//,
    },
    // src/routes/ — every route sets a document title
    {
        test: "src/routes/__tests__/document-title-coverage.test.ts",
        admits: /^src\/routes\//,
    },
];

/** Directory-walking tests that census no repo corpus, each with its reason. */
export const CENSUS_WALK_EXEMPT: Readonly<Record<string, string>> = {
    "scripts/__tests__/generated-artifact-merge.test.ts":
        "`git ls-files --error-unmatch` on the paths an imported table names, never a directory; it censuses no repo corpus",
    "scripts/__tests__/worktree-bootstrap.test.ts":
        "`git ls-files` on named .husky/ hook paths, never a directory walk; it censuses no repo corpus",
    "scripts/__tests__/convex-ensure.test.ts":
        "a scratch telemetry dir the test creates; it censuses no repo corpus",
    "scripts/__tests__/gate-run.test.ts":
        "scratch run dirs the test creates; it censuses no repo corpus",
    "scripts/__tests__/health-main-preflight.test.ts":
        "a scratch log dir; it censuses no repo corpus",
    "scripts/__tests__/health-main-headroom.test.ts":
        "a mkdtemp dir; it censuses no repo corpus",
    "scripts/__tests__/identity-test-classifier.test.ts":
        "`readdirSync` inside an inline source-string fixture; it censuses no repo corpus",
    "scripts/__tests__/ladder-verdict.test.ts":
        "`git ls-files` named in a comment only; it censuses no repo corpus",
    "scripts/__tests__/receipt.test.ts":
        "`readdirSync` named in comments and test titles only; it censuses no repo corpus",
    "scripts/__tests__/queue-plan.test.ts":
        "a scratch cache dir; it censuses no repo corpus",
    "scripts/__tests__/ui-gate-failure-shot.test.ts":
        "counts the PNGs in a scratch shot dir the test creates; it censuses no repo corpus",
    "scripts/__tests__/ui-gate-lane-account.test.ts":
        "a scratch root dir; it censuses no repo corpus",
    "scripts/__tests__/verdict-pack-cache.bot.test.ts":
        "scratch cache dirs; it censuses no repo corpus",
    "scripts/__tests__/vitest-fs-cache-invalidation.test.ts":
        "a scratch vitest cache dir; it censuses no repo corpus",
    "convex/limited/__tests__/boosterConfigGuard.test.ts":
        "`readdirSync` named in a comment only (the booster files are a hand list); it censuses no repo corpus",
};

/** The census tests `changed` admits, in table order. */
export function admittedCensusTests(
    changed: readonly string[],
    census: readonly CensusTest[] = CENSUS_TESTS
): string[] {
    return census
        .filter(
            ({ admits, healthOnly }) =>
                healthOnly === undefined && changed.some((p) => admits.test(p))
        )
        .map(({ test }) => test);
}
