// Issue #12048 — the tables of § 2 of `docs/research/playbook-confidence-pull.md`:
// the store's curve fitted with each game left out, its log-loss against a
// constant and against the candidate count alone, and the pull by candidate
// count and by distance to the nearest entry.
//
// usage: bun docs/research/scripts/playbook-confidence-pull/store-curve.ts <entries.jsonl>...
import { readFileSync } from "node:fs";
import {
    fitPlaybookCalibration,
    playbookFittedProbability,
    playbookPull,
    fitPlaybookCurve,
} from "../../../../convex/gre/ai/playbook/calibration";
const files = process.argv.slice(2);
const entries = files.flatMap((f) =>
    readFileSync(f, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
);
const { calibration: c, samples } = fitPlaybookCalibration(entries, 5);
const ll = (p: number, y: boolean) => -Math.log(Math.max(1e-12, y ? p : 1 - p));
const base = samples.filter((s) => s.right).length / samples.length;
let a = 0,
    b = 0,
    cOnlyN = 0;
const nOnly = fitPlaybookCurve(samples.map((s) => ({ ...s, confidence: 1 })));
for (const s of samples) {
    a += ll(playbookFittedProbability(c, s.confidence, s.candidates), s.right);
    b += ll(base, s.right);
    cOnlyN += ll(playbookFittedProbability(nOnly, 1, s.candidates), s.right);
}
console.log(
    "logloss curve",
    (a / samples.length).toFixed(4),
    "const",
    (b / samples.length).toFixed(4),
    "candidates-only",
    (cOnlyN / samples.length).toFixed(4)
);
const chance = samples.reduce((t, s) => t + 1 / s.candidates, 0);
console.log(
    "right",
    samples.filter((s) => s.right).length,
    "of",
    samples.length,
    "chance-expected",
    chance.toFixed(1)
);
const pulls = samples
    .map((s) => playbookPull(c, s.confidence, s.candidates))
    .sort((x, y) => x - y);
const q = (f: number) => pulls[Math.floor(f * (pulls.length - 1))].toFixed(3);
console.log(
    "pull zero",
    pulls.filter((p) => p === 0).length,
    "quantiles 25/50/75/90/max",
    q(0.25),
    q(0.5),
    q(0.75),
    q(0.9),
    q(1)
);
// by candidate count band
const bands = [
    [2, 2],
    [3, 4],
    [5, 8],
    [9, 999],
];
for (const [lo, hi] of bands) {
    const ss = samples.filter((s) => s.candidates >= lo && s.candidates <= hi);
    if (!ss.length) continue;
    const r = ss.filter((s) => s.right).length;
    const ch = ss.reduce((t, s) => t + 1 / s.candidates, 0);
    const mp =
        ss.reduce(
            (t, s) => t + playbookPull(c, s.confidence, s.candidates),
            0
        ) / ss.length;
    console.log(
        `n ${lo}-${hi}: ${ss.length} entries, right ${r} (${((100 * r) / ss.length).toFixed(1)}%), chance ${((100 * ch) / ss.length).toFixed(1)}%, mean pull ${(100 * mp).toFixed(1)}%`
    );
}
// nearest distance quartiles
const sd = samples
    .slice()
    .sort((x, y) => x.nearestDistance - y.nearestDistance);
for (let i = 0; i < 4; i++) {
    const ss = sd.slice(
        Math.floor((i * sd.length) / 4),
        Math.floor(((i + 1) * sd.length) / 4)
    );
    const r = ss.filter((s) => s.right).length;
    const mp =
        ss.reduce(
            (t, s) => t + playbookPull(c, s.confidence, s.candidates),
            0
        ) / ss.length;
    console.log(
        `dist [${ss[0].nearestDistance}, ${ss[ss.length - 1].nearestDistance}]: ${ss.length}, right ${((100 * r) / ss.length).toFixed(1)}%, mean pull ${(100 * mp).toFixed(1)}%`
    );
}
const z = samples.filter((s) => !(s.confidence > 0));
console.log(
    "zero-confidence",
    z.length,
    "right",
    z.filter((s) => s.right).length
);
const nz = samples.filter((s) => s.confidence > 0);
let a2 = 0,
    b2 = 0;
const base2 = nz.filter((s) => s.right).length / nz.length;
for (const s of nz) {
    a2 += ll(playbookFittedProbability(c, s.confidence, s.candidates), s.right);
    b2 += ll(base2, s.right);
}
console.log(
    "nonzero logloss curve",
    (a2 / nz.length).toFixed(4),
    "const",
    (b2 / nz.length).toFixed(4)
);
let b3 = 0;
for (const s of nz) {
    b3 += ll(playbookFittedProbability(nOnly, 1, s.candidates), s.right);
}
console.log("cand-only nonzero", (b3 / nz.length).toFixed(4));
