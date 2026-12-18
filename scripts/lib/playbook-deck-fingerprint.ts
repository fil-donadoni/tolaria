// `bun run playbook:deck-fingerprint` (PRD issue #12502): one row per deck,
// the deck-identity input of the Playbook Policy experiment computed from the
// list alone — no column written by hand for a deck or a mechanic.
//
// WHAT A ROW HOLDS. The Generated Vector read on ONE position: the seat holds
// its whole list in hand, its Deck Knowledge is that list, nothing else is
// anywhere. Kept from that vector:
//
//   * the card families of the zone grid at (`hand`, `self`) — Ops by
//     carrier, keywords, card types, printed mana symbols, mana value,
//     activation-cost legs — and the derived Capabilities of the admitted
//     rows (`cap.*`, ADR 0192) — so each is the column summed over the list;
//   * `cards.hand.self`, the list's size;
//   * the `need` family (`deckNeeds.ts`), the Deck Needs measures as the
//     engine reads them on that position: every requirement the list states,
//     how far each is with every piece one zone move away, the searches the
//     list holds. Nothing is left unseen in the library, so what a search
//     could fetch reads zero.
//
// Named `deck.` + the vector's name less its zone and side
// (`op.dealDamage.spell.hand.self` → `deck.op.dealDamage.spell`), so a deck
// column never collides with a position column. Zeros are omitted, as the
// entries' vectors omit them.
//
// ONE LIST, ONE ROW. The vector is a sum, so the list's order cannot move
// it; the row's `list` is the list as sorted name counts and its columns are
// in name order, so the same list writes the same bytes.
import {
    CAPABILITY_ZONES,
    READ_ZONES,
    SIDES,
    generatedColumnFamilies,
} from "../../convex/gre/ai/generatedVector/columns";
import { generatedVector } from "../../convex/gre/ai/generatedVector/generate";
import { sortedNamedEntries } from "../../convex/gre/ai/generatedVector/vector";
import { buildPlayerState } from "../../convex/gre/setup";
import type { GameState } from "../../convex/gre/state";

/** A deck as the population seats it: one entry per copy. */
export type FingerprintDeck = {
    id: string;
    cards: readonly { cardId: string; cardName: string }[];
};

/** One deck's row. */
export type PlaybookDeckFingerprint = {
    deckId: string;
    /** `[card name, copies]`, by name. */
    list: [string, number][];
    /** Non-zero columns, by name. */
    columns: Record<string, number>;
};

const SEAT = "self";
const OTHER = "opp";
const ZONE_SUFFIX = ".hand.self";

