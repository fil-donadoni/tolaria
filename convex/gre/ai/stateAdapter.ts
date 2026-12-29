// Adapts the bot's projected wire state into a GameState the GRE move enumerator
// can read (ADR 0000).
//
// The brain consumes `projectPublicState(state, seq, botId)` — the SAME wire
// projection a human client receives (criterion 5): the bot's own hand is
// visible, the opponent's hand is nulled, and libraries are reduced to a count.
// Slim card refs (`card: { id }`) are already structurally valid
// `CardInstanceState`s — the engine reads only `card.id`.
//
// Hands, like libraries, MUST be rebuilt to their wire LENGTH.
// This adapter used to `filter(c => c !== null)` the opponent's hand away, on
// the reasoning that `enumerateMoves` only reads the acting player's hand — but
// a hand's SIZE is public information (CR 402.2) and the engine reads it at
// every effect site the search walks through: `ctx.getHandSize` (The Rack,
// Storm World, Storm Seeker, Ivory Tower) and the Effect Script `count`'s
// `zone: "hand"` (Dark Suspicions). With the nulls dropped, both
// read 0 for any NON-VIEWER in a client-side engine run, and the sign of the
// error flips with who owns the card:
//   * bot controls Dark Suspicions → the human's hand reads 0, so the trigger
//     prices and simulates as a dead card;
//   * human controls it            → the HUMAN's hand (the subtrahend) reads 0,
//     so the bot simulates an inflated incoming life loss.
// Padding to the wire length with the same opaque placeholders the library path
// already uses restores the cardinality without inventing identities the bot may
// not see — the placeholder id resolves to no `CardDefinition`, so
// `getLegalActions` (`gre/rules.ts`, the PLACEHOLDER_CARD_ID guard) never
// surfaces one as a legal move even once a simulated turn makes it the acting
// player's hand. `determinize` then pools hand+library and re-deals at the same
// sizes, so the padded hand stays consistent across ISMCTS iterations.
//
// Libraries, however, MUST be rebuilt to their wire `count`.
// Enumeration ignores libraries, but the ISMCTS search SIMULATES the game
// forward — resolving draw spells, the draw step, AND fetch/tutor searches. A
// draw from an empty library trips the deck-out SBA (CR 704.5b) and returns a
// terminal win/loss, so the bot scored "force the opponent to draw"
// (Braingeyser) as a phantom lethal. Populating each library to its real count
// gives simulated draws a card to take; a genuinely-empty library (count 0)
// still decks out, preserving CR 704.5b.
//
// Deck knowledge — REAL identities, PER SEAT (generalising
// #1509). A seat's own deck content is public knowledge to its owner; only the
// ORDER is hidden (see `determinize`). The caller supplies a
// `DeckKnowledgeBySeat` — zero or more `{ playerId, cardIds }` entries, one per
// seat the search is allowed to know about. For a seat with an entry, that
// seat's library is rebuilt from the deck's real card identities minus the
// cards already visible in that seat's other zones — so a simulated
// fetch/tutor subtree searches the actual fetchable cards (`libraryTargetWorth`,
// the search-library candidate generator, #1429) instead of worthless
// placeholders. `determinize` shuffles those real identities every ISMCTS
// iteration, preserving the hidden ORDER.
//
// A seat with NO entry — the common case for every seat but the bot's own —
// keeps the placeholder path: opaque instances whose id resolves to no
// `CardDefinition`, so `getLegalActions` never surfaces them as legal moves
// even after a simulated draw puts one in hand. This blind mode is not a
// fallback to delete later: a level that does not know its opponent uses it on purpose.
//
// WHERE AN INFORMED OPPONENT'S IDENTITIES ACTUALLY COME FROM.
// Not from here. This adapter reconstructs a library only for a seat whose
// HAND it can read — in practice the bot's own. For any other informed seat it
// emits placeholders at the right counts and `determinize` samples both hidden
// zones together from the decklist's unseen remainder, once per ISMCTS
// iteration. The split matters: this function runs ONCE per decision and would
// have to commit to a single hand/library split, while the sampler re-draws
// every iteration, which is what makes the search reason over a DISTRIBUTION of
// opponent hands rather than one guess.

