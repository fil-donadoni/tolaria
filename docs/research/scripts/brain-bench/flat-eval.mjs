// The flat reading of the Evaluation (issue #11980): integer columns filled
// from the object state ONCE per evaluated position, and the terms that the
// prototype reaches read from them. Every other term stays on the object path
// (`flat-eval-terms.mjs` reads it the engine's way). Never the engine: nothing
// under `convex/` changes, the bench bundles this beside it.
//
// Three arms, one entry `armReading(arm, state, playerId, parent)`:
//
//   objects      the engine's terms, through the bench's copy — the baseline
//                the other two are read against inside one bundle
//   flat         the columns built from `state`, the covered terms read from
//                them; the build is inside the arm's time
// `memo` is the caller's mana-census memo when it has one (the policy hands
// `evaluate` its own and reads it again after), as `evaluate` takes it.
//
//   incremental  the columns of `parent` (the position the probe's candidate
//                was applied to, already read) kept, and only what the move
//                touched recomputed; a covered term whose inputs the move left
//                as they were is taken from the parent's reading
//
// The columns (struct of arrays, one row per permanent, both seats):
//
//   seat      0 / 1, the index of the controller in `state.players`
//   body      1 when the row is a creature that is not an expiring animated
//             body (`isCreature` and not `isExpiringAnimatedBody`)
//   power     its power from the evaluation's layer-7 pass (`getEffectivePT`)
//   attacks   1 when `evaluateAttackerKeywords` lets it attack
//   infect    1 when it has infect
//   tapped    1 when tapped
//
// and one row per player: life, poison counters, energy counters.
//
// Covered terms: `life`, `poison`, `energy` (the player rows) and the Danger
// Clock (`dangerClock`'s two `predictUnblockedThreat` reads, the quadratic
// term). The Danger Clock's blocker test stays the engine's own
// `evaluateBlockerKeywords` — its evasion rules (flying, reach, menace,
// landwalk, protection, shadow, …) are the combat registry's, and a bitmask
// copy of them is a second rules engine — handed a `powerOf` that reads the
// power column. A position whose pending returns restore a board
// (`stateWithPendingReturns`) reads the Danger Clock on that restored board:
// there the term falls back to the object path, counted as such.

import { evaluateRead } from "./flat-eval-terms.mjs";

export const ARMS = ["objects", "flat", "incremental"];

const api = () => globalThis.__evalApi;
const dc = () => globalThis.__dangerApi;

/** Counters the bench reads after a sweep (`touched`). */
export const counters = {
    builds: 0,
    rowsReused: 0,
    rowsBuilt: 0,
    dangerReused: 0,
    dangerRead: 0,
    dangerFallback: 0,
};

/** Fill the columns for `state` under the evaluation's layer-7 `pass`. When
 *  `prior` (the parent's columns) is handed, a row whose permanent kept the
 *  same characteristics the attack test reads keeps its `attacks` cell. */
function buildColumns(state, pass, prior = null) {
    const A = api();
    const D = dc();
    const players = state.players;
    let n = 0;
    for (let s = 0; s < players.length; s++) n += players[s].battlefield.length;
    const cols = {
        n,
        objs: new Array(n),
        index: new Map(),
        seat: new Int32Array(n),
        body: new Int32Array(n),
        power: new Float64Array(n),
        attacks: new Int32Array(n),
        infect: new Int32Array(n),
        tapped: new Int32Array(n),
        // The inputs of the attack test, kept for the incremental arm.
        keyRef: new Array(n),
        life: new Float64Array(players.length),
        poison: new Float64Array(players.length),
        energy: new Float64Array(players.length),
        playerIds: players.map((p) => p.id),
    };
    let r = 0;
    for (let s = 0; s < players.length; s++) {
        const p = players[s];
        cols.life[s] = p.life;
        cols.poison[s] = p.poisonCounters ?? 0;
        cols.energy[s] = p.energyCounters ?? 0;
        const bf = p.battlefield;
        for (let i = 0; i < bf.length; i++, r++) {
            const c = bf[i];
            cols.objs[r] = c;
            cols.index.set(c.id, r);
            cols.seat[r] = s;
            cols.tapped[r] = c.isTapped ? 1 : 0;
            const body = D.isCreature(c) && !D.isExpiringAnimatedBody(c);
            cols.body[r] = body ? 1 : 0;
            if (!body) continue;
            cols.power[r] = A.getEffectivePT(state, c, { pass }).power;
            cols.infect[r] = D.hasInfect(c) ? 1 : 0;
            cols.keyRef[r] = c.staticAbilities;
            const was = prior ? prior.index.get(c.id) : undefined;
            if (
                was !== undefined &&
                prior.body[was] === 1 &&
                prior.keyRef[was] === c.staticAbilities &&
                sameAttackInputs(prior.objs[was], c)
            ) {
                cols.attacks[r] = prior.attacks[was];
                counters.rowsReused++;
            } else {
                cols.attacks[r] = D.evaluateAttackerKeywords(c).eligible
                    ? 1
                    : 0;
                counters.rowsBuilt++;
            }
        }
    }
    counters.builds++;
    return cols;
}

