/**
 * `bun run triggers:migrate <set file>` — the codemod that rewrites a set
 * file's hand-written triggers into Trigger Descriptors (ADR 0182 §6).
 *
 * A factory call is rewritten from its arguments; a raw closure has its head
 * inferred. Every rewrite is proven by differential equivalence on the event
 * corpus (`scripts/lib/trigger-migrate/`), then proven again on the rewritten
 * file's expanded definitions; a card is written whole or not at all. Prints
 * the receipt for the PR: triggers rewritten, events compared, disagreements
 * (always 0 — a disagreeing card is not written), and the refusals.
 *
 *   bun run triggers:migrate convex/cards/sets/arn/red.cards.ts
 *   bun run triggers:migrate --dry-run            # whole catalogue, writes nothing
 *   bun run triggers:migrate --dry-run <files…>   # those sets, writes nothing
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { collectSetFiles } from "./lib/divergence-markers";
import { parseLockfile } from "./lib/oracle-lockfile";
import {
    readTargetRegistry,
    resolveContext,
    resolveTarget,
} from "./lib/targets";
import { CORPUS_EVENT_TYPES } from "./lib/trigger-migrate/corpus";
import { planCounts, planSet, type SetPlan } from "./lib/trigger-migrate/plan";

const ROOT = join(dirname(new URL(import.meta.url).pathname), "..");
const SETS_DIR = join(ROOT, "convex", "cards", "sets");
const TARGETS = ["vintage-cube", "modern-metagame"] as const;

function rel(file: string): string {
    return relative(ROOT, file);
}

/** The receipt of one set: what the PR pastes. */
export function receipt(plan: SetPlan): string {
    const lines = [`triggers:migrate receipt — ${rel(plan.file)}`];
    const migrated = plan.cards.filter((c) => c.migrated);
    const triggers = migrated.flatMap((c) => c.triggers);
    const factory = triggers.filter(
        (t) => t.proven && t.form === "factory"
    ).length;
    lines.push(
        `triggers rewritten: ${triggers.length} (factory ${factory}, closure ${triggers.length - factory}) on ${migrated.length} card(s)`,
        `events compared: ${plan.eventsCompared} (expanded definitions, old vs rewritten)`,
        `disagreements: ${plan.disagreements}`
    );
    const { refused, held } = planCounts(plan);
    lines.push(
        `refused: ${refused} trigger(s); held with a refused sibling: ${held}`
    );
    for (const card of plan.cards) {
        if (card.migrated) continue;
        if (card.dropped !== undefined)
            lines.push(`  ${card.name}: dropped — ${card.dropped}`);
        for (const t of card.triggers)
            if (!t.proven)
                lines.push(
                    `  ${card.name} ${t.id}: ${t.refusal.item} — ${t.refusal.detail}`
                );
    }
    return lines.join("\n");
}

function targetNames(): Map<string, Set<string>> {
    const out = new Map<string, Set<string>>();
    const lock = parseLockfile(
        readFileSync(join(ROOT, "data", "oracle-compiled.json"), "utf8")
    );
    const ctx = resolveContext(ROOT, lock);
    const registry = readTargetRegistry(ROOT);
    for (const id of TARGETS) {
        const row = registry.targets.find((t) => t.id === id);
        if (row === undefined) continue;
        out.set(id, new Set(resolveTarget(row, ctx).cards.map((c) => c.name)));
    }
    return out;
}

async function dryRun(files: string[]): Promise<void> {
    const targets = targetNames();
    const plans: SetPlan[] = [];
    for (const [i, file] of files.entries()) {
        process.stderr.write(
            `\r${i + 1}/${files.length} ${rel(file)}`.padEnd(80)
        );
        try {
            plans.push(await planSet(file));
        } catch (e) {
            plans.push({
                file,
                cards: [],
                eventsCompared: 0,
                disagreements: 0,
            });
            process.stderr.write(`\n${rel(file)}: ${(e as Error).message}\n`);
        }
    }
    process.stderr.write("\n");
    const out: string[] = ["# triggers:migrate --dry-run", ""];
    out.push(
        `Corpus event types (${CORPUS_EVENT_TYPES.length}): ${CORPUS_EVENT_TYPES.join(", ")}`,
        ""
    );
    out.push(
        "| set | mechanical | held | refused | Target cards |",
        "| --- | ---: | ---: | ---: | --- |"
    );
    const residue = new Map<string, { triggers: number; cards: Set<string> }>();
    let tm = 0,
        th = 0,
        tr = 0;
    for (const plan of plans) {
        const { mechanical, refused, held } = planCounts(plan);
        if (mechanical + refused + held === 0) continue;
        tm += mechanical;
        th += held;
        tr += refused;
        const tagged = TARGETS.map((id) => {
            const names = targets.get(id);
            const n = plan.cards.filter((c) => names?.has(c.name)).length;
            return n > 0 ? `${id} ${n}` : "";
        })
            .filter(Boolean)
            .join(", ");
        out.push(
            `| ${rel(plan.file).replace("convex/cards/sets/", "")} | ${mechanical} | ${held} | ${refused} | ${tagged} |`
        );
        for (const card of plan.cards)
            for (const t of card.triggers) {
                if (t.proven) continue;
                const item = t.refusal.item.replace(/\[\]/g, "[]");
                const r = residue.get(item) ?? {
                    triggers: 0,
                    cards: new Set<string>(),
                };
                r.triggers++;
                r.cards.add(card.name);
                residue.set(item, r);
            }
    }
    out.push(`| **total** | **${tm}** | **${th}** | **${tr}** | |`, "");
    out.push(
        "## Residue by vocabulary item",
        "",
        "| item | triggers | cards (first 3) |",
        "| --- | ---: | --- |"
    );
    for (const [item, r] of [...residue].sort(
        (a, b) => b[1].triggers - a[1].triggers
    ))
        out.push(
            `| \`${item}\` | ${r.triggers} | ${[...r.cards].slice(0, 3).join("; ")} |`
        );
    console.log(out.join("\n"));
}

async function migrate(file: string): Promise<void> {
    const plan = await planSet(file);
    if (plan.rewritten !== undefined) {
        writeFileSync(file, plan.rewritten);
        execFileSync("bunx", ["prettier", "--write", file], {
            cwd: ROOT,
            stdio: "ignore",
        });
    }
    console.log(receipt(plan));
}

async function main(argv: string[]): Promise<void> {
    const dry = argv.includes("--dry-run");
    const files = argv
        .filter((a) => !a.startsWith("--"))
        .map((f) => resolve(f));
    if (dry) {
        await dryRun(
            files.length > 0
                ? files
                : collectSetFiles(SETS_DIR).filter((f) =>
                      f.endsWith(".cards.ts")
                  )
        );
        return;
    }
    if (files.length !== 1) {
        console.error(
            "usage: bun run triggers:migrate <set file> | --dry-run [set files…]"
        );
        process.exit(2);
    }
    await migrate(files[0]);
}

if (import.meta.main) await main(process.argv.slice(2));
