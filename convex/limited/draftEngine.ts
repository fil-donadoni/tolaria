// Pure Draft engine (PRD #1107 stories 10-16, ADR 0054/0055, issue #1112):
// classic booster draft — pick one card, pass the rest, packs rotate
// left/right/left across boosters, per-seat incoming-pack queues so a fast
// seat isn't serialized on a slow one. Mirrors `eventLogic.ts`'s discipline —
// every decision is a plain function of plain data, unit-testable without a
// convex-test harness, so `convex/limitedEvents.ts`'s `startLimitedEvent` /
// `submitPick` mutations stay thin DB-read/write shells around it.
import { generateBooster } from "./boosterGenerator";
import { makeRng } from "../gre/rng";
import {
    autoPickTimeoutSecondsForCardsRemaining,
    pickTimerSecondsForCardsRemaining,
} from "./pickTimerSchedule";
import {
    isCubeSource,
    dealCubeRoundPacks,
    cubeSampleRegime,
    CUBE_PACK_SIZE,
} from "./cube";
import type { GetBoosterConfig, ResolveCardMeta } from "./eventLogic";
import { isAutoDrivenSeat } from "./droppedSeat";
import type { DraftPackCard, LimitedEventSeat } from "./eventTypes";
import { emptySeatSignalState, type SeatSignalState } from "./draftSignal";

/** Pass direction alternates every booster round (PRD #1107 story 12: "left,
 *  then right, then left"). Round 0 passes "left" (+1 seat index, mod seat
 *  count), round 1 "right" (-1), round 2 "left" again, and so on — the
 *  left/right table-direction labels are an arbitrary but fixed convention
 *  (not CR-governed; classic booster draft doesn't dictate which physical
 *  direction is "left"), so any number of rounds alternates correctly. */
export function passDirection(round: number): 1 | -1 {
    return round % 2 === 0 ? 1 : -1;
}

/** Derives a round-scoped RNG seed from the event's stored seed. Booster
 *  generation for round 0 happens at `startLimitedEvent`; rounds 1+ happen
 *  later, inside whichever `submitPick` call empties the last pack of the
 *  current round — a separate mutation invocation with no persisted RNG
 *  stream position. Deriving the round's seed from `(eventSeed, round)`
 *  keeps the whole draft reproducible from the one seed stored on the event
 *  row without threading mutable counter state across calls. */
export function roundSeed(eventSeed: number, round: number): number {
    return (eventSeed + round * 0x9e3779b1) | 0;
}

/** Generates one fresh booster round: `seatCount` packs, one opened per seat,
 *  from `setCode`'s Booster Config. Every drawn card gets a `pickId` unique
 *  within the event (`r<round>-p<originSeat>-c<cardIndex>`) so `applyPick`
 *  can target an exact physical card even when a pack holds two copies of the
 *  same print. */
function generateRoundPacks(
    seatCount: number,
    setCode: string,
    getConfig: GetBoosterConfig,
    resolveCardMeta: ResolveCardMeta,
    eventSeed: number,
    round: number,
    roundCount: number,
    cubePool?: readonly string[]
): DraftPackCard[][] {
    // Cube path (ADR 0062): a curated POOL, not a per-set Booster Config —
    // branch BEFORE `getConfig`, which returns null for the cube key. The pool
    // is shuffled once from the raw EVENT seed and each round consumes a
    // disjoint slice, which is what keeps the draft singleton.
    if (isCubeSource(setCode)) {
        return generateCubeRoundPacks(
            seatCount,
            resolveCardMeta,
            eventSeed,
            round,
            roundCount,
            cubePool
        );
    }
    const config = getConfig(setCode);
    if (!config) {
        throw new Error(
            `generateRoundPacks: no Booster Config for set "${setCode}"`
        );
    }
    // Per-set path keeps its per-round-derived seed so each round samples an
    // independent print run (a set is sampled WITH replacement, ADR 0056).
    const rng = makeRng(roundSeed(eventSeed, round));
    return Array.from({ length: seatCount }, (_, seatIdx) =>
        generateBooster(config, rng).map((drawn, cardIdx) => {
            const meta = resolveCardMeta(drawn.scryfallId);
            return {
                scryfallId: drawn.scryfallId,
                cardId: meta?.cardId ?? drawn.scryfallId,
                cardName: meta?.cardName ?? drawn.scryfallId,
                pickId: `r${round}-p${seatIdx}-c${cardIdx}`,
            };
        })
    );
}

