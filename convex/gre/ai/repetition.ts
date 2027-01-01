/**
 * Position repetition — the Bot's memory of where it has already stood
 * (issue #3590).
 *
 * THE CLASS. An optional loop (CR 104.4b makes only a MANDATORY one a draw,
 * and CR 733.5 never forces a player out of an optional one) is a sequence of
 * the Bot's own decisions that returns the game to a position it has already
 * occupied, with no progress. The search cannot see that: every search starts
 * from a single `GameState`, and two visits of the same position carry the
 * SAME feature vector under every evaluation term by construction — the
 * history is not in the state. So no `evaluate` term and no fitted weight can
 * ever separate "loop again" from "loop for the first time"; the axis is the
 * decision history, and it has to be handed in.
 *
 * THE RULE. A loop is the SAME action, taken again in the same step, that
 * bought nothing since the last time. So the history maps (phase, move) — one
 * turn at a time — to the seat's PROGRESS when it took that move: its
 * `materialMargin`, plus the spell count while a storm card could read it
 * (CR 702.40). When the seat decides again at a priority node in that step, a
 * move it already took there is denied unless it has made progress since —
 * a strictly better margin, or more spells for a storm payoff
 * (`searchWithTrace`). A loop that drains the opponent a point per lap is a loop
 * toward a win, and it is allowed to finish. `pass` is never denied and the
 * deny-set never empties the move list, so each no-progress repeat strictly
 * shrinks a finite set.
 *
 * WHY NOT "THE SAME POSITION". An exact position repeat was the first design,
 * and the Tier 1 smoke outgrew it twice. A Parallax Wave exiling opposing
 * Goblins with enters triggers, then itself, hands the opponent a tutor or a
 * token on every lap, so the whole position never repeats. The same loop run
 * in response to those triggers grows the STACK every lap, so even the seat's
 * own side never repeats. In both the seat takes the identical action again,
 * in the same step, no better off — and that is what is keyed. Everything the
 * opponent's side or the stack does is judged through the margin: a lap that
 * helped the opponent reads as no progress; a lap that hurt them is progress.
 *
 * PROGRESS IS WHAT HAS RESOLVED. The margin is read with the stack set
 * aside. Nothing below the top of the stack resolves until all players pass
 * in succession (CR 405.5), so a lap run ABOVE waiting objects can leave one
 * more of its own enters triggers there each time round: a creature cast for
 * free under a cast permission, its enters ability still pending when the
 * next lap starts. The evaluator credits a pending enters ability at its value
 * (`etbAbilitiesInFlight`, `evaluate.ts`), so every lap read as progress
 * while nothing had happened yet, and the lap ran on for as long as its cost
 * could be paid. With the stack set aside, a payoff counts once it has
 * resolved: a seat that wants it passes, lets it resolve, and may then take
 * the move again.
 *
 * THE OTHER EXIT. A cost-free "may" answered yes can be a lap too:
 * two seats copying a self-copying discard spell at each other with empty hands
 * never reach a priority node they could pass at, and nothing else ends the
 * chain. There the decline is the floor `pass` is at a priority node. The margin
 * rule is the wrong test for a yes, though: a seat paying the same punisher twice
 * in a step is no better off and is right to pay, and a chain link that costs both
 * sides two cards leaves the margin flat while still costing the opponent cards. So
 * a yes is keyed by the exact position it was given in, and only a return to
 * that very position denies it.
 *
 * BELOW THE ROOT. A playout decides for both seats and meets the
 * same loops, so `rollout` keeps a history of its own per seat, empty where the
 * playout starts, and drops a repeat by the same rule (`withoutRepeats`).
 * Without it a free loop ran to the rollout's ply cap: the playout was scored
 * in the middle of a step, never at its horizon, and one decision cost minutes.
 *
 * Nothing here names a card: the Parallax Wave refill under Opalescence and an
 * Aluren creature bounce are the same shape to this module.
 *
 * WHAT A POSITION IS — `positionFingerprint`, what a blade `revisit` walk must
 * return to. The `GameState`, canonically serialised, minus:
 *   * the bookkeeping `dominance.ts` already treats as "changed nothing"
 *     (allocator cursors, lazy layer memos, the rng cursor, per-turn
 *     activation and trigger tallies);
 *   * wire bookkeeping a projected state carries (`seq`, bumped by every save
 *     — live play fingerprints the projection, and a history keyed on `seq`
 *     would never match a second time);
 *   * the per-turn TALLIES a loop lap bumps (`lifeGainedThisTurn`,
 *     `deathsThisTurn`, `drawnThisTurn`, …) and exile-bundle ids.
 * Battlefield, hand and exile are compared as sets; everything else in order.
 * `priorityPlayerId` / `passCount` are KEPT, unlike in `dominance.ts`: a pass
 * with one pass banked resolves the stack, a pass with none hands priority
 * over.
 *
 * THE TRADE, stated rather than hidden. An UNLISTED field is compared, so a new
 * `GameState` field can only hide a repetition (the loop survives, as it did
 * before this module). An IGNORED tally is the other direction: a lap whose
 * ONLY change is that tally reads as a repeat, and its move is denied. That is
 * the point for an Aluren bounce, whose lap changes nothing but the spell
 * count — and it would be wrong wherever something READS the tally. The one
 * such reader this engine has for the spell count is storm (CR 702.40), so
 * while any storm card is in a hand, on the battlefield or on the stack the
 * spell counts are part of the position again. Gravestorm (CR 702.69) stands on
 * the same footing for the graveyard tally: a sacrifice lap that changes nothing
 * else still raises its copies. The other tallies have no loop that pays off
 * through them today; a card that makes one pay off belongs here too.
 *
 * Determinism: a pure function of the state and the history the caller hands
 * in. The history is plain data (strings and arrays), so it survives the
 * Worker's structured-clone hop.
 */

