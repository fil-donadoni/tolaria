// The time-cap study's payload (issue #11983): the blade's own path
// (`runBladeScenario`) over every `must` entry, under a FIELD budget and a
// VIRTUAL clock, bundled with the settle seam (`bundle.mjs`,
// `settleHook`). It exposes `globalThis.__settleBench`.
//
// The virtual clock advances one field iteration per completed iteration:
// `now() = done × timeMs / fieldIterations`. A search under it stops by
// `time` at exactly `fieldIterations`, opens a starved root by policy as a
// timed field search does, and replays bit-identically — on any machine, at
// any load. What it cannot show is how a real device's rate drifts inside one
// search; the real per-iteration times are recorded beside it for that
// (`rate`).
//
// Three arms share the path:
//
//   - `full`    — the rule before issue #11993: the early stop counts the
//                 iterations left in the iteration budget (1320 at
//                 `expert`), never the clock;
//   - `aware`   — the clock-aware stop as issue #11983 studied it: the same
//                 `rootDecisionSettled`, its remaining iterations the smaller
//                 of the budget's and the clock's, estimated from this
//                 search's own measured rate;
//   - `shipped` — no override: the engine's own `clockAwareRemaining`
//                 (issue #11993), read as the `aware` arm is.
//
// Per iteration the seam hands over the grown root; the payload keeps the
// most-visited child's key (the pick's history), its visit lead and whether
// its blended-score lead is decisive — enough to read, after the fact, the
// iteration the final pick was fixed at and the iteration any remaining-
// iterations estimate would have stopped at.

import { bladeScenariosForTier } from "../../../../convex/gre/ai/blade/registry";
import {
    bladeScenarioAtSeed,
    bladeScenarioSeeds,
    runBladeScenario,
} from "../../../../convex/gre/ai/blade/runner";
import { decisionClassOfMove } from "../../../../convex/gre/ai/verdicts/coverage";
import { moveKey } from "../../../../convex/gre/search";

const POSITIONS = bladeScenariosForTier("must");

/** The per-iteration record of the search in flight. */
let flight = null;

/** The pool `rootDecisionSettled` reads: root children with a visit. */
function readRoot(root, weights) {
    let top = null;
    let second = null;
    for (const e of root.children.values()) {
        if (e.visits <= 0) continue;
        if (!top || e.visits > top.visits) {
            second = top;
            top = e;
        } else if (!second || e.visits > second.visits) {
            second = e;
        }
    }
    if (!top) return { key: null, lead: 0, decisive: false };
    if (!second) return { key: top.key, lead: 0, decisive: false };
    const lead = top.visits - second.visits;
    // A tied top is no pick yet: the history keeps `null` for it.
    if (lead === 0) return { key: null, lead, decisive: false };
    // The blended-score conjunct, only where a visit lead could ever count
    // (remaining ≥ 1 needs a lead of 2): `rootDecisionSettled` with
    // remaining = lead − 1 holds exactly when the score lead is decisive.
    const decisive =
        lead >= 2 &&
        globalThis.__settleApi.rootDecisionSettled(root, lead - 1, weights);
    return { key: top.key, lead, decisive };
}

globalThis.__benchIterate = (root, done, _maxIter, weights) => {
    if (!flight) return;
    flight.clock = done;
    flight.ms.push(performance.now() - flight.t0);
    const r = readRoot(root, weights);
    flight.keys.push(r.key);
    flight.leads.push(r.lead);
    flight.decisive.push(r.decisive);
};

globalThis.__benchPicked = (root, move) => {
    if (!flight || !move) return;
    const wanted = moveKey(move);
    for (const e of root.children.values()) {
        if (e.move === move || moveKey(e.move) === wanted) {
            flight.pickKey = e.key;
            return;
        }
    }
};

/** The first iteration (1-based) from which the most-visited child is the
 *  final pick at every later iteration; null when the last one is not. */
function fixedAt(keys, pickKey) {
    if (pickKey === null || keys.length === 0) return null;
    if (keys[keys.length - 1] !== pickKey) return null;
    let i = keys.length - 1;
    while (i > 0 && keys[i - 1] === pickKey) i--;
    return i + 1;
}

/** The first iteration (1-based) at which the settle rule holds with
 *  `remaining(done)` iterations left; null when it never does. */
function settleAt(f, remaining) {
    for (let i = 0; i < f.keys.length; i++) {
        const done = i + 1;
        const left = remaining(done);
        if (left > 0 && f.decisive[i] && f.leads[i] > left) return done;
    }
    return null;
}

/** The fractions of the remaining iterations a looser stop's visit lead
 *  must beat (1 = the clock-aware rule itself). */
const LOOSE_FRACTIONS = [1, 0.5, 0.25, 0.1];

/** The rate estimate's error at iteration `done`: iterations it predicts are
 *  left before a cap reached at the search's own last iteration, over the
 *  iterations that really were. Read on this machine's real times. The rate
 *  is measured over iterations `from(done)`+1 … `done`: `cumulative` from the
 *  start, `skipFirst` past the first iteration (which pays the root's
 *  priors), `window` over the last quarter of what has run. */