/** Deals one round of Vintage Cube packs (ADR 0062) from the draft's FROZEN
 *  pool, shuffled from the raw `eventSeed` (NOT `roundSeed` — a single shuffle
 *  sliced by round is what makes the singleton invariant hold across rounds).
 *  Each drawn Card ID is resolved to its display name for the pack card
 *  exactly as the set path does: a cube pack card's `scryfallId` IS its
 *  canonical Card ID (`def.id`), which `resolveCardMeta` resolves back to
 *  name/rarity.
 *
 *  `cubePool` is REQUIRED, and deliberately not defaulted to `buildCubePool()`.
 *  Round 0 is dealt in one mutation and rounds 1+ in later ones, so a pool
 *  re-derived per round from the live registry silently breaks the invariant
 *  the moment a cube card is implemented mid-draft: `pool.length` changes, the
 *  whole permutation reshuffles, and a later round deals cards an earlier one
 *  already dealt. The caller owns the snapshot (`limitedEvents.cubePool` on the
 *  server, `DraftLabState.cubePool` in the Lab) and threads it through every
 *  round; omitting it throws rather than falling back to a fresh build.
 *
 *  `roundCount` (= `packSlots.length`) sizes the up-front capacity check — the
 *  deal itself only ever consumes this round's slice. */
function generateCubeRoundPacks(
    seatCount: number,
    resolveCardMeta: ResolveCardMeta,
    eventSeed: number,
    round: number,
    roundCount: number,
    cubePool: readonly string[] | undefined
): DraftPackCard[][] {
    if (!cubePool) {
        throw new Error(
            "generateCubeRoundPacks: a cube draft must be dealt from the pool frozen on the event (cubePool), never from a pool rebuilt per round — see convex/limited/cube.ts."
        );
    }
    const pool = cubePool;
    const regime = cubeSampleRegime(
        pool.length,
        seatCount,
        CUBE_PACK_SIZE,
        roundCount
    );
    if (regime === "top-up") {
        // Unreachable from a legitimate config — `createLimitedEvent` caps the
        // table at `maxCubeSeats` and the Draft Lab clamps its own seat count.
        // Throwing here (rather than dealing with-replacement, as this path
        // used to) keeps "one copy per card, maximum" a real invariant.
        throw new Error(
            `[vintage-cube] pool of ${pool.length} cards cannot fill ${seatCount} seats × ${CUBE_PACK_SIZE} × ${roundCount} rounds (${seatCount * CUBE_PACK_SIZE * roundCount} cards). A cube is singleton — reduce the seat count.`
        );
    }
    const packs = dealCubeRoundPacks(
        pool,
        seatCount,
        CUBE_PACK_SIZE,
        round,
        eventSeed
    );
    return packs.map((pack, seatIdx) =>
        pack.map((cardId, cardIdx) => {
            const meta = resolveCardMeta(cardId);
            return {
                scryfallId: cardId,
                cardId: meta?.cardId ?? cardId,
                cardName: meta?.cardName ?? cardId,
                pickId: `r${round}-p${seatIdx}-c${cardIdx}`,
            };
        })
    );
}

/** Per-pick timer config (issue #1114, PRD #1107 stories 5/14; ADR 0060 /
 *  issue #1243 replaced the fixed `timerSeconds` with the descending
 *  schedule): threaded through `startDraft`/`applyPick`/`runBotAutoPicks` as
 *  a single optional trailing parameter so every existing call site with no
 *  timer configured compiles and behaves byte-identically (no
 *  `pickDeadline`/`pickSeq` fields are ever written when this is omitted).
 *  `now` is captured ONCE by the mutation shell at the top of the call
 *  (`Date.now()`) and threaded through every pure call in that invocation, so
 *  every deadline stamped within the same mutation shares one time
 *  reference — never re-read mid-computation. The per-pick SECONDS value is
 *  no longer carried here at all: it's computed fresh for every stamped pack
 *  from `pickTimerSecondsForCardsRemaining(pack.length)` (see
 *  `assignFreshPack`), which is what makes a sub-15 pack (ARN/ATQ = 8 cards)
 *  "just work" against the same table with no separate scaling. */
export interface TimerConfig {
    /** Epoch ms "now" for this call — a deadline is `now + seconds * 1000`,
     *  where `seconds` comes from the descending schedule. */
    now: number;
}

/** One seat whose `currentPack` was freshly assigned this call, timer-on
 *  (issue #1114) — the mutation shell schedules exactly one
 *  `ctx.scheduler.runAfter` Auto-Pick timeout per entry, carrying `pickSeq`
 *  as the value `autoPickSeatTimeout` must still match when it fires, and
 *  `timeoutAt` (issue #1243) so the shell can compute THIS entry's own
 *  delay — no longer a single shared `timerSeconds` for the whole event.
 *
 *  `timeoutAt` is NOT the seat's displayed `pickDeadline` (issue #2278). For
 *  a pack of 2+ cards the two instants coincide, but a 1-card pack schedules
 *  a timeout while stamping no deadline: nothing is rendered, and the table
 *  still advances without an absent Seat. Scheduling reads this field; the
 *  client projection reads the seat row. Never collapse them again. */
