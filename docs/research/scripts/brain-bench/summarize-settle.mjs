// Summarize the time-cap study's arms (issue #11983): `run-settle.mjs`
// writes `full-<N>.jsonl`, `aware-<N>.jsonl` and `bank-<N>.jsonl` per field
// budget N; this prints the note's tables.
//
//   node docs/research/scripts/brain-bench/summarize-settle.mjs <dir> 232 403 971 \
//        [--per-game 31.5]
//
// Rows are paired by label. Only entries the search decided in the `full` arm
// count (a forced or controlled-seat answer runs no search). Milliseconds are
// FIELD milliseconds: iterations × timeMs / N, the device's clock, not this
// machine's.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { median, percentile } from "./stats.mjs";

const args = process.argv.slice(2);
const dir = args[0];
const perGameAt = args.indexOf("--per-game");
const perGame = perGameAt === -1 ? 31.5 : Number(args[perGameAt + 1]);
const budgets = args
    .slice(1)
    .filter((a, i, all) => a !== "--per-game" && all[i - 1] !== "--per-game")
    .map(Number);

const CLASSES = [
    "land-drop",
    "cast",
    "activate",
    "declare-attackers",
    "declare-blockers",
    "targeting",
    "resolution-choice",
    "optional-payment",
    "mulligan",
    "protocol",
    "pass",
    "none",
];

function load(name) {
    const rows = new Map();
    const file = path.join(dir, `${name}.jsonl`);
    for (const line of readFileSync(file, "utf8").trim().split("\n")) {
        const r = JSON.parse(line);
        rows.set(r.label, r);
    }
    return rows;
}

const pct = (a, b) => (b === 0 ? "—" : `${((100 * a) / b).toFixed(0)}%`);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const fmt = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : "—");

function stops(rows) {
    const c = { iterations: 0, time: 0, settled: 0 };
    for (const r of rows) c[r.stoppedBy]++;
    return c;
}

/** How a pick that changed between two arms changed. */
function classifyChange(a, b) {
    if (a.ok && !b.ok) return "kept → lost";
    if (!a.ok && b.ok) return "lost → kept";
    if (a.ok && b.ok) return "both kept (another accepted answer)";
    return "both lost";
}

