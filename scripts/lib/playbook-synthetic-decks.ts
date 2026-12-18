// The decks Synthetic Verdict games are played with (issue #11346): the
// Preset Decks and the owner's `[VC]` lists — never the ladder rungs.
//
//   - The Preset Decks: the in-code presets (`PRESET_DECKS`, pool `classic`)
//     and every list of the Preset Deck sweep (`PRESET_SOURCES`) that is
//     fully playable — the same 75/75 count the sweep publishes behind, never
//     a second one. A list that becomes playable later enters the population
//     with no edit here; it plays under `PLAN_OF_DECK`'s row, or under
//     `UNASSIGNED_PLAN` until it has one.
//   - The owner's nine Vintage Cube lists, read once from production
//     (read-only) on 2026-11-28 and recorded in PRD issue #11172's comment
//     "The nine Vintage Cube lists, frozen" — frozen here as names, 40 cards
//     each, maindeck only (pool `vintage-cube`).
//
// Each deck plays under ONE primary plan, the vocabulary of the Archetype
// Primers (`tolaria-playbook/primers/README.md`: the Archetype Catalogue's
// rows plus `midrange` and `tempo`). The plan picks the Primer the model
// reads and is the Archetype a report counts by. Ambiguous decks take the
// nearest plan, as the exam's archetype reading did (owner, 2026-12-03).

import type { FormatId } from "../../convex/formats";

/** A list as names, one entry per distinct card. */
export type NamedDeck = {
    id: string;
    name: string;
    pool: string;
    entries: { count: number; name: string }[];
};

/** The plan of a deck with no `PLAN_OF_DECK` row: counted, never given a
 *  Primer. */
export const UNASSIGNED_PLAN = "unassigned";

/** The primary plan of every deck of the population, by deck id. */
export const PLAN_OF_DECK: Readonly<Record<string, string>> = {
    // classic — the in-code presets
    "white-weenie": "aggro",
    "mono-red-burn": "aggro",
    "mono-green-stompy": "aggro",
    "channel-fireball": "combo",
    "le-deck": "control",
    gueddon: "aggro",
    "mono-black": "midrange",
    robots: "artifacts",
    erhnamgeddon: "aggro",
    "bg-sacrifice": "midrange",
    "uw-flash": "tempo",
    "rg-kicker": "midrange",
    "mono-u-tempo": "tempo",
    "br-reanimator": "reanimator",
    "mono-r-aggro": "aggro",
    "uw-control": "control",
    // premodern
    goblin: "aggro",
    psychatog: "control",
    "parallax-replenish": "combo",
    landstill: "control",
    "oath-ponza": "combo",
    aluren: "combo",
    stiflenought: "tempo",
    burn: "aggro",
    enchantress: "control",
    "rg-aggro": "aggro",
    "mono-black-aggro": "aggro",
    "madness-threshold": "graveyard",
    elves: "combo",
    "the-rock": "midrange",
    survival: "graveyard",
    stasis: "control",
    "full-english-breakfast": "reanimator",
    grow: "tempo",
    "angry-ghoul": "reanimator",
    doomsday: "combo",
    reanimator: "reanimator",
    stompy: "aggro",
    "zombie-infestation-aggro": "graveyard",
    terrageddon: "aggro",
    "mono-black-control": "control",
    // modern
    "eldrazi-ramp": "ramp",
    "izzet-prowess": "aggro",
    "izzet-affinity": "artifacts",
    "domain-zoo": "aggro",
    "boros-energy": "aggro",
    "esper-blink": "midrange",
    "rakdos-aggro": "aggro",
    "mono-green-amulet-titan": "ramp",
    "w-u-b-g-goryo-s": "reanimator",
    "mono-red-combo": "combo",
    "living-end": "graveyard",
    merfolk: "tempo",
    neobrand: "combo",
    "sam-combo": "combo",
    tron: "ramp",
    "boros-burn": "aggro",
    "indomitable-creativity": "combo",
    "dimir-midrange": "midrange",
    "hardened-scales": "artifacts",
    "hammer-time": "artifacts",
    "titan-shift": "ramp",
    // vintage-cube — the owner's [VC] lists
    "vc-lsv-uw-control": "control",
    "vc-caleb-rg-aggro": "aggro",
    "vc-caleb-ug-artifacts": "artifacts",
    "vc-caleb-oath": "combo",
    "vc-caleb-ub-flash": "combo",
    "vc-lsv-naya": "aggro",
    "vc-lsv-combo": "storm",
    "vc-lsv-bw-midrange": "midrange",
    "vc-esper-artifacts": "artifacts",
};