export interface SeatTimerUpdate {
    seatIndex: number;
    pickSeq: number;
    /** Epoch ms at which `autoPickSeatTimeout` must fire for this pack. */
    timeoutAt: number;
}

/** Stamps a seat that just received `pack` as its fresh `currentPack` (dealt
 *  or passed in) with a new Auto-Pick deadline, when timer-on
 *  (`timerConfig` present) and the seat is human (a Bot Drafter never idles
 *  on a pack — `runBotAutoPicks` always resolves it within the same call, so
 *  stamping one would be dead state). The per-pick seconds come from the
 *  descending schedule (ADR 0060, issue #1243), indexed by `pack.length`
 *  (cards remaining) — NOT a fixed per-event value. Returns the stamped seat
 *  and, only when a schedule is actually needed, a `SeatTimerUpdate` for the
 *  mutation shell to act on. Timer-off (`timerConfig` undefined) writes
 *  NEITHER field, so a timer-off event's seats stay byte-identical to
 *  pre-#1114 shape.
 *
 *  Two independent questions are asked of the schedule (issue #2278), and
 *  conflating them is the bug this shape exists to prevent:
 *
 *  - DISPLAY — `pickTimerSecondsForCardsRemaining`. `null` at 1 card
 *    remaining, so no `pickDeadline` is stamped on the seat row and the
 *    client renders no countdown: with one card there is no choice to time.
 *  - SCHEDULING — `autoPickTimeoutSecondsForCardsRemaining`. A number at 1
 *    card too (the schedule's floor), so a `SeatTimerUpdate` IS returned and
 *    an absent Seat stops stalling the whole table on the last card of every
 *    pack. `null` only at 0 cards, where there is nothing to pick.
 *
 *  `pickSeq` is bumped in every timer-on case, including the unschedulable
 *  one — that is what invalidates any pending schedule from the seat's
 *  PREVIOUS pack, and what cancels this pack's own timeout when a present
 *  Seat picks before it fires.
 *
 *  ADR 0095 (issue #2271): exactly where a `pickDeadline` is stamped,
 *  `defaultPickId` is stamped alongside it — the **Default Pick** the Pick
 *  Heuristic would take from `pack` right now, known from the moment the pack
 *  arrives rather than computed only at expiry (`resolveAutoPickTimeout`).
 *  Same condition as the DISPLAY question above, no second rule: the 1-card
 *  pack that schedules without displaying has no choice to pre-compute, and
 *  its Auto-Pick takes the only card through the resolver's safety net.
 *  `chooseBotPick` is optional only so callers with no timer-on path to
 *  exercise (most existing tests) don't have to thread one through; every real
 *  caller has one built already (`makeBotChoosePick`,
 *  `convex/limitedEvents.ts`). */
function assignFreshPack(
    receiver: LimitedEventSeat,
    pack: DraftPackCard[],
    round: number,
    timerConfig: TimerConfig | undefined,
    chooseBotPick?: ChooseBotPick,
    observePack?: ObservePack
): { seat: LimitedEventSeat; update?: SeatTimerUpdate } {
    // Draft Signal (issue #3737): the pack is folded into the seat's read
    // exactly once, here, the one place a pack becomes a seat's `currentPack`
    // (dealt, passed in or dequeued) — before any pick is computed from it.
    const seat: LimitedEventSeat = observePack
        ? {
              ...receiver,
              draftSignal: observePack(
                  receiver.draftSignal ?? emptySeatSignalState(),
                  pack,
                  round
              ),
          }
        : receiver;
    if (!timerConfig || isAutoDrivenSeat(seat)) {
        return {
            seat: { ...seat, currentPack: pack, defaultPickId: undefined },
        };
    }
    const pickSeq = (seat.pickSeq ?? 0) + 1;
    const displaySeconds = pickTimerSecondsForCardsRemaining(pack.length);
    const timeoutSeconds = autoPickTimeoutSecondsForCardsRemaining(pack.length);
    // ADR 0095: `packsSeen` (ADR 0073) is the one pack this call can account
    // for — unread by today's scorer, same discipline as
    // `resolveAutoPickTimeout`.
    const defaultPickId =
        displaySeconds === null
            ? undefined
            : chooseBotPick?.(seat, pack, [pack], round);
    const stamped: LimitedEventSeat = {
        ...seat,
        currentPack: pack,
        pickSeq,
        pickDeadline:
            displaySeconds === null
                ? undefined
                : timerConfig.now + displaySeconds * 1000,
        defaultPickId,
    };
    if (timeoutSeconds === null) return { seat: stamped };
    return {
        seat: stamped,
        update: {
            seatIndex: seat.seatIndex,
            pickSeq,
            timeoutAt: timerConfig.now + timeoutSeconds * 1000,
        },
    };
}