const ESTIMATORS = {
    cumulative: () => 0,
    skipFirst: () => 1,
    window: (done) => done - Math.max(4, Math.floor(done / 4)),
};

function estimateRatio(ms, done, from) {
    const n = ms.length;
    if (done < 2 || done >= n) return null;
    const a = Math.max(0, from(done));
    if (a >= done) return null;
    const t0 = a === 0 ? 0 : ms[a - 1];
    const t = ms[done - 1];
    const cap = ms[n - 1];
    if (!(t > t0)) return null;
    return (((done - a) / (t - t0)) * (cap - t)) / (n - done);
}

/**
 * Run `must` entry `index` at its first declared seed.
 *
 * @param {number} index
 * @param {{ field: number, timeMs: number, cap: number,
 *           arm: "full" | "aware" | "shipped", bankMs?: number,
 *           fraction?: number }} options
 *   `field` — the iterations a field device completes in `timeMs`;
 *   `cap` — the budget's iteration count; `bankMs` — extra clock on top of
 *   `timeMs` at the same rate (the time bank's variant); `fraction` — the
 *   share of the remaining iterations the `aware` arm's lead must beat.
 */
function run(index, options) {
    const scenario = POSITIONS[index];
    const seed = bladeScenarioSeeds(scenario)[0];
    const capMs = options.timeMs + (options.bankMs ?? 0);
    const field = options.field;
    flight = {
        clock: 0,
        t0: performance.now(),
        ms: [],
        keys: [],
        leads: [],
        decisive: [],
        pickKey: null,
    };
    const f = flight;
    globalThis.__benchBudget = () => {
        f.clock = 0;
        f.t0 = performance.now();
        return {
            iterations: options.cap,
            timeMs: capMs,
            now: () => (f.clock * options.timeMs) / field,
        };
    };
    // `fraction` < 1 is a LOOSER stop: the visit lead must beat only that
    // share of the remaining iterations.
    const fraction = options.fraction ?? 1;
    globalThis.__benchRemaining =
        options.arm === "aware"
            ? (left, done, elapsed, timeMs) =>
                  fraction *
                  (elapsed > 0
                      ? Math.min(
                            left,
                            Math.ceil(((timeMs - elapsed) * done) / elapsed)
                        )
                      : left)
            : options.arm === "full"
              ? (left) => left
              : undefined;
    globalThis.__benchLastTrace = null;
    let result;
    try {
        result = runBladeScenario(bladeScenarioAtSeed(scenario, seed));
    } catch (error) {
        return { index, label: scenario.label, error: String(error) };
    } finally {
        flight = null;
        globalThis.__benchBudget = undefined;
        globalThis.__benchRemaining = undefined;
    }
    const s = result.seeds[0];
    const trace = globalThis.__benchLastTrace;
    const searched = trace !== null && f.keys.length > 0;
    const n = f.keys.length;
    const fieldEnd = Math.round((field * capMs) / options.timeMs);
    return {
        index,
        label: scenario.label,
        seed,
        declared: scenario.budget.iterations,
        ok: s.ok,
        move: s.moveDescription,
        decisionClass: s.move ? decisionClassOfMove(s.move) : "none",
        searched,
        ...(searched
            ? {
                  candidates: trace.candidates.length,
                  completed: trace.iterationsCompleted,
                  stoppedBy: trace.stoppedBy,
                  mechanism: trace.mechanism,
                  pickMatched: f.pickKey !== null,
                  topIsPick: f.pickKey !== null && f.keys[n - 1] === f.pickKey,
                  fixedAt: fixedAt(f.keys, f.pickKey),
                  // Where today's rule and the clock-aware rule (exact rate)
                  // would hold on THIS run's tree.
                  settleToday: settleAt(f, (done) => options.cap - done),
                  settleAware: settleAt(
                      f,
                      (done) => Math.min(options.cap, fieldEnd) - done
                  ),
                  // Looser stops, read off this tree: the visit lead asked
                  // to beat only a FRACTION of the clock's remaining
                  // iterations. `pickHeld`: the most-visited child at that
                  // iteration is the final pick (a proxy — the root rules
                  // may still override it there).
                  loose: LOOSE_FRACTIONS.map((fraction) => {
                      const at = settleAt(
                          f,
                          (done) =>
                              fraction *
                              (Math.min(options.cap, fieldEnd) - done)
                      );
                      return at === null
                          ? null
                          : { at, pickHeld: f.keys[at - 1] === f.pickKey };
                  }),
                  wallMs: f.ms[n - 1],
                  rate: Object.fromEntries(
                      Object.entries(ESTIMATORS).map(([name, from]) => [
                          name,
                          [0.1, 0.25, 0.5, 0.75].map((p) =>
                              estimateRatio(
                                  f.ms,
                                  Math.max(2, Math.round(p * n)),
                                  from
                              )
                          ),
                      ])
                  ),
                  firstMs: f.ms[0],
              }
            : {}),
    };
}

globalThis.__settleBench = {
    count: POSITIONS.length,
    labels: POSITIONS.map((s) => s.label),
    run,
};