import type { GameState } from "../state";
import { materialMargin } from "../evaluate";
import type { Move } from "../moves";
import {
    IGNORED_INSTANCE_KEYS,
    IGNORED_MOVER_PLAYER_KEYS,
    IGNORED_PLAYER_KEYS,
    IGNORED_STATE_KEYS,
} from "./dominance";

/** Kept in a position even though `dominance.ts` ignores them — see the module
 *  header: who holds priority and how many passes are banked change what a
 *  pass does. */
const KEPT_PRIORITY_KEYS: ReadonlySet<string> = new Set([
    "priorityPlayerId",
    "passCount",
]);

/** Fields a PROJECTED state carries that the engine's own state does not, and
 *  which move on every save without the game moving. */
const WIRE_STATE_KEYS = ["seq"] as const;

/** What the search stamps on its own root for an informed seat (`searchWithTrace`):
 *  what the seat knows about a decklist, never where the game stands. The history
 *  is recorded on the unstamped root, so keeping it would split one position in
 *  two (issue #3657). */
const SEARCH_STAMP_KEYS = ["deckColorKnowledge"] as const;

/** Game-level tallies a loop lap bumps without changing the board. */
const TALLY_STATE_KEYS = [
    "deathsThisTurn",
    "permanentsToGraveyardThisTurn",
    "lifeGainedThisTurn",
    "damageDealtToPlayerThisTurn",
    "artifactDamageToPlayerThisTurn",
    "creatureAttackedThisTurn",
    "controlChangedThisTurn",
    // Last-known information cache written by every departure — a lookup
    // table, not a game fact of its own.
    "lastKnownCopiable",
] as const;

/** Player-level tallies, stripped for EVERY player (a loop can be run by
 *  either seat), on top of the mover keys `dominance.ts` already ignores. */
