#!/usr/bin/env node
// Issue #11339 — score the definitions of "alike" on real Playbook entries.
//
// Reads entry files written by the scratch engine half named in
// `docs/research/playbook-engine-and-likeness.md` (the Playbook side of the
// Verdict Store, the registry Verdicts, the exam), never from the checkout.
// For each exam entry it answers the Playbook question with
// `playbookReferenceAnswer`'s algorithm (contract.ts), under one definition
// of distance, and counts the proposal right when it is one of the exam
// entry's `rightIndexes` (`agreesWithVerdict`).
//
// Definitions: L1 unweighted, or L1 weighted per column by |w| of the fitted
// table of ADR 0186 (a column the table does not list weighs 0) — each with
// and without the restriction to the same Decision Class. The weighting
// applies to both distances the reference reads (position and move change).
//
// "SAME CLASS" IS READ OFF THE MOVES, NEVER OFF THE ENTRY'S `decisionClass`:
// that field is the class of the RIGHT candidates (`verdictDecisionClass`),
// so filtering an exam question by its own would hand the scorer the answer.
// What the asker knows is the class of each of its candidates (the move
// kind, `CLASS_OF_MOVE_KIND`). So: only entries whose right move is of a
// class the question offers are read, and a neighbour's right move maps only
// onto a candidate of its own class.
//
// usage: node score.mjs --store a.jsonl[,b.jsonl] --exam exam.jsonl
//                       --weights weights.json --classes classes.json
//                       [--k 1,3,5,10]
//                       [--mapping l1|cosine] [--vote count|inverse] [--json]
import { readFileSync } from "node:fs";

function arg(name, fallback) {
    const i = process.argv.indexOf(`--${name}`);
    return i < 0 ? fallback : process.argv[i + 1];
}

const readLines = (path) =>
    readFileSync(path, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l));

const store = arg("store")
    .split(",")
    .flatMap((p) => readLines(p));
const exam = readLines(arg("exam"));
const table = JSON.parse(readFileSync(arg("weights"), "utf8"));
const ks = arg("k", "1,3,5,10").split(",").map(Number);
const asJson = process.argv.includes("--json");
// How a neighbour's right move is mapped onto the question's candidates:
// `l1` = the reference (contract.ts); `cosine` = the candidate whose change
// points the same way (a null change maps only to a null change).
const mapping = arg("mapping", "l1");
// How the neighbours' support is tallied: `count` = the reference (most
// supporters, then lowest summed distance); `inverse` = each supporter
// counts 1 / (1 + distance), so a near match outweighs several far ones.
const vote = arg("vote", "count");

const classOfKind = JSON.parse(readFileSync(arg("classes"), "utf8"));
const classOfKey = (key) => classOfKind[JSON.parse(key).kind] ?? "unclassified";

const UNIT = () => 1;
const FITTED = (name) => Math.abs(table[name] ?? 0);

function l1(a, b, w) {
    let i = 0;
    let j = 0;
    let sum = 0;
    while (i < a.length || j < b.length) {
        const na = i < a.length ? a[i][0] : null;
        const nb = j < b.length ? b[j][0] : null;
        if (na !== null && (nb === null || na < nb)) {
            sum += w(na) * Math.abs(a[i++][1]);
        } else if (nb !== null && (na === null || nb < na)) {
            sum += w(nb) * Math.abs(b[j++][1]);
        } else {
            sum += w(na) * Math.abs(a[i++][1] - b[j++][1]);
        }
    }
    return sum;
}

function diff(after, before) {
    const m = new Map(after);
    for (const [n, c] of before) m.set(n, (m.get(n) ?? 0) - c);
    return [...m.entries()]
        .filter(([, c]) => c !== 0)
        .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
}

/** 1 − cosine of two changes under weight w; two null changes are 0 apart,
 *  a null and a non-null one 2 (never nearer than any real direction). */
function cosineDistance(a, b, w) {
    const nb = new Map(b);
    let dot = 0;
    let na = 0;
    let nn = 0;
    for (const [n, c] of a) {
        na += w(n) * c * c;
        dot += w(n) * c * (nb.get(n) ?? 0);
    }
    for (const [n, c] of b) nn += w(n) * c * c;
    if (na === 0 && nn === 0) return 0;
    if (na === 0 || nn === 0) return 2;
    return 1 - dot / Math.sqrt(na * nn);
}

// Precompute each store entry's right-move changes once.
for (const e of store) {
    e._changes = e.rightIndexes.map((r) =>
        diff(e.vectors.candidates[r], e.vectors.position)
    );
    e._rightClasses = e.rightIndexes.map((r) =>
        classOfKey(e.candidates[r].key)
    );
}
for (const q of exam) {
    q._classes = q.candidates.map((c) => classOfKey(c.key));
}

