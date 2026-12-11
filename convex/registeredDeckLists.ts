// The registered Modern lists the Bot's Sideboarding recognises an opponent
// against (`gre/ai/opponentDeck.ts`): the metagame archetypes and the Preset
// Decks beyond them, each one 60 + 15 by card NAME in a checked-in file,
// lowered once per isolate to definition ids through the catalogue's name
// index (decoding no definition). A slug here is the `opponentDeck` id a
// Sideboarding Plan is keyed by (`gre/ai/playbook/sideboardingPlan.ts`).
//
// Server-only: it pulls both deck files into the bundle that imports it, and
// only `convex/botSideboarding.ts` does.

import metagameDecks from "../data/modern-metagame-decks.json";
import presetDecks from "../data/modern-preset-decks.json";
import { catalogueIdByName } from "./cards/catalogue";
import {
    registeredDeckLists,
    type DeckListFile,
    type RegisteredDeckList,
} from "./gre/ai/opponentDeck";

let lowered: RegisteredDeckList[] | null = null;

/** Every registered Modern list, by slug, as definition ids. A slug both
 *  files name is kept once, the metagame's. */
export function registeredModernDeckLists(): readonly RegisteredDeckList[] {
    if (lowered) return lowered;
    const idOf = (name: string) => catalogueIdByName(name) ?? undefined;
    const lists = [
        ...registeredDeckLists(metagameDecks as DeckListFile, idOf),
        ...registeredDeckLists(presetDecks as DeckListFile, idOf),
    ];
    const seen = new Set<string>();
    lowered = lists.filter((l) => {
        if (seen.has(l.slug)) return false;
        seen.add(l.slug);
        return true;
    });
    return lowered;
}