const TALLY_PLAYER_KEYS = [
    "spellsWarpedThisTurn",
    "equipActivationsThisTurn",
    "spellColorsCastThisTurn",
    "spellRecordsCastThisTurn",
    "drawnThisTurn",
    "leftGraveyardThisTurn",
    "cardsPutIntoGraveyardThisTurn",
    "cardsDiscardedThisTurn",
    "nontokenCreaturesToGraveyardThisTurn",
    "creaturesDiedUnderControlThisTurn",
    "creaturesExiledUnderControlThisTurn",
    "sacrificedThisTurn",
    "enteredUnderControlThisTurn",
    "permanentYouControlledLeftThisTurn",
    "lastDrawnCardId",
] as const;

/** The spell-count tally, restored to the position while a storm card could
 *  read it (see the module header). Same name at game and player level. */
const SPELL_COUNT_KEY = "spellsCastThisTurn";

/** The storm keyword id (CR 702.40), as the Mechanics Registry names it. */
const STORM_KEYWORD = "storm";

/** The graveyard tally, restored to the position while a gravestorm card could
 *  read it (see the module header). */
const GRAVEYARD_TALLY_KEY = "permanentsToGraveyardThisTurn";

/** The gravestorm keyword id (CR 702.69), as the Mechanics Registry names it. */
const GRAVESTORM_KEYWORD = "gravestorm";

type IgnoreSets = {
    state: ReadonlySet<string>;
    player: ReadonlySet<string>;
};

function ignoreSets(
    keepSpellCount: boolean,
    keepGraveyardTally: boolean
): IgnoreSets {
    const drop = (k: string) =>
        KEPT_PRIORITY_KEYS.has(k) ||
        (keepSpellCount && k === SPELL_COUNT_KEY) ||
        (keepGraveyardTally && k === GRAVEYARD_TALLY_KEY);
    return {
        state: new Set(
            [
                ...IGNORED_STATE_KEYS,
                ...WIRE_STATE_KEYS,
                ...SEARCH_STAMP_KEYS,
                ...TALLY_STATE_KEYS,
            ].filter((k) => !drop(k))
        ),
        player: new Set(
            [
                ...IGNORED_MOVER_PLAYER_KEYS,
                ...IGNORED_PLAYER_KEYS,
                ...TALLY_PLAYER_KEYS,
            ].filter((k) => !drop(k))
        ),
    };
}

const IGNORE_DEFAULT = ignoreSets(false, false);
const IGNORE_WITH_SPELL_COUNT = ignoreSets(true, false);
const IGNORE_WITH_GRAVEYARD_TALLY = ignoreSets(false, true);
const IGNORE_WITH_BOTH = ignoreSets(true, true);
const IGNORED_INSTANCE: ReadonlySet<string> = new Set(IGNORED_INSTANCE_KEYS);

/** Zones with no meaningful order (CR 403.1 battlefield, 402.1 hand, 406.1
 *  exile), compared as sets. The library (CR 401.1) and the stack (CR 405.2)
 *  are ordered and compared as sequences; so is the graveyard, the fail-closed
 *  side. */
const UNORDERED_ZONE_KEYS: ReadonlySet<string> = new Set([
    "battlefield",
    "hand",
    "exile",
]);

function hasKeyword(item: unknown, keyword: string): boolean {
    const abilities = (item as { staticAbilities?: unknown }).staticAbilities;
    return Array.isArray(abilities) && abilities.includes(keyword);
}

/** Does a card with `keyword` sit in a hand, on the battlefield or on the stack? */
function keywordIsInReach(state: GameState, keyword: string): boolean {
    const carries = (item: unknown) => hasKeyword(item, keyword);
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        if (player.hand.some(carries) || player.battlefield.some(carries)) {
            return true;
        }
    }
    return state.stack.some(carries);
}

/** Is anything in a position to read the spell count (CR 702.40)? */
function spellCountIsRead(state: GameState): boolean {
    return keywordIsInReach(state, STORM_KEYWORD);
}

/** Is anything in a position to read the graveyard tally (CR 702.69)? */
function graveyardTallyIsRead(state: GameState): boolean {
    return keywordIsInReach(state, GRAVESTORM_KEYWORD);
}

