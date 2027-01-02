import { describe, it, expect } from "vitest";
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { modelFacingDescriptions } from "../lib/skill-frontmatter";

/**
 * Agent-context budget, in two tiers (docs/agents/context-residency-audit.md).
 *
 * TIER 1 — RESIDENT. `CLAUDE.md`, and any `.claude/rules/*.md` with no `paths:`
 * frontmatter (none today, issue #14911), are loaded before the first user turn, in every session AND in every subagent it spawns. Measured
 * on this project's telemetry, `cache_read` is 98.9% of all input-side tokens —
 * so a byte here is not paid once, it is re-read on every request of every
 * agent. At the 1,587-subagent volume the 2026-07-21 scorecard recorded, the
 * multiplier is four figures.
 *
 * TIER 2 — ON DEMAND. A nested `CLAUDE.md`, or a rule with `paths:`, enters
 * context the first time a session reads a matching file. `globs:` is ignored:
 * a rule carrying only that is resident. Neither loads for a sibling worktree
 * of the directory the session started in, so `CLAUDE.md` § Path-specific
 * rules tells the session to read them (measured in issue #14911).
 *
 * Why BOTH are budgeted: the whole hazard of a two-tier split is that tier 2
 * looks free. It is not — it is merely narrower, and an engine session pays
 * `convex/CLAUDE.md` on every request exactly as it used to pay
 * `.claude/rules/gre-development.md`. Budgeting only tier 1 would turn the
 * nested files into the place prose goes to escape the guard, which is the
 * failure this file exists to prevent, one directory further down.
 *
 * Why a test rather than a norm in prose: this is the FOURTH optimization pass
 * in the series. The first three all won and all decayed — CLAUDE.md alone
 * regrew +4,723 chars in the four days before the third pass, and +6,186 more
 * between that pass and this one, under a ceiling that had been raised to
 * accommodate it. A one-shot prune is a payment against a bill that keeps
 * arriving; CLAUDE.md's own rule is that a rule which CAN be enforced
 * mechanically belongs in a script the gate runs.
 *
 * The ceiling is not a cap on writing things down. It is a cap on writing them
 * down HERE: episodic prose (benchmark seconds, file counts, incident
 * post-mortems) belongs in `docs/agents/`, which is read on demand and costs
 * nothing resident. Raising a ceiling stays available — it just has to be a
 * commit someone signs, not a side effect of a doc edit.
 */

const REPO_ROOT = path.resolve(__dirname, "..", "..");

const RULES_DIR = ".claude/rules";

/**
 * Measured size plus ~2%, so an ordinary edit fits and regrowth goes red. It
 * only follows the size down; history: docs/agents/context-residency-audit.md.
 */
const RESIDENT_CEILING_BYTES = 8_473;

/**
 * Nested `CLAUDE.md` files plus the path-scoped rules. Larger than the resident
 * ceiling on purpose: the tables, worked examples and derivations live here.
 * Budgeted so that "move it to the nested file" stays an editorial decision.
 */
const ON_DEMAND_CEILING_BYTES = 28_768;

/**
 * TIER 3 — SKILL MANIFEST (PRD #5096 D6, issue #5100). A skill's `SKILL.md`
 * enters context in full the moment the skill is invoked, and stays for the
 * rest of that session; `/next-ticket` is invoked by every pass of the loop.
 * Its sibling files (a skill DIRECTORY discloses branch-only material behind
 * pointers) are read on demand and are not budgeted here.
 *
 * One ceiling per tracked manifest, and each ceiling only goes DOWN: every
 * skill was recorded at its measured size on 2026-10-05, so a skill that
 * grows has to split first — move branch-only steps to a sibling file behind
 * a pointer, history to `docs/agents/` — or raise its row in a commit someone
 * signs. Lower a row whenever a manifest shrinks.
 *
 * `next-ticket` was 23,658 bytes / 394 lines before issue #5100 split it and
 * 10,807 after; its ceiling keeps ~2% headroom. Every other row is its
 * measured size, no headroom.
 *
 * Discovered from git, so a new skill with no row here goes red the day it
 * lands rather than escaping the tier.
 */
