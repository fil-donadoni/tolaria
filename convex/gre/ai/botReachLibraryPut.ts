/**
 * What the Bot-play sweep puts in the HOLDER's library for a spell that
 * searches it for a card and puts that card onto the battlefield (CR 701.23a,
 * issue #4832), into the holder's hand, or on top of the library (issue #4843).
 *
 * "Search your library for a green creature card, put it onto the battlefield"
 * finds nothing when the library holds no such card, so on the position's
 * filler library (basic lands) the spell pays its mana and its additional cost
 * for an empty search and passing is right. The position used to hold no card
 * the search could take, so these spells read `never-chosen` — a limit of the
 * harness, not a fact about the Bot. The library learns the shape instead: one
 * card the search's filter matches, larger than the fillers the holder
 * controls, so the swap is a trade the caster can want.
 *
 * A search that puts the card into the HAND (a tutor: "search your library for
 * a green creature card, reveal it, put it into your hand") has the same
 * limit: with a filter no basic land meets, it spends the card for nothing and
 * the hand shrinks by one. A candidate is posed that the holder's lands can
 * cast once the spell is paid for: a card found and never cast is worth less
 * to the evaluator than the mana a later payment (a Pact's upkeep cost) takes.
 *
 * A search whose ceiling reads the permanent sacrificed to cast it ("mana
 * value X or less, where X is 2 plus the sacrificed creature's mana value",
 * CR 608.2h) is posed against the largest the holder's own permanents can make
 * that ceiling: a candidate above it is a card no victim lets the search take.
 *
 * A search that puts the card on TOP of the library ("search for a card, then
 * shuffle and put that card on top") has the same limit: on a library of
 * basic lands the card it finds is a land and the next draw (CR 504.1) is a
 * land either way, so the spell costs its mana and life for nothing. The card
 * is posed one place BELOW the top, so putting it there changes the draw.
 *
 * Lives beside `botReach.ts` for the same reason as its siblings: it decides
 * what the position CONTAINS, so it is a verdict input and sits inside the Bot
 * hash (`scripts/lib/oracle-bot-reach.ts`).
 */

import {
    definitionMatchesFilter,
    type SacrificeCandidateRead,
} from "../alternativeCost";
import { matchesPermanentFilter } from "../../cards/filters";
import { tryGetCardByName } from "../../cards";
import { basicLandsForColors, getColorsFromCost } from "../../cards/colors";
import type {
    CardDefinition,
    Color,
    EffectCardFilter,
} from "../../cards/types";
import type { ScenarioCard } from "../../debugScenarioSpec";
import { LAND_SUBTYPE_MANA, manaValue } from "../constants";
import { delayedPayment } from "./botReachDelayedPayment";

/** Cards a library-put search is posed against, strongest first: a large
 *  green creature, a large artifact creature. The first the search's filter
 *  matches (any, for a filterless "a card" search) is the one the library
 *  holds. */
const LIBRARY_CANDIDATES = ["Craw Wurm", "Juggernaut"] as const;

/** Creatures a search whose filter names a creature subtype none of the
 *  candidates above carries is posed against, one per shipped filter: a
 *  Dragon (CR 205.3m). They come after every other candidate of their list,
 *  so a search some earlier candidate already meets is posed exactly as
 *  before. */
const SUBTYPED_CANDIDATES = ["Dragon Whelp"] as const;

/** Cards a search whose filter names a card type or subtype no creature
 *  above carries is posed against, one per shipped filter: an instant, a
 *  sorcery, an enchantment, an Equipment (an artifact too), a Mercenary, a
 *  planeswalker. Each is a card the evaluator prices above the basic land the
 *  filler library would otherwise hand the search — a draw, a global +1/+1 on
 *  the holder's creatures, a body, a loyalty permanent. They come after the
 *  creatures, so a filterless or creature search is posed exactly as before. */
const TYPED_CANDIDATES = [
    "Ancestral Recall",
    "Divination",
    "Glorious Anthem",
    "Bonesplitter",
    "Cateran Brute",
    "Cateran Persuader",
    "Karn, Scion of Urza",
] as const;

/** Cards a tutor (a search into the HAND) is posed against, strongest first:
 *  the library candidates, then smaller green and artifact creatures, then the
 *  typed candidates. A card in hand is worth what the holder does with it, so
 *  the first the filter matches AND the holder's lands can cast is the one the
 *  library holds; when no match is castable, the first match is posed with the
 *  lands that cast it ({@link landsToCast}). */
