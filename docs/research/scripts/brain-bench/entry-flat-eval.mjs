// The flat-evaluation bench payload (issue #11980), bundled by
// `run-flat-eval.mjs build` with the rollout seam AND the eval seam
// (`bundle.mjs`). It exposes `globalThis.__flatEval`:
//
//   positions()                 the field positions and the `must` sample
//   shares(id, iterations)      one search under today's rollout policy, every
//                               probe and every evaluation timed: the probe's
//                               share of an iteration, the Evaluation's share
//                               of a probe and of an iteration
//   capture(id, iterations, n)  the same search, keeping up to `n` of the
//                               positions its probes evaluate (a clone each):
//                               the states every later reading is made on
//   terms(id, reps)             the Evaluation term by term on the captured
//                               states, object reading (`flat-eval-terms.mjs`)
//   check(id)                   exact equality, term by term, of the copy and
//                               of every flat arm against the engine's own
//                               reading, on every captured state
//   sample(arm, id, reps)       time `reps` sweeps of the captured states:
//                               `engine` (the engine's `evaluate`), `objects`
//                               (the copy), `flat`, `incremental`
//   iteration(arm, id, iters)   one whole search with the probe's evaluation
//                               read by `arm`, timed
//   iterationCheck(arm, id, n)  the search of `iteration`, every probe's
//                               evaluation read by the engine AND the arm,
//                               the differences counted
//   touched(id)                 the incremental arm's reading: what share of
//                               the columns and terms a probe leaves as its
//                               parent had them
//
// A position id is `field:<n>` or `must:<n>`.

import "./entry.mjs";
import { buildPositionFromSpec } from "../../../../convex/gre/ai/blade/build";
import { bladeScenariosForTier } from "../../../../convex/gre/ai/blade/registry";
import {
    buildBladeState,
    DEFAULT_BLADE_SEED,
} from "../../../../convex/gre/ai/blade/runner";
import { seatPlayerId } from "../../../../convex/gre/ai/blade/matcher";
import { cloneGameState } from "../../../../convex/gre/clone";
import { decidingPlayer, searchWithTrace } from "../../../../convex/gre/search";
import { anchorSpec, buildBoards } from "./wasm-probe/boards.mjs";
import wideBoard from "./positions/wide-board-issue-10755.json";
import {
    TERM_NAMES,
    diffBreakdown,
    engineReading,
    evaluateRead,
} from "./flat-eval-terms.mjs";
import { ARMS, armReading, counters, forgetParent } from "./flat-eval.mjs";

const MUST = bladeScenariosForTier("must");
/** Every tenth `must` entry: the sample the equality check reads. */
const MUST_SAMPLE = MUST.map((_, i) => i).filter((i) => i % 10 === 0);

let fieldCache = null;
function fieldPositions() {
    if (fieldCache) return fieldCache;
    const anchors = buildBoards().map((board) => {
        const state = buildPositionFromSpec(
            anchorSpec(board),
            undefined,
            board.label
        );
        return {
            label: `anchor ${board.label}`,
            state,
            botId: decidingPlayer(state) ?? state.activePlayerId,
        };
    });
    const wide = buildBladeState({
        label: wideBoard.label,
        spec: wideBoard.spec,
    });
    fieldCache = [
        ...anchors,
        {
            label: "wide board (issue #10755)",
            state: wide,
            botId: seatPlayerId(wide, wideBoard.bot),
        },
    ];
    return fieldCache;
}

function position(id) {
    const [kind, n] = id.split(":");
    if (kind === "field") return fieldPositions()[Number(n)];
    const scenario = MUST[Number(n)];
    const state = buildBladeState(scenario);
    return {
        label: scenario.label,
        state,
        botId: seatPlayerId(state, scenario.bot),
    };
}

function positions() {
    return {
        field: fieldPositions().map((p, i) => ({
            id: `field:${i}`,
            label: p.label,
            permanents: p.state.players.reduce(
                (n, pl) => n + pl.battlefield.length,
                0
            ),
            hand: p.state.players.map((pl) => pl.hand.length),
        })),
        must: MUST_SAMPLE.map((i) => ({
            id: `must:${i}`,
            label: MUST[i].label,
        })),
    };
}