import type { CardInstanceState, GameState, PendingChoice } from "../state";
import {
    knowledgeFor,
    type DeckKnowledgeBySeat,
    type SeatDeckKnowledge,
} from "../deckKnowledge";
import { PLACEHOLDER_CARD_ID } from "../constants";
import { openPeekTopCount } from "../libraryKnownRuns";
import type {
    KnownLibraryCard,
    PublicGameState,
    PublicPlayer,
} from "../../gameProjections";
// The REGISTRY, not the `../../cards` barrel: the client's `@convex/cards`
// alias resolves to the registry alone, and this module is in the page's
// graph — the barrel would pull the catalogue in with it.
import { tryGetDefinition } from "../../cards/registry";
import { unescapeReservedFieldNames } from "../reservedFieldNames";

// The per-seat deck-knowledge type lives in the ENGINE
// (`convex/gre/deckKnowledge.ts`, issue #2789): `determinize` is a consumer
// too. Re-exported here so every existing import site keeps working, and so
// the adapter and the search can never drift onto two different shapes of the
// same fact.
export type { SeatDeckKnowledge, DeckKnowledgeBySeat };

/** One opaque hidden-zone instance — identity intentionally absent. The ZONE is
 *  part of the instance id so a player's hand placeholder and their library
 *  placeholder at the same index can never collide (instance ids key the
 *  search's choice candidates and dominance memo). */
function makePlaceholder(
    playerId: string,
    index: number,
    zone: "library" | "hand" = "library"
): CardInstanceState {
    return {
        id: `placeholder:${zone}:${playerId}:${index}`,
        card: { id: PLACEHOLDER_CARD_ID },
        controllerId: playerId,
        ownerId: playerId,
        zone,
        types: [],
        subtypes: [],
        staticAbilities: [],
        isTapped: false,
    };
}

/** Rebuild a player's hand to its WIRE LENGTH (issue #2006).
 *
 *  `projectPublicState` emits a non-viewer's hand as `null[]` — one null per
 *  card — so the LENGTH is the public hand size (CR 402.2) even though every
 *  identity is hidden. Visible entries (the viewer's own hand, and an
 *  opponent's hand exposed face-up by a live cross-player hand pick) pass
 *  through untouched; each null becomes an opaque placeholder, exactly as
 *  `makeLibraryPlaceholders` does for a hidden library. */
function rebuildHand(
    player: PublicPlayer,
    viewerId?: string
): CardInstanceState[] {
    // Issue #10436 — an OPPONENT hand card whose identity crossed the wire is
    // one this viewer has been shown (ADR 0026: a `knownTo` grant, a revealed
    // hand, a live cross-player hand pick). The projection strips the raw
    // `knownTo` (`slimCard`), so put the wire's own statement back in the
    // field `determinize` reads — as `overlayKnownLibraryCards` does for
    // `library.known[]` (issue #1524). Without it every ISMCTS world pooled
    // the shown cards with the library and the open pick saw none of them.
    // The viewer's own hand needs no stamp: `determinizeObserver` keeps it.
    const stamp = viewerId !== undefined && player.id !== viewerId;
    return player.hand.map((c, i) => {
        if (c === null) return makePlaceholder(player.id, i, "hand");
        const card = c as unknown as CardInstanceState;
        return stamp ? { ...card, knownTo: [viewerId] } : card;
    });
}

/** Build `count` opaque library instances for a player (no decklist known). */
export function makeLibraryPlaceholders(
    playerId: string,
    count: number
): CardInstanceState[] {
    const cards: CardInstanceState[] = [];
    for (let i = 0; i < count; i++) cards.push(makePlaceholder(playerId, i));
    return cards;
}

