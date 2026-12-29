// Which cards to keep, and in which order, when an effect REMAKES its
// controller's library out of the cards chosen (Doomsday: "Search your library
// and graveyard for five cards and exile the rest").
//
// Such a choice is unlike a tutor's. The cards kept are not five good cards:
// they are every card the player will ever draw again, so the pile is worth
// casting for only when it wins, and a pile of the five highest-worth cards
// decks its owner. The cards that win off a small library are read from their
// own definitions, never named:
//
//  - an effect that wins the game on a condition counting the controller's
//    library (CR 104.2b, "if X is greater than or equal to the number of cards
//    in your library, you win the game");
//  - a replacement that turns a draw from an empty library into a win
//    (CR 614.1a in place of CR 704.5b).
//
// The rest of the pile is what REACHES that card: the draws the player can pay
// for, most cards first. Whether a pile wins in time is the search's question;
// this module only makes sure the piles that can win are the ones it weighs.
//
// Pure: definitions, the chooser's own zones and the board. No hidden zone of
// another player is read.

import { tryGetDefinition } from "../../cards";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { manaValue } from "../constants";
import { manaUnitsFor } from "../manaAvailability";
import {
    getPlayer,
    type CardInstanceState,
    type GameState,
    type PlayerState,
} from "../state";
import { expandedTriggeredAbilities } from "./botReachTriggers";
import { childOpArrays } from "./effectOpChildren";

/** What a definition does for a player whose library is a handful of cards. */
type PileFacts = {
    /** Wins the game off the size of its controller's library. */
    winsOffLibrary: boolean;
    /** Cards the best single play of this card puts into its controller's
     *  hand (a spell, one of its modes, an ability activated from hand). */
    draws: number;
    /** That play costs no mana from the board: an alternative cost or a hand
     *  ability paid in something else. */
    drawIsManaFree: boolean;
};

const NO_FACTS: PileFacts = {
    winsOffLibrary: false,
    draws: 0,
    drawIsManaFree: false,
};

/** Is `node` a predicate that counts a library, at any depth? */
function countsLibrary(node: unknown): boolean {
    if (node === null || typeof node !== "object") return false;
    if (Array.isArray(node)) return node.some(countsLibrary);
    const rec = node as Record<string, unknown>;
    if (rec.zone === "library") return true;
    return Object.values(rec).some(countsLibrary);
}

function containsOwnWin(script: readonly EffectOp[]): boolean {
    return script.some(
        (op) =>
            (op.op === "winGame" && op.player === "controller") ||
            childOpArrays(op).some(containsOwnWin)
    );
}

/** Does the script win under an `if` whose predicate counts a library? */
function winsOnLibraryCount(script: readonly EffectOp[]): boolean {
    return script.some((op) => {
        const children = childOpArrays(op);
        if (op.op === "if" && countsLibrary(op.predicate))
            return children.some(containsOwnWin);
        return children.some(winsOnLibraryCount);
    });
}

/** Cards the script's top-level Ops put into its controller's hand off the
 *  library. An amount the script computes counts as one card. */
function cardsDrawn(script: readonly EffectOp[]): number {
    let total = 0;
    for (let i = 0; i < script.length; i++) {
        const op = script[i];
        if (op.op === "draw") {
            const own =
                op.player === "controller" ||
                (typeof op.player === "object" && "target" in op.player);
            if (own) total += typeof op.count === "number" ? op.count : 1;
        } else if (
            op.op === "lookDistribute" &&
            op.player === "controller" &&
            op.keepTo === "hand"
        ) {
            total += typeof op.take === "number" ? op.take : 1;
        }
    }
    return total;
}

const factsByDefinition = new WeakMap<CardDefinition, PileFacts>();

function readFacts(def: CardDefinition): PileFacts {
    const cached = factsByDefinition.get(def);
    if (cached) return cached;
    const abilities = [
        ...expandedTriggeredAbilities(def),
        ...(def.activatedAbilities ?? []),
    ];
    const isSpellScript =
        def.types.includes("Instant") || def.types.includes("Sorcery");
    const spellDraws = isSpellScript
        ? Math.max(
              cardsDrawn(def.effects ?? []),
              ...(def.modes ?? []).map((m) => cardsDrawn(m.effects ?? []))
          )
        : 0;
    let handDraws = 0;
    let handDrawIsManaFree = false;
    const activated = def.activatedAbilities ?? [];
    for (let i = 0; i < activated.length; i++) {
        const ability = activated[i];
        if (!ability.activateFromHand) continue;
        const n = cardsDrawn(ability.effects ?? []);
        if (n <= handDraws) continue;
        handDraws = n;
        handDrawIsManaFree = ability.cost.mana === undefined;
    }
    const facts: PileFacts = {
        winsOffLibrary:
            def.drawReplacement?.outcome.kind === "win" ||
            winsOnLibraryCount(def.effects ?? []) ||
            abilities.some((a) => winsOnLibraryCount(a.effects ?? [])),
        draws: Math.max(spellDraws, handDraws),
        drawIsManaFree:
            handDraws > 0 && handDraws >= spellDraws
                ? handDrawIsManaFree
                : (def.alternativeCosts ?? []).some(
                      (c) => c.mana === undefined
                  ),
    };
    factsByDefinition.set(def, facts);
    return facts;
}