const now = () => performance.now();

/** Search `id` once at `iterations`, today's rollout policy, with `hooks`
 *  installed for the call only. */
function searchWith(id, iterations, hooks = {}) {
    const p = position(id);
    Object.assign(globalThis, hooks);
    try {
        const t0 = now();
        const { trace } = searchWithTrace(
            p.state,
            p.botId,
            { iterations, now },
            DEFAULT_BLADE_SEED
        );
        return {
            ms: now() - t0,
            completed: trace?.iterationsCompleted ?? null,
            probes: trace?.rolloutProbes ?? null,
        };
    } finally {
        for (const key of Object.keys(hooks)) delete globalThis[key];
    }
}

function shares(id, iterations) {
    let depth = 0;
    const acc = {
        probeMs: 0,
        picks: 0,
        evalInProbeMs: 0,
        evalInProbe: 0,
        evalOutMs: 0,
        evalOut: 0,
    };
    const row = searchWith(id, iterations, {
        __benchPolicy(inner, args) {
            const t0 = now();
            depth++;
            try {
                return inner(...args);
            } finally {
                depth--;
                if (depth === 0) {
                    acc.probeMs += now() - t0;
                    acc.picks++;
                }
            }
        },
        __benchEval(inner, args) {
            const t0 = now();
            const r = inner(...args);
            const dt = now() - t0;
            if (depth > 0) {
                acc.evalInProbeMs += dt;
                acc.evalInProbe++;
            } else {
                acc.evalOutMs += dt;
                acc.evalOut++;
            }
            return r;
        },
    });
    return { id, ...row, ...acc };
}

/** The states the probes of one search evaluate, a clone each, every
 *  `stride`-th kept until `n` — and the parent each probe starts from, for
 *  the incremental arm. */
const captured = new Map();

function capture(id, iterations, n, stride = 7) {
    const states = [];
    let seen = 0;
    let depth = 0;
    let parent = null;
    let parentClone = null;
    searchWith(id, iterations, {
        __benchPolicy(inner, args) {
            // `selectRolloutMove(state, …)`: the position every candidate of
            // this ply is probed from. Only the evaluations made INSIDE the
            // pick are probes: the rollout's closing leaf and the tree's own
            // reads are not, and have no parent.
            depth++;
            parent = args[0];
            parentClone = null;
            try {
                return inner(...args);
            } finally {
                depth--;
            }
        },
        __benchEval(inner, args, kind) {
            if (kind === "evaluate" && depth > 0 && states.length < n) {
                if (seen++ % stride === 0) {
                    parentClone ??= cloneGameState(parent);
                    states.push({
                        state: cloneGameState(args[0]),
                        playerId: args[1],
                        parent: parentClone,
                    });
                }
            }
            return inner(...args);
        },
    });
    captured.set(id, states);
    return { id, states: states.length, seen };
}

function statesOf(id) {
    const s = captured.get(id);
    if (!s) throw new Error(`capture ${id} first`);
    return s;
}

function terms(id, reps) {
    const states = statesOf(id);
    const clock = { now, acc: {} };
    for (let r = 0; r < reps; r++) {
        for (const { state, playerId } of states) {
            evaluateRead(state, playerId, {}, clock);
        }
    }
    const total = TERM_NAMES.reduce((s, k) => s + (clock.acc[k] ?? 0), 0);
    return {
        id,
        evaluations: reps * states.length,
        usPerEval: (total * 1000) / (reps * states.length),
        share: Object.fromEntries(
            TERM_NAMES.map((k) => [k, (clock.acc[k] ?? 0) / total])
        ),
    };
}

function check(id) {
    const states = statesOf(id);
    const out = { id, states: states.length, copy: [], arms: {} };
    for (const arm of ARMS) out.arms[arm] = [];
    for (const { state, playerId, parent } of states) {
        const ref = engineReading(state, playerId);
        const copy = evaluateRead(state, playerId);
        out.copy.push(...diffBreakdown(ref, copy));
        for (const arm of ARMS) {
            const got = armReading(arm, state, playerId, parent);
            out.arms[arm].push(...diffBreakdown(ref, got));
        }
    }
    const uniq = (xs) => [...new Set(xs)];
    out.copy = uniq(out.copy);
    for (const arm of ARMS) out.arms[arm] = uniq(out.arms[arm]);
    return out;
}