/** One real library instance, shaped exactly like an engine-native library card
 *  (`buildPlayerState`): characteristics hydrated from the definition so a
 *  simulated draw → cast reads a fully-formed card. */
function makeRealInstance(
    playerId: string,
    index: number,
    cardId: string
): CardInstanceState {
    const def = tryGetDefinition(cardId);
    return {
        id: `libcard:${playerId}:${index}`,
        card: { id: cardId },
        types: def?.types ?? [],
        subtypes: def?.subtypes ?? [],
        power: def?.power,
        toughness: def?.toughness,
        staticAbilities: def?.staticAbilities ?? [],
        controllerId: playerId,
        ownerId: playerId,
        zone: "library",
        isTapped: false,
    };
}

/** Decrement a card-id multiset by one; no-op if the id is absent (a token or a
 *  card that left the game isn't in the deck list). */
function removeOne(multiset: Map<string, number>, cardId: string): void {
    const n = multiset.get(cardId);
    if (n === undefined) return;
    if (n <= 1) multiset.delete(cardId);
    else multiset.set(cardId, n - 1);
}

/** The zones a seat's library is reconstructed against: every pile its own
 *  cards can be seen in, as the wire or a `GameState` holds them. A `null`
 *  or a placeholder in `hand` is a card whose identity is hidden. */
export type SeatZones = {
    id: string;
    hand: readonly (NamedCard | null)[];
    battlefield: readonly NamedCard[];
    graveyard: readonly NamedCard[];
    exile: readonly NamedCard[];
};

type NamedCard = { card: { id?: unknown } };

/** `CardInstanceState.card` is an open record: its id, or `""`, which no
 *  decklist holds. */
function cardIdOf(c: NamedCard): string {
    return String(c.card.id ?? "");
}

/** Reconstruct a player's library from its real decklist (issue #1509): the
 *  deck multiset minus every card the bot can already see it holds elsewhere
 *  (hand, battlefield, graveyard, exile, and its own cards on the stack). The
 *  remainder — the cards still in the library — is emitted as real instances,
 *  truncated or padded with placeholders to the wire `count` so the deck-out
 *  SBA (CR 704.5b) stays exact even when deck accounting drifts (mulliganed
 *  cards, tokens, cards that left the game). Order is irrelevant here —
 *  `determinize` reshuffles every ISMCTS iteration.
 *
 *  A SEAT WITH HIDDEN HAND CARDS GETS NO RECONSTRUCTION AT ALL (issue #2789,
 *  carried forward from the #2788 review). The subtraction below can only
 *  remove hand entries it can SEE. That is exact for the bot's own seat, whose
 *  hand is visible, and unsound for every other: a non-viewer's hand arrives as
 *  `null[]`, so none of it comes off the decklist and the leftover multiset
 *  still contains the very cards that seat is holding. Truncating that
 *  multiset to `count` then PINS specific identities into library slots on
 *  nothing better than decklist order — and the bot can "draw" a card its
 *  opponent has in hand.
 *
 *  Trimming by the hidden-hand COUNT does not repair this: in a consistent game
 *  the leftover is already exactly `hand + library` cards, so the trim removes
 *  the same number the truncation would have and the surviving identities are
 *  unchanged. The error is about WHICH cards, not how many.
 *
 *  So the honest answer is to decline: the seat keeps opaque placeholders, and
 *  the identities come from `determinize`, which SAMPLES hand and library
 *  together from the unseen remainder every ISMCTS iteration instead of
 *  committing to one arbitrary split here. `library.count` is preserved either
 *  way, so the deck-out SBA (CR 704.5b) is unaffected. The symptom this
 *  replaces was silent — nothing threw, and the count always reconciled.
 *
 *  Exported because a Playbook entry's rebuilt position owes its deciding
 *  seat this same library (`playbook/rebuiltLibrary.ts`). */
