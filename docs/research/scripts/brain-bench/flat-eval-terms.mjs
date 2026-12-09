// The Evaluation read term by term (issue #11980): `playerTerms` and
// `evaluateWithMargin` / `valueFromMargin` of `convex/gre/evaluate.ts`,
// written out ONCE here over the module's own functions (the eval seam of
// `bundle.mjs` leaves them on `globalThis.__evalApi`), so that
//
//   - the object arm can be TIMED term by term (`clock`), and
//   - the flat arm (`flat-eval.mjs`) can swap a term's object reading for a
//     column reading and leave every other term exactly as the engine reads it.
//
// It is a copy, so before any reading the bench checks it against the
// engine's own `evaluateBreakdown` and `evaluate` (exact equality, every
// position): `run-flat-eval.mjs` refuses to time anything on a difference.
//
// `read` is the per-term override table: `read.<term>(ctx)` returns the term's
// value from a reading of the bench's choosing; a term with no entry is read
// the engine's way. `clock` (optional) is `{ now, acc }`: every term's time is
// added to `acc[name]`.

const api = () => globalThis.__evalApi;

/** The names the clock charges, in the order the evaluation reads them.
 *  `body` is the battlefield loop (permanents + creatures: one walk, the two
 *  terms interleaved), `danger` … `loyalty` the open-position terms of
 *  `valueFromMargin`. */
export const TERM_NAMES = [
    "setup",
    "life",
    "hand",
    "library",
    "poison",
    "energy",
    "graveyard",
    "graveyardReach",
    "body",
    "inFlight",
    "census",
    "faceDown",
    "mana",
    "restored",
    "finiteManaUses",
    "aggregates",
    "flexibility",
    "combatReserve",
    "landTempo",
    "terminal",
    "danger",
    "declaredCombat",
    "lethalUnblocked",
    "deckOut",
    "loyalty",
];

function tick(clock, name, t0) {
    if (!clock) return 0;
    const t1 = clock.now();
    clock.acc[name] = (clock.acc[name] ?? 0) + (t1 - t0);
    return t1;
}