const SKILL_MANIFEST_CEILING_BYTES: Record<string, number> = {
    afk: 961, // owner slash command (issue #13707)
    "audit-tracker": 20_667,
    "bot-audit": 16_189, // measured size after the first audit's fixes (issue #4927)
    "bot-change": 20_477, // +133 B: the hosted blade-robustness audit pointer (issue #9361)
    "cluster-gaps": 11_429, // +113 B: the owner-ruled grammar-vs-Hand-Tail routing rule (issue #14056)
    "count-issues": 998, // owner slash command (issue #13707)
    explain: 17_876,
    "grammar-rule": 16_895,
    "gre-test": 2_717,
    grill: 4_282,
    "rules-check": 4_261,
    "new-card": 21_042, // +106 B: the bot:reach:hand line in the index step (issue #15240); +131 B: the grammar-vs-Hand-Tail routing rule (issue #14056); +6 B: the Lowering step (ADR 0189, issue #12485)
    "new-op": 15_069, // +17 B: the Lowering step (ADR 0189, issue #12485)
    "create-ticket": 14_161, // +100 B: the owner-asked `**Convex I/O:**` brief paragraph (ADR 0188)
    "new-set": 33_488, // +353 B: the grammar-vs-Hand-Tail routing rule and the one-active-Target steps (issue #14056)
    "next-ticket": 12_921, // -98 B net: the session-label step moved to `session-label.md` behind a pointer (issue #13965); history: +168 B: the Lowering step and PR line (ADR 0189, issue #12485); +197 B: the review-line cue (issue #12430); +84 B: the ui-owed cue (issue #9122); +107 B: the draft:audit receipt cue (issue #8895); +120 B: the §4 opus-reviewer row and `review-brief.md` pointer (issue #7659); +285 B: the `job.md` pointer and its one-line cue (issue #5641); +80 B: the undecided-scope cue (issue #6144); +541 B: the base-drift preflight cue (issue #6647); +506 B: the owner-slash-command session-label step (issue #13707)
    "profile-census": 8_155,
    prototype: 2_931,
    retro: 4_585,
    sentry: 3_849, // owner slash command; its two paths are sibling files (issue #15700)
    "to-prd": 5_824,
    "to-tickets": 13_432,
    triage: 6_755,
};

/** Every tracked skill manifest, keyed by skill name. */
function skillManifests(): Map<string, string> {
    const out = execFileSync("git", ["ls-files", ".claude/skills/*/SKILL.md"], {
        cwd: REPO_ROOT,
        encoding: "utf8",
    });
    return new Map(
        out
            .split("\n")
            .filter(Boolean)
            .map((rel) => [path.basename(path.dirname(rel)), rel])
    );
}

function ruleFiles(): string[] {
    return fs
        .readdirSync(path.join(REPO_ROOT, RULES_DIR))
        .filter((f) => f.endsWith(".md"))
        .sort()
        .map((f) => path.join(RULES_DIR, f));
}

/** `paths:` is the only frontmatter field the harness reads from a rule. */
function isPathScoped(rel: string): boolean {
    const text = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
    const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? "";
    return /^paths:\n\s+- \S/m.test(frontmatter);
}

/** Everything the harness loads before the first user turn. */
function residentFiles(): string[] {
    return ["CLAUDE.md", ...ruleFiles().filter((f) => !isPathScoped(f))];
}

/**
 * Every tracked nested `CLAUDE.md`, plus the path-scoped rules. Discovered from git rather than listed, so
 * a new one added anywhere in the tree is budgeted the day it lands instead of
 * whenever someone remembers to extend a constant here.
 */
function onDemandFiles(): string[] {
    const out = execFileSync("git", ["ls-files", "*/CLAUDE.md"], {
        cwd: REPO_ROOT,
        encoding: "utf8",
    });
    return [
        ...out.split("\n").filter(Boolean),
        ...ruleFiles().filter(isPathScoped),
    ].sort();
}

