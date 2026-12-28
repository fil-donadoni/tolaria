// A Move's identity ACROSS TWO BUILDS of the same position (issue #3483).
//
// `search.ts`'s `moveKey` is the structural key WITHIN one build: it embeds
// every field verbatim, instance ids included, which is exactly right for a
// tree node and exactly wrong for comparing a live decision against the same
// position rebuilt from a `ScenarioSpec`. Two builds allocate different ids,
// so `moveKey` never agrees across them.
//
// The verdict lowering used to compare through `describeMove` instead, on the
// stated grounds that the describer's sentence was "the only vocabulary they
// share". It is not a shared vocabulary: the describer is a function built to
// be READ BY A HUMAN, and a human sentence names the player — so a decision
// targeting a player rendered "→ Mr bambury (P1)" on the live board and
// "→ Blade P2" on the rebuild, and the guard refused a position it had
// captured perfectly. The player name was the first symptom, not the bug: any
// per-world fact the describer reaches for is a further instance of it.
//
// So the comparison gets its own key, built from coordinates the rebuild
// reproduces deterministically from the spec and nothing else:
//
//  - a PLAYER is its seat index RELATIVE to the seat being judged — 0 for the
//    decider, 1..n for the others in turn order. Not a name, and not a binary
//    you/opponent role: two seats is what the product ships, but a relative
//    index costs nothing extra and stays unambiguous if a third ever exists,
//    so nothing here has to be fenced off above two players.
//  - a CARD INSTANCE is its card DEFINITION id — the same swap
//    `priorityMoveKey` makes for a hand-sourced id, for the same reason it
//    gives: "the invariant that actually identifies the semantic move".
//  - a GRANTED ABILITY instance (`grant-N`, off a per-GAME counter) is the
//    template it references: `sourceCardId` + `abilityId`. Nothing else could
//    work — a live game that has made three grants says `grant-4` where the
//    rebuild says `grant-1`, so every `activate-granted-ability` would refuse
//    for ever (PR review).
//  - everything else travels verbatim (the move kind, an ability id, a chosen
//    mode, an X, a named card, a boolean).
//
// OBJECTS BECOME SORTED PAIRS, never objects. Two reasons, both measured in PR
// review, and both specific to `declare-attackers`' `attackTargets` — the one
// Move field whose KEYS are instance ids. (1) Instance ids are bare integer
// strings (`allocInstanceId`), and both JS and `JSON.stringify` emit
// integer-like keys in ascending NUMERIC order whatever the insertion order
// was — so the serialised order followed each build's own id numbering and the
// same attack keyed two ways. (2) Writing `out[subst(key)] = …` silently
// overwrote when two keys canonicalised alike, so "both Bears attack the
// planeswalker" and "one attacks it, one goes to the face" collapsed to ONE
// key — two semantically different moves, indistinguishable. A sorted array of
// `[key, value]` pairs fixes the order and keeps the cardinality.
//
// FAIL-CLOSED, deliberately: a string this module cannot place — an id whose
// instance is in no zone, an instance whose `card` carries no definition id —
// is left exactly as it is. The two sides then disagree and the caller refuses
// the position, which is the safe direction. Substituting a shared "unknown"
// marker would make them AGREE on a fact neither established.
//
// Two interchangeable candidates — the same play on two copies of the same
// card — produce the same key, because card identity is all either side has
// (issue #3139 is where structural state equality up to isomorphism would
// live). That symmetry is wanted: blocking one Goblin Guide or the other is one
// move. What it must NOT erase is CO-REFERENCE inside one move: "both blockers
// on the same Guide" and "one blocker on each Guide" are two plays, and with a
// bare definition id each they keyed alike and were merged. So
// when ONE move names two or more distinct handles sharing a token, each of
// them is written `<token>~<n>`, numbered by a CANONICAL LABELLING — see
// `coReferenceKey`. A token named by one handle only stays bare, so every key
// of a move without such a pair is exactly what it was before. ARRAY order is
// semantic and left alone: `tapPlan` and a `resolution-choice`'s
// `cardInstanceIds` are ordered payloads, so sorting them would discard a real
// difference.
//
// A Move's `targets` is the one array that is partly a SET: the picks of one
// symmetric target group ("exile up to X target cards from graveyards") are
// the same announcement in any order. This file cannot tell where one group
// ends and the next begins — only the enumerator holds the requirement list —
// so the order is fixed at the SOURCE instead: `moves.ts`
// arranges each symmetric group's picks with {@link canonicalTargetOrderer},
// in the same coordinates this key is written in, and the key then reads one
// order on both builds. An ORDERED group (CR 601.2c, kicked Jilt) keeps every
// arrangement as its own move and is never re-sorted.