/** What `evaluateAttackerKeywords` reads of a permanent beyond its keyword
 *  line (`combatRegistry.ts`: the defender rule's despite-defender flag),
 *  compared by value: the incremental arm keeps a row's cell only when it and
 *  the keyword line are unchanged. */
function sameAttackInputs(a, b) {
    return (
        a.canAttackDespiteDefenderThisTurn ===
        b.canAttackDespiteDefenderThisTurn
    );
}

/** What the blocker test (`evaluateBlockerKeywords`) reads of every
 *  permanent beyond the columns — its keyword line, type line, colours and
 *  text changes (landwalk reads the defender's lands' subtypes through
 *  them) — compared by identity, for every row, before the incremental arm
 *  reuses a Danger Clock whole. Identity is conservative: an equal list in a
 *  fresh array reads as changed. */
const BLOCK_INPUT_FIELDS = [
    "staticAbilities",
    "types",
    "subtypes",
    "supertypes",
    "colorOverride",
    "textChanges",
    "card",
];

/** `predictUnblockedThreat(state, attackerId, defenderId, pass)` read from
 *  the columns. */
function threatFlat(state, cols, atkSeat, defSeat) {
    const D = dc();
    const threat = { damage: 0, poison: 0 };
    const defender = state.players[defSeat];
    const attackers = [];
    for (let r = 0; r < cols.n; r++) {
        if (
            cols.seat[r] === atkSeat &&
            cols.body[r] === 1 &&
            cols.attacks[r] === 1 &&
            cols.power[r] > 0
        ) {
            attackers.push(r);
        }
    }
    const power = cols.power;
    attackers.sort((a, b) => power[b] - power[a]);
    const defenderTappedOut = defender.id === state.activePlayerId;
    const blockers = [];
    for (let r = 0; r < cols.n; r++) {
        if (
            cols.seat[r] === defSeat &&
            cols.body[r] === 1 &&
            !(cols.tapped[r] === 1 && defenderTappedOut)
        ) {
            blockers.push(r);
        }
    }
    const powerOf = (c) => {
        const row = cols.index.get(c.id);
        return row !== undefined && cols.body[row] === 1
            ? power[row]
            : api().getEffectivePT(state, c, { pass: cols.pass }).power;
    };
    const used = new Uint8Array(cols.n);
    for (let i = 0; i < attackers.length; i++) {
        const a = attackers[i];
        let blocked = false;
        for (let j = 0; j < blockers.length; j++) {
            const b = blockers[j];
            if (used[b]) continue;
            if (
                D.evaluateBlockerKeywords(
                    cols.objs[a],
                    cols.objs[b],
                    defender.battlefield,
                    powerOf
                ).eligible
            ) {
                used[b] = 1;
                blocked = true;
                break;
            }
        }
        if (blocked) continue;
        if (cols.infect[a] === 1) threat.poison += power[a];
        else threat.damage += power[a];
    }
    return threat;
}

function dangerFlat(ctx) {
    const { state, columns: cols, me, opp, restored } = ctx;
    if (restored) {
        counters.dangerFallback++;
        return api().dangerClock(restored, me.id);
    }
    const D = dc();
    const meSeat = state.players.indexOf(me);
    const oppSeat = state.players.indexOf(opp);
    const mine = threatFlat(state, cols, meSeat, oppSeat);
    const theirs = threatFlat(state, cols, oppSeat, meSeat);
    counters.dangerRead++;
    return (
        D.clockReward(mine, cols.life[oppSeat], cols.poison[oppSeat]) -
        D.clockReward(theirs, cols.life[meSeat], cols.poison[meSeat])
    );
}