function totalBytes(files: string[]): number {
    return files.reduce(
        (n, rel) => n + fs.statSync(path.join(REPO_ROOT, rel)).size,
        0
    );
}

function report(files: string[]): string {
    return files
        .map((rel) => ({
            rel,
            bytes: fs.statSync(path.join(REPO_ROOT, rel)).size,
        }))
        .sort((a, b) => b.bytes - a.bytes)
        .map((f) => `  ${String(f.bytes).padStart(7)}  ${f.rel}`)
        .join("\n");
}

describe("resident context budget", () => {
    it("every rule file is path-scoped, so CLAUDE.md is the whole resident tier", () => {
        expect(ruleFiles().length).toBeGreaterThan(0);
        expect(
            residentFiles(),
            "a rule without `paths:` frontmatter loads in every session; scope it, or put the norm in CLAUDE.md"
        ).toEqual(["CLAUDE.md"]);
    });

    it("CLAUDE.md tells the session to read every on-demand file, which a sibling worktree never loads", () => {
        const root = fs.readFileSync(path.join(REPO_ROOT, "CLAUDE.md"), "utf8");
        const start = root.indexOf("### Path-specific rules");
        expect(start).toBeGreaterThan(-1);
        const section = root.slice(start, root.indexOf("\n#", start + 1));
        expect(section).toMatch(/Read/);
        for (const rel of ["convex/CLAUDE.md", "src/CLAUDE.md"]) {
            expect(section).toContain(rel);
        }
        expect(section).toContain("bot-development.md");
    });

    it("stays under the ceiling", () => {
        const files = residentFiles();
        const total = totalBytes(files);

        if (total > RESIDENT_CEILING_BYTES) {
            throw new Error(
                `Resident context is ${total} bytes, over the ${RESIDENT_CEILING_BYTES} ceiling ` +
                    `by ${total - RESIDENT_CEILING_BYTES}.\n\n${report(files)}\n\n` +
                    `Every byte here is re-read on every request of every session AND ` +
                    `every subagent.\n` +
                    `Move episodic prose — benchmark numbers, file counts, incident ` +
                    `narratives — to docs/agents/,\nor move a path-specific derivation ` +
                    `down into the nested CLAUDE.md for that directory, and leave a\n` +
                    `one-line pointer as docs/agents/quality-gates.md does.\n` +
                    `If the growth is genuinely a new norm, raise RESIDENT_CEILING_BYTES ` +
                    `in this file as part of the same commit.`
            );
        }
        expect(total).toBeLessThanOrEqual(RESIDENT_CEILING_BYTES);
    });
});

describe("on-demand context budget (nested CLAUDE.md + path-scoped rules)", () => {
    it("finds the on-demand corpus", () => {
        const files = onDemandFiles();
        // A silently-emptied corpus would pass the ceiling assertion vacuously
        // — the exact failure the resident half already guards against.
        expect(files.length).toBeGreaterThan(0);
        expect(files).toContain("convex/CLAUDE.md");
        expect(files).toContain("src/CLAUDE.md");
    });

    it("never includes the root CLAUDE.md, which is resident and counted once", () => {
        expect(onDemandFiles()).not.toContain("CLAUDE.md");
    });

    it("stays under the ceiling", () => {
        const files = onDemandFiles();
        const total = totalBytes(files);

        if (total > ON_DEMAND_CEILING_BYTES) {
            throw new Error(
                `On-demand context is ${total} bytes, over the ${ON_DEMAND_CEILING_BYTES} ceiling ` +
                    `by ${total - ON_DEMAND_CEILING_BYTES}.\n\n${report(files)}\n\n` +
                    `A nested CLAUDE.md is narrower than the resident scaffold, not free: ` +
                    `every session that\ntouches that subtree pays it on every request. ` +
                    `Episodic prose still belongs in docs/agents/.\n` +
                    `If the growth is genuinely a new norm, raise ON_DEMAND_CEILING_BYTES ` +
                    `in this file as part of the same commit.`
            );
        }
        expect(total).toBeLessThanOrEqual(ON_DEMAND_CEILING_BYTES);
    });
});