import type { GameState } from "./state";
import type { Move } from "./moves";

/** Prefix for a canonicalised player id. */
const SEAT = "seat#";
/** Prefix for a canonicalised card instance id. */
const CARD = "card#";
/** Prefix for a canonicalised granted-ability instance id. */
const GRANT = "grant#";

/**
 * Every player id in `state`, keyed to its seat index RELATIVE to `deciderId`
 * — 0 for the decider itself, then 1..n round the seat order (which is turn
 * order).
 *
 * Empty when `deciderId` is not a seat in `state`: there is no relative frame
 * to express, and an absolute index would be a different coordinate system
 * wearing the same name.
 */
export function relativeSeatIndexes(
    state: GameState,
    deciderId: string
): Map<string, number> {
    const seats = new Map<string, number>();
    const decider = state.players.findIndex((p) => p.id === deciderId);
    if (decider < 0) return seats;
    const count = state.players.length;
    state.players.forEach((player, index) => {
        seats.set(player.id, (index - decider + count) % count);
    });
    return seats;
}

/**
 * A canonical token per per-world HANDLE `state` holds: `card#<definition id>`
 * for a card instance, `grant#<source card>:<ability>` for a granted ability.
 *
 * EVERY place a card instance can sit is walked, not only the five zones a
 * Move usually names. A handle left out of this map is left verbatim, which is
 * the safe direction for one side — but if both sides happened to allocate the
 * SAME integer for DIFFERENT cards in a zone nobody walked, they would AGREE
 * wrongly, and that is the one failure this file cannot afford (PR review).
 */
function handleTokens(state: GameState): Map<string, string> {
    const tokens = new Map<string, string>();
    const take = (instance: { id: string; card: Record<string, unknown> }) => {
        // `CardInstanceState.card` is documented as a definition REFERENCE
        // whose only readable field is `id` (`gre/state.ts`). A legacy fixture
        // that inlines metadata without one is left unresolved rather than
        // keyed off something engine code is told not to read.
        const definitionId = (instance.card as { id?: string }).id;
        if (definitionId) tokens.set(instance.id, `${CARD}${definitionId}`);
    };
    const playerList = state.players;
    for (let i = 0; i < playerList.length; i++) {
        const player = playerList[i];
        const zoneList = [
            player.battlefield,
            player.hand,
            player.graveyard,
            player.exile,
            player.library,
        ];
        for (let j = 0; j < zoneList.length; j++) {
            const zone = zoneList[j];
            for (let k = 0; k < zone.length; k++) {
                const instance = zone[k];
                take(instance);
            }
        }
        // CR 702.139a — the companion slot holds a real instance.
        if (player.companion) take(player.companion.instance);
        // CR 400.11a — and so does every card owned outside the game, which a
        // cast or a land play may name while such a play is allowed.
        (player.outsideGame ?? []).forEach(take);
        const grantList = player.grantedAbilities ?? [];
        for (let j = 0; j < grantList.length; j++) {
            const grant = grantList[j];
            // CR 113.1b — `grant-N` comes off `GameState.nextGrantSeq`, a
            // per-GAME counter, so it is pure per-world noise. The template the
            // grant references is what identifies it on both sides.
            tokens.set(
                grant.id,
                `${GRANT}${grant.sourceCardId}:${grant.abilityId}`
            );
        }
    }
    const itemList = state.stack;
    for (let i = 0; i < itemList.length; i++) {
        const item = itemList[i];
        take(item);
    }
    // CR 614.12a (ADR 0100) — an entry parked mid-flight is off every zone.
    const stagedList = state.stagedEntries ?? [];
    for (let i = 0; i < stagedList.length; i++) {
        const staged = stagedList[i];
        take(staged.card);
    }
    // CR 702.26 — a phased-out bundle is off the battlefield but still real.
    const bundleList = state.phasedOut ?? [];
    for (let i = 0; i < bundleList.length; i++) {
        const bundle = bundleList[i];
        const instanceList = bundle.cards;
        for (let j = 0; j < instanceList.length; j++) {
            const instance = instanceList[j];
            take(instance);
        }
    }
    return tokens;
}