/** The covered terms, read from `ctx.columns`. */
const FLAT_READ = {
    life: (c) =>
        c.columns.life[c.state.players.indexOf(c.player)] *
        c.weights.lifeWeight,
    poison: (c) =>
        api().poisonTerm(
            c.columns.poison[c.state.players.indexOf(c.player)],
            c.weights
        ),
    energy: (c) =>
        c.columns.energy[c.state.players.indexOf(c.player)] *
        c.weights.energyWeight,
    danger: dangerFlat,
};

/** Whether every input of the Danger Clock is the parent's: same rows, same
 *  cells, the same blocker-test inputs (`BLOCK_INPUT_FIELDS`, by identity)
 *  on every row, same life and poison. The incremental arm then reuses its value. */
function sameDangerInputs(a, b, activeA, activeB) {
    if (a.n !== b.n || activeA !== activeB) return false;
    for (let r = 0; r < a.n; r++) {
        if (
            a.objs[r].id !== b.objs[r].id ||
            a.seat[r] !== b.seat[r] ||
            a.body[r] !== b.body[r] ||
            a.power[r] !== b.power[r] ||
            a.attacks[r] !== b.attacks[r] ||
            a.infect[r] !== b.infect[r] ||
            a.tapped[r] !== b.tapped[r]
        ) {
            return false;
        }
        const x = a.objs[r];
        const y = b.objs[r];
        for (let k = 0; k < BLOCK_INPUT_FIELDS.length; k++) {
            if (x[BLOCK_INPUT_FIELDS[k]] !== y[BLOCK_INPUT_FIELDS[k]]) {
                return false;
            }
        }
    }
    for (let s = 0; s < a.life.length; s++) {
        if (a.life[s] !== b.life[s] || a.poison[s] !== b.poison[s]) {
            return false;
        }
    }
    return true;
}

/** The parent's columns and Danger Clock, by parent object and seat: a ply
 *  probes every candidate from one parent, so the first probe pays for it. */
const parentCache = new WeakMap();

/** Drop `parent`'s cached reading. A rollout plays its plies on ONE state
 *  object, mutated in place: the search's driver forgets it at every probing
 *  ply, so a later ply never reads an earlier ply's columns. */
export function forgetParent(parent) {
    parentCache.delete(parent);
}

function parentReading(parent, playerId) {
    let bySeat = parentCache.get(parent);
    if (!bySeat) {
        bySeat = new Map();
        parentCache.set(parent, bySeat);
    }
    let row = bySeat.get(playerId);
    if (!row) {
        // The parent's own build is the cost of an earlier evaluation, not of
        // this probe: it stays out of the counters.
        const saved = { ...counters };
        let cols = null;
        let danger = 0;
        evaluateRead(
            parent,
            playerId,
            {
                ...FLAT_READ,
                danger: (c) => (danger = dangerFlat(c)),
            },
            undefined,
            (ctx) => {
                ctx.columns = cols = buildColumns(parent, ctx.pass);
                ctx.columns.pass = ctx.pass;
            }
        );
        Object.assign(counters, saved);
        row = { cols, danger, active: parent.activePlayerId };
        bySeat.set(playerId, row);
    }
    return row;
}

export function armReading(arm, state, playerId, parent, memo) {
    if (arm === "objects") {
        return evaluateRead(state, playerId, {}, undefined, undefined, memo);
    }
    if (arm === "flat") {
        return evaluateRead(
            state,
            playerId,
            FLAT_READ,
            undefined,
            (ctx) => {
                ctx.columns = buildColumns(state, ctx.pass);
                ctx.columns.pass = ctx.pass;
            },
            memo
        );
    }
    if (arm === "incremental") {
        const prior = parent ? parentReading(parent, playerId) : null;
        let cols = null;
        return evaluateRead(
            state,
            playerId,
            {
                ...FLAT_READ,
                danger: (c) => {
                    if (
                        prior &&
                        !c.restored &&
                        sameDangerInputs(
                            prior.cols,
                            cols,
                            prior.active,
                            state.activePlayerId
                        )
                    ) {
                        counters.dangerReused++;
                        return prior.danger;
                    }
                    return dangerFlat(c);
                },
            },
            undefined,
            (ctx) => {
                ctx.columns = cols = buildColumns(
                    state,
                    ctx.pass,
                    prior ? prior.cols : null
                );
                ctx.columns.pass = ctx.pass;
            },
            memo
        );
    }
    throw new Error(`unknown arm ${arm}`);
}
