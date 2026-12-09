// The flat-evaluation bench (issue #11980): build the payload, read the
// shares and the equality in one process, then time the arms in three
// browsers.
//
//   node docs/research/scripts/brain-bench/run-flat-eval.mjs build <out.js>
//   node docs/research/scripts/brain-bench/run-flat-eval.mjs local <bundle.js> <out.json> [--iterations 20]
//   node docs/research/scripts/brain-bench/run-flat-eval.mjs browsers <bundle.js> <out.json> \
//        [--rounds 6] [--sample-ms 250] [--iterations 10]
//
// `local` runs in the process it is started in (`node` for V8, `bun` for
// JavaScriptCore), on its fine clock:
//
//   - shares: one search per field position at `--iterations`, under today's
//     rollout policy, every probe and every evaluation timed;
//   - terms: the Evaluation term by term on the states those searches'
//     probes evaluated (40 per position);
//   - equality: the copy and every arm against the engine's own breakdown,
//     term by term, on every field position and every position of the `must`
//     sample;
//   - touched: the incremental arm's counters;
//   - search equality: one whole search per field position and arm, every
//     probe's evaluation read by the engine and the arm, differences counted.
//
// `browsers` opens Chromium, Firefox and WebKit (Playwright's builds,
// headless), each with the payload in a dedicated Worker, and reads in
// interleaved rounds — every round visits every browser, every field position
// and every arm, the arm order rotating; the first round is discarded:
//
//   - per evaluation: `sample` of the captured states, as many sweeps as take
//     `--sample-ms` (calibrated once per browser, position and arm);
//   - per iteration: one whole search at `--iterations`, the probes'
//     evaluations read by the arm (`engine` is the engine's own search).
//
// A cell is the median of the measured rounds, a ratio the median of the
// per-round ratios (`stats.mjs`, nearest rank).

import { chromium, firefox, webkit } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundleBench } from "./bundle.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const [cmd, ...rest] = process.argv.slice(2);
function option(name, fallback) {
    const i = rest.indexOf(`--${name}`);
    return i === -1 ? fallback : rest[i + 1];
}

async function local(bundlePath, out) {
    // An IIFE script: evaluated, it leaves `globalThis.__flatEval`.
    (0, eval)(readFileSync(bundlePath, "utf8"));
    const F = globalThis.__flatEval;
    const iterations = Number(option("iterations", "20"));
    const P = F.positions();
    const field = P.field.map((p) => p.id);
    const must = P.must.map((p) => p.id);
    const result = {
        runtime:
            typeof Bun !== "undefined" ? `bun ${Bun.version}` : process.version,
        load: loadavg(),
        positions: P,
        shares: [],
        terms: [],
        equality: [],
        touched: [],
        searchEquality: [],
    };
    for (const id of field) {
        result.shares.push(F.shares(id, iterations));
        console.error(`shares ${id}`);
    }
    for (const id of [...field, ...must]) {
        const c = F.capture(id, iterations, 40);
        const check = F.check(id);
        result.equality.push({ ...check, captured: c.states });
        if (id.startsWith("field")) {
            result.terms.push(F.terms(id, 3));
            result.touched.push(F.touched(id));
            for (const arm of ["flat", "incremental"]) {
                result.searchEquality.push(
                    F.iterationCheck(arm, id, iterations)
                );
            }
        }
    }
    const diffs = result.equality.filter(
        (e) => e.copy.length || Object.values(e.arms).some((d) => d.length)
    );
    console.error(
        `equality: ${result.equality.length} positions, ` +
            `${result.equality.reduce((n, e) => n + e.captured, 0)} states, ` +
            `${diffs.length} with a difference`
    );
    writeFileSync(out, JSON.stringify(result, null, 1));
    const searchDiffs = result.searchEquality.filter((e) => e.differ > 0);
    if (diffs.length || searchDiffs.length) {
        console.error(
            `REFUSED: ${diffs.length} positions and ${searchDiffs.length} searches differ from the engine`
        );
        process.exit(1);
    }
    console.log(`wrote ${out}`);
}

const glue = `
;self.onmessage = (e) => {
    const { id, method, args } = e.data;
    try {
        self.postMessage({ id, result: self.__flatEval[method](...args) });
    } catch (cause) {
        self.postMessage({ id, error: String(cause?.stack ?? cause) });
    }
};`;

/** The payload in a dedicated Worker of one Playwright browser
 *  (`wasm-probe/run-wasm-probe.mjs`'s harness). */