/** Replace one string with its canonical coordinate, or leave it alone. */
function substitution(
    state: GameState,
    deciderId: string
): (value: string) => string {
    return substitutionOver(
        relativeSeatIndexes(state, deciderId),
        handleTokens(state)
    );
}

function substitutionOver(
    seats: Map<string, number>,
    handles: Map<string, string>
): (value: string) => string {
    return (value) => {
        const seat = seats.get(value);
        if (seat !== undefined) return `${SEAT}${seat}`;
        return handles.get(value) ?? value;
    };
}

/** A `choiceId` is minted by the site that raised the choice, and some embed
 *  a per-world handle as their trailing `-` segment (`order-top-<stack item>`,
 *  `cleanup-discard-<player>`), so the same choice keys differently on two
 *  builds unless that segment is substituted too.
 *
 *  Only two tails are read as handles: the move's OWN `stackItemId`, and a
 *  seat. A bare instance id is never guessed at: instance ids are small
 *  integers, and many choiceIds end in a loop counter (`…-pick-${i}`) that
 *  would then name whichever card each build numbered `i`. Seats are taken
 *  at the LONGEST resolving suffix, so a player id that itself holds a `-`
 *  (a solo seat, `<user>-p1`) is taken whole. Anything else is left verbatim
 *  — fail-closed, like every other string. */
function embeddedHandle(
    value: string,
    stackItemId: unknown,
    subst: (s: string) => string
): string {
    const whole = subst(value);
    if (whole !== value) return whole;
    if (
        typeof stackItemId === "string" &&
        stackItemId !== "" &&
        value.endsWith(`-${stackItemId}`)
    ) {
        return `${value.slice(0, -stackItemId.length)}${subst(stackItemId)}`;
    }
    for (let cut = value.indexOf("-"); cut !== -1; ) {
        const canonical = subst(value.slice(cut + 1));
        if (canonical.startsWith(SEAT)) {
            return `${value.slice(0, cut + 1)}${canonical}`;
        }
        cut = value.indexOf("-", cut + 1);
    }
    return value;
}

/** Deep-walk `value`, substituting every string — object KEYS included, which
 *  is what `declare-attackers`' `attackTargets` record needs (its keys are
 *  attacker ids). Generic on purpose: a Move kind added tomorrow is
 *  canonicalised without editing this file, which is the one property a
 *  per-kind switch could not have.
 *
 *  An object becomes a SORTED ARRAY OF PAIRS — see this file's header for the
 *  two failures that made both halves of that necessary. Sorted by the whole
 *  serialised pair, not by its key: two entries whose keys canonicalise alike
 *  are kept, and only a total order on the pair puts them in the same sequence
 *  on both sides. */
function canonicalise(value: unknown, subst: (s: string) => string): unknown {
    if (typeof value === "string") return subst(value);
    if (Array.isArray(value)) return value.map((v) => canonicalise(v, subst));
    if (value !== null && typeof value === "object") {
        return Object.entries(value)
            .map(([key, inner]): [string, unknown] => [
                subst(key),
                key === "choiceId" && typeof inner === "string"
                    ? embeddedHandle(
                          inner,
                          (value as { stackItemId?: unknown }).stackItemId,
                          subst
                      )
                    : canonicalise(inner, subst),
            ])
            .map((pair): [string, [string, unknown]] => [
                JSON.stringify(pair),
                pair,
            ])
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([, pair]) => pair);
    }
    return value;
}

/**
 * The key that identifies `move` as a SEMANTIC move, independent of which
 * build of the position produced it.
 *
 * `deciderId` is the seat the move belongs to; player ids are expressed
 * relative to it, so the same play keys identically on a live board and on
 * that board rebuilt from its `ScenarioSpec`.
 *
 * Field ORDER is inherited from the move object, exactly as `moveKey`
 * inherits it: both sides are built by the same enumerator, so the same kind
 * of move always lays its fields out the same way.
 */
export function canonicalMoveKey(
    move: Move,
    state: GameState,
    deciderId: string
): string {
    return canonicalMoveKeyer(state, deciderId)(move);
}

/**
 * {@link canonicalMoveKey} for MANY moves of one position: the seat and handle
 * maps are walked once, not once per move. What a capped enumeration window
 * sorts its candidates by (`moves.ts`' mode-combination ledger), so the moves
 * it keeps are the same on a live board and on that board rebuilt from its
 * spec.
 */
