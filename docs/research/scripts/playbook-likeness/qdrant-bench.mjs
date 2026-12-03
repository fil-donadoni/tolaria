#!/usr/bin/env node
// Issue #11339 — Qdrant's sparse vectors at volume, against the exact index.
//
// Starts a fresh Qdrant (its release binary, on 127.0.0.1) per run, loads N
// synthetic positions into one sparse collection, asks the exam's positions
// and compares the k nearest with the exact index's.
//
//   raw    — the counts as they are; Qdrant scores sparse vectors by dot
//            product.
//   unary  — a count c written as c unit columns, plus one column holding
//            −|e|/2 (the question puts 1 there): the dot product is then
//            Σ min(q, e) − |e|/2, whose order is L1's for non-negative counts.
//
// Inputs are written by the private scratch bench named in
// `docs/research/playbook-engine-and-likeness.md`: `positions` (one line per
// entry: `<id>\t<col>=<count> …`, ids `s<8 digits>` ascending), `requests`
// (contract requests, one per line) and `exact` (per request, the exact
// index's neighbours `<id>:<distance> …`, nearest first).
//
// usage: node qdrant-bench.mjs --qdrant <binary> --storage <dir>
//          --positions p.txt --requests r.jsonl --exact nb.txt
//          --encoding raw|unary [--k 10] [--port 6399]
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, rmSync, mkdirSync, createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { performance } from "node:perf_hooks";

function arg(name, fallback) {
    const i = process.argv.indexOf(`--${name}`);
    return i < 0 ? fallback : process.argv[i + 1];
}

const K = Number(arg("k", "10"));
const PORT = Number(arg("port", "6399"));
const URL = `http://127.0.0.1:${PORT}`;
const ENCODING = arg("encoding");
const COLLECTION = `pb_${ENCODING}`;
const UNARY_STRIDE = 4096; // counts per column, far above any count seen
const NORM_COLUMN = 0xfffffff0;

const rssMb = (pid) =>
    Number(execFileSync("ps", ["-o", "rss=", "-p", String(pid)]).toString()) /
    1024;
const duMb = (dir) =>
    Number(execFileSync("du", ["-sk", dir]).toString().split("\t")[0]) / 1024;