export function makeRealLibrary(
    stack: readonly (NamedCard & { ownerId: string })[],
    player: SeatZones,
    count: number,
    deckCardIds: readonly string[]
): CardInstanceState[] {
    // Deck as a card-id multiset.
    const remaining = new Map<string, number>();
    for (let j = 0; j < deckCardIds.length; j++) {
        const id = deckCardIds[j];
        remaining.set(id, (remaining.get(id) ?? 0) + 1);
    }

    // Subtract the bot-owned cards already visible outside the library.
    let hiddenHandCards = 0;
    const cList = player.hand;
    for (let j = 0; j < cList.length; j++) {
        const c = cList[j];
        if (c && c.card.id !== PLACEHOLDER_CARD_ID) {
            removeOne(remaining, cardIdOf(c));
        } else hiddenHandCards++;
    }
    const cList2 = player.battlefield;
    for (let j = 0; j < cList2.length; j++) {
        const c = cList2[j];
        removeOne(remaining, cardIdOf(c));
    }
    const cList3 = player.graveyard;
    for (let j = 0; j < cList3.length; j++) {
        const c = cList3[j];
        removeOne(remaining, cardIdOf(c));
    }
    const cList4 = player.exile;
    for (let j = 0; j < cList4.length; j++) {
        const c = cList4[j];
        removeOne(remaining, cardIdOf(c));
    }
    const itemList = stack;
    for (let j = 0; j < itemList.length; j++) {
        const item = itemList[j];
        if (item.ownerId === player.id) removeOne(remaining, cardIdOf(item));
    }

    // The remainder is the library content. Emit real instances up to `count`,
    // then pad with placeholders (or truncate) so length === count exactly.
    const realIds: string[] = [];
    remaining.forEach((n, id) => {
        for (let i = 0; i < n; i++) realIds.push(id);
    });

    const cards: CardInstanceState[] = [];
    // Any hidden hand card makes every surviving identity a guess (see the
    // header note) — decline the reconstruction and let `determinize` sample.
    const take = hiddenHandCards > 0 ? 0 : Math.min(realIds.length, count);
    for (let i = 0; i < take; i++) {
        cards.push(makeRealInstance(player.id, i, realIds[i]));
    }
    for (let i = take; i < count; i++) {
        cards.push(makePlaceholder(player.id, i));
    }
    return cards;
}

/** ADR 0026 — overlay the library identities the WIRE already told this viewer
 *  about (`PublicLibrary.known[]`: each entry is a card the projection decided
 *  the viewer legitimately sees, at its top-relative `index`) onto a rebuilt
 *  library, replacing the placeholder / deck-reconstruction guess at that slot.
 *
 *  Without this, every rebuild path above throws the reveal away and the bot
 *  searches a library whose known positions hold cards it can plainly see are
 *  something else. The channel is mechanism-agnostic on purpose: it carries a
 *  scry/Brainstorm-kept top card and the CR 401.5 continuous top reveal (Goblin
 *  Spy, issue #1095) alike — the adapter does not need to know which.
 *
 *  SWAP, never STAMP — the invariant a length check does not catch. For the
 *  bot's OWN library, `makeRealLibrary` has already emitted a faithful multiset
 *  of the cards still in the deck; its ORDER is meaningless (`Map` insertion
 *  order, reshuffled by `determinize` anyway) but its CONTENTS are not.
 *  Overwriting the slot at a known index would duplicate the revealed card and
 *  delete whatever the reconstruction had there — deck `[Mountain, Forest,
 *  Island]` with Island revealed on top becomes `[Island, Forest, Island]`: a
 *  phantom the bot can draw, and a real card it never can. So when the known
 *  card is found elsewhere in the rebuilt library, the two slots EXCHANGE
 *  occupants and the multiset is preserved exactly.
 *
 *  When no donor slot holds that card id, the library is the OPAQUE kind
 *  (placeholders padded to the wire `count` — an opponent's library, or a
 *  deck-accounting remainder): its occupants carry no multiset meaning, so the
 *  placeholder is simply replaced. Either way length is unchanged (out-of-range
 *  indices are ignored), so the deck-out SBA count (CR 704.5b) stays exact.
 *
 *  Identities are hydrated from the definition exactly like `makeRealInstance`,
 *  and the wire instance's own id is kept so a move naming that card round-trips
 *  to a server whose ids match.
 *
 *  RESTORING `knownTo` (issue #1524). ADR 0026 strips raw `knownTo` before
 *  anything crosses the wire, so a rehydrated state carries no per-card record
 *  of what the bot knows — and `determinize` reshuffled the whole library every
 *  ISMCTS iteration, throwing away exactly the knowledge this overlay had just
 *  restored (the bot forgot a card it had scryed to the top one action ago).
 *  Every entry in `known[]` IS the projection's own statement that `viewerId`
 *  legitimately knows this card at this index, so stamping it back onto the
 *  overlaid instance, identity and position, hands `determinize` the SAME
 *  authority rather than a second parallel derivation: it re-derives the known
 *  indices with `knownLibraryIndices`, the very function the projection emitted
 *  `known[]` with, and pins them.
 *
 *  `viewerId` is optional because most callers of `projectedToGameState` only
 *  ENUMERATE (owed-input gates, `shouldThink`) and never determinize; omitted,
 *  the overlay behaves exactly as it did before this existed. */