/** Result of the initial round-0 deal at `startLimitedEvent`. */
export interface StartDraftResult {
    seats: LimitedEventSeat[];
    draftRound: number;
    draftPacksRemaining: number;
    /** Timer-on events only (issue #1114): one entry per human seat whose
     *  round-0 pack the mutation shell must schedule an Auto-Pick timeout
     *  for. Empty when `timerConfig` was omitted. */
    timerUpdates: SeatTimerUpdate[];
}

/** Deals round 0: every seat opens one Booster from `packSlots[0]` and it
 *  becomes that seat's `currentPack` (nobody starts with a queue). Throws if
 *  `packSlots` is empty or references an unresolvable set — a Draft can't
 *  start with no Pack Source, mirroring `generateSealedPools`.
 *
 *  `cubePool` is the draft's FROZEN cube pool — mandatory when any pack slot
 *  is the cube source, ignored otherwise. The caller snapshots it once
 *  (`buildCubePool()`) and passes the SAME array to every later `applyPick` /
 *  `runBotAutoPicks` call of the same draft; see `generateCubeRoundPacks`. */
export function startDraft(
    seats: readonly LimitedEventSeat[],
    packSlots: readonly string[],
    eventSeed: number,
    getConfig: GetBoosterConfig,
    resolveCardMeta: ResolveCardMeta,
    timerConfig?: TimerConfig,
    cubePool?: readonly string[],
    /** ADR 0095: computes round 0's `defaultPickId` for every human seat a
     *  timer-on event stamps a deadline for. Optional so a timer-off /
     *  no-default-needed call keeps working with no adapter to build. */
    chooseBotPick?: ChooseBotPick,
    /** Issue #3737: folds each seat's round-0 pack into its Draft Signal. */
    observePack?: ObservePack
): StartDraftResult {
    if (packSlots.length === 0) {
        throw new Error("startDraft: packSlots is empty");
    }
    const packs = generateRoundPacks(
        seats.length,
        packSlots[0],
        getConfig,
        resolveCardMeta,
        eventSeed,
        0,
        packSlots.length,
        cubePool
    );
    const timerUpdates: SeatTimerUpdate[] = [];
    const nextSeats = seats.map((seat, i) => {
        const { seat: stamped, update } = assignFreshPack(
            { ...seat, pool: [], packQueue: [] },
            packs[i],
            0,
            timerConfig,
            chooseBotPick,
            observePack
        );
        if (update) timerUpdates.push(update);
        return stamped;
    });
    return {
        seats: nextSeats,
        draftRound: 0,
        draftPacksRemaining: seats.length,
        timerUpdates,
    };
}

/** Result of applying one Pick. */
export interface ApplyPickResult {
    seats: LimitedEventSeat[];
    draftRound: number;
    draftPacksRemaining: number;
    /** True the instant the very last pack of the very last round empties —
     *  every seat's Pool is final (`packSlots.length * boosterSize` cards). */
    completed: boolean;
    /** Timer-on events only (issue #1114): one entry per human seat that just
     *  received a freshly-assigned `currentPack` this call (the pass target,
     *  the picker's own dequeued pack, or every seat on a round advance) — the
     *  mutation shell schedules one Auto-Pick timeout per entry. Empty when
     *  `timerConfig` was omitted. */
    timerUpdates: SeatTimerUpdate[];
}

/** Applies one Pick at `seatIndex`, targeting the card `pickId` in that
 *  seat's `currentPack` (CR: N/A — not a CR-governed rule, a house/tournament
 *  convention). Validates the seat actually holds a non-empty `currentPack`
 *  and that `pickId` is present in it — both are also checked by the
 *  `submitPick` mutation shell (ownership: `seatIndex` is server-derived from
 *  the caller's `userId`, never client-supplied), but the engine re-asserts
 *  them so it is safe to unit-test / reuse standalone.
 *
 *  Passing: the remaining pack (Booster minus the picked card) goes to the
 *  seat `passDirection(draftRound)` away. If that seat's `currentPack` is
 *  free, the pack becomes its `currentPack` immediately; otherwise it queues
 *  behind whatever that seat is still working through (PRD #1107 story 13).
 *  When the picking seat's OWN queue is non-empty, the next queued pack
 *  immediately becomes its `currentPack` (no seat sits idle with packs
 *  waiting).
 *
 *  Round advancement: `draftPacksRemaining` counts packs of the current round
 *  not yet emptied; when it reaches 0, either the next round's boosters are
 *  dealt (mirrors `startDraft`, seeded from `(eventSeed, nextRound)`) or —if
 *  this was the last round in `packSlots`— the draft is `completed`. */