/** The plan `deckId` is played under. */
export function planOfDeck(deckId: string): string {
    return PLAN_OF_DECK[deckId] ?? UNASSIGNED_PLAN;
}

/** `"A; A; B"` → `[{2, A}, {1, B}]`, in first-seen order. */
function namesToEntries(names: string): { count: number; name: string }[] {
    const counts = new Map<string, number>();
    for (const raw of names.split(";")) {
        const name = raw.trim();
        if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts].map(([name, count]) => ({ count, name }));
}

const VC = (id: string, name: string, names: string): NamedDeck => ({
    id,
    name,
    pool: "vintage-cube",
    entries: namesToEntries(names),
});

/** The nine `[VC]` lists, as PRD issue #11172 records them. */
export const VINTAGE_CUBE_DECKS: readonly NamedDeck[] = [
    VC(
        "vc-lsv-uw-control",
        "[VC] LSV UW Control",
        "Aether Spellbomb; Balance; Brazen Borrower; Chrome Mox; Consult the Star Charts; Elegant Parlor; Elite Spellbinder; Flame Slash; Flooded Strand; Hedge Maze; Island; Island; Island; Island; Island; Jace, Vryn's Prodigy; Jace, the Mind Sculptor; Leyline Binding; Mana Tithe; Memory Lapse; Meticulous Archive; Mishra's Bauble; Misty Rainforest; No More Lies; Oust; Plains; Plains; Plains; Plains; Ponder; Preordain; Prismatic Ending; Shelldock Isle; Spell Pierce; Stock Up; Strip Mine; Talisman of Progress; Tamiyo, Inquisitive Student; Teferi, Time Raveler; Wasteland"
    ),
    VC(
        "vc-caleb-rg-aggro",
        "[VC] Caleb RG Aggro",
        "Badgermole Cub; Birds of Paradise; Bloodbraid Challenger; Chrome Mox; Commercial District; Copperline Gorge; Elvish Mystic; Flametongue Kavu; Forest; Forest; Forest; Forest; Forest; Lotus Petal; Magda, Brazen Outlaw; Mana Vault; Minsc & Boo, Timeless Heroes; Mole Man, Moloid Master; Mountain; Mountain; Mountain; Nature's Lore; Nissa, Who Shakes the World; Oliphaunt; Orcish Lumberjack; Ouroboroid; Pest Infestation; Prismatic Vista; Questing Beast; Skullclamp; Starting Town; Stomping Ground; Strip Mine; Suplex; Sylvan Caryatid; Tireless Tracker; Unholy Heat; Ursine Monstrosity; Wasteland; Wrenn and Six"
    ),
    VC(
        "vc-caleb-ug-artifacts",
        "[VC] Caleb UG Artifacts",
        "Ancient Tomb; Badgermole Cub; Birds of Paradise; Botanical Sanctum; Candelabra of Tawnos; Channel; Chromatic Star; Coveted Jewel; Dismember; Emrakul, the Aeons Torn; Emry, Lurker of the Loch; Forest; Forest; Forest; Forest; Forest; Forest; Icetill Explorer; Island; Island; Mana Vault; Manifold Key; Mox Opal; Mystic Confluence; Oko, Thief of Crowns; Palantír of Orthanc; Portal to Phyrexia; Primeval Titan; Shifting Woodland; Soul-Guide Lantern; Spara's Headquarters; Strip Mine; Sylvan Caryatid; Talisman of Curiosity; Tezzeret, Cruel Captain; Tireless Tracker; Tolarian Academy; Tropical Island; Urza's Saga; Wistfulness"
    ),
    VC(
        "vc-caleb-oath",
        "[VC] Caleb Oath",
        "Archon of Cruelty; Birds of Paradise; Chain Lightning; Commercial District; Emrakul, the Aeons Torn; Enlightened Tutor; Expressive Iteration; Faithless Looting; Forest; Frantic Search; Indatha Triome; Island; Island; Island; Island; Jace, the Mind Sculptor; Ketria Triome; Library of Alexandria; Malevolent Rumble; Mind Twist; Mountain; Nissa, Who Shakes the World; Oath of Druids; Occult Epiphany; Overlord of the Boilerbilges; Prismatic Ending; Prismatic Vista; Razorverge Thicket; Regrowth; Savai Triome; Show and Tell; Spirebluff Canal; Starting Town; Strip Mine; Swamp; Taiga; Talisman of Curiosity; Through the Breach; Traumatic Critique; Worldspine Wurm"
    ),
    VC(
        "vc-caleb-ub-flash",
        "[VC] Caleb UB Flash",
        "Archon of Cruelty; Baleful Strix; Barrowgoyf; Counterspell; Creeping Tar Pit; Dauthi Voidwalker; Daze; Demonic Tutor; Duress; Echo of Eons; Enduring Curiosity; Flash; Flooded Strand; Grief; Island; Island; Island; Island; Island; Jace, the Mind Sculptor; Lórien Revealed; Mana Drain; Misty Rainforest; Necromancy; Occult Epiphany; Psychic Frog; Remand; Sheoldred, the Apocalypse; Snuff Out; Swamp; Swamp; Swamp; Swamp; Swamp; Thoughtseize; Troll of Khazad-dûm; Undercity Sewers; Underground Sea; Vampiric Tutor; Worldspine Wurm"
    ),
    VC(
        "vc-lsv-naya",
        "[VC] LSV Naya",
        "Arwen, Mortal Queen; Badgermole Cub; Batroc the Leaper; Eagles of the North; Elvish Spirit Guide; Enduring Innocence; Fanatic of Rhonas; Forest; Forest; Forth Eorlingas!; Fury; Galvanic Discharge; Generous Plunderer; Hexdrinker; Horizon Canopy; Jetmir's Garden; Lush Portico; Mana Crypt; Mountain; Mountain; Mountain; Oliphaunt; Otharri, Suns' Glory; Palace Jailer; Plains; Plains; Pyroblast; Questing Beast; Sacred Foundry; Savannah; Screaming Nemesis; Sentinel of the Nameless City; Smuggler's Copter; Solitude; Starting Town; Sunbaked Canyon; Talisman of Conviction; The Wandering Emperor; Unexpectedly Absent; Winds of Abandon"
    ),
    VC(
        "vc-lsv-combo",
        "[VC] LSV Combo",
        "Barkchannel Pathway; Bayou; Bloodstained Mire; Botanical Sanctum; Brain Freeze; Consult the Star Charts; Counterspell; Echo of Eons; Expressive Iteration; Fastbond; Flashback; Force of Negation; Forest; Hullbreacher; Island; Island; Island; Lion's Eye Diamond; Mana Confluence; Mountain; Mystical Tutor; Narset, Parter of Veils; Nurturing Peatland; Occult Epiphany; Orcish Bowmasters; Ponder; Remand; Shelldock Isle; Spellseeker; Spirebluff Canal; Steam Vents; Stock Up; Subtlety; Swamp; Tamiyo, Collector of Tales; Thundering Falls; Time Walk; Undercity Sewers; Underworld Breach; Wheel of Fortune"
    ),
    VC(
        "vc-lsv-bw-midrange",
        "[VC] LSV BW midrange",
        "Auriok Salvagers; Balance; Bayou; Bitter Triumph; Black Lotus; City of Traitors; Concealed Courtyard; Deep-Cavern Bat; Duress; Eagles of the North; Elite Spellbinder; Enduring Innocence; Grim Monolith; Horizon Canopy; Karakas; Lingering Souls; Lion Sash; Ocelot Pride; Oust; Palace Jailer; Plains; Plains; Plains; Plains; Plains; Plains; Portable Hole; Sanguine Evangelist; Scrubland; Serra Paragon; Shadowy Backstreet; Skullclamp; Snuff Out; Stoneforge Mystic; Swamp; Swamp; Swamp; Thalia, Guardian of Thraben; Tidehollow Sculler; Voice of Victory"
    ),
    VC(
        "vc-esper-artifacts",
        "[VC] Esper artifacts",
        "Auriok Salvagers; Baleful Strix; Black Lotus; Candelabra of Tawnos; Coalition Relic; Concealed Courtyard; Currency Converter; Darkslick Shores; Expedition Map; Ginger, Queen of Sweets; Grim Monolith; Island; Karn, Scion of Urza; Misty Rainforest; Mox Emerald; Mox Opal; Multiversal Passage; Nettlecyst; Overlord of the Balemurk; Polluted Delta; Portable Hole; Raugrin Triome; Savai Triome; Snuff Out; Starting Town; Super Shredder; Swamp; Sword of the Meek; Talisman of Progress; The Fantasticar; The One Ring; Thopter Foundry; Thoughtseize; Tolarian Academy; Ugin, Eye of the Storms; Underground Sea; Urborg, Tomb of Yawgmoth; Verdant Catacombs; Zagoth Triome; Zirda, the Dawnwaker"
    ),
];