function overlayKnownLibraryCards(
    library: CardInstanceState[],
    player: PublicPlayer,
    viewerId?: string,
    headChoice?: PendingChoice
): CardInstanceState[] {
    const wireKnown = Array.isArray(player.library)
        ? undefined
        : player.library.known;
    // Issue #2996 — the SECOND wire channel carrying identities this viewer is
    // entitled to at known positions: `libraryPeek`, the looked-at TOP N of an
    // open scry / surveil / Explore / Impulse choice, in top order
    // (`exposeLibraryPeek`, `gameProjections.ts`). It is a separate field from
    // `library.known[]` because the engine-side grant only happens when the
    // choice is APPLIED, so nothing has stamped `knownTo` yet — but the chooser
    // is looking at the cards right now, and the search is about to decide
    // which of them to keep. Left out, the Worker rebuilt those slots from
    // placeholders / the deck remainder, so the candidate generator priced
    // cards that are not there and submitted ids the server rejects.
    //
    // HOW MANY of those entries are a TOP RUN is `openPeekTopCount`'s
    // question, and it is asked here rather than answered again: the field is
    // also emitted for `reorder-library`, `divide-piles` and `pick-pile`,
    // whose payload is the DIVIDER's pile order — not library order — so
    // mapping entry `i` to index `i` for those would write cards into slots
    // they do not occupy and then stamp `knownTo` on the lie (PR review
    // finding 4). Sharing the engine's derivation is also what keeps this from
    // becoming a third parallel answer to "what does this viewer know", which
    // is the drift `libraryKnownRuns.ts` exists to prevent.
    //
    // A search narrowed to the library's top cards (CR 701.23f) is the same
    // case on the `librarySearch` channel. Only its chooser is sent that field,
    // so its presence names the viewer for the callers that pass none.
    const looker =
        viewerId ?? (player.librarySearch ? headChoice?.playerId : undefined);
    const peekTop =
        looker === undefined
            ? 0
            : openPeekTopCount(headChoice, player.id, looker);
    const peek: KnownLibraryCard[] = (
        player.librarySearch ??
        player.libraryPeek ??
        []
    )
        .slice(0, peekTop)
        .map((card, index): KnownLibraryCard => ({ index, card }));
    // Peek entries WIN at a colliding index. Concatenating two sources can
    // produce two entries for the same slot (the CR 401.5 continuous top
    // reveal makes index 0 known while a peek covers it), and the swap logic
    // below guards donor selection but not overwrite — so a second entry for
    // an already-resolved slot would exchange a card that genuinely belongs in
    // the top run for one from deeper in the library. Deduplicating by index
    // restores the "one entry per index" property the original code got for
    // free from a single source.
    const peekIndices = new Set(peek.map((e) => e.index));
    const known = (wireKnown ?? [])
        .filter((e) => !peekIndices.has(e.index))
        .concat(peek);
    return overlayKnownCards(library, known, viewerId);
}