export function applyPick(
    seats: readonly LimitedEventSeat[],
    draftRound: number,
    draftPacksRemaining: number,
    packSlots: readonly string[],
    seatIndex: number,
    pickId: string,
    eventSeed: number,
    getConfig: GetBoosterConfig,
    resolveCardMeta: ResolveCardMeta,
    timerConfig?: TimerConfig,
    /** The draft's FROZEN cube pool — the same array `startDraft` dealt round
     *  0 from. Mandatory for a cube draft (a round dealt from a re-derived
     *  pool breaks the singleton invariant), ignored for a per-set draft. */
    cubePool?: readonly string[],
    /** ADR 0095: forwarded to every `assignFreshPack` this call makes, so a
     *  pack passed on, dequeued, or dealt on round advance gets its
     *  `defaultPickId` stamped alongside its deadline. Optional — see
     *  `startDraft`. */
    chooseBotPick?: ChooseBotPick,
    /** Issue #3737: forwarded to every `assignFreshPack` this call makes, so
     *  each pack a seat receives is folded into its Draft Signal once. */
    observePack?: ObservePack
): ApplyPickResult {
    const seatCount = seats.length;
    const seat = seats[seatIndex];
    if (!seat) {
        throw new Error("applyPick: invalid seat index");
    }
    const pack = seat.currentPack;
    if (!pack || pack.length === 0) {
        throw new Error("You have no pack to pick from right now.");
    }
    const pickedIdx = pack.findIndex((c) => c.pickId === pickId);
    if (pickedIdx === -1) {
        throw new Error("That card is not in your current pack.");
    }
    const picked = pack[pickedIdx];
    const remaining = pack.filter((_, i) => i !== pickedIdx);
    const timerUpdates: SeatTimerUpdate[] = [];

    let nextSeats = seats.map((s) => ({ ...s }));
    nextSeats[seatIndex] = {
        ...nextSeats[seatIndex],
        pool: [
            ...(nextSeats[seatIndex].pool ?? []),
            {
                scryfallId: picked.scryfallId,
                cardId: picked.cardId,
                cardName: picked.cardName,
            },
        ],
        currentPack: undefined,
        // Nothing is timed for this seat until it either dequeues its own
        // next pack below or receives a fresh one later — clear any stale
        // deadline (and the Default Pick it was computed against, ADR 0095)
        // so the UI never shows a countdown, or a stale ring, with no pack
        // behind it.
        ...(timerConfig
            ? { pickDeadline: undefined, defaultPickId: undefined }
            : {}),
    };

    let packsRemaining = draftPacksRemaining;
    let round = draftRound;

    if (remaining.length > 0) {
        const targetIndex =
            (((seatIndex + passDirection(round)) % seatCount) + seatCount) %
            seatCount;
        const target = nextSeats[targetIndex];
        if (!target.currentPack) {
            const { seat: stamped, update } = assignFreshPack(
                target,
                remaining,
                round,
                timerConfig,
                chooseBotPick,
                observePack
            );
            nextSeats[targetIndex] = stamped;
            if (update) timerUpdates.push(update);
        } else {
            nextSeats[targetIndex] = {
                ...target,
                packQueue: [...(target.packQueue ?? []), remaining],
            };
        }
    } else {
        packsRemaining -= 1;
    }

    // Dequeue the picking seat's own next pack, if one was already waiting.
    const seatAfterPass = nextSeats[seatIndex];
    if (
        !seatAfterPass.currentPack &&
        seatAfterPass.packQueue &&
        seatAfterPass.packQueue.length > 0
    ) {
        const [next, ...restQueue] = seatAfterPass.packQueue;
        const { seat: stamped, update } = assignFreshPack(
            { ...seatAfterPass, packQueue: restQueue },
            next,
            round,
            timerConfig,
            chooseBotPick,
            observePack
        );
        nextSeats[seatIndex] = stamped;
        if (update) timerUpdates.push(update);
    }

    let completed = false;
    if (packsRemaining === 0) {
        if (round < packSlots.length - 1) {
            round += 1;
            const packs = generateRoundPacks(
                seatCount,
                packSlots[round],
                getConfig,
                resolveCardMeta,
                eventSeed,
                round,
                packSlots.length,
                cubePool
            );
            nextSeats = nextSeats.map((s, i) => {
                const { seat: stamped, update } = assignFreshPack(
                    { ...s, packQueue: [] },
                    packs[i],
                    round,
                    timerConfig,
                    chooseBotPick,
                    observePack
                );
                if (update) timerUpdates.push(update);
                return stamped;
            });
            packsRemaining = seatCount;
        } else {
            completed = true;
        }
    }

    return {
        seats: nextSeats,
        draftRound: round,
        draftPacksRemaining: packsRemaining,
        completed,
        timerUpdates,
    };
}