/** The lists the Playbook store's entries name that the population no longer
 *  plays (issue #13360): each frozen as names, as it stood when its games
 *  were played, so `playbook:deck-fingerprint` writes its row on the column
 *  code of every other deck. Never played again, never in the population
 *  (`playbook-synthetic-population.ts`'s `retiredDecks`).
 *
 *  - `eldrazi-ramp`: the Modern metagame list (`PRESET_SOURCES`,
 *    `data/modern-metagame-decks.json`) from 2026-11-06 until PR #11855
 *    (2026-12-05, issue #11853) took it out after the Malevolent Rumble and
 *    Basking Broodscale bans; 60 cards, maindeck only. */
export const RETIRED_DECKS: readonly (NamedDeck & { format: FormatId })[] = [
    {
        id: "eldrazi-ramp",
        name: "Eldrazi Ramp",
        pool: "modern",
        format: "modern",
        entries: namesToEntries(
            "Forest; Forest; Forest; Forest; Forest; Gemstone Caverns; Springleaf Drum; Pithing Needle; Blade of the Bloodchief; Blade of the Bloodchief; Ancient Stirrings; Ancient Stirrings; Ancient Stirrings; Ancient Stirrings; Dismember; Dismember; Eldrazi Temple; Eldrazi Temple; Eldrazi Temple; Eldrazi Temple; Emrakul, the Promised End; Emrakul, the Promised End; Emrakul, the Promised End; Emrakul, the Promised End; Urza's Saga; Urza's Saga; Urza's Saga; Urza's Saga; Yavimaya, Cradle of Growth; Boseiju, Who Endures; Boseiju, Who Endures; Haywire Mite; Soul-Guide Lantern; Cavern of Souls; Basking Broodscale; Basking Broodscale; Basking Broodscale; Basking Broodscale; Malevolent Rumble; Malevolent Rumble; Malevolent Rumble; Malevolent Rumble; Sowing Mycospawn; Sowing Mycospawn; Sowing Mycospawn; Sowing Mycospawn; Vexing Bauble; Shifting Woodland; Ugin's Labyrinth; Ugin's Labyrinth; Ugin's Labyrinth; Ugin's Labyrinth; Kozilek's Command; Kozilek's Command; Kozilek's Command; Kozilek's Command; Devourer of Destiny; Devourer of Destiny; Devourer of Destiny; Sire of Seven Deaths"
        ),
    },
];

/** A deck ready to seat: one entry per copy, every name resolved. */
export type SeatedDeck = {
    id: string;
    name: string;
    pool: string;
    format: FormatId;
    plan: string;
    cards: { cardId: string; cardName: string }[];
};

/** `deck` with every name resolved by `resolve`, or the names it could not
 *  resolve — a deck is seated whole or not at all. */
export function seatNamedDeck(
    deck: NamedDeck,
    format: FormatId,
    resolve: (name: string) => { id: string; name: string } | null
): { deck: SeatedDeck } | { unresolved: string[] } {
    const cards: SeatedDeck["cards"] = [];
    const unresolved: string[] = [];
    for (const entry of deck.entries) {
        const def = resolve(entry.name);
        if (!def) {
            unresolved.push(entry.name);
            continue;
        }
        for (let i = 0; i < entry.count; i++) {
            cards.push({ cardId: def.id, cardName: def.name });
        }
    }
    if (unresolved.length > 0) return { unresolved };
    return {
        deck: {
            id: deck.id,
            name: deck.name,
            pool: deck.pool,
            format,
            plan: planOfDeck(deck.id),
            cards,
        },
    };
}