/** The swap itself: each `known` card put at its index of `library`, by the
 *  rules above. */
export function overlayKnownCards(
    library: CardInstanceState[],
    known: readonly KnownLibraryCard[],
    viewerId?: string
): CardInstanceState[] {
    if (known.length === 0) return library;
    const out = library.slice();
    // Slots already resolved to a known card — never raided for a donor, or an
    // earlier entry's placement would be undone by a later one.
    const pinned = new Set<number>();
    for (let k = 0; k < known.length; k++) {
        const entry = known[k];
        const index = entry.index;
        if (index < 0 || index >= out.length) continue;
        const cardId = entry.card.card.id;
        if (out[index].card.id !== cardId) {
            // Find this card elsewhere in the rebuilt library and exchange the
            // two slots, so nothing is duplicated and nothing is lost.
            const donor = out.findIndex(
                (c, j) => j !== index && !pinned.has(j) && c.card.id === cardId
            );
            // No donor → opaque/placeholder library, nothing to preserve.
            if (donor >= 0) out[donor] = out[index];
        }
        const def = tryGetDefinition(cardId);
        out[index] = {
            ...entry.card,
            types: def?.types ?? entry.card.types ?? [],
            subtypes: def?.subtypes ?? entry.card.subtypes ?? [],
            power: def?.power ?? entry.card.power,
            toughness: def?.toughness ?? entry.card.toughness,
            staticAbilities:
                def?.staticAbilities ?? entry.card.staticAbilities ?? [],
            zone: "library",
            // The wire's own statement of what this viewer knows, put back in
            // the fields the engine already understands (issue #1524): the
            // record, because the entry may sit at any depth (ADR 0026).
            ...(viewerId !== undefined
                ? {
                      knownTo: [viewerId],
                      libraryPositionKnownTo: [viewerId],
                  }
                : {}),
        } as CardInstanceState;
        pinned.add(index);
    }
    return out;
}

/** The whole library of a player ordering the one they have just remade
 *  (`PendingChoice.remadeLibrarySize`): the peek shows every card of it, so it
 *  is taken as the library itself, with the real instance ids the submitted
 *  order must name. `undefined` for any other peek, which shows only part. */
function remadeLibraryPeek(
    player: PublicPlayer,
    headChoice: PendingChoice | undefined
): CardInstanceState[] | undefined {
    if (
        headChoice?.kind !== "reorder-library" ||
        headChoice.remadeLibrarySize === undefined ||
        player.libraryPeek?.length !== player.library.count
    )
        return undefined;
    return player.libraryPeek;
}

/** Rehydrate a bot-viewpoint `PublicGameState` into a `GameState` for
 *  enumeration and ISMCTS search. Each seat named in `deckKnowledge` has its
 *  library rebuilt with real card identities (issue #1509, generalised to
 *  per-seat by #2788); every other seat's library rebuilds to its wire count
 *  with opaque placeholders. Pure; returns a shallow structural view (no deep
 *  copy needed — enumeration never mutates, and search clones first).
 *
 *  `viewerId` names the seat `state` was PROJECTED FOR. Supply it on any path
 *  that goes on to SEARCH: it is what lets the wire's `library.known[]` become
 *  a `knownTo` stamp again, so `determinize` keeps the positions this viewer
 *  legitimately knows instead of reshuffling them away every ISMCTS iteration
 *  (issue #1524). Omit it on the enumerate-only paths (`shouldThink`, the
 *  owed-input gates), which never determinize and are byte-identical without
 *  it. */