const HAND_CANDIDATES = [
    ...LIBRARY_CANDIDATES,
    "Trained Armodon",
    "Grizzly Bears",
    ...TYPED_CANDIDATES,
    ...SUBTYPED_CANDIDATES,
] as const;

/** Cards a put-on-top search is posed against: the library candidates, then
 *  the typed and the subtyped ones. The card is drawn next turn (CR 504.1), not cast now, so
 *  no castability is asked of it. */
const TOP_CANDIDATES = [
    ...LIBRARY_CANDIDATES,
    ...TYPED_CANDIDATES,
    ...SUBTYPED_CANDIDATES,
] as const;

/** Cards a search that puts its find onto the battlefield is posed against. */
const BATTLEFIELD_CANDIDATES = [
    ...LIBRARY_CANDIDATES,
    ...SUBTYPED_CANDIDATES,
] as const;

/** The holder's library search (its filter and the binding its result lands
 *  in), at any depth, or undefined. */
function libraryPutSearch(
    node: unknown
): { filter: EffectCardFilter | undefined; bind: string } | undefined {
    if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) {
            const child = node[i];
            const found = libraryPutSearch(child);
            if (found) return found;
        }
        return undefined;
    }
    if (node === null || typeof node !== "object") return undefined;
    const rec = node as Record<string, unknown>;
    if (
        rec.op === "choice" &&
        rec.kind === "search-library" &&
        rec.player === "controller" &&
        rec.zone === "library" &&
        // A search split into per-category filters is never a filterless
        // "a card" search.
        rec.categories === undefined &&
        (rec.filter === undefined ||
            (typeof rec.filter === "object" && rec.filter !== null)) &&
        typeof rec.bind === "string"
    )
        return {
            filter: rec.filter as EffectCardFilter | undefined,
            bind: rec.bind,
        };
    const childList = Object.values(rec);
    for (let i = 0; i < childList.length; i++) {
        const child = childList[i];
        const found = libraryPutSearch(child);
        if (found) return found;
    }
    return undefined;
}

/** Does the script move the card bound to `bind` to `to`? */
function putsBoundCard(
    node: unknown,
    bind: string,
    to: "battlefield" | "hand" | "library-top"
): boolean {
    if (Array.isArray(node))
        return node.some((n) => putsBoundCard(n, bind, to));
    if (node === null || typeof node !== "object") return false;
    const rec = node as Record<string, unknown>;
    const cards = rec.cards as { ref?: unknown } | undefined;
    if (rec.op === "moveZone" && rec.to === to && cards?.ref === bind)
        return true;
    return Object.values(rec).some((child) => putsBoundCard(child, bind, to));
}

/** Can `lands` (basic land names) cast `card` after paying `spent` mana for
 *  the spell itself (CR 601.2h, the total cost is paid): enough lands left for
 *  its mana value, and enough of each colour for its coloured symbols. */
function castableFrom(
    card: CardDefinition,
    lands: readonly string[],
    spent: number
): boolean {
    if (manaValue(card.manaCost) > lands.length - spent) return false;
    const byColor = new Map<Color, number>();
    for (let i = 0; i < lands.length; i++) {
        const land = lands[i];
        const subtypeList = tryGetCardByName(land)?.subtypes ?? [];
        for (let j = 0; j < subtypeList.length; j++) {
            const subtype = subtypeList[j];
            const color = LAND_SUBTYPE_MANA[subtype];
            if (color) byColor.set(color, (byColor.get(color) ?? 0) + 1);
        }
    }
    return getColorsFromCost(card.manaCost).every(
        (color) => (card.manaCost?.[color] ?? 0) <= (byColor.get(color) ?? 0)
    );
}

/** CR 601.2h — the basic lands the holder must ADD to `lands` to cast `card`
 *  after paying `spent` mana for the spell: one of each colour the card's
 *  coloured symbols ask for beyond what `lands` hold, then basics of the
 *  card's first colour (or the holder's first land, for a colourless card) up
 *  to its mana value. Empty when {@link castableFrom} already holds. */