/** Chooses which card a Bot Drafter seat picks from its `currentPack` (issue
 *  #1113, ADR 0054). Injected — like `GetBoosterConfig`/`ResolveCardMeta` —
 *  so this module stays decoupled from the concrete Pick Heuristic
 *  (`convex/limited/botDrafter.ts`'s `chooseBotPick`), which owns the actual
 *  scoring. Returns the `pickId` of the card to take from `pack`.
 *
 *  `packsSeen` is every pack this seat has been shown so far, oldest first,
 *  with `pack` itself as the last entry (ADR 0073 / issue #1609). Nothing
 *  reads it yet — Draft Signal reading is a later slice of PRD #1607 — but it
 *  is threaded now so the reader lands without touching every call site a
 *  second time. Today's history is what THIS run can account for (a mutation
 *  sees only the seats it is handed; a persisted per-seat seen-log is the
 *  Draft Signals slice's own change), never a fabricated one. */
export type ChooseBotPick = (
    seat: LimitedEventSeat,
    pack: readonly DraftPackCard[],
    packsSeen: readonly (readonly DraftPackCard[])[],
    /** The draft round `pack` is picked in: it fixes the passing direction the
     *  seat's persisted Draft Signal read (`seat.draftSignal`) is scored in.
     *  Defaults to round 0 for a caller with no Draft Signal to exercise. */
    round?: number
) => string;

/** Folds a pack a seat just received in `round` into its Draft Signal state
 *  (issue #3737). Injected like `ChooseBotPick`: the card facts and the
 *  expected shares come from registry-backed seams this module stays free of;
 *  the fold itself is the one `draftSignal.ts#observePack` the Draft Lab runs. */
export type ObservePack = (
    state: SeatSignalState,
    pack: readonly DraftPackCard[],
    round: number
) => SeatSignalState;

/** Result of running the pending Bot Drafter picks. */
export interface RunBotAutoPicksResult {
    seats: LimitedEventSeat[];
    draftRound: number;
    draftPacksRemaining: number;
    completed: boolean;
    /** Timer-on events only (issue #1114): every human seat that received a
     *  freshly-assigned `currentPack` as a side effect of a bot pick (e.g. a
     *  bot passes its leftover pack onto a human neighbor, or a bot pick
     *  empties the round and the next one deals straight into human seats
     *  too) — accumulated across every `applyPick` call this loop makes. */
    timerUpdates: SeatTimerUpdate[];
    /** `maxPicks` stopped the loop with an auto-driven Seat still holding a
     *  pack: the caller owes another run. Never true of an unbounded one. */
    picksPending: boolean;
}

/** Safety bound on the auto-pick loop below — comfortably above any real
 *  event's total pick count (8 seats × 3 rounds × a ~15-card Booster ≈ 360
 *  picks at the observed high end). Existing only so a future bug in the
 *  pass-direction/queue bookkeeping surfaces as a loud thrown error instead
 *  of a silent infinite loop hanging the mutation. */
const MAX_AUTO_PICK_ITERATIONS = 10_000;

/** An auto-driven Seat holding a pack: a pick no player will make. */
export function owesAutoPick(seat: LimitedEventSeat): boolean {
    return isAutoDrivenSeat(seat) && (seat.currentPack?.length ?? 0) > 0;
}

/** Runs every Bot Drafter seat's pick to exhaustion (PRD #1107 stories 8, 9,
 *  27: "a pack reaches a bot seat, the pick happens server-side... a draft
 *  never stalls waiting for missing humans"). Repeatedly finds ANY bot seat
 *  currently holding a non-empty `currentPack`, asks `chooseBotPick` which
 *  card it takes, and applies it via `applyPick` — exactly the same path a
 *  human `submitPick` drives, so a bot pick advances the queue/round/pass
 *  bookkeeping identically. Stops when no bot seat has a pack to pick from
 *  (every remaining pending pack, if any, belongs to a human seat waiting on
 *  a real player) or the draft completes.
 *
 *  Called once right after `startDraft` deals round 0 (so an all-bot or
 *  mixed-seat Draft never leaves a bot's very first pack sitting unpicked)
 *  and once after every human `submitPick` (a human's pick can pass a pack
 *  onto a bot seat, or empty the round and deal a fresh one straight into
 *  bot seats) — both call sites in `convex/limitedEvents.ts`.
 *
 *  `alreadyCompleted` carries forward the `completed` flag the caller's OWN
 *  `applyPick` call may already have produced (a human's pick can itself be
 *  the very last pick of the whole draft). Without it, a draft finishing on
 *  a human pick would have its `completed: true` silently dropped here: the
 *  loop below finds no bot with a pending pack (correctly — the draft is
 *  over) and would otherwise return `completed: false` regardless.
 *
 *  `maxPicks` bounds one call (issue #15273): with no human left to hold a
 *  pack, "to exhaustion" is the rest of the whole Draft. Splitting a run
 *  changes no pick: everything the loop reads is in the state it returns. */
