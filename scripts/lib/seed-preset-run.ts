// The ONE deployment write behind `bun run seed:preset` (issue #3254).
//
// It used to be inline in `scripts/seed-preset-deck.ts`, with that file's own
// header naming the condition for extracting it:
//
//   "A second entry point — a sweep seeding all six Tier 1 lists once #2719's
//    card slices land — is the moment to extract it, before the two copies
//    drift."
//
// `--all` is that second entry point, so this is that extraction. The split
// mirrors `scripts/lib/seed-scenario-run.ts`, which exists for the identical
// reason (a per-PR CLI plus a backlog sweep).
//
// TWO TARGETS, one write (issue #3499). A Preset Deck row is deployment-local,
// and until #3499 the only target this module could reach was the developer's
// own backend: it ran `convex run` from the PRIMARY CHECKOUT, whose `.env.local`
// names `CONVEX_DEPLOYMENT` (a linked worktree has no such file, so a seed
// driven from `../tolaria-issue-N` would find no deployment or, worse, a
// different one). Production was therefore never seeded by anything — the
// release step pushes CODE, and a Card Definition is code while the Preset Deck
// referencing it is a ROW. So the Psychatog list was live-and-unpickable.
//
// The `"production"` target is the owner's third door: the
// primary checkout's linked project, `--prod`, the developer's CLI login.
//
// The `"deployment"` target is the deploy-time half: it runs in the build's own
// checkout, reads no env file, and lets `CONVEX_DEPLOY_KEY` — already in the
// build environment, since `convex deploy` just used it — select the
// deployment. Only the WRITE differs between the two; the canonical list and
// the card registry are git-tracked and read from wherever the caller runs.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { convexRunErrorMessage } from "./convex-run-error";
import { primaryCheckout } from "./primary-checkout";
import type { PresetPayload } from "./preset-deck-seed";

/**
 * Which deployment the write goes to.
 *
 * `local` — the developer's backend, named by the primary checkout's
 * `.env.local`. `deployment` — whatever `CONVEX_DEPLOY_KEY` selects, which is
 * how the hosting build reaches production without an env file existing there
 * at all. `production` — the production deployment of the project the primary
 * checkout is linked to, reached with the developer's own Convex CLI login
 * (issue #7341): the owner pushes the lists between releases, with no deploy
 * key on the machine.
 */
export type SeedTarget = "local" | "deployment" | "production";

/** The two names the Convex CLI itself reads a deploy key from
 *  (`readDeployKeyFromEnv`). Listed here rather than assumed, because the
 *  deploy-time target's whole contract is "the key the CLI will use". */
export const DEPLOY_KEY_ENV_VARS = [
    "CONVEX_DEPLOY_KEY",
    "CONVEX_DEPLOYMENT_TOKEN",
] as const;

export interface SeedTargetPlan {
    /** Working directory the CLI runs in. Absent exactly when `error` is set. */
    readonly cwd?: string;
    /** Deployment-selection flags, between `run` and the function name. */
    readonly flags?: readonly string[];
    /** Why no write is possible from here. */
    readonly error?: string;
}

/**
 * Where the CLI must run, and under which deployment selection, for a target.
 *
 * Pure, so the deploy-time path is testable offline — the failure it exists to
 * prevent (a seed that silently writes to the developer's backend, or to the
 * DEV deployment of the project the deploy key belongs to) leaves no trace in
 * the build log to assert on afterwards.
 *
 * `--prod` on the deploy-time target is not redundant. A deploy key comes in
 * two shapes: a DEPLOYMENT-scoped key pins the deployment by itself and the CLI
 * logs "Ignoring `--prod` … using deployment from CONVEX_DEPLOY_KEY"; a
 * PROJECT-scoped key — the shape a hosting provider is usually given — selects
 * only the project, and `convex run` with no selection flag resolves to that
 * project's DEV deployment. `convex deploy` passes its own implicit-prod
 * selection, so without this flag the seed could write to a different
 * deployment than the code it was chained after.
 *
 * The CLI knows a third shape, a PREVIEW key, on which `--prod` is ignored down
 * a different path again. No preview key can reach here today — `vercel.json`
 * builds `main` and nothing else (`git.deploymentEnabled`) — so this target is
 * not written for one, and enabling preview builds means revisiting it rather
 * than assuming it already works.
 */