export function projectedToGameState(
    wire: PublicGameState,
    deckKnowledge?: DeckKnowledgeBySeat,
    viewerId?: string
): GameState {
    // The projection escaped every `$`-led key (an Op body's `capture`
    // record) for Convex; the engine reads the authored names.
    const state = unescapeReservedFieldNames(wire);
    return {
        ...state,
        players: state.players.map((p) => ({
            ...p,
            // Rebuild to the wire LENGTH: a hand's SIZE is public (CR 402.2)
            // and every hand-size read in the engine goes through this pile
            // (issue #2006 — see the header note).
            hand: rebuildHand(p, viewerId),
            // Library contents are hidden on the wire, but the simulated draw
            // step / draw spells / fetch searches need cards to take. Rebuild
            // to the wire count.
            //
            // EXCEPTION: while a `search-library` choice is live,
            // the projection legitimately exposes the searched pile face-up to
            // the chooser (`librarySearch`, CR 401.4 / 701.23) — the same field
            // the human's picker renders. The search decides that choice at the
            // root now, and its candidate moves name library INSTANCE IDS the
            // server must recognise, so the real revealed cards MUST win: opaque
            // placeholders (or fabricated deck-reconstruction ids) would yield a
            // submission of ids the server rejects forever. `librarySearch`
            // therefore takes precedence over the deck-knowledge reconstruction.
            //
            // Otherwise (per seat): rebuild to the
            // wire count with THIS seat's known decklist for real identities
            // where we have one, opaque placeholders otherwise, so simulated
            // draws/fetches valuate real cards instead of blanks.
            //
            // Either way, the identities the wire ALREADY revealed to this
            // viewer (`library.known[]` — a scry-kept top card, or the CR 401.5
            // continuous top reveal, issue #1095) are overlaid onto the result
            // at their exact indices, so the bot never searches a top card it
            // can plainly see is a different card.
            //
            // A NARROWED search (`searchTopCount`, CR 701.23f) exposes only the
            // top cards: they are overlaid the same way, so the library keeps
            // its real size.
            library:
                (state.pendingChoices?.[0]?.searchTopCount === undefined
                    ? p.librarySearch
                    : undefined) ??
                remadeLibraryPeek(
                    p,
                    state.pendingChoices?.[0] as PendingChoice | undefined
                ) ??
                overlayKnownLibraryCards(
                    (() => {
                        const cardIds = knowledgeFor(deckKnowledge, p.id);
                        return cardIds
                            ? makeRealLibrary(
                                  state.stack,
                                  p,
                                  p.library.count,
                                  cardIds
                              )
                            : makeLibraryPlaceholders(p.id, p.library.count);
                    })(),
                    p,
                    viewerId,
                    state.pendingChoices?.[0] as PendingChoice | undefined
                ),
            // CR 400.11a — the viewer's OWN outside-the-game holder rides the
            // `...p` spread (the projection sends it to its owner alone).
            // A chooser picking from ANOTHER seat's pool (a controlled cast)
            // sees only that pick's candidates (`outsideGamePeek`), and the
            // search's pick names THOSE ids, so they become the pool — minus
            // the companion, which `outsideGamePool` already adds from the
            // public slot. Absent otherwise: hidden, not empty.
            ...(p.outsideGame === undefined && p.outsideGamePeek
                ? {
                      outsideGame: p.outsideGamePeek.filter(
                          (c) => c.id !== p.companion?.instance.id
                      ),
                  }
                : {}),
        })),
        stack: state.stack,
        // CR 613 (ADR 0082, PRD #2064 S5) — the Continuous Effects Registry.
        // Restated rather than left to the `...state` spread above, which
        // already carries it, for the reason the projection restates it: the
        // client-side engine run this adapter feeds is DEFINED against this
        // field. Every CR 613 layer derives from it (S2-S4), so a rebuild that
        // dropped it would run `deriveLayer6` over an empty registry and lose
        // every granted and every removed keyword — the bot would enumerate
        // moves for a board that does not exist, and no suite would go red.
        // A field nothing names is a field the next reducer edit drops
        // silently; that is the recurring bug class this file's header already
        // records for `attachedTo` / `counters`.
        continuousEffects: state.continuousEffects,
    } as unknown as GameState;
}