function factsOf(card: CardInstanceState): PileFacts {
    const def = tryGetDefinition(String(card.card.id ?? ""));
    return def ? readFacts(def) : NO_FACTS;
}

/** Can `player` win off a small library with a card it already holds? */
function holdsLibraryWin(player: PlayerState): boolean {
    return (
        player.hand.some((c) => factsOf(c).winsOffLibrary) ||
        player.battlefield.some((c) => factsOf(c).winsOffLibrary)
    );
}

/** Does `player` own, in hand, in play or still to draw, a card that wins off a
 *  small library? Its own library's contents are its own knowledge. */
export function ownsLibraryWin(player: PlayerState): boolean {
    return (
        holdsLibraryWin(player) ||
        player.library.some((c) => factsOf(c).winsOffLibrary)
    );
}

/** One card of the pool, with the reasons it would be kept. */
export type PileCard = {
    card: CardInstanceState;
    /** The one card the pile is built around. */
    isWin: boolean;
    /** Cards it draws when played, 0 when the board cannot pay for it. */
    draws: number;
};

/**
 * `pool` in the order a winning pile wants its cards: the win first, then the
 * draws the board can pay for (most cards, then cheapest), then the rest in the
 * order given. `null` when no card of the pool, the hand or the battlefield
 * wins off a small library: no pile wins, and there is nothing to rank by.
 *
 * Only ONE winning card is ranked as the win; a second copy is a card like any
 * other. `pool` is read in order, so a caller spanning two zones decides which
 * zone's copy that is. `winKeptElsewhere` says the rest of the pile holds the
 * win, so a pool without one is still ranked by its draws.
 */
export function rankPile(
    state: GameState,
    playerId: string,
    pool: readonly CardInstanceState[],
    winKeptElsewhere = false
): PileCard[] | null {
    const player = getPlayer(state, playerId);
    const held = holdsLibraryWin(player);
    const covered = held || winKeptElsewhere;
    const win = held
        ? undefined
        : pool.find((card) => factsOf(card).winsOffLibrary);
    if (!covered && win === undefined) return null;
    const sources = manaUnitsFor(state, player, {
        ignoreTapState: true,
    }).length;
    const ranked = pool.map((card, index) => {
        const facts = factsOf(card);
        const mv = facts.drawIsManaFree
            ? 0
            : manaValue(tryGetDefinition(String(card.card.id ?? ""))?.manaCost);
        return {
            card,
            index,
            mv,
            isWin: card === win,
            draws: mv <= sources ? facts.draws : 0,
        };
    });
    ranked.sort(
        (a, b) =>
            Number(b.isWin) - Number(a.isWin) ||
            b.draws - a.draws ||
            (a.draws > 0 ? a.mv - b.mv : 0) ||
            a.index - b.index
    );
    return ranked.map(({ card, isWin, draws }) => ({ card, isWin, draws }));
}

/** Cards `player`'s hand can still draw it, the board paying for each. */
function handDraws(state: GameState, player: PlayerState): number {
    const ranked = rankPile(state, player.id, player.hand, true) ?? [];
    return ranked.reduce((sum, p) => sum + p.draws, 0);
}

/**
 * The orders worth weighing for a finished pile, top card first: the draws on
 * top and the rest under them, with the winning card at each depth it can be
 * reached from. How deep it belongs depends on the mana left, which the search
 * plays out; the other cards' order follows from what they do. `null` as
 * {@link rankPile}.
 *
 * Two depths are dropped as never better than one that stays:
 *  - under every card the draws in hand, the next draw step and the draws lying
 *    above it can reach;
 *  - on top, with no draw in hand and a draw in the pile: that draw on top finds
 *    the winning card AND leaves a smaller library.
 */
export function pileOrders(
    state: GameState,
    playerId: string,
    pile: readonly CardInstanceState[]
): CardInstanceState[][] | null {
    const ranked = rankPile(state, playerId, pile);
    if (ranked === null) return null;
    const others = ranked.filter((p) => !p.isWin);
    const rest = others.map((p) => p.card);
    const win = ranked.find((p) => p.isWin)?.card;
    if (win === undefined) return [rest];
    const inHand = handDraws(state, getPlayer(state, playerId));
    const first = inHand === 0 && (others[0]?.draws ?? 0) > 0 ? 1 : 0;
    const orders: CardInstanceState[][] = [];
    // The next draw step finds the top card (CR 504.1).
    let reach = 1 + inHand;
    for (let depth = 0; depth < ranked.length && depth < reach; depth++) {
        if (depth >= first)
            orders.push([...rest.slice(0, depth), win, ...rest.slice(depth)]);
        reach += others[depth]?.draws ?? 0;
    }
    return orders;
}