export function resolveSeedTarget(
    target: SeedTarget,
    env: Record<string, string | undefined> = process.env,
    cwd: string = process.cwd()
): SeedTargetPlan {
    if (target === "local") {
        return { cwd: primaryCheckout(), flags: [] };
    }
    // The primary checkout's `.env.local` names the DEV deployment, so the
    // project is linked there; `--prod` moves the write to that project's
    // production deployment under the CLI's logged-in account.
    if (target === "production") {
        // A deploy key in the shell replaces the CLI login, and a
        // deployment-scoped (or preview) key ignores `--prod`: the write would
        // land wherever that key points while the banner says PRODUCTION.
        const stray = DEPLOY_KEY_ENV_VARS.find(
            (name) => env[name] !== undefined && env[name] !== ""
        );
        if (stray) {
            return {
                error:
                    `${stray} is set — unset it: --prod writes through your Convex ` +
                    `CLI login, and a deploy key in the environment overrides it`,
            };
        }
        return { cwd: primaryCheckout(), flags: ["--prod"] };
    }
    const key = DEPLOY_KEY_ENV_VARS.map((name) => env[name]).find(
        (v) => v !== undefined && v !== ""
    );
    if (!key) {
        return {
            error:
                `no deploy key in the environment — set ${DEPLOY_KEY_ENV_VARS[0]} ` +
                `(this target deliberately reads no env file, so there is nothing ` +
                `else it could fall back to)`,
        };
    }
    return { cwd, flags: ["--prod"] };
}

/** The CLI argv for one upsert, deployment-selection flags included. Exported
 *  for the same reason `seedScenarioArgv` is: the flags ARE the contract, and
 *  a missing one fails silently against the wrong deployment. */
export function seedPresetArgv(
    slug: string,
    payload: PresetPayload,
    flags: readonly string[] = []
): string[] {
    return [
        "convex",
        "run",
        ...flags,
        "decks:seedPresetDirect",
        JSON.stringify({ expectedSlug: slug, input: payload }),
    ];
}

export interface SeedPresetResult {
    /** `insert` / `patch` as reported by the mutation, when it succeeded. */
    action?: string;
    /** Why the write failed, when it did. */
    error?: string;
}

/** Upserts one preset by slug. Never throws: a refusal is returned as `error`
 *  so a sweep can report every deck and still exit on the first real failure
 *  by its own policy rather than dying mid-list. */
export function seedPreset(
    slug: string,
    payload: PresetPayload,
    target: SeedTarget = "local"
): SeedPresetResult {
    const plan = resolveSeedTarget(target);
    if (plan.error || !plan.cwd) {
        return { error: plan.error ?? "no deployment selected" };
    }
    const res = spawnSync("npx", seedPresetArgv(slug, payload, plan.flags), {
        cwd: plan.cwd,
        encoding: "utf8",
        timeout: 120_000,
    });
    if (res.error || res.status !== 0) {
        const out = `${res.stderr ?? ""}${res.stdout ?? ""}`.trim();
        return {
            error: res.error?.message ?? convexRunErrorMessage(out),
        };
    }
    try {
        const parsed = JSON.parse((res.stdout ?? "").trim()) as {
            action?: string;
        };
        return { action: parsed.action ?? "written" };
    } catch {
        // A return-shape change must not turn a successful write into a
        // reported failure — same tolerance as `seedScenario`.
        return { action: "written" };
    }
}