/** Code-unit order: the same on every machine, whatever its locale. */
function byName(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/** The tags of the families that read one card in a zone (the zone grid's
 *  card families and the `cap` family: zone then side are their last two
 *  axes), less `hidden`, which counts the cards the seat cannot read. */
function cardFamilyTags(): string[] {
    const zones = [READ_ZONES.join(), CAPABILITY_ZONES.join()];
    const sides = SIDES.join();
    return generatedColumnFamilies()
        .filter((f) => {
            const n = f.axes.length;
            return (
                n >= 2 &&
                zones.includes(f.axes[n - 2].join()) &&
                f.axes[n - 1].join() === sides &&
                f.tag !== "hidden"
            );
        })
        .map((f) => f.tag);
}

/** The deck column a vector column becomes, or `null` when it is not one. */
function deckColumnOf(name: string, tags: readonly string[]): string | null {
    if (name === `cards${ZONE_SUFFIX}`) return "deck.cards";
    if (name.startsWith("need.") && name.endsWith(`.${SEAT}`)) {
        return `deck.${name.slice(0, -SEAT.length - 1)}`;
    }
    if (!name.endsWith(ZONE_SUFFIX)) return null;
    if (!tags.some((tag) => name.startsWith(`${tag}.`))) return null;
    return `deck.${name.slice(0, -ZONE_SUFFIX.length)}`;
}

/** The position the fingerprint is read on: `deck` in the seat's hand, an
 *  empty opponent, nothing on the stack. */
function fingerprintPosition(deck: FingerprintDeck): GameState {
    const counter: { nextInstanceId?: number } = {};
    const seat = buildPlayerState(
        {
            id: SEAT,
            name: SEAT,
            bgColor: "",
            deck: {
                id: deck.id,
                name: deck.id,
                format: "",
                cards: [...deck.cards],
            },
        },
        counter
    );
    seat.hand = seat.library.map((card) => ({ ...card, zone: "hand" }));
    seat.library = [];
    const other = buildPlayerState(
        {
            id: OTHER,
            name: OTHER,
            bgColor: "",
            deck: { id: OTHER, name: OTHER, format: "", cards: [] },
        },
        counter
    );
    return {
        players: [seat, other],
        stack: [],
        turn: 1,
        activePlayerId: SEAT,
        priorityPlayerId: SEAT,
        passCount: 0,
        phase: "PRECOMBAT_MAIN",
        rngSeed: 0,
        rngCounter: 0,
        nextInstanceId: counter.nextInstanceId,
    };
}

/** `deck`'s fingerprint row. Throws when a card of it has no definition. */
export function deckFingerprintOf(
    deck: FingerprintDeck
): PlaybookDeckFingerprint {
    const copies = new Map<string, number>();
    for (const card of deck.cards) {
        copies.set(card.cardName, (copies.get(card.cardName) ?? 0) + 1);
    }
    const list = [...copies].sort((a, b) => byName(a[0], b[0]));
    const vector = generatedVector(fingerprintPosition(deck), SEAT, undefined, [
        { playerId: SEAT, cardIds: deck.cards.map((c) => c.cardId) },
    ]);
    const tags = cardFamilyTags();
    const pairs: [string, number][] = [];
    for (const [name, count] of sortedNamedEntries(vector)) {
        const column = deckColumnOf(name, tags);
        if (column !== null) pairs.push([column, count]);
    }
    pairs.sort((a, b) => byName(a[0], b[0]));
    return { deckId: deck.id, list, columns: Object.fromEntries(pairs) };
}

/** The decks of `ids` (every deck when absent: the population's, then the
 *  retired lists', issue #13360), in that order. An id the population left
 *  out is refused with the reason it was left out; an id neither held nor
 *  retired, by name with the ids each holds. A retired id the population
 *  holds again is refused: one id names one list. */
export function fingerprintDecks<D extends { id: string }>(
    decks: readonly D[],
    left: readonly string[],
    ids: readonly string[] | undefined,
    retired: readonly D[] = []
): D[] {
    const both = retired.find((r) => decks.some((d) => d.id === r.id));
    if (both) {
        throw new Error(
            `deck ${both.id} is both a deck of the population and retired: drop its retired list`
        );
    }
    if (ids === undefined) return [...decks, ...retired];
    const named = (ds: readonly D[]) =>
        ds.length === 0
            ? "none"
            : `one of ${ds
                  .map((d) => d.id)
                  .sort(byName)
                  .join(", ")}`;
    return ids.map((id) => {
        const deck =
            decks.find((d) => d.id === id) ?? retired.find((d) => d.id === id);
        if (deck) return deck;
        // `left` rows read "<id> (not fully playable)" or "<id>: <names>".
        const out = left.find(
            (l) => l.startsWith(`${id} `) || l.startsWith(`${id}:`)
        );
        throw new Error(
            out
                ? `deck ${id} is left out of the population: ${out}`
                : `deck ${id} is neither a deck of the population (${named(decks)}) nor a retired list (${named(retired)})`
        );
    });
}

export type PlaybookDeckFingerprintArgs = {
    /** Where the rows go, as JSON Lines. */
    out?: string;
    /** The deck ids to fingerprint; absent, every deck of the population. */
    decks?: string[];
};

export const PLAYBOOK_DECK_FINGERPRINT_USAGE =
    "usage: bun run playbook:deck-fingerprint -- [--out <rows.jsonl>] [--deck <id>[,…]]";

export function parsePlaybookDeckFingerprintArgs(
    argv: readonly string[]
): PlaybookDeckFingerprintArgs {
    const args: PlaybookDeckFingerprintArgs = {};
    for (let i = 0; i < argv.length; i++) {
        const flag = argv[i];
        if (flag !== "--out" && flag !== "--deck") {
            throw new Error(
                `unknown flag ${flag}\n${PLAYBOOK_DECK_FINGERPRINT_USAGE}`
            );
        }
        const v = argv[i + 1];
        if (v === undefined || v.startsWith("--")) {
            throw new Error(
                `${flag} needs a value\n${PLAYBOOK_DECK_FINGERPRINT_USAGE}`
            );
        }
        if (flag === "--out") args.out = v;
        else args.decks = v.split(",").filter(Boolean);
        i++;
    }
    return args;
}