describe("skill manifest budget (PRD #5096 D6, issue #5100)", () => {
    it("finds the manifest corpus", () => {
        const manifests = skillManifests();
        // A bad glob would pass every ceiling vacuously.
        expect(manifests.size).toBeGreaterThan(10);
        expect(manifests.has("next-ticket")).toBe(true);
    });

    it("every tracked manifest has a ceiling, and every ceiling a manifest", () => {
        const manifests = skillManifests();
        const unrecorded = [...manifests.keys()].filter(
            (s) => !(s in SKILL_MANIFEST_CEILING_BYTES)
        );
        expect(
            unrecorded,
            "record each new skill at its measured size in SKILL_MANIFEST_CEILING_BYTES"
        ).toEqual([]);
        const stale = Object.keys(SKILL_MANIFEST_CEILING_BYTES).filter(
            (s) => !manifests.has(s)
        );
        expect(stale, "ceiling rows for skills that no longer exist").toEqual(
            []
        );
    });

    it("each manifest stays under its ceiling", () => {
        const over = [...skillManifests()]
            .map(([skill, rel]) => ({
                skill,
                rel,
                bytes: fs.statSync(path.join(REPO_ROOT, rel)).size,
                ceiling: SKILL_MANIFEST_CEILING_BYTES[skill] ?? Infinity,
            }))
            .filter((m) => m.bytes > m.ceiling)
            .map(
                (m) =>
                    `  ${m.rel}: ${m.bytes} bytes, ceiling ${m.ceiling} (+${m.bytes - m.ceiling})`
            );
        expect(
            over,
            `Skill manifest(s) over their ceiling:\n${over.join("\n")}\n\n` +
                `A manifest is read whole on every invocation. Keep in it the steps ` +
                `every run takes; move a branch-only procedure to a sibling file in ` +
                `the skill's directory behind a pointer that says what it is and when ` +
                `to read it, and measurements or history to docs/agents/. A raise is ` +
                `a row edit in this file, in the same commit.`
        ).toEqual([]);
    });
});

/**
 * TIER 4 — SKILL LISTING (PRD #5096 D8, issue #5101). Every skill's
 * description is listed into every session and subagent, the way tier 1 is
 * re-read on every request. Skills only the owner or the driver types set
 * `disable-model-invocation: true`, and the vendored Convex skills collapse
 * to `name-only` in `.claude/settings.json`; the budget is the sum of the
 * descriptions that remain model-facing.
 *
 * 7,083 characters across 21 skills on 2026-10-05 (before this tier); 1,956 across
 * 11 listed skills after the split. The ceiling carries ~2% headroom.
 */
const SKILL_LISTING_CEILING_CHARS = 2_394;

describe("skill listing budget (PRD #5096 D8, issue #5101)", () => {
    it("finds the model-facing corpus", () => {
        const listed = modelFacingDescriptions(REPO_ROOT);
        expect(listed.size).toBeGreaterThan(5);
        expect(listed.has("next-ticket")).toBe(false);
        expect(listed.has("grill")).toBe(true);
    });

    it("the model-facing descriptions stay under the ceiling", () => {
        const listed = modelFacingDescriptions(REPO_ROOT);
        const total = [...listed.values()].reduce((n, d) => n + d.length, 0);
        const rows = [...listed]
            .map(([s, d]) => `  ${String(d.length).padStart(5)}  ${s}`)
            .sort()
            .join("\n");
        expect(
            total,
            `Skill listing is ${total} chars, ceiling ${SKILL_LISTING_CEILING_CHARS}.\n${rows}\n` +
                `Prune the description (what it is + one trigger per branch), or make a ` +
                `skill only the owner types user-invoked-only. A raise is a commit someone signs.`
        ).toBeLessThanOrEqual(SKILL_LISTING_CEILING_CHARS);
    });
});