// ── Seed only what changed (issue #12432, ADR 0191 § 4) ───────────────────
//
// The deploy-time sweep used to write every seedable list on every release:
// one `convex run` per list, on a build that shipped no preset change at all.
// The sweep now digests the set of lists it WOULD write — slug and payload,
// after every offline check — and compares that with the digest the last
// sweep recorded on the deployment (`presetSeedState`). Equal: no mutation
// runs. The payload carries every input that moves a published list (the
// canonical files, a card that brings a list to 75/75, a Card ID, the code
// banlist seed), so "a preset changed since the last deploy" is exactly "the
// digest moved".
//
// What the digest cannot see: a change on the DEPLOYMENT side — the live
// banlist (synced from Scryfall) or an Admin edit to a canonical slug. Those
// wait for the next change to the set, or for `seed:preset:prod` by hand.

/** One list the sweep would write, as the digest reads it. */
export interface SeedableEntry {
    readonly slug: string;
    readonly payload: PresetPayload;
}

/** Key order fixed, so the digest depends on the data, never on how an
 *  object literal happened to be built. */
function canonicalJson(value: unknown): string {
    if (Array.isArray(value)) {
        return `[${value.map(canonicalJson).join(",")}]`;
    }
    if (value !== null && typeof value === "object") {
        const entries = Object.entries(value as Record<string, unknown>)
            .filter(([, v]) => v !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${entries
            .map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`)
            .join(",")}}`;
    }
    return JSON.stringify(value);
}

/** The digest of a set of seedable lists, independent of sweep order. */
export function presetSetDigest(entries: readonly SeedableEntry[]): string {
    const sorted = [...entries].sort((a, b) =>
        a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0
    );
    return createHash("sha256")
        .update(canonicalJson(sorted.map((e) => [e.slug, e.payload])))
        .digest("hex");
}

/**
 * Whether the sweep owes its writes: the deployment recorded no digest (a
 * fresh deployment, a sweep that never finished cleanly, functions that
 * predate this table — `undefined`, the read failed), or a different one.
 * Fails open: when in doubt the sweep runs, which is what it did before.
 */
export function presetSeedOwed(
    stored: string | null | undefined,
    current: string
): boolean {
    return stored !== current;
}

function convexRunJson(
    plan: SeedTargetPlan,
    fn: string,
    args: Record<string, unknown>
): { stdout?: string; error?: string } {
    if (plan.error || !plan.cwd) {
        return { error: plan.error ?? "no deployment selected" };
    }
    const res = spawnSync(
        "npx",
        ["convex", "run", ...(plan.flags ?? []), fn, JSON.stringify(args)],
        { cwd: plan.cwd, encoding: "utf8", timeout: 120_000 }
    );
    if (res.error || res.status !== 0) {
        const out = `${res.stderr ?? ""}${res.stdout ?? ""}`.trim();
        return { error: res.error?.message ?? convexRunErrorMessage(out) };
    }
    return { stdout: (res.stdout ?? "").trim() };
}

/** The digest the deployment recorded: a string, `null` when none was ever
 *  recorded, `undefined` when it could not be read (see `presetSeedOwed`). */
export function readPresetSeedDigest(target: SeedTarget): {
    digest: string | null | undefined;
    error?: string;
} {
    const res = convexRunJson(
        resolveSeedTarget(target),
        "decks:presetSeedDigest",
        {}
    );
    if (res.error !== undefined) return { digest: undefined, error: res.error };
    return parsePresetSeedDigest(res.stdout ?? "");
}

/**
 * `convex run`'s stdout for `decks:presetSeedDigest`. The CLI prints nothing
 * for a `null` result, so empty output is "never recorded" (a fresh
 * deployment), never an unreadable answer.
 */
export function parsePresetSeedDigest(stdout: string): {
    digest: string | null | undefined;
    error?: string;
} {
    if (stdout.trim() === "") return { digest: null };
    try {
        const parsed = JSON.parse(stdout) as unknown;
        return { digest: typeof parsed === "string" ? parsed : null };
    } catch {
        return { digest: undefined, error: `unreadable: ${stdout}` };
    }
}

/** Records the digest of the set a clean sweep just wrote. */
export function recordPresetSeedDigest(
    target: SeedTarget,
    digest: string
): { error?: string } {
    const res = convexRunJson(
        resolveSeedTarget(target),
        "decks:recordPresetSeed",
        { digest }
    );
    return res.error !== undefined ? { error: res.error } : {};
}
