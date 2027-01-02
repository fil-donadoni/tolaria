// The libraries of a rebuilt Playbook entry (issue #13934): a Scenario Spec
// carries a library as a count at most, and the builder fills it with basic
// lands. The deciding seat's is replaced by the one the live Bot reads there
// (`../stateAdapter`, the one authority): its recorded decklist minus its own
// cards seen in the other zones and on the stack.
//
// SIZE. The one the position states (`libraryCount`, plus the cards the spec
// places). A position that states none gets what is left of the list — its
// cards that are nowhere else — which is the size the library had in play;
// the builder's own 53 is the size of its filler deck, not of the seat's.
//
// ORDER. The decklist's, copies together, as the adapter's: it says nothing
// of the real order, which the seat does not know.
//
// PLACED CARDS. A library card the spec names, or a setup step put there,
// keeps its instance and its depth, counted from the nearer end of the pile.
//
// THE OTHER SEAT gets opaque cards at the size it has, as the adapter gives a
// seat with a hidden hand: its list, even when recorded, is not read here (the
// adapter reads one when that hand is empty or fully shown). The entry does
// not state the size its library had in play, so the builder's stands.

import type { KnownLibraryCard } from "../../../gameProjections";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import { isSpellStackItem } from "../../constants";
import { knowledgeFor, type DeckKnowledgeBySeat } from "../../deckKnowledge";
import type { CardInstanceState, GameState, PlayerState } from "../../state";
import { buildPositionFromSpec } from "../blade/build";
import { seatPlayerId } from "../blade/matcher";
import type { BladeSetupStep } from "../blade/types";
import {
    makeLibraryPlaceholders,
    makeRealLibrary,
    overlayKnownCards,
} from "../stateAdapter";

/** `state`, rebuilt from `position`, with both libraries as the live adapter
 *  would give them to `seatId`; unchanged when `deckKnowledge` holds no list
 *  for that seat. Pure. */
export function withRebuiltLibraries(
    state: GameState,
    position: { spec: ScenarioSpec; setup?: BladeSetupStep[] },
    seatId: string,
    deckKnowledge: DeckKnowledgeBySeat | undefined
): GameState {
    const deckCardIds = knowledgeFor(deckKnowledge, seatId);
    if (!deckCardIds) return state;
    const filler = fillerIds(position);
    const stated = position.spec.libraryCount !== undefined;
    return {
        ...state,
        players: state.players.map((p) => {
            const own = p.id === seatId;
            const count =
                own && !stated
                    ? cardsLeftOf(state, p, deckCardIds.length)
                    : p.library.length;
            const library = own
                ? makeRealLibrary(state.stack, p, count, deckCardIds)
                : makeLibraryPlaceholders(p.id, count);
            return {
                ...p,
                library: overlayKnownCards(
                    library,
                    placedCards(p.library, filler, count)
                ),
            };
        }),
    };
}

/** `state`, built from `position`, with each library at the size it had in play
 *  for a seat whose decklist is in `decklists`: what is left of the list. For a
 *  READER of the board (the Judge's text), so the cards keep their instances
 *  and only filler is taken out or added, in the middle of the pile: a card the
 *  position places, or an open look at either end, keeps its depth. Unchanged
 *  where the position states the size (`libraryCount`) or names the whole
 *  library (`namedLibrary`), and for a seat with no list. Pure. */
export function withCountedLibraries(
    state: GameState,
    position: { spec: ScenarioSpec; setup?: BladeSetupStep[] },
    decklists: readonly { playerId: string; cards: readonly string[] }[]
): GameState {
    const { spec } = position;
    if (spec.libraryCount !== undefined || decklists.length === 0) return state;
    const named = new Set(
        (["me", "opp"] as const)
            .filter((seat) => spec.namedLibrary?.[seat])
            .map((seat) => seatPlayerId(state, seat))
    );
    const filler = fillerIds(position);
    return {
        ...state,
        players: state.players.map((p) => {
            const list = decklists.find((d) => d.playerId === p.id);
            if (!list || named.has(p.id)) return p;
            const count = cardsLeftOf(state, p, list.cards.length);
            return { ...p, library: resizedLibrary(p.library, filler, count) };
        }),
    };
}

