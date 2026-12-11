#!/usr/bin/env bun
/**
 * `bun run smoke:engine` — the engine smoke (issue #12425, ADR 0191 §2): a short
 * capped headless game. Exit 1 when the engine throws, priority stops
 * advancing, or the state fails to serialise and reload. Prints the final
 * state hash: two runs on one tree print the same one.
 */
import { runEngineSmoke } from "./lib/engine-smoke";

const started = process.cpuUsage();
const out = runEngineSmoke();
const cpu = process.cpuUsage(started);
console.log(
    `engine-smoke: ${out.verdict} (${out.detail}) turns=${out.turns} plies=${out.plies} decisions=${out.decisions}`
);
console.log(`engine-smoke: state-hash ${out.stateHash}`);
console.log(`engine-smoke: cpu ${((cpu.user + cpu.system) / 1e6).toFixed(1)}s`);
process.exit(out.verdict === "ok" ? 0 : 1);