async function call(method, path, body) {
    const res = await fetch(`${URL}${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(`${method} ${path}: ${JSON.stringify(json)}`);
    return json.result;
}

const columns = new Map();
const columnOf = (name) => {
    let at = columns.get(name);
    if (at === undefined) {
        at = columns.size;
        columns.set(name, at);
    }
    return at;
};

/** The sparse vector of `pairs` ([name, count]) under ENCODING. */
function encode(pairs, asQuestion) {
    const indices = [];
    const values = [];
    let norm = 0;
    for (const [name, count] of pairs) {
        if (count <= 0) continue;
        const col = columnOf(name);
        norm += count;
        if (ENCODING === "raw") {
            indices.push(col);
            values.push(count);
        } else {
            for (let j = 0; j < count; j++) {
                indices.push(col * UNARY_STRIDE + j);
                values.push(1);
            }
        }
    }
    if (ENCODING === "unary") {
        indices.push(NORM_COLUMN);
        values.push(asQuestion ? 1 : -norm / 2);
    }
    return { indices, values };
}

async function main() {
    const storage = arg("storage");
    rmSync(storage, { recursive: true, force: true });
    mkdirSync(storage, { recursive: true });
    const child = spawn(arg("qdrant"), [], {
        env: {
            ...process.env,
            QDRANT__STORAGE__STORAGE_PATH: storage,
            QDRANT__STORAGE__SNAPSHOTS_PATH: `${storage}-snapshots`,
            QDRANT__SERVICE__HOST: "127.0.0.1",
            QDRANT__SERVICE__HTTP_PORT: String(PORT),
            QDRANT__SERVICE__GRPC_PORT: String(PORT - 1),
            QDRANT__TELEMETRY_DISABLED: "true",
        },
        stdio: "ignore",
    });
    try {
        for (let i = 0; ; i++) {
            try {
                await call("GET", "/");
                break;
            } catch {
                if (i > 100) throw new Error("qdrant did not start");
                await new Promise((r) => setTimeout(r, 100));
            }
        }
        const rssEmpty = rssMb(child.pid);
        await call("PUT", `/collections/${COLLECTION}`, {
            sparse_vectors: { v: {} },
        });

        // Load, in batches, a few in flight.
        const t0 = performance.now();
        const lines = createInterface({
            input: createReadStream(arg("positions")),
        });
        let batch = [];
        let inFlight = [];
        let n = 0;
        let stored = 0;
        const flush = async () => {
            if (batch.length === 0) return;
            const points = batch;
            batch = [];
            inFlight.push(
                call("PUT", `/collections/${COLLECTION}/points?wait=true`, {
                    points,
                })
            );
            if (inFlight.length >= 4) {
                await Promise.all(inFlight);
                inFlight = [];
            }
        };
        for await (const line of lines) {
            if (!line) continue;
            const [id, row] = line.split("\t");
            const pairs = row
                .split(" ")
                .filter(Boolean)
                .map((cell) => {
                    const eq = cell.lastIndexOf("=");
                    return [cell.slice(0, eq), Number(cell.slice(eq + 1))];
                });
            const vector = encode(pairs, false);
            stored += vector.values.length;
            batch.push({ id: Number(id.slice(1)), vector: { v: vector } });
            n++;
            if (batch.length >= 512) await flush();
        }
        await flush();
        await Promise.all(inFlight);
        for (;;) {
            const info = await call("GET", `/collections/${COLLECTION}`);
            if (info.status === "green") break;
            await new Promise((r) => setTimeout(r, 500));
        }
        const loadS = (performance.now() - t0) / 1000;
        const rssLoaded = rssMb(child.pid);

        const requests = readFileSync(arg("requests"), "utf8")
            .split("\n")
            .filter(Boolean)
            .map((l) => JSON.parse(l));
        const exact = readFileSync(arg("exact"), "utf8")
            .split("\n")
            .slice(0, requests.length)
            .map((l) =>
                l
                    .split(" ")
                    .filter(Boolean)
                    .map((cell) => Number(cell.split(":")[0].slice(1)))
            );
        let latencies = [];
        let overlap = 0;
        let firstSame = 0;
        for (let round = 0; round < 3; round++) {
            latencies = [];
            overlap = 0;
            firstSame = 0;
            for (let q = 0; q < requests.length; q++) {
                const query = encode(requests[q].position, true);
                const t = performance.now();
                const result = await call(
                    "POST",
                    `/collections/${COLLECTION}/points/query`,
                    { query, using: "v", limit: K, with_payload: false }
                );
                latencies.push(performance.now() - t);
                const got = result.points.map((p) => p.id);
                const want = new Set(exact[q].slice(0, K));
                overlap += got.filter((id) => want.has(id)).length / K;
                if (got[0] === exact[q][0]) firstSame++;
            }
        }
        latencies.sort((a, b) => a - b);
        const pct = (p) =>
            latencies[Math.round((latencies.length - 1) * p)].toFixed(2);
        console.log(
            JSON.stringify({
                encoding: ENCODING,
                n,
                k: K,
                valuesPerEntry: +(stored / n).toFixed(1),
                loadS: +loadS.toFixed(1),
                rssEmptyMb: Math.round(rssEmpty),
                rssLoadedMb: Math.round(rssLoaded),
                rssAfterQueriesMb: Math.round(rssMb(child.pid)),
                diskMb: Math.round(duMb(storage)),
                queries: latencies.length,
                medianMs: pct(0.5),
                p95Ms: pct(0.95),
                maxMs: pct(1),
                overlapAtK: +(overlap / requests.length).toFixed(3),
                firstSameId: firstSame,
            })
        );
    } finally {
        child.kill("SIGTERM");
    }
}

main().catch((error) => {
    console.error(`qdrant-bench: ${error.message}`);
    process.exit(1);
});