/** `playerTerms`, term by term. `ctx` is handed to every override. */
export function playerTermsRead(ctx, player, seat, generated, read, clock) {
    const A = api();
    const { state, weights, pass, memo } = ctx;
    const c = { ...ctx, player, seat };
    let t = clock ? clock.now() : 0;
    const terms = {
        finiteManaUses: 0,
        life: read.life ? read.life(c) : player.life * weights.lifeWeight,
        hand: 0,
        creatures: 0,
        permanents: 0,
        mana: 0,
        manaDevelopment: 0,
        colorCoverage: 0,
        flexibility: 0,
        combatReserve: 0,
        landTempo: 0,
        library: 0,
        poison: 0,
        energy: 0,
        graveyard: 0,
        graveyardReach: 0,
        generated,
    };
    t = tick(clock, "life", t);
    terms.hand = read.hand
        ? read.hand(c)
        : A.heldCardsWorth(state, player, weights, seat, pass, memo);
    t = tick(clock, "hand", t);
    terms.library = read.library
        ? read.library(c)
        : A.libraryTerm(state, player, weights);
    t = tick(clock, "library", t);
    terms.poison = read.poison
        ? read.poison(c)
        : A.poisonTerm(player.poisonCounters ?? 0, weights);
    t = tick(clock, "poison", t);
    terms.energy = read.energy ? read.energy(c) : A.energyTerm(player, weights);
    t = tick(clock, "energy", t);
    terms.graveyard = read.graveyard
        ? read.graveyard(c)
        : A.graveyardEngineTerm(player, weights);
    t = tick(clock, "graveyard", t);
    terms.graveyardReach = read.graveyardReach
        ? read.graveyardReach(c)
        : A.graveyardReachTerm(state, player, weights);
    t = tick(clock, "graveyardReach", t);

    const faceDownBodies = [];
    if (read.body) {
        const body = read.body(c);
        terms.permanents += body.permanents;
        terms.creatures += body.creatures;
        for (const fd of body.faceDown) faceDownBodies.push(fd);
    } else {
        const permList = player.battlefield;
        for (let i = 0; i < permList.length; i++) {
            const perm = permList[i];
            terms.permanents += weights.permanentWeight;
            terms.permanents += A.restrictionSourceWorth(
                state,
                perm,
                weights,
                pass
            );
            terms.permanents += A.replacementStandingWorth(
                state,
                perm,
                weights,
                pass
            );
            terms.permanents += A.costModifierStandingWorth(
                state,
                perm,
                weights
            );
            if (A.fightsAsCreatureBody(state, perm)) {
                const body = A.boardCreatureWorth(state, perm, weights, pass);
                terms.creatures += body;
                if (perm.faceDown === true) faceDownBodies.push([perm, body]);
            } else if (!A.isLand(perm)) {
                terms.permanents += A.nonCreatureBodyValue(
                    state,
                    A.revertedShape(perm),
                    weights,
                    pass
                );
            } else {
                terms.permanents += A.landStandingAbilityValue(
                    state,
                    perm,
                    weights,
                    pass
                );
            }
        }
    }
    t = tick(clock, "body", t);
    terms.creatures += A.etbAbilitiesInFlight(state, player, weights, pass);
    const returning = A.pendingReturnsWorth(state, player, weights, seat, pass);
    terms.creatures += returning.creatures;
    terms.permanents += returning.permanents;
    const waiting = A.exileWaitingReturnsWorth(state, player, weights, pass);
    terms.creatures += waiting.creatures;
    terms.permanents += waiting.permanents;
    t = tick(clock, "inFlight", t);
    const manaCensus = A.availableManaUnitsFor(state, player, memo);
    t = tick(clock, "census", t);
    for (let i = 0; i < faceDownBodies.length; i++) {
        const [perm, body] = faceDownBodies[i];
        const floor = A.faceDownTurnUpFloor(
            perm,
            player,
            manaCensus.base,
            weights,
            seat
        );
        if (floor > body) terms.creatures += floor - body;
    }
    t = tick(clock, "faceDown", t);
    terms.mana = read.mana
        ? read.mana(c)
        : A.manaSourceTermFor(state, player, weights, pass);
    t = tick(clock, "mana", t);
    const restored = A.restoredSeat(state, player);
    if (restored) {
        terms.mana += A.returningManaSourcesTerm(
            restored.player,
            new Set(
                restored.player.battlefield
                    .filter((card) => !player.battlefield.includes(card))
                    .map((card) => card.id)
            ),
            weights
        );
    }
    t = tick(clock, "restored", t);
    terms.finiteManaUses = read.finiteManaUses
        ? read.finiteManaUses(c)
        : A.finiteManaUsesTermFor(player, weights);
    t = tick(clock, "finiteManaUses", t);
    const aggregates = restored
        ? A.baseAggregateTerms(
              restored.state,
              restored.player,
              weights,
              seat,
              A.availableManaUnitsFor(restored.state, restored.player).base
          )
        : A.baseAggregateTerms(state, player, weights, seat, manaCensus.base);
    terms.manaDevelopment = aggregates.manaDevelopment;
    terms.colorCoverage = aggregates.colorCoverage;
    t = tick(clock, "aggregates", t);
    terms.flexibility = A.flexibilityTerm(
        state,
        player,
        manaCensus.now,
        weights
    );
    t = tick(clock, "flexibility", t);
    terms.combatReserve = A.combatReserveTerm(
        state,
        player,
        manaCensus,
        weights
    );
    t = tick(clock, "combatReserve", t);
    terms.landTempo = A.landTempoTerm(state, player, manaCensus, weights);
    tick(clock, "landTempo", t);
    return terms;
}

/** A fresh context for one evaluation, as `evaluateWithMargin` opens it. */
export function openContext(state, weights, columns = null, memo = null) {
    const A = api();
    return {
        state,
        weights,
        pass: A.beginLayer7Pass(state),
        memo: memo ?? A.newManaCensusMemo(),
        columns,
    };
}

/**
 * `evaluateBreakdown`'s `self` / `opp` / `margin` and `evaluate`'s value, from
 * ONE scoring of both players, through `read`. `memo` is the caller's
 * mana-census memo, as `evaluate` takes one. `prepare(ctx)` (optional) runs
 * after the context opens — the flat arm builds its columns there — and is
 * charged to `setup` with the context itself.
 */
