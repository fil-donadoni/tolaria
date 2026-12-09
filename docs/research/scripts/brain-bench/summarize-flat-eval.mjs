// The tables of `docs/research/flat-evaluation-reading.md` (issue #11980),
// from `run-flat-eval.mjs`'s outputs.
//
//   node docs/research/scripts/brain-bench/summarize-flat-eval.mjs <local-node.json> <local-bun.json> <browsers.json>

import { readFileSync } from "node:fs";
import { median } from "./stats.mjs";

const [nodePath, bunPath, browsersPath] = process.argv.slice(2);
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const locals = [read(nodePath), read(bunPath)];
const B = read(browsersPath);

const pct = (x) => (100 * x).toFixed(0);
const range = (xs, f = (x) => x) => {
    const s = [...xs].sort((a, b) => a - b);
    return `${f(median(s))} (${f(s[0])}–${f(s[s.length - 1])})`;
};
/** The terms the flat arm reads from its columns. */
const COVERED = ["life", "poison", "energy", "danger"];

console.log(
    "## Shares (per runtime: median over the field positions, range)\n"
);
console.log(
    "| runtime | probes, % of an iteration | Evaluation, % of a probe | Evaluation, % of an iteration | of it outside probes, % of an iteration | evaluations per probe |"
);
console.log("| --- | --- | --- | --- | --- | --- |");
for (const L of locals) {
    const s = L.shares;
    console.log(
        `| ${L.runtime} | ${range(
            s.map((x) => x.probeMs / x.ms),
            pct
        )} | ${range(
            s.map((x) => x.evalInProbeMs / x.probeMs),
            pct
        )} | ${range(
            s.map((x) => (x.evalInProbeMs + x.evalOutMs) / x.ms),
            pct
        )} | ${range(
            s.map((x) => x.evalOutMs / x.ms),
            pct
        )} | ${range(
            s.map((x) => x.evalInProbe / x.probes),
            (v) => v.toFixed(2)
        )} |`
    );
}

console.log(
    "\n## Terms (% of the Evaluation, median over the field positions)\n"
);
const names = Object.keys(locals[0].terms[0].share);
const rows = names
    .map((k) => ({
        k,
        v: locals.map((L) => median(L.terms.map((t) => t.share[k]))),
        r: locals.map((L) => L.terms.map((t) => t.share[k])),
    }))
    .sort((a, b) => b.v[0] - a.v[0]);
console.log(
    `| term | ${locals.map((L) => L.runtime).join(" | ")} | flat arm |`
);
console.log(`| --- | ${locals.map(() => "---").join(" | ")} | --- |`);
for (const { k, r } of rows) {
    if (Math.max(...r.flat()) < 0.005) continue;
    console.log(
        `| ${k} | ${r
            .map((xs) => range(xs, (x) => (100 * x).toFixed(1)))
            .join(" | ")} | ${COVERED.includes(k) ? "columns" : "objects"} |`
    );
}
console.log("\nCovered share (clause 2), per position:");
for (const L of locals) {
    const cov = L.terms.map((t) =>
        COVERED.reduce((s, k) => s + (t.share[k] ?? 0), 0)
    );
    console.log(`  ${L.runtime}: ${range(cov, pct)} %`);
}
console.log("\nµs per evaluation, object copy (term clock on):");
for (const L of locals) {
    console.log(
        `  ${L.runtime}: ${range(
            L.terms.map((t) => t.usPerEval),
            (v) => v.toFixed(0)
        )}`
    );
}

console.log("\n## Equality\n");
for (const L of locals) {
    const e = L.equality;
    const field = e.filter((x) => x.id.startsWith("field"));
    const must = e.filter((x) => x.id.startsWith("must"));
    const bad = e.filter(
        (x) => x.copy.length || Object.values(x.arms).some((d) => d.length)
    );
    console.log(
        `${L.runtime}: field ${field.length} positions / ${field.reduce(
            (n, x) => n + x.captured,
            0
        )} states; must ${must.length} positions (${
            must.filter((x) => x.captured > 0).length
        } with a probe) / ${must.reduce((n, x) => n + x.captured, 0)} states; differences: ${bad.length}`
    );
}
for (const L of locals) {
    const se = L.searchEquality ?? [];
    console.log(
        `${L.runtime}, inside one search: ${se.length} searches, ${se.reduce(
            (n, x) => n + x.read,
            0
        )} probe evaluations, ${se.reduce((n, x) => n + x.differ, 0)} differing`
    );
}
for (const [engine, checks] of Object.entries(B.equality)) {
    const bad = checks.filter(
        (x) => x.copy.length || Object.values(x.arms).some((d) => d.length)
    );
    console.log(
        `${engine}: ${checks.length} field positions / ${checks.reduce(
            (n, x) => n + x.states,
            0
        )} states; differences: ${bad.length}`
    );
}