export function runBotAutoPicks(
    seats: readonly LimitedEventSeat[],
    draftRound: number,
    draftPacksRemaining: number,
    packSlots: readonly string[],
    eventSeed: number,
    getConfig: GetBoosterConfig,
    resolveCardMeta: ResolveCardMeta,
    chooseBotPick: ChooseBotPick,
    alreadyCompleted = false,
    timerConfig?: TimerConfig,
    /** The draft's FROZEN cube pool, forwarded to every `applyPick` this loop
     *  drives — an all-bot cube table deals EVERY round inside this one call,
     *  so dropping it here would break the singleton invariant on its own. */
    cubePool?: readonly string[],
    /** Issue #3737: see `applyPick`. */
    observePack?: ObservePack,
    maxPicks = Infinity
): RunBotAutoPicksResult {
    let curSeats: readonly LimitedEventSeat[] = seats;
    let round = draftRound;
    let remaining = draftPacksRemaining;
    let completed = alreadyCompleted;
    const timerUpdates: SeatTimerUpdate[] = [];
    // Per-seat pack history for `ChooseBotPick`'s `packsSeen` (ADR 0073):
    // every pack this loop has shown a given seat, oldest first. Scoped to
    // this run — the only history a pure engine call can honestly account for
    // (a persisted cross-mutation seen-log is the Draft Signals slice's own
    // change). Unread by today's scorer; wired so the reader lands once.
    const packsSeenBySeat = new Map<number, (readonly DraftPackCard[])[]>();

    for (let i = 0; i < MAX_AUTO_PICK_ITERATIONS; i++) {
        if (completed || i >= maxPicks) break;
        const seatIndex = curSeats.findIndex(owesAutoPick);
        if (seatIndex === -1) break;

        const seat = curSeats[seatIndex];
        const pack = seat.currentPack!;
        const seen = packsSeenBySeat.get(seatIndex) ?? [];
        seen.push(pack);
        packsSeenBySeat.set(seatIndex, seen);
        const pickId = chooseBotPick(seat, pack, seen, round);
        const result = applyPick(
            curSeats,
            round,
            remaining,
            packSlots,
            seatIndex,
            pickId,
            eventSeed,
            getConfig,
            resolveCardMeta,
            timerConfig,
            cubePool,
            chooseBotPick,
            observePack
        );
        curSeats = result.seats;
        round = result.draftRound;
        remaining = result.draftPacksRemaining;
        completed = result.completed;
        timerUpdates.push(...result.timerUpdates);

        if (i === MAX_AUTO_PICK_ITERATIONS - 1) {
            throw new Error(
                "runBotAutoPicks: exceeded the auto-pick iteration bound — likely an infinite loop in pass/queue bookkeeping."
            );
        }
    }

    return {
        seats: [...curSeats],
        draftRound: round,
        draftPacksRemaining: remaining,
        completed,
        timerUpdates,
        picksPending: !completed && curSeats.some(owesAutoPick),
    };
}

/** {@link resolveAutoPickTimeout}'s result: the `pickId` to Auto-Pick with,
 *  plus whether it is an **Unattended Pick** (ADR 0095) — the seat chose
 *  nothing, so the Pool card it produces is marked until the seat's next
 *  hand-made Pick. `false` only for the Selected Card arm: the seat DID
 *  choose that card, the clock only committed it. */
export interface AutoPickResolution {
    pickId: string;
    unattended: boolean;
}