async function open(name, type, bundle) {
    const browser = await type.launch();
    const page = await browser.newPage();
    await page.goto("about:blank");
    await page.evaluate((source) => {
        const worker = new Worker(
            URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
        );
        let next = 0;
        window.__ask = (method, args) =>
            new Promise((resolve, reject) => {
                const id = next++;
                const onMessage = (e) => {
                    if (e.data.id !== id) return;
                    worker.removeEventListener("message", onMessage);
                    if (e.data.error) reject(new Error(e.data.error));
                    else resolve(e.data.result);
                };
                worker.addEventListener("message", onMessage);
                worker.postMessage({ id, method, args });
            });
    }, bundle + glue);
    const ask = (method, ...args) =>
        page.evaluate(([m, a]) => window.__ask(m, a), [method, args]);
    return {
        name,
        ask,
        version: browser.version(),
        close: () => browser.close(),
    };
}

async function browsers(bundlePath, out) {
    const bundle = readFileSync(bundlePath, "utf8");
    const rounds = Number(option("rounds", "6")) + 1; // + the warm-up
    const sampleMs = Number(option("sample-ms", "250"));
    const iterations = Number(option("iterations", "10"));
    const EVAL_ARMS = ["engine", "objects", "flat", "incremental"];
    const ITER_ARMS = ["engine", "flat", "incremental"];
    const engines = [];
    for (const [name, type] of Object.entries({ chromium, firefox, webkit })) {
        engines.push(await open(name, type, bundle));
    }
    const P = await engines[0].ask("positions");
    const field = P.field.map((p) => p.id);
    const info = {
        versions: Object.fromEntries(engines.map((e) => [e.name, e.version])),
        cpus: cpus().length,
        rounds: rounds - 1,
        sampleMs,
        iterations,
        loads: [],
    };
    // Capture, check, calibrate: once per browser.
    const reps = {};
    const equality = {};
    for (const e of engines) {
        reps[e.name] = {};
        equality[e.name] = [];
        for (const id of field) {
            await e.ask("capture", id, 20, 40);
            const check = await e.ask("check", id);
            equality[e.name].push(check);
            if (
                check.copy.length ||
                Object.values(check.arms).some((d) => d.length)
            ) {
                throw new Error(
                    `REFUSED: ${e.name} ${id} differs from the engine: ${JSON.stringify(check)}`
                );
            }
            reps[e.name][id] = {};
            for (const arm of EVAL_ARMS) {
                let r = 1;
                for (;;) {
                    const s = await e.ask("sample", arm, id, r);
                    if (s.ms >= sampleMs / 4 || r >= 4096) {
                        r = Math.max(1, Math.round((r * sampleMs) / s.ms));
                        break;
                    }
                    r *= 4;
                }
                reps[e.name][id][arm] = r;
            }
        }
        console.error(`${e.name}: captured, checked, calibrated`);
    }
    const rows = [];
    for (let round = 0; round < rounds; round++) {
        info.loads.push(loadavg()[0]);
        for (let ei = 0; ei < engines.length; ei++) {
            const e = engines[(ei + round) % engines.length];
            for (let pi = 0; pi < field.length; pi++) {
                const id = field[pi];
                const rot = round + pi;
                for (let k = 0; k < EVAL_ARMS.length; k++) {
                    const arm = EVAL_ARMS[(k + rot) % EVAL_ARMS.length];
                    const s = await e.ask(
                        "sample",
                        arm,
                        id,
                        reps[e.name][id][arm]
                    );
                    rows.push({
                        round,
                        engine: e.name,
                        id,
                        kind: "eval",
                        arm,
                        us: (s.ms * 1000) / s.evaluations,
                    });
                }
                for (let k = 0; k < ITER_ARMS.length; k++) {
                    const arm = ITER_ARMS[(k + rot) % ITER_ARMS.length];
                    const s = await e.ask("iteration", arm, id, iterations);
                    rows.push({
                        round,
                        engine: e.name,
                        id,
                        kind: "iteration",
                        arm,
                        us: (s.ms * 1000) / s.completed,
                        completed: s.completed,
                    });
                }
            }
        }
        console.error(`round ${round} done, load ${loadavg()[0].toFixed(1)}`);
        writeFileSync(
            out,
            JSON.stringify({ info, reps, equality, rows }, null, 1)
        );
    }
    for (const e of engines) await e.close();
    console.log(`wrote ${out}`);
}

if (cmd === "build") {
    const out = rest[0];
    await bundleBench(path.join(here, "entry-flat-eval.mjs"), out, {
        rolloutHook: true,
        evalHook: true,
    });
    console.log(`built ${out}`);
} else if (cmd === "local") {
    await local(rest[0], rest[1]);
} else if (cmd === "browsers") {
    await browsers(rest[0], rest[1]);
} else {
    console.error("usage: run-flat-eval.mjs build|local|browsers …");
    process.exit(2);
}