function landsToCast(
    card: CardDefinition,
    lands: readonly string[],
    spent: number
): string[] {
    const added: string[] = [];
    const colorList = getColorsFromCost(card.manaCost);
    for (let i = 0; i < colorList.length; i++) {
        const color = colorList[i];
        const held = lands.filter((land) =>
            (tryGetCardByName(land)?.subtypes ?? []).some(
                (subtype) => LAND_SUBTYPE_MANA[subtype] === color
            )
        ).length;
        const missing = (card.manaCost?.[color] ?? 0) - held;
        for (let j = 0; j < missing; j++)
            added.push(basicLandsForColors([color])[0]!);
    }
    const filler =
        colorList.length > 0
            ? basicLandsForColors([colorList[0]])[0]!
            : (lands[0] ?? basicLandsForColors([])[0]!);
    while (lands.length + added.length - spent < manaValue(card.manaCost))
        added.push(filler);
    return added;
}

/** CR 608.2h — what the spell's "sacrifice a <filter>" cost could take from
 *  the holder's `permanents` (card names), read off their printed
 *  characteristics; undefined when the spell owes no such cost. */
function sacrificeCandidatesOf(
    def: CardDefinition,
    permanents: readonly string[]
): SacrificeCandidateRead[] | undefined {
    const filter = def.additionalCosts?.sacrificeFilter;
    if (!filter) return undefined;
    const out: SacrificeCandidateRead[] = [];
    for (let i = 0; i < permanents.length; i++) {
        const card = tryGetCardByName(permanents[i]);
        if (
            !card ||
            !matchesPermanentFilter(
                {
                    id: card.id,
                    name: card.name,
                    types: card.types,
                    subtypes: card.subtypes ?? [],
                    supertypes: card.supertypes ?? [],
                    staticAbilities: [],
                },
                filter
            )
        )
            continue;
        out.push({
            manaValue: manaValue(card.manaCost),
            ...(typeof card.power === "number" ? { power: card.power } : {}),
            ...(typeof card.toughness === "number"
                ? { toughness: card.toughness }
                : {}),
        });
    }
    return out;
}

/** The library card the position hands a spell that puts a searched card onto
 *  the battlefield, into the hand or on top of the library, or none. `lands`
 *  are the holder's lands in the position: a card searched into the hand is
 *  posed only if they can cast it once the spell is paid for. */
export function libraryPutPose(
    def: CardDefinition,
    lands: readonly string[] = [],
    /** The holder's battlefield (card names), for a ceiling that reads the
     *  permanent sacrificed to cast the spell. */
    permanents: readonly string[] = []
): ScenarioCard[] {
    if (!def.types.some((t) => t === "Instant" || t === "Sorcery")) return [];
    const search = libraryPutSearch(def.effects ?? []);
    if (!search) return [];
    const effects = def.effects ?? [];
    const toTop = putsBoundCard(effects, search.bind, "library-top");
    const toHand =
        !toTop &&
        !putsBoundCard(effects, search.bind, "battlefield") &&
        putsBoundCard(effects, search.bind, "hand");
    if (
        !toTop &&
        !toHand &&
        !putsBoundCard(effects, search.bind, "battlefield")
    )
        return [];
    const filter = search.filter;
    // What the lands have paid before the found card is cast: the spell
    // itself, or — on the turn it is made — a delayed payment, whichever is
    // larger (the lands untap in between, CR 502.3).
    const payment = delayedPayment(def);
    const spent = Math.max(
        manaValue(def.manaCost),
        payment === undefined ? 0 : manaValue(payment)
    );
    const candidates = toTop
        ? TOP_CANDIDATES
        : toHand
          ? HAND_CANDIDATES
          : BATTLEFIELD_CANDIDATES;
    const victims = sacrificeCandidatesOf(def, permanents);
    const matchList: CardDefinition[] = [];
    for (let i = 0; i < candidates.length; i++) {
        const candidate = tryGetCardByName(candidates[i]);
        if (
            candidate &&
            (!filter ||
                definitionMatchesFilter(candidate, filter, "hand", victims))
        )
            matchList.push(candidate);
    }
    const library = (name: string): ScenarioCard => ({
        name,
        owner: "me",
        zone: "library",
        position: toTop ? 2 : 1,
    });
    if (!toHand)
        return matchList.length > 0 ? [library(matchList[0].name)] : [];
    const castable = matchList.find((c) => castableFrom(c, lands, spent));
    if (castable) return [library(castable.name)];
    // No match the holder's lands can follow up: the first match, with the
    // lands that cast it — a find never cast is worth less than the mana spent.
    if (matchList.length === 0) return [];
    const find = matchList[0];
    return [
        library(find.name),
        ...landsToCast(find, lands, spent).map(
            (name): ScenarioCard => ({ name, owner: "me", zone: "battlefield" })
        ),
    ];
}
