// Issue #12172 — the tables of § 9 of `docs/research/playbook-confidence-pull.md`:
// the distance from a `must` entry to its own variants (the scale ε is fixed
// on), and at each ε the separability gate's refusals and the curve on game
// questions, by the source asked and by the nearest supporter's. Store only:
// no exam Verdict, no held-out position.
//
// usage: bun docs/research/scripts/playbook-confidence-pull/separability-probe.ts <offered.jsonl>[,…] [ε…]
// (`<offered.jsonl>`: the entries offered to the gate, PLAYBOOK_EXPORT_OFFERED)
import { readFileSync } from "node:fs";
import {
    fitPlaybookCurve,
    playbookIsGameQuestion,
    playbookLeaveOneOutSamples,
    playbookReliabilityBySource,
    type PlaybookCalibrationSample,
} from "../../../../convex/gre/ai/playbook/calibration";
import {
    mustTierUnitOf,
    namedL1,
} from "../../../../convex/gre/ai/playbook/contract";
import { playbookEntriesOfFiles } from "../../../../convex/gre/ai/playbook/entriesFile";
import { playbookSeparabilityGate } from "../../../../convex/gre/ai/playbook/separability";
import type { PlaybookEntry } from "../../../../convex/gre/ai/playbook/types";

const K = 5;
const files = (process.argv[2] ?? "").split(",").filter(Boolean);
const epsilons = process.argv.slice(3).map(Number);
const all = playbookEntriesOfFiles(
    files.map((name) => ({ name, text: readFileSync(name, "utf8") }))
);

// The distance from each must-tier variant to the entry it was generated
// around, per variant kind.
const must = all.filter((e) => e.source.kind === "must-tier");
const base = new Map(
    must
        .filter((e) => mustTierUnitOf(e.verdictId) === e.verdictId)
        .map((e) => [e.verdictId, e])
);
const byKind = new Map<string, number[]>();
for (const e of must) {
    const unit = mustTierUnitOf(e.verdictId);
    const around = base.get(unit);
    if (unit === e.verdictId || !around) continue;
    const kind = e.verdictId.slice(unit.length);
    const list = byKind.get(kind) ?? [];
    list.push(namedL1(e.vectors.position, around.vectors.position));
    byKind.set(kind, list);
}
const quantile = (xs: number[], p: number) =>
    xs.slice().sort((a, b) => a - b)[
        Math.min(xs.length - 1, Math.floor(p * xs.length))
    ];
const spread = (label: string, xs: number[]) =>
    console.log(
        `${label}: n=${xs.length} min=${quantile(xs, 0)} median=${quantile(xs, 0.5)} p90=${quantile(xs, 0.9)} p99=${quantile(xs, 0.99)} max=${quantile(xs, 1)}`
    );
for (const [kind, xs] of byKind) spread(`variant${kind}`, xs);
spread("all variants", [...byKind.values()].flat());

const bySource = (entries: readonly PlaybookEntry[]) => {
    const counts: Record<string, number> = {};
    for (const e of entries)
        counts[e.source.kind] = (counts[e.source.kind] ?? 0) + 1;
    return JSON.stringify(counts);
};
const line = (label: string, samples: PlaybookCalibrationSample[]) => {
    const right = samples.filter((s) => s.right).length;
    console.log(
        `  ${label.padEnd(30)} n=${samples.length} right=${((100 * right) / Math.max(1, samples.length)).toFixed(1)}% slope=${fitPlaybookCurve(samples).slope.toFixed(3)}`
    );
};
const read = (label: string, store: readonly PlaybookEntry[]) => {
    console.log(`${label}: ${store.length} ${bySource(store)}`);
    const game = playbookLeaveOneOutSamples(store, K, playbookIsGameQuestion);
    line("game questions", game);
    for (const by of ["asked", "supporter"] as const) {
        for (const r of playbookReliabilityBySource(game, by, 5)) {
            console.log(
                `    ${by} ${r.source.padEnd(10)} n=${r.proposals} right=${((100 * r.right) / r.proposals).toFixed(1)}% slope=${r.slope.toFixed(3)} fifths=${r.bands.map((b) => (b.proposals ? Math.round((100 * b.right) / b.proposals) : "-")).join("/")}`
            );
        }
    }
    line(
        "must questions (never fitted)",
        playbookLeaveOneOutSamples(store, K, (e) => !playbookIsGameQuestion(e))
    );
};
read("no gate", all);
for (const epsilon of epsilons) {
    const gate = playbookSeparabilityGate(all, epsilon);
    const judgements = new Set(gate.refused.map((r) => r.judgement));
    const refused = new Set(gate.refused.map((r) => r.entryId));
    console.log(
        `\nε ${epsilon}: refused ${gate.refused.length} entries (${judgements.size} judgements) ${bySource(all.filter((e) => refused.has(e.id)))}`
    );
    read(`ε ${epsilon} kept`, gate.kept);
}