function ignoreSetsFor(state: GameState): IgnoreSets {
    const spells = spellCountIsRead(state);
    if (graveyardTallyIsRead(state)) {
        return spells ? IGNORE_WITH_BOTH : IGNORE_WITH_GRAVEYARD_TALLY;
    }
    return spells ? IGNORE_WITH_SPELL_COUNT : IGNORE_DEFAULT;
}

/** Canonical JSON: sorted keys, `undefined` dropped, a card DEFINITION
 *  reference (the `card` field) lowered to its id. `ignore` strips keys at the
 *  object it is applied to, and rides down into arrays of the same records. */
function canonical(
    value: unknown,
    ignore: ReadonlySet<string> | null,
    sets: IgnoreSets,
    out: string[]
): void {
    if (value === null || typeof value !== "object") {
        if (value === undefined || typeof value === "function") {
            out.push("null");
        } else {
            out.push(JSON.stringify(value));
        }
        return;
    }
    if (Array.isArray(value)) {
        out.push("[");
        value.forEach((v, i) => {
            if (i > 0) out.push(",");
            canonical(v, ignore, sets, out);
        });
        out.push("]");
        return;
    }
    const obj = value as Record<string, unknown>;
    out.push("{");
    let first = true;
    const keyList = Object.keys(obj).sort();
    for (let j = 0; j < keyList.length; j++) {
        const key = keyList[j];
        const v = obj[key];
        if (v === undefined || typeof v === "function") continue;
        if (ignore?.has(key)) continue;
        if (!first) out.push(",");
        first = false;
        out.push(JSON.stringify(key), ":");
        if (key === "card" && v !== null && typeof v === "object") {
            out.push(JSON.stringify((v as { id?: unknown }).id ?? null));
        } else if (UNORDERED_ZONE_KEYS.has(key) && Array.isArray(v)) {
            // A zone whose order is no part of the game: an object that
            // leaves and returns is appended at the END, so the same set of
            // permanents in another order is the same position.
            const items = v.map((item) => {
                const part: string[] = [];
                canonical(item, IGNORED_INSTANCE, sets, part);
                return part.join("");
            });
            out.push("[", items.sort().join(","), "]");
        } else {
            // Every nested object may be a card instance (zones, stack items,
            // attachments), so the instance ignore list rides down the tree.
            canonical(v, IGNORED_INSTANCE, sets, out);
        }
    }
    out.push("}");
}

/** cyrb53 — a fast, well-mixed 53-bit string hash. Two seeds give ~106 bits,
 *  so the history stores a short key instead of a whole serialised state. */