/** The reference answer's proposal, under weight `w`, over `pool`. */
function propose(q, pool, k, w, sameClass) {
    const near = pool
        .map((e) => ({ e, d: l1(q.vectors.position, e.vectors.position, w) }))
        .sort((a, b) => a.d - b.d || (a.e.id < b.e.id ? -1 : 1))
        .slice(0, k);
    const changes = q.vectors.candidates.map((c) =>
        diff(c, q.vectors.position)
    );
    const count = changes.map(() => 0);
    const sum = changes.map(() => 0);
    for (const { e, d } of near) {
        const hit = new Set();
        for (let r = 0; r < e._changes.length; r++) {
            const ch = e._changes[r];
            let at = -1;
            let best = Infinity;
            for (let c = 0; c < changes.length; c++) {
                if (sameClass && q._classes[c] !== e._rightClasses[r]) continue;
                const x =
                    mapping === "cosine"
                        ? cosineDistance(ch, changes[c], w)
                        : l1(ch, changes[c], w);
                if (x < best) {
                    best = x;
                    at = c;
                }
            }
            if (at >= 0) hit.add(at);
        }
        for (const c of hit) {
            count[c] += vote === "inverse" ? 1 / (1 + d) : 1;
            sum[c] += d;
        }
    }
    let p = null;
    for (let c = 0; c < count.length; c++) {
        if (count[c] === 0) continue;
        if (
            p === null ||
            count[c] > count[p] ||
            (count[c] === count[p] && sum[c] < sum[p])
        )
            p = c;
    }
    return p;
}

const DEFS = [
    { name: "unweighted", w: UNIT, sameClass: false },
    { name: "unweighted, same class", w: UNIT, sameClass: true },
    { name: "fitted", w: FITTED, sameClass: false },
    { name: "fitted, same class", w: FITTED, sameClass: true },
];

const classes = [...new Set(exam.map((e) => e.decisionClass))].sort();
const result = { store: store.length, exam: exam.length, rows: [] };

// Chance: the expected share of a uniform pick among the candidates.
const chance = {};
for (const cls of [...classes, "all"]) {
    const qs = exam.filter((q) => cls === "all" || q.decisionClass === cls);
    chance[cls] = {
        n: qs.length,
        expected:
            qs.reduce(
                (s, q) => s + q.rightIndexes.length / q.candidates.length,
                0
            ) / qs.length,
    };
}
result.chance = chance;

// The null-move baseline: always the candidate that changes the fewest
// counts (pass, when it is offered) — what a mapping biased to "do nothing"
// earns with no neighbour at all.
const nullMove = {};
for (const q of exam) {
    const sizes = q.vectors.candidates.map((c) =>
        l1(diff(c, q.vectors.position), [], UNIT)
    );
    const p = sizes.indexOf(Math.min(...sizes));
    for (const key of [q.decisionClass, "all"]) {
        nullMove[key] ??= { n: 0, right: 0 };
        nullMove[key].n++;
        if (q.rightIndexes.includes(p)) nullMove[key].right++;
    }
}
result.nullMove = nullMove;

for (const def of DEFS) {
    for (const k of ks) {
        const per = {};
        for (const q of exam) {
            const pool = def.sameClass
                ? store.filter((e) =>
                      e._rightClasses.some((c) => q._classes.includes(c))
                  )
                : store;
            const p = propose(q, pool, k, def.w, def.sameClass);
            const ok = p !== null && q.rightIndexes.includes(p);
            for (const key of [q.decisionClass, "all"]) {
                per[key] ??= { n: 0, right: 0, none: 0 };
                per[key].n++;
                if (ok) per[key].right++;
                if (p === null) per[key].none++;
            }
        }
        result.rows.push({ definition: def.name, k, per });
    }
}

if (asJson) {
    console.log(JSON.stringify(result, null, 1));
} else {
    console.log(
        `store ${result.store} entries, exam ${result.exam}, mapping ${mapping}, vote ${vote}`
    );
    const head = ["definition", "k", ...classes, "all"];
    console.log(head.join(" | "));
    console.log(
        [
            "chance",
            "-",
            ...[...classes, "all"].map(
                (c) =>
                    `${(chance[c].expected * chance[c].n).toFixed(1)}/${chance[c].n}`
            ),
        ].join(" | ")
    );
    console.log(
        [
            "null move",
            "-",
            ...[...classes, "all"].map(
                (c) => `${nullMove[c].right}/${nullMove[c].n}`
            ),
        ].join(" | ")
    );
    for (const r of result.rows) {
        console.log(
            [
                r.definition,
                r.k,
                ...[...classes, "all"].map((c) => {
                    const x = r.per[c];
                    return `${x.right}/${x.n}${x.none ? ` (${x.none} none)` : ""}`;
                }),
            ].join(" | ")
        );
    }
}