export function canonicalMoveKeyer(
    state: GameState,
    deciderId: string
): (move: Move) => string {
    const handles = handleTokens(state);
    const subst = substitutionOver(
        relativeSeatIndexes(state, deciderId),
        handles
    );
    return (move) =>
        coReferenceKey(
            abstractOptionAnswers(
                enteringHandle(move, state, subst),
                state,
                subst
            ),
            subst,
            handles
        );
}

/** CR 614.12a — an "as it enters" choice's id embeds the ENTERING card's
 *  instance id (`as-enters-<id>-<kind>`), which no tail rule of
 *  {@link embeddedHandle} reads: it is neither the move's stack item (there
 *  is none) nor a seat. The open choice itself names that card
 *  (`asEntersCardId`), so that one segment is substituted by its handle, and
 *  nothing is guessed. */
function enteringHandle(
    move: Move,
    state: GameState,
    subst: (s: string) => string
): Move {
    if (move.kind !== "resolution-choice") return move;
    const entering = (state.pendingChoices ?? []).find(
        (choice) =>
            choice.choiceId === move.choiceId &&
            choice.stackItemId === move.stackItemId
    )?.asEntersCardId;
    if (entering === undefined) return move;
    const segment = `-${entering}-`;
    const at = move.choiceId.indexOf(segment);
    if (at === -1) return move;
    return {
        ...move,
        choiceId: `${move.choiceId.slice(0, at + 1)}${subst(entering)}${move.choiceId.slice(at + segment.length - 1)}`,
    };
}

/** Joins a token shared by several handles of one move to its ordinal. */
const NTH = "~";

/** How many complete labellings {@link coReferenceKey} may compare before it
 *  settles for the smallest seen. Ties that survive the greedy step below are
 *  rare (they need two entries of one object whose keys canonicalise alike);
 *  the bound only stops a pathological move from going factorial. Past it the
 *  key is still deterministic on each build, and if two builds then disagree
 *  the lowering refuses the position — the fail-closed direction. */
const LABELLING_BUDGET = 64;

/**
 * The canonical key of `move`, keeping CO-REFERENCE (issue #12177).
 *
 * Every handle whose token is shared with another DISTINCT handle of the same
 * move is written `<token>~<n>`. The numbering has to be the same on two
 * builds that allocated the handles differently, so it is a canonical
 * labelling, never "in the order the ids happen to sit":
 *
 *  1. render the move with every unnumbered shared handle as `<token>~?`;
 *  2. the class to number next is the one whose `~?` comes FIRST in that
 *     rendering — a fact of the rendering, which never shows a handle;
 *  3. try the next ordinal on each unnumbered handle of the class, render
 *     each, and keep the handles whose rendering is SMALLEST;
 *  4. one survivor: number it and go on. Several: they tie on everything the
 *     key can see so far, so each is followed to the end and the smallest
 *     complete key wins.
 *
 * Every decision reads only the rendering, so a build that numbered the copies
 * the other way round makes the same decisions on the mirrored handles and
 * reaches the same key. Objects re-sort at every render
 * ({@link canonicalise}), which is what lets a numbered handle pull its own
 * entry ahead of a tied twin and break the tie for the next class.
 */
function coReferenceKey(
    move: Move,
    subst: (value: string) => string,
    handles: Map<string, string>
): string {
    const shared = sharedHandleClasses(move, handles);
    if (shared.size === 0) return JSON.stringify(canonicalise(move, subst));

    const render = (labels: Map<string, number>): string =>
        JSON.stringify(
            canonicalise(move, (value) => {
                const token = handles.get(value);
                if (token === undefined || !shared.has(token)) {
                    return subst(value);
                }
                return `${token}${NTH}${labels.get(value) ?? "?"}`;
            })
        );
    const nextClass = (text: string): string | undefined => {
        let first: string | undefined;
        let at = Infinity;
        shared.forEach((_, token) => {
            const index = text.indexOf(JSON.stringify(`${token}${NTH}?`));
            if (index !== -1 && index < at) {
                at = index;
                first = token;
            }
        });
        return first;
    };

    let best: string | undefined;
    let leaves = 0;
    const search = (labels: Map<string, number>, text: string): void => {
        const token = nextClass(text);
        if (token === undefined) {
            leaves++;
            if (best === undefined || text < best) best = text;
            return;
        }
        const members = shared.get(token)!;
        const ordinal = members.filter((h) => labels.has(h)).length;
        let smallest: string | undefined;
        let ties: [Map<string, number>, string][] = [];
        for (let i = 0; i < members.length; i++) {
            const handle = members[i];
            if (labels.has(handle)) continue;
            const next = new Map(labels).set(handle, ordinal);
            const rendered = render(next);
            if (smallest === undefined || rendered < smallest) {
                smallest = rendered;
                ties = [[next, rendered]];
            } else if (rendered === smallest) {
                ties.push([next, rendered]);
            }
        }
        for (let i = 0; i < ties.length; i++) {
            if (best !== undefined && leaves >= LABELLING_BUDGET) return;
            search(ties[i][0], ties[i][1]);
        }
    };
    const none = new Map<string, number>();
    search(none, render(none));
    return best!;
}

