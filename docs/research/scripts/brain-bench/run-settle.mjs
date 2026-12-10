// The time-cap study (issue #11983): build the payload, then run one arm over
// the `must` tier, one JSON line per entry.
//
//   node docs/research/scripts/brain-bench/run-settle.mjs build <out.js>
//   node docs/research/scripts/brain-bench/run-settle.mjs run <bundle.js> <out.jsonl> \
//        --field 403 [--time-ms 8300] [--cap 1320] [--arm full|aware|shipped] \
//        [--bank-ms 0] [--fraction 1] [--slice i/k] [--match <regex>]
//
// `--field` is the iterations a field device completes in `--time-ms` (the
// virtual clock's rate, `entry-settle.mjs`); `--cap` the preset's iteration
// count; `--bank-ms` extra clock at the same rate; `--fraction` the share
// of the remaining iterations the `aware` arm's visit lead must beat (a
// looser stop below 1). `--slice i/k` takes every
// k-th entry from the i-th (1-based), so k processes cover the tier between
// them. The output is read by `summarize-settle.mjs`.

import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundleBench } from "./bundle.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const [cmd, ...rest] = process.argv.slice(2);
function option(name, fallback) {
    const i = rest.indexOf(`--${name}`);
    return i === -1 ? fallback : rest[i + 1];
}

if (cmd === "build") {
    await bundleBench(path.join(here, "entry-settle.mjs"), rest[0], {
        settleHook: true,
    });
    console.log(`built ${rest[0]}`);
} else if (cmd === "run") {
    const [bundlePath, out] = rest;
    (0, eval)(readFileSync(bundlePath, "utf8"));
    const bench = globalThis.__settleBench;
    const field = Number(option("field"));
    if (!(field > 0)) throw new Error("--field <iterations> is required");
    const options = {
        field,
        timeMs: Number(option("time-ms", "8300")),
        cap: Number(option("cap", "1320")),
        arm: option("arm", "full"),
        bankMs: Number(option("bank-ms", "0")),
        fraction: Number(option("fraction", "1")),
    };
    const [i, k] = option("slice", "1/1").split("/").map(Number);
    const match = option("match");
    const pattern = match ? new RegExp(match) : null;
    writeFileSync(out, "");
    for (let index = i - 1; index < bench.count; index += k) {
        if (pattern && !pattern.test(bench.labels[index])) continue;
        const row = bench.run(index, options);
        appendFileSync(out, JSON.stringify({ ...options, ...row }) + "\n");
    }
} else {
    console.error("usage: run-settle.mjs build|run …");
    process.exit(2);
}