function cyrb53(str: string, seed: number): string {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
    h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
    h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** An exile-and-return bundle's own `id` comes from the instance allocator
 *  (`allocInstanceId`), whose cursor is already bookkeeping: the same card
 *  exiled by the same source on a later lap is the same held exile under a
 *  fresh number. Everything else about the bundle — source, host, owner,
 *  attachments, noted counters — stays part of the position. */
function withoutBundleIds(held: unknown): unknown {
    if (!Array.isArray(held)) return held;
    return held.map((b) =>
        b !== null && typeof b === "object" ? { ...b, id: undefined } : b
    );
}

/** A spell copy's `id` comes from the same allocator, so the copy a chain puts
 *  on the stack on a later lap is the same object under a fresh number. A real
 *  card's id is its identity and stays. */
function withoutCopyStackIds(stack: GameState["stack"]): unknown {
    return stack.map((item) =>
        item.isCopy ? { ...item, id: undefined } : item
    );
}

/** The head choice of a suspended copy names that same allocator number. */
function withoutCopyStackRefs(state: GameState): unknown {
    const copies = new Set(
        state.stack.filter((item) => item.isCopy).map((item) => item.id)
    );
    return state.pendingChoices?.map((choice) =>
        copies.has(choice.stackItemId)
            ? { ...choice, stackItemId: undefined }
            : choice
    );
}

/** What `key` of the state contributes to the position. */
function positionField(state: GameState, key: string, value: unknown): unknown {
    if (key === "exileHeld") return withoutBundleIds(value);
    if (key === "stack") return withoutCopyStackIds(state.stack);
    if (key === "pendingChoices") return withoutCopyStackRefs(state);
    return value;
}

function fingerprintOf(state: GameState): string {
    const sets = ignoreSetsFor(state);
    const out: string[] = [];
    const top = state as unknown as Record<string, unknown>;
    out.push("{");
    let first = true;
    const keyList = Object.keys(top).sort();
    for (let i = 0; i < keyList.length; i++) {
        const key = keyList[i];
        const v = top[key];
        if (v === undefined || sets.state.has(key)) continue;
        if (!first) out.push(",");
        first = false;
        out.push(JSON.stringify(key), ":");
        canonical(
            positionField(state, key, v),
            key === "players" ? sets.player : IGNORED_INSTANCE,
            sets,
            out
        );
    }
    out.push("}");
    const text = out.join("");
    return `${cyrb53(text, 1)}-${cyrb53(text, 2)}`;
}

/** The WHOLE position key of `state`: equal for two states that differ only in
 *  bookkeeping (see the module header), different otherwise. What a blade
 *  `revisit` walk must return to. */
export function positionFingerprint(state: GameState): string {
    return fingerprintOf(state);
}

/** A margin strictly better than the recorded one by more than this is
 *  progress. Floating-point slack only: every real change moves the margin by
 *  a whole weight. */
const PROGRESS_EPS = 1e-9;

/** The seat's progress at the moment it took a move in a step. */
export type RepetitionEntry = {
    /** The seat's `materialMargin` with the stack set aside. */
    margin: number;
    /** The seat's spell count this turn while a storm card could read it
     *  (CR 702.40); 0 otherwise. */
    spells: number;
    /** The table's graveyard tally, 0 unless a gravestorm card could read it. */
    permanentsToGraveyard: number;
};

/** The Bot's decision history for one seat: step-and-move key → the progress
 *  it had when it last took that move there. Plain data so it crosses
 *  `postMessage`. Scoped to one turn — an entry from an earlier turn is
 *  dropped rather than carried. */
export type RepetitionHistory = {
    turn: number;
    chosen: Record<string, RepetitionEntry>;
};

export function emptyRepetitionHistory(): RepetitionHistory {
    return { turn: -1, chosen: {} };
}

/** The same key the search's root layer uses for its own moves
 *  (`moveKey`, `search.ts`) — kept local so this module does not import the
 *  search. */
export function repetitionMoveKey(move: Move): string {
    return JSON.stringify(move);
}

/** Separates the step from the move key; never part of a JSON move. */
const STEP_SEPARATOR = "\u0000";

/** A move that leaves an optional loop: `pass` at a priority node, the decline
 *  of an optional cost mid-resolution. Never remembered, never denied. */
export function isLoopExit(move: Move): boolean {
    return move.kind === "pass" || (move.kind === "may-pay" && !move.accept);
}

/** The key `move` is remembered under when taken at `state`. A may-pay yes
 *  carries the position it was given in (see the module header); every other
 *  move is its bare `repetitionMoveKey`. */
export function repetitionKeyAt(state: GameState, move: Move): string {
    const key = repetitionMoveKey(move);
    return move.kind === "may-pay"
        ? `${key}${STEP_SEPARATOR}${fingerprintOf(state)}`
        : key;
}

function stepPrefix(state: GameState): string {
    return `${state.phase}${STEP_SEPARATOR}`;
}

/** The seat's margin with the stack set aside: what the position HOLDS, not
 *  what still waits to resolve (see "PROGRESS IS WHAT HAS RESOLVED" in the
 *  module header). */
function settledMargin(state: GameState, seatId: string): number {
    return state.stack.length === 0
        ? materialMargin(state, seatId)
        : materialMargin({ ...state, stack: [] }, seatId);
}

function progressOf(state: GameState, seatId: string): RepetitionEntry {
    const seat = state.players.find((p) => p.id === seatId);
    return {
        margin: settledMargin(state, seatId),
        spells: spellCountIsRead(state) ? (seat?.spellsCastThisTurn ?? 0) : 0,
        permanentsToGraveyard: graveyardTallyIsRead(state)
            ? (state.permanentsToGraveyardThisTurn ?? 0)
            : 0,
    };
}

function madeProgress(now: RepetitionEntry, then: RepetitionEntry): boolean {
    return (
        now.margin > then.margin + PROGRESS_EPS ||
        now.spells > then.spells ||
        now.permanentsToGraveyard > then.permanentsToGraveyard
    );
}

/** Record that `seatId` took `move` at `state`. Returns the updated history (a
 *  new object — the caller's value is never mutated). An entry is written the
 *  first time the move is taken in this step, and rewritten whenever it is
 *  taken again after progress; a loop exit is never remembered, since it is
 *  never denied. */
export function recordRepetition(
    history: RepetitionHistory | undefined,
    state: GameState,
    seatId: string,
    move: Move
): RepetitionHistory {
    const base =
        history && history.turn === state.turn
            ? history
            : { turn: state.turn, chosen: {} };
    if (isLoopExit(move)) return base;
    const key = stepPrefix(state) + repetitionKeyAt(state, move);
    const now = progressOf(state, seatId);
    const prior = base.chosen[key];
    if (prior && !madeProgress(now, prior)) return base;
    return { turn: base.turn, chosen: { ...base.chosen, [key]: now } };
}

/** The move keys `seatId` already took in `state`'s step with no progress
 *  since — the moves that would only repeat the lap. Empty for a new step, a
 *  history from another turn, or once the seat has made progress. */
export function repeatedMoveKeys(
    history: RepetitionHistory | undefined,
    state: GameState,
    seatId: string
): ReadonlySet<string> {
    if (!history || history.turn !== state.turn) return EMPTY;
    const prefix = stepPrefix(state);
    let now: RepetitionEntry | undefined;
    const out = new Set<string>();
    const entries2 = Object.entries(history.chosen);
    for (let i = 0; i < entries2.length; i++) {
        const [key, entry] = entries2[i];
        if (!key.startsWith(prefix)) continue;
        now ??= progressOf(state, seatId);
        if (!madeProgress(now, entry)) out.add(key.slice(prefix.length));
    }
    return out.size > 0 ? out : EMPTY;
}

const EMPTY: ReadonlySet<string> = new Set();

/** `moves` without the ones that would only run `seatId`'s lap again. The same
 *  array when nothing is dropped, and never empty.
 *
 *  Only where a loop exit is on offer (`pass` at a priority node, the decline
 *  of a may-pay, issue #3657): a mandatory choice offers no way out of a loop,
 *  and forcing a different answer there would trade a correct answer for a
 *  worse one without stopping anything. */
export function withoutRepeats(
    moves: Move[],
    history: RepetitionHistory | undefined,
    state: GameState,
    seatId: string
): Move[] {
    if (!history || history.turn !== state.turn) return moves;
    if (!moves.some(isLoopExit)) return moves;
    // The seat's progress costs an evaluation, and a playout asks at every ply:
    // read it only once a move on offer was already taken in this step.
    const prefix = stepPrefix(state);
    const taken = (m: Move) =>
        !isLoopExit(m) &&
        history.chosen[prefix + repetitionKeyAt(state, m)] !== undefined;
    if (!moves.some(taken)) return moves;
    const repeated = repeatedMoveKeys(history, state, seatId);
    if (repeated.size === 0) return moves;
    const kept = moves.filter(
        (m) => isLoopExit(m) || !repeated.has(repetitionKeyAt(state, m))
    );
    return kept.length < moves.length ? kept : moves;
}
