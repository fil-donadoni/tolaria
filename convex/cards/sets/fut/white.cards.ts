// fut — white cards (ADR 0043 colour split).
import { defineCard } from "../../types";

// Aven Mindcensor — {2}{W} Creature — Bird Wizard 2/1. Flash, flying.
//
// CR 614.1a / CR 701.23f — the search is replaced by one of the library's top
// four cards: a `player-guard` whose `opponentsSearchTopOnly` narrows every
// library search an opponent makes, whoever owns the library
// (`librarySearchTopCount`, `gre/permanentGuard.ts`). It is still a search, so
// "whenever a player searches" triggers fire and the rest of the instruction
// applies.
//
// hand-tail: If an opponent would search a library, that player searches the top four cards of that library instead. (#15224)
export const avenMindcensor = defineCard(() => ({
    id: "5b8ede8a-5317-4662-b964-a9bd202a4aab", // FUT
    rarity: "uncommon",
    name: "Aven Mindcensor",
    oracleText:
        "Flash\nFlying\nIf an opponent would search a library, that player searches the top four cards of that library instead.",
    manaCost: { generic: 2, W: 1 },
    types: ["Creature"],
    subtypes: ["Bird", "Wizard"],
    power: 2,
    toughness: 1,
    staticAbilities: ["flash", "flying"],
    staticEffects: [
        {
            kind: "player-guard",
            id: "aven-mindcensor-opponents-search-top-only",
            opponentsSearchTopOnly: 4,
        },
    ],
}));
