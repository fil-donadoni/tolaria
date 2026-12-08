#!/usr/bin/env node
// Issue #11347 — the Playbook's first reading on the exam (ADR 0187 Decision 9).
//
// Reads the two `verdicts:pick-agreement` outputs (BLADE_VERDICT_SEARCH_OUT)
// of one commit and one day — the Brain arm (no variant) and the Playbook arm
// (`BLADE_VARIANT=playbook-root-weight-1`), both run with
// BLADE_VERDICT_SEARCH_PLAYBOOK naming the same store — and prints the tables
// of `docs/research/playbook-first-reading.md`: the pass rule, pick agreement
// per Decision Class and per source beside "Playbook alone", the paired
// difference, the search's pick against the first proposal by distance band,
// and the time each question and search took.
//
// usage: node compare.mjs --brain brain.json --playbook playbook.json
import { readFileSync } from "node:fs";

function arg(name) {
    const i = process.argv.indexOf(`--${name}`);
    if (i < 0) throw new Error(`--${name} is required`);
    return process.argv[i + 1];
}

const load = (path) =>
    JSON.parse(readFileSync(path, "utf8")).rows.filter(
        (r) => r.indifferent !== true && r.error === undefined
    );
const brain = load(arg("brain"));
const playbook = load(arg("playbook"));
const byId = new Map(playbook.map((r) => [r.verdictId, r]));
if (
    brain.length !== playbook.length ||
    brain.some((r) => !byId.has(r.verdictId))
)
    throw new Error("the two arms did not search the same verdicts");

const strict = (r) => r.agreed === r.seeds;
const pct = (a, n) =>
    n === 0 ? "—" : `${a}/${n} (${((100 * a) / n).toFixed(1)}%)`;
// The source of an exam verdict: a registry entry, or the Verdict Store (the
// owner's play). Synthetic and designated-player sources hold no exam
// decision yet.
const sourceOf = (r) =>
    r.verdictId.startsWith("registry:") ? "registry" : "owner";

function row(label, subset) {
    const pb = subset.map((r) => byId.get(r.verdictId));
    const seeds = (rs) =>
        `${rs.reduce((n, r) => n + r.agreed, 0)}/${rs.reduce((n, r) => n + r.seeds, 0)}`;
    const alone = subset.filter((r) => r.playbook?.agrees).length;
    const answered = subset.filter(
        (r) => r.playbook?.proposed !== null && r.playbook
    ).length;
    return `| ${label} | ${subset.length} | ${pct(subset.filter(strict).length, subset.length)} | ${pct(pb.filter(strict).length, pb.length)} | ${seeds(subset)} | ${seeds(pb)} | ${pct(alone, subset.length)} | ${pct(answered, subset.length)} |`;
}

const out = [];
const header =
    "| | n | Brain, strict | Brain + Playbook, strict | Brain, seeds | Brain + Playbook, seeds | Playbook alone | answered |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |";
out.push(
    "## Pick agreement — whole exam, per source\n",
    header,
    row("all", brain)
);
for (const src of [...new Set(brain.map(sourceOf))].sort())
    out.push(
        row(
            src,
            brain.filter((r) => sourceOf(r) === src)
        )
    );
out.push("\n## Per Decision Class\n", header);
for (const cls of [...new Set(brain.map((r) => r.class))].sort())
    out.push(
        row(
            cls,
            brain.filter((r) => r.class === cls)
        )
    );

// Paired: verdicts strict under one arm and not the other.
const gained = brain.filter((r) => !strict(r) && strict(byId.get(r.verdictId)));
const lost = brain.filter((r) => strict(r) && !strict(byId.get(r.verdictId)));
out.push(
    "\n## Paired",
    `- strict under Brain + Playbook only: ${gained.length}`,
    `- strict under Brain only: ${lost.length}`,
    `- verdicts whose picks differ on any seed: ${brain.filter((r) => JSON.stringify(r.picks) !== JSON.stringify(byId.get(r.verdictId).picks)).length}`
);

// By distance to the nearest entry, quartiles of the proposals' distances.
const proposed = brain.filter(
    (r) => r.playbook && r.playbook.nearestDistance !== null
);
const ds = proposed
    .map((r) => r.playbook.nearestDistance)
    .sort((a, b) => a - b);
const q = (p) => ds[Math.min(ds.length - 1, Math.floor(p * ds.length))];
const edges = ds.length ? [q(0.25), q(0.5), q(0.75)] : [];
const band = (d) => edges.filter((e) => d > e).length;
out.push(
    "\n## The first proposal against the move made, by distance to the nearest entry\n",
    "| distance (quartiles) | verdicts | Playbook alone | Brain's pick = proposal (seeds) | Brain + Playbook's pick = proposal (seeds) |",
    "| --- | ---: | ---: | ---: | ---: |"
);
for (let b = 0; b <= edges.length && ds.length; b++) {
    const inBand = proposed.filter(
        (r) => band(r.playbook.nearestDistance) === b
    );
    const lo = b === 0 ? ds[0] : edges[b - 1];
    const hi = b === edges.length ? ds[ds.length - 1] : edges[b];
    const match = (rs) => {
        const s = rs.flatMap((r) => r.playbook.pickIsProposal);
        return pct(s.filter(Boolean).length, s.length);
    };
    out.push(
        `| ${b === 0 ? "[" : "("}${lo}, ${hi}] | ${inBand.length} | ${pct(inBand.filter((r) => r.playbook.agrees).length, inBand.length)} | ${match(inBand)} | ${match(inBand.map((r) => byId.get(r.verdictId)))} |`
    );
}

const median = (xs) => {
    const s = xs.slice().sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
const perSeed = (rs) =>
    rs.filter((r) => r.searchMs !== undefined).map((r) => r.searchMs / r.seeds);
out.push(
    "\n## Time (wall-clock, this machine)",
    `- asking the in-memory Playbook: median ${median(brain.map((r) => r.playbook?.ms ?? 0)).toFixed(1)} ms per decision (Brain arm), ${median(playbook.map((r) => r.playbook?.ms ?? 0)).toFixed(1)} ms (Playbook arm)`,
    `- one search: median ${median(perSeed(brain)).toFixed(0)} ms per decision (Brain), ${median(perSeed(playbook)).toFixed(0)} ms (Brain + Playbook)`
);
console.log(out.join("\n"));