/** The tokens that `move` names through two or more DISTINCT handles, each
 *  with those handles. A token named through one handle — however many times
 *  — is not here: it needs no number to say "the same one". */
function sharedHandleClasses(
    move: Move,
    handles: Map<string, string>
): Map<string, string[]> {
    const byToken = new Map<string, Set<string>>();
    const note = (value: string) => {
        const token = handles.get(value);
        if (token === undefined) return;
        const set = byToken.get(token) ?? new Set<string>();
        set.add(value);
        byToken.set(token, set);
    };
    const walk = (value: unknown): void => {
        if (typeof value === "string") note(value);
        else if (Array.isArray(value)) value.forEach(walk);
        else if (value !== null && typeof value === "object") {
            const entries = Object.entries(value);
            for (let i = 0; i < entries.length; i++) {
                note(entries[i][0]);
                walk(entries[i][1]);
            }
        }
    };
    walk(move);
    const shared = new Map<string, string[]>();
    byToken.forEach((set, token) => {
        if (set.size > 1) shared.set(token, [...set]);
    });
    return shared;
}

/**
 * CR 601.2c (issue #11151) — arranges the picks of ONE symmetric target group
 * in the frame {@link canonicalMoveKey} keys in: by each pick's canonical
 * coordinates (relative seat, card definition id), never by the board walk's
 * absolute `players[]` index and zone position. Two builds of the same
 * position then announce the same SET in the same order, so the same
 * announcement keys alike on both.
 *
 * The maps are walked lazily, on the first group that needs arranging, and
 * once per orderer: a board whose groups all take one target pays nothing.
 * Picks whose coordinates tie are interchangeable to the key (they
 * canonicalise to the same token), so the stable sort's tie order cannot make
 * two builds disagree.
 */
export function canonicalTargetOrderer(
    state: GameState,
    deciderId: string
): <T>(picks: readonly T[]) => T[] {
    let keyOf: ((pick: unknown) => string) | undefined;
    return <T>(picks: readonly T[]): T[] => {
        if (keyOf === undefined) {
            const subst = substitution(state, deciderId);
            keyOf = (pick) => JSON.stringify(canonicalise(pick, subst));
        }
        const key = keyOf;
        return picks
            .map((pick): [string, T] => [key(pick), pick])
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([, pick]) => pick);
    };
}

/** Prefix for an answer to an abstract-option choice, keyed by its label. */
const OPTION = "option#";

/**
 * A `resolution-choice` answering a choice that carries `options` submits
 * option ids, which are abstract tokens minted by the raising site — "0".."3"
 * for "pay any amount" (CR 107.14) — not zone members. Read through the handle
 * map they collide with whichever card instance a build numbered "1", so the
 * same answer keys two ways on two builds. Each answer is keyed by its option
 * LABEL instead, the world-independent half of the option. An id that is a
 * seat stays an id (the seat substitution already places it, and a label
 * naming a player would carry a per-build nickname). An id the open choice
 * does not list is left verbatim — fail-closed.
 */
function abstractOptionAnswers(
    move: Move,
    state: GameState,
    subst: (s: string) => string
): Move {
    if (move.kind !== "resolution-choice") return move;
    const pending = (state.pendingChoices ?? []).find(
        (choice) =>
            choice.stackItemId === move.stackItemId &&
            choice.step === move.step &&
            choice.choiceId === move.choiceId
    );
    const options = pending?.options;
    if (!options) return move;
    return {
        ...move,
        cardInstanceIds: move.cardInstanceIds.map((id) => {
            if (subst(id).startsWith(SEAT)) return id;
            const option = options.find((o) => o.id === id);
            return option ? `${OPTION}${option.label}` : id;
        }),
    };
}