console.log("\n## Incremental counters (per position)\n");
console.log(
    "| position | probes read | Danger Clock reused whole | attack cells kept | non-zero Danger Clock |"
);
console.log("| --- | --- | --- | --- | --- |");
for (const t of locals[0].touched) {
    console.log(
        `| ${t.id} | ${t.states} | ${t.dangerReused} (${pct(
            t.dangerReused / t.states
        )} %) | ${t.rowsReused} of ${t.rowsReused + t.rowsBuilt} (${pct(
            t.rowsReused / (t.rowsReused + t.rowsBuilt)
        )} %) | ${t.nonZeroDanger} |`
    );
}

console.log(`\n## Browsers (${JSON.stringify(B.info.versions)})\n`);
console.log(
    `rounds ${B.info.rounds}, sample ${B.info.sampleMs} ms, ${B.info.iterations} iterations; load ${B.info.loads
        .map((l) => l.toFixed(1))
        .join(", ")}`
);
const measured = B.rows.filter((r) => r.round > 0);
const engines = Object.keys(B.info.versions);
const ids = [...new Set(measured.map((r) => r.id))];
const cell = (engine, id, kind, arm) =>
    median(
        measured
            .filter(
                (r) =>
                    r.engine === engine &&
                    r.id === id &&
                    r.kind === kind &&
                    r.arm === arm
            )
            .map((r) => r.us)
    );
/** The per-round ratio `num ÷ den`, median over the rounds. */
const ratio = (engine, id, kind, num, den) => {
    const rounds = [...new Set(measured.map((r) => r.round))];
    return median(
        rounds
            .map((round) => {
                const pick = (arm) =>
                    measured.find(
                        (r) =>
                            r.round === round &&
                            r.engine === engine &&
                            r.id === id &&
                            r.kind === kind &&
                            r.arm === arm
                    )?.us;
                return pick(num) / pick(den);
            })
            .filter(Number.isFinite)
    );
};
for (const kind of ["eval", "iteration"]) {
    const arms =
        kind === "eval"
            ? ["engine", "objects", "flat", "incremental"]
            : ["engine", "flat", "incremental"];
    console.log(
        `\n### µs per ${kind === "eval" ? "evaluation" : "iteration"}\n`
    );
    console.log(
        `| position | ${engines
            .flatMap((e) => arms.map((a) => `${e} ${a}`))
            .join(" | ")} |`
    );
    console.log(
        `| --- | ${engines.flatMap(() => arms.map(() => "---")).join(" | ")} |`
    );
    for (const id of ids) {
        console.log(
            `| ${id} | ${engines
                .flatMap((e) =>
                    arms.map((a) => {
                        const v = cell(e, id, kind, a);
                        return v >= 1000
                            ? (v / 1000).toFixed(2) + " ms"
                            : v.toFixed(0);
                    })
                )
                .join(" | ")} |`
        );
    }
}
console.log("\n### Ratios (median over the positions, range)\n");
console.log(
    "| engine | evaluation: engine ÷ flat | evaluation: engine ÷ incremental | evaluation: engine ÷ objects copy | iteration: engine ÷ flat | iteration: engine ÷ incremental |"
);
console.log("| --- | --- | --- | --- | --- | --- |");
for (const e of engines) {
    const f = (v) => v.toFixed(3);
    console.log(
        `| ${e} | ${range(
            ids.map((id) => ratio(e, id, "eval", "engine", "flat")),
            f
        )} | ${range(
            ids.map((id) => ratio(e, id, "eval", "engine", "incremental")),
            f
        )} | ${range(
            ids.map((id) => ratio(e, id, "eval", "engine", "objects")),
            f
        )} | ${range(
            ids.map((id) => ratio(e, id, "iteration", "engine", "flat")),
            f
        )} | ${range(
            ids.map((id) => ratio(e, id, "iteration", "engine", "incremental")),
            f
        )} |`
    );
}