for (const n of budgets) {
    const full = load(`full-${n}`);
    const aware = existsSync(path.join(dir, `aware-${n}.jsonl`))
        ? load(`aware-${n}`)
        : null;
    const bank = existsSync(path.join(dir, `bank-${n}.jsonl`))
        ? load(`bank-${n}`)
        : new Map();
    const searched = [...full.values()].filter((r) => r.searched && !r.error);
    const timeMs = searched[0].timeMs;
    const msPer = timeMs / n;
    console.log(`\n## Field budget ${n} iterations in ${timeMs} ms\n`);
    console.log(
        `entries: ${full.size}, searched: ${searched.length}, errors: ${[...full.values()].filter((r) => r.error).length}`
    );

    // --- the full arm: stop reasons and the pick's history
    const s = stops(searched);
    console.log(
        `full arm stops: iterations ${s.iterations}, time ${s.time} (${pct(s.time, searched.length)}), settled ${s.settled}`
    );
    const notTop = searched.filter((r) => !r.topIsPick).length;
    console.log(
        `pick is not the most-visited child at the end (a root rule overrode visits): ${notTop}`
    );
    console.log(
        "\n| class | decisions | median pinned at | iterations after the pick was pinned, median | p75 | share of all iterations spent after |"
    );
    console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
    const all = { n: 0, after: [], completed: [] };
    for (const cls of CLASSES) {
        const rows = searched.filter(
            (r) => r.decisionClass === cls && r.fixedAt !== null
        );
        if (rows.length === 0) continue;
        const after = rows.map((r) => r.completed - r.fixedAt);
        const completed = rows.map((r) => r.completed);
        all.n += rows.length;
        all.after.push(...after);
        all.completed.push(...completed);
        console.log(
            `| ${cls} | ${rows.length} | ${median(rows.map((r) => r.fixedAt))} | ${median(after)} | ${percentile(after, 75)} | ${pct(sum(after), sum(completed))} |`
        );
    }
    console.log(
        `| all | ${all.n} | — | ${median(all.after)} | ${percentile(all.after, 75)} | ${pct(sum(all.after), sum(all.completed))} |`
    );
    const fixedFirst = searched.filter((r) => r.fixedAt === 1).length;
    console.log(
        `\npick pinned from iteration 1: ${fixedFirst} of ${searched.length}`
    );
    console.log(
        `today's rule would have held on the full arm's tree: ${searched.filter((r) => r.settleToday !== null).length}`
    );

    // --- the clock-aware stop read off the full arm's tree (exact rate): the
    // stop iteration only, not the pick it would make there
    const offlineSaved = searched.map(
        (r) => (r.completed - (r.settleAware ?? r.completed)) * msPer
    );
    const offlineFull = sum(searched.map((r) => r.completed * msPer));
    console.log(
        `\nclock-aware stop, offline: would settle ${searched.filter((r) => r.settleAware !== null).length} of ${searched.length}; saves ${fmt(sum(offlineSaved) / 1000, 1)} s of ${fmt(offlineFull / 1000, 1)} s (${pct(sum(offlineSaved), offlineFull)})`
    );
    // --- the rate estimate
    for (const name of ["cumulative", "skipFirst", "window"]) {
        const at = [0, 1, 2, 3].map((k) =>
            searched
                .map((r) => r.rate?.[name]?.[k])
                .filter((x) => Number.isFinite(x))
        );
        console.log(
            `rate estimate ${name}: predicted / actual iterations left at 10/25/50/75% of the search, median (p10–p90): ${at
                .map(
                    (xs) =>
                        `${fmt(median(xs), 2)} (${fmt(percentile(xs, 10), 2)}–${fmt(percentile(xs, 90), 2)})`
                )
                .join(", ")}`
        );
    }
    // --- looser stops (offline, where the arm recorded them)
    const withLoose = searched.filter((r) => Array.isArray(r.loose));
    if (withLoose.length > 0) {
        const total = sum(withLoose.map((r) => r.completed * msPer));
        for (const [k, fraction] of [1, 0.5, 0.25, 0.1].entries()) {
            const stopped = withLoose.filter((r) => r.loose[k] !== null);
            const savedMs = sum(
                stopped.map((r) => (r.completed - r.loose[k].at) * msPer)
            );
            const notHeld = stopped.filter((r) => !r.loose[k].pickHeld);
            console.log(
                `looser stop, lead > ${fraction} × remaining (${withLoose.length} decisions): stops ${stopped.length} (${pct(stopped.length, withLoose.length)}), saves ${pct(savedMs, total)} of the time; most-visited at the stop is not the final pick: ${notHeld.length}${notHeld.length && notHeld.length <= 12 ? ` (${notHeld.map((r) => `${r.label} [${r.decisionClass}]`).join("; ")})` : ""}`
            );
        }
    }
    // --- a looser stop run live (`--fraction`), where one was
    if (existsSync(path.join(dir, `loose-${n}.jsonl`))) {
        const loose = load(`loose-${n}`);
        const pairs = searched
            .map((r) => [r, loose.get(r.label)])
            .filter(([, l]) => l && l.searched && !l.error);
        const fullT = sum(pairs.map(([r]) => r.completed * msPer));
        const looseT = sum(pairs.map(([, l]) => l.completed * msPer));
        const moved = pairs.filter(([r, l]) => r.move !== l.move);
        console.log(
            `looser stop, live (fraction ${pairs[0]?.[1].fraction}): settled ${stops(pairs.map(([, l]) => l)).settled} of ${pairs.length}; saves ${pct(fullT - looseT, fullT)} of the time; picks changed against the full cap: ${moved.length}`
        );
        for (const [r, l] of moved) {
            console.log(
                `  - [${classifyChange(r, l)}] ${r.label} (${r.decisionClass}, stopped at ${l.completed}/${r.completed}): ${r.move} → ${l.move}`
            );
        }
    }
    if (!existsSync(path.join(dir, `aware-${n}.jsonl`))) continue;

    // --- the clock-aware arm
    const paired = searched
        .map((r) => [r, aware.get(r.label)])
        .filter(([, a]) => a && a.searched && !a.error);
    const as = stops(paired.map(([, a]) => a));
    const saved = paired.map(([r, a]) => (r.completed - a.completed) * msPer);
    const settledSaved = paired
        .filter(([, a]) => a.stoppedBy === "settled")
        .map(([r, a]) => (r.completed - a.completed) * msPer);
    const fullMs = sum(paired.map(([r]) => r.completed * msPer));
    console.log(
        `\nclock-aware arm: settled ${as.settled} of ${paired.length} (${pct(as.settled, paired.length)}), time ${as.time}, iterations ${as.iterations}`
    );
    console.log(
        `time saved: ${fmt(sum(saved) / 1000, 1)} s of ${fmt(fullMs / 1000, 1)} s (${pct(sum(saved), fullMs)}); per settled decision median ${fmt(median(settledSaved))} ms, p25 ${fmt(percentile(settledSaved, 25))}, p75 ${fmt(percentile(settledSaved, 75))}; per decision mean ${fmt(sum(saved) / paired.length)} ms`
    );
    const offline = paired.filter(
        ([r, a]) =>
            (r.settleAware ?? r.completed) !==
            (a.stoppedBy === "settled" ? a.completed : r.completed)
    ).length;
    console.log(
        `offline prediction (full arm's tree) disagrees with the live arm's stop: ${offline}`
    );
    const settledByClass = {};
    for (const [, a] of paired) {
        const k = a.decisionClass;
        settledByClass[k] ??= [0, 0];
        settledByClass[k][1]++;
        if (a.stoppedBy === "settled") settledByClass[k][0]++;
    }
    console.log(
        `settled by class: ${Object.entries(settledByClass)
            .map(([k, [x, y]]) => `${k} ${x}/${y}`)
            .join(", ")}`
    );
    const changed = paired.filter(([r, a]) => r.move !== a.move);
    console.log(`picks changed against the full cap: ${changed.length}`);
    for (const [r, a] of changed) {
        console.log(
            `  - [${classifyChange(r, a)}] ${r.label} (${r.decisionClass}, settled at ${a.completed}/${r.completed}${a.stoppedBy === "settled" ? "" : `, ${a.stoppedBy}`}): ${r.move} → ${a.move}`
        );
    }

    // --- the time bank
    const contested = paired.filter(([, a]) => a.stoppedBy !== "settled");
    const pool = sum(settledSaved);
    const perContested = contested.length
        ? Math.min(timeMs, pool / contested.length)
        : 0;
    console.log(
        `\nbank arithmetic: pool ${fmt(pool / 1000, 1)} s over ${contested.length} contested decisions → ${fmt(perContested)} ms each (ceiling ${timeMs} ms extra) = ${fmt(perContested / msPer)} iterations at this rate`
    );
    const banked = contested
        .map(([r, a]) => [r, a, bank.get(r.label)])
        .filter(([, , b]) => b && b.searched && !b.error);
    const used = banked.map(([, a, b]) => (b.completed - a.completed) * msPer);
    const bs = stops(banked.map(([, , b]) => b));
    console.log(
        `bank arm (clock-aware at ${2 * timeMs} ms, contested only): settled ${bs.settled}, time ${bs.time}, iterations ${bs.iterations}; extra used median ${fmt(median(used))} ms, total ${fmt(sum(used) / 1000, 1)} s (pool ${fmt(pool / 1000, 1)} s)`
    );
    // Every decision under the whole ceiling, clock-aware: what the bank
    // would cost if it never ran dry.
    const everyBank = searched
        .map((r) => [r, bank.get(r.label)])
        .filter(([, b]) => b && b.searched && !b.error);
    const everyMs = sum(everyBank.map(([, b]) => b.completed * msPer));
    const everyFull = sum(everyBank.map(([r]) => r.completed * msPer));
    console.log(
        `every decision at the ceiling, clock-aware: ${fmt(everyMs / 1000, 1)} s against today's ${fmt(everyFull / 1000, 1)} s (${pct(everyMs, everyFull)}); settled ${stops(everyBank.map(([, b]) => b)).settled} of ${everyBank.length}`
    );
    const lost = searched.filter((r) => !r.ok);
    const lostBank = lost.map((r) => [r, bank.get(r.label)]);
    const won = lostBank.filter(([, b]) => b && b.ok);
    console.log(
        `must entries lost in the full arm: ${lost.length}; kept with the bank: ${won.length}`
    );
    for (const [r, b] of lostBank) {
        const a = aware.get(r.label);
        console.log(
            `  - ${r.label} (${r.decisionClass}): aware ${a?.stoppedBy} at ${a?.completed}, bank ${b?.stoppedBy} at ${b?.completed} → ${b?.ok ? "KEPT" : "lost"}`
        );
    }
    const bankChanged = banked.filter(([, a, b]) => a.move !== b.move);
    const kinds = {};
    for (const [, a, b] of bankChanged) {
        const k = classifyChange(a, b);
        kinds[k] = (kinds[k] ?? 0) + 1;
    }
    console.log(
        `bank picks changed against the clock-aware arm: ${bankChanged.length} ${JSON.stringify(kinds)}`
    );

    // A game as a draw of `perGame` decisions from the tier (seeded, so the
    // reading replays): a settled decision banks what it saved; a contested
    // one draws what the ceiling run used beyond the clock-aware one, up to
    // the bank and the ceiling. An approximation: a decision granted less
    // than the whole ceiling is read as using min(granted, what it used).
    const bankUse = new Map(
        everyBank.map(([r, b]) => [
            r.label,
            Math.max(0, (b.completed - aware.get(r.label).completed) * msPer),
        ])
    );
    // Drawn only from decisions the ceiling arm ran (it may cover a slice).
    const population = paired.filter(([r]) => bankUse.has(r.label));
    let seed = 0x5eed;
    const rand = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
    };
    const games = 2000;
    let wanted = 0;
    let granted = 0;
    let wait = 0;
    let longest = 0;
    let drawnContested = 0;
    for (let g = 0; g < (population.length > 0 ? games : 0); g++) {
        let pot = 0;
        for (let d = 0; d < Math.round(perGame); d++) {
            const [r, a] = population[Math.floor(rand() * population.length)];
            const own = a.completed * msPer;
            if (a.stoppedBy === "settled") {
                pot += (r.completed - a.completed) * msPer;
                wait += own;
                longest = Math.max(longest, own);
                continue;
            }
            drawnContested++;
            const want = Math.min(timeMs, bankUse.get(r.label) ?? 0);
            const take = Math.min(want, pot);
            pot -= take;
            wanted += want;
            granted += take;
            wait += own + take;
            longest = Math.max(longest, own + take);
        }
    }
    console.log(
        `bank simulation (${games} games of ${Math.round(perGame)} decisions): contested demand met ${pct(granted, wanted)}; population ${population.length}; mean grant per contested decision ${fmt(granted / drawnContested)} ms = ${fmt(granted / drawnContested / msPer)} iterations; game wait ${fmt(wait / games / 1000, 1)} s (today ${fmt((timeMs * Math.round(perGame)) / 1000, 1)} s); longest decision ${fmt(longest)} ms`
    );

    // --- the wait
    const meanFull = fullMs / paired.length;
    const meanAware = (fullMs - sum(saved)) / paired.length;
    console.log(
        `\nwait per decision: full ${fmt(meanFull)} ms, clock-aware ${fmt(meanAware)} ms; per game of ${perGame} searches: ${fmt((meanFull * perGame) / 1000, 1)} s → ${fmt((meanAware * perGame) / 1000, 1)} s`
    );
}