export function evaluateRead(state, playerId, read = {}, clock, prepare, memo) {
    const A = api();
    const weights = A.DEFAULT_EVAL_WEIGHTS;
    let t = clock ? clock.now() : 0;
    const me = state.players.find((p) => p.id === playerId);
    const opp = state.players.find((p) => p.id !== playerId);
    const ctx = openContext(state, weights, null, memo);
    if (prepare) prepare(ctx, me, opp);
    const generated = A.generatedCorrectionFor(
        state,
        playerId,
        weights,
        ctx.memo
    );
    t = tick(clock, "setup", t);
    const self = playerTermsRead(ctx, me, "own", generated.self, read, clock);
    const oppTerms = playerTermsRead(
        ctx,
        opp,
        "observed",
        generated.opp,
        read,
        clock
    );
    t = clock ? clock.now() : 0;
    const margin = A.sumTerms(self) - A.sumTerms(oppTerms);
    const value = valueRead(ctx, me, opp, margin, read, clock, t);
    return { self, opp: oppTerms, margin, value };
}

/** `valueFromMargin`, term by term. */
function valueRead(ctx, me, opp, margin, read, clock, t0) {
    const A = api();
    const { state, weights, pass, memo } = ctx;
    const playerId = me.id;
    let t = t0;
    const done = (v) => {
        tick(clock, "terminal", t);
        return v;
    };
    if (state.gameOver) {
        if (state.gameOver.isDraw) return done(0);
        if (state.gameOver.winnerId === playerId)
            return done(weights.winScore + margin);
        if (state.gameOver.loserId === playerId)
            return done(-weights.winScore + margin);
    }
    const oppLost = A.hasLostByLifeOrPoison(opp);
    const meLost = A.hasLostByLifeOrPoison(me);
    if (oppLost && !meLost) return done(weights.winScore + margin);
    if (meLost && !oppLost) return done(-weights.winScore + margin);
    const oppBound = A.holdsUnpayableLossObligation(state, opp.id);
    const meBound = A.holdsUnpayableLossObligation(state, me.id);
    if (oppBound && !meBound) return done(weights.winScore + margin);
    if (meBound && !oppBound) return done(-weights.winScore + margin);
    const restored = A.stateWithPendingReturns(state);
    t = tick(clock, "terminal", t);
    const danger = read.danger
        ? read.danger({ ...ctx, me, opp, restored })
        : restored
          ? A.dangerClock(restored, playerId)
          : A.dangerClock(state, playerId, pass);
    t = tick(clock, "danger", t);
    const declared = A.declaredCombatDelta(state, me.id, weights, pass, memo);
    t = tick(clock, "declaredCombat", t);
    const lethal = A.lethalUnblockedDelta(state, playerId, weights, pass, memo);
    t = tick(clock, "lethalUnblocked", t);
    const deckOut = A.deckOutDelta(state, me, opp, weights);
    t = tick(clock, "deckOut", t);
    const loyalty =
        A.pendingLoyaltyActivationsDelta(state, me, weights) -
        A.pendingLoyaltyActivationsDelta(state, opp, weights);
    tick(clock, "loyalty", t);
    return margin + danger + declared + lethal + deckOut + loyalty;
}

const TERM_KEYS = [
    "life",
    "hand",
    "creatures",
    "permanents",
    "mana",
    "finiteManaUses",
    "manaDevelopment",
    "colorCoverage",
    "flexibility",
    "combatReserve",
    "landTempo",
    "library",
    "poison",
    "energy",
    "graveyard",
    "graveyardReach",
    "generated",
];

/** Every term on which `a` and `b` differ, as `seat.term` names (exact,
 *  `Object.is`: a NaN equals a NaN, +0 does not equal −0). */
export function diffBreakdown(a, b) {
    const out = [];
    for (const seat of ["self", "opp"]) {
        for (const key of TERM_KEYS) {
            if (!Object.is(a[seat][key], b[seat][key])) {
                out.push(`${seat}.${key}`);
            }
        }
    }
    if (!Object.is(a.margin, b.margin)) out.push("margin");
    if (!Object.is(a.value, b.value)) out.push("value");
    return out;
}

/** The engine's own reading of `state`, the reference every arm is held to:
 *  `evaluateBreakdown` for the terms and `evaluateWithMargin` for the value. */
export function engineReading(state, playerId) {
    const A = api();
    const b = A.evaluateBreakdown(state, playerId);
    const { value } = A.evaluateWithMargin(state, playerId);
    return { self: b.self, opp: b.opp, margin: b.margin, value };
}