/** Checks whether a scheduled Auto-Pick timeout (issue #1114) is still valid
 *  to apply — the seq-based cancellation guard (see `SeatTimerUpdate`'s doc
 *  comment). Returns the resolution to Auto-Pick with, or `null` when the
 *  schedule is stale and must be a no-op:
 *
 *  - the seat no longer exists (out-of-range index — defensive only),
 *  - `expectedSeq` no longer matches the seat's LIVE `pickSeq` (a human pick,
 *    or an earlier Auto-Pick, already superseded this schedule),
 *  - the seat currently has nothing to pick from (should be unreachable
 *    given a matching `pickSeq`, but never assumed away), or
 *  - the seat is a Bot Drafter (defensive: bots are never scheduled, but a
 *    stray schedule must never auto-pick a seat nobody is late on).
 *
 *  ADR 0060 / issue #1249: once the schedule is confirmed live, the seat's
 *  **Selected Card** (`selectedPickId`, issue #1248 — a tentative,
 *  never-committed click) is honoured FIRST: "a player pre-selects the card
 *  they want and can walk away safely." It's re-validated against the LIVE
 *  `currentPack` rather than trusted blindly — a stale `selectedPickId` (the
 *  pack it named has since emptied/passed on with no fresher selection
 *  overwriting it — should be unreachable given the round/seat/index-scoped
 *  `pickId` format, but never assumed away) simply falls through to the
 *  heuristic exactly as if nothing were selected, instead of ever being
 *  force-applied to a pack that no longer contains it.
 *
 *  ADR 0095 (issue #2271): with no live selection, the seat's **Default
 *  Pick** (`defaultPickId`, stamped when the pack was assigned — see
 *  `assignFreshPack`) is honoured SECOND, re-validated against the LIVE
 *  `currentPack` on the same "never trusted blindly" discipline as the
 *  selection above. Only with NEITHER a live selection nor a live default
 *  does this fall back to a FRESH call to the SAME `chooseBotPick` a real Bot
 *  Drafter seat uses (PRD #1107 story 14 / PRD #1241 story 24: "an expired
 *  timer with nothing selected Auto-Picks with the bot engine, never
 *  randomly, never position-1") — a safety net for a stale/absent default,
 *  and the only arm a 1-card pack can reach (issue #2278 made those
 *  schedulable, and `assignFreshPack` stamps no default for them).
 *
 *  An Auto-Pick taken from a 1-card pack is NEVER marked unattended — there
 *  was no choice to deny the Seat. */
export function resolveAutoPickTimeout(
    seats: readonly LimitedEventSeat[],
    seatIndex: number,
    expectedSeq: number,
    chooseBotPick: ChooseBotPick,
    /** The draft round the seat's `currentPack` is picked in (issue #3737). */
    round = 0
): AutoPickResolution | null {
    const seat = seats[seatIndex];
    if (!seat || isAutoDrivenSeat(seat)) return null;
    if ((seat.pickSeq ?? 0) !== expectedSeq) return null;
    if (!seat.currentPack || seat.currentPack.length === 0) return null;

    if (
        seat.selectedPickId !== undefined &&
        seat.currentPack.some((c) => c.pickId === seat.selectedPickId)
    ) {
        return { pickId: seat.selectedPickId, unattended: false };
    }

    if (
        seat.defaultPickId !== undefined &&
        seat.currentPack.some((c) => c.pickId === seat.defaultPickId)
    ) {
        return { pickId: seat.defaultPickId, unattended: true };
    }

    // `packsSeen` (ADR 0073) is the one pack this timeout can account for —
    // the pack in front of the seat. Unread by today's scorer.
    return {
        pickId: chooseBotPick(
            seat,
            seat.currentPack,
            [seat.currentPack],
            round
        ),
        // A 1-card pack (schedulable since issue #2278, and stamped with no
        // Default Pick) denied the Seat nothing — there was one card and it
        // took it. Not an Unattended Pick.
        unattended: seat.currentPack.length > 1,
    };
}

/** Marks `poolIndex` as an Unattended Pick on `seatIndex` (ADR 0095, issue
 *  #2271) — appends to the seat's transient `unattendedPickIndices`. The
 *  mutation shell (`autoPickSeatTimeout`, `convex/limitedEvents.ts`) calls
 *  this only when {@link resolveAutoPickTimeout} resolved with
 *  `unattended: true`, with `poolIndex` the index `applyPick` is ABOUT to
 *  append to that seat's `pool` (its `pool.length` before the call). */
export function markUnattendedPick(
    seats: readonly LimitedEventSeat[],
    seatIndex: number,
    poolIndex: number
): LimitedEventSeat[] {
    return seats.map((seat, i) =>
        i === seatIndex
            ? {
                  ...seat,
                  unattendedPickIndices: [
                      ...(seat.unattendedPickIndices ?? []),
                      poolIndex,
                  ],
              }
            : seat
    );
}

/** Clears every Unattended Pick mark on `seatIndex` (ADR 0095, issue #2271)
 *  — the next hand-made Pick is the gesture that proves the seat is back at
 *  the table. Called by `submitPick`'s mutation shell for every real human
 *  Pick, regardless of whether that seat carried any marks — a no-op
 *  (returns the SAME array reference) when it didn't, so a plain Pick on an
 *  unmarked seat writes nothing extra. */
export function clearUnattendedPicks(
    seats: LimitedEventSeat[],
    seatIndex: number
): LimitedEventSeat[] {
    if (seats[seatIndex]?.unattendedPickIndices === undefined) return seats;
    return seats.map((seat, i) =>
        i === seatIndex ? { ...seat, unattendedPickIndices: undefined } : seat
    );
}