/** `library` brought to `count` cards by its filler alone, the deepest first. */
function resizedLibrary(
    library: readonly CardInstanceState[],
    filler: ReadonlySet<string> | undefined,
    count: number
): CardInstanceState[] {
    const depth = (i: number) => Math.min(i, library.length - 1 - i);
    const fillerIndexes = library
        .map((_, i) => i)
        .filter((i) => !filler || filler.has(library[i].id))
        .sort((a, b) => depth(b) - depth(a));
    const missing = count - library.length;
    if (missing <= 0) {
        const cut = new Set(fillerIndexes.slice(0, -missing));
        return library.filter((_, i) => !cut.has(i));
    }
    const out = library.slice();
    if (fillerIndexes.length === 0) return out;
    const [middle] = fillerIndexes;
    const added = Array.from({ length: missing }, (_, i) => ({
        ...library[middle],
        id: `${library[middle].id}+${i + 1}`,
    }));
    out.splice(middle, 0, ...added);
    return out;
}

/** The instance ids of the builder's filler: it seeds the libraries before
 *  anything the spec places, so an empty board at the same `libraryCount`
 *  allocates the same ones. Undefined when nothing else can be in a library. */
function fillerIds(position: {
    spec: ScenarioSpec;
    setup?: BladeSetupStep[];
}): Set<string> | undefined {
    const { spec, setup } = position;
    if (!setup?.length && !spec.cards.some((c) => c.zone === "library")) {
        return undefined;
    }
    const bare = buildPositionFromSpec({
        cards: [],
        ...(spec.libraryCount === undefined
            ? {}
            : { libraryCount: spec.libraryCount }),
    });
    return new Set(bare.players.flatMap((p) => p.library.map((c) => c.id)));
}

/** The cards of `library` that are not filler, each at its index in a library
 *  of `count` cards. */
function placedCards(
    library: readonly CardInstanceState[],
    filler: ReadonlySet<string> | undefined,
    count: number
): KnownLibraryCard[] {
    if (!filler) return [];
    const out: KnownLibraryCard[] = [];
    for (let i = 0; i < library.length; i++) {
        const card = library[i];
        if (filler.has(card.id)) continue;
        const fromBottom = library.length - i;
        out.push({
            index: i < fromBottom ? i : count - fromBottom,
            card: card as unknown as KnownLibraryCard["card"],
        });
    }
    return out;
}

/** How many of `deckSize` cards are still in `player`'s library: the ones it
 *  owns nowhere else. A token (CR 111.1) and a copy of a spell (CR 707.10)
 *  are no cards of the deck. */
function cardsLeftOf(
    state: GameState,
    player: PlayerState,
    deckSize: number
): number {
    let elsewhere = player.hand.length;
    const count = (cards: readonly CardInstanceState[]): void => {
        for (let i = 0; i < cards.length; i++) {
            const c = cards[i];
            if (c.ownerId === player.id && c.isToken !== true) elsewhere++;
        }
    };
    for (let i = 0; i < state.players.length; i++) {
        const seat = state.players[i];
        count(seat.battlefield);
        count(seat.graveyard);
        count(seat.exile);
    }
    const phasedOut = state.phasedOut ?? [];
    for (let i = 0; i < phasedOut.length; i++) count(phasedOut[i].cards);
    for (let i = 0; i < state.stack.length; i++) {
        const item = state.stack[i];
        if (item.ownerId !== player.id) continue;
        if (isSpellStackItem(item) && !item.isCopy) elsewhere++;
    }
    return Math.max(deckSize - elsewhere, 0);
}