function sample(arm, id, reps) {
    const states = statesOf(id);
    let sink = 0;
    const t0 = now();
    for (let r = 0; r < reps; r++) {
        for (let i = 0; i < states.length; i++) {
            const { state, playerId, parent } = states[i];
            sink += armValue(arm, state, playerId, parent);
        }
    }
    return { ms: now() - t0, evaluations: reps * states.length, sink };
}

function armValue(arm, state, playerId, parent) {
    if (arm === "engine") {
        return globalThis.__evalApi.evaluateWithMargin(state, playerId).value;
    }
    return armReading(arm, state, playerId, parent).value;
}

/** One whole search with every probe's evaluation read by `arm`: the eval
 *  seam hands `evaluate`'s calls made inside a probe to the arm (its value;
 *  the margin is the engine's own name for the same sum), the rest stay the
 *  engine's. */
function iteration(arm, id, iterations) {
    if (arm === "engine") return searchWith(id, iterations);
    let depth = 0;
    let parent = null;
    return searchWith(id, iterations, {
        __benchPolicy(inner, args) {
            depth++;
            parent = args[0];
            forgetParent(parent);
            try {
                return inner(...args);
            } finally {
                depth--;
            }
        },
        __benchEval(inner, args, kind) {
            if (
                depth === 0 ||
                kind !== "evaluate" ||
                (args[2] !== undefined &&
                    args[2] !== globalThis.__evalApi.DEFAULT_EVAL_WEIGHTS)
            ) {
                return inner(...args);
            }
            const r = armReading(arm, args[0], args[1], parent, args[3]);
            return { value: r.value, margin: r.margin };
        },
    });
}

/** The same search as `iteration`, with every probe's evaluation read by
 *  BOTH the engine and `arm`: the search plays on the engine's values, and
 *  every evaluation where the arm's value or margin differs is counted. The
 *  whole-search equality check of the arm `iteration` times. */
function iterationCheck(arm, id, iterations) {
    let depth = 0;
    let parent = null;
    let read = 0;
    let differ = 0;
    searchWith(id, iterations, {
        __benchPolicy(inner, args) {
            depth++;
            parent = args[0];
            forgetParent(parent);
            try {
                return inner(...args);
            } finally {
                depth--;
            }
        },
        __benchEval(inner, args, kind) {
            const ref = inner(...args);
            if (
                depth === 0 ||
                kind !== "evaluate" ||
                (args[2] !== undefined &&
                    args[2] !== globalThis.__evalApi.DEFAULT_EVAL_WEIGHTS)
            ) {
                return ref;
            }
            const r = armReading(arm, args[0], args[1], parent, args[3]);
            read++;
            if (
                !Object.is(r.value, ref.value) ||
                !Object.is(r.margin, ref.margin)
            ) {
                differ++;
            }
            return ref;
        },
    });
    return { id, arm, read, differ };
}

/** The incremental arm's reading over the captured states: the share of
 *  battlefield rows whose attack cell it kept from the parent, the share of
 *  probes whose Danger Clock it reused whole, and how often the flat Danger
 *  Clock fell back to the object path; plus how many captured states carry a
 *  non-zero Danger Clock, so the equality check is known to have read one. */
function touched(id) {
    const states = statesOf(id);
    for (const k of Object.keys(counters)) counters[k] = 0;
    let nonZeroDanger = 0;
    for (const { state, playerId, parent } of states) {
        armReading("incremental", state, playerId, parent);
        if (globalThis.__evalApi.dangerClock(state, playerId) !== 0) {
            nonZeroDanger++;
        }
    }
    return { id, states: states.length, nonZeroDanger, ...counters };
}

globalThis.__flatEval = {
    touched,
    iterationCheck,
    positions,
    shares,
    capture,
    terms,
    check,
    sample,
    iteration,
    termNames: TERM_NAMES,
    arms: ARMS,
};
