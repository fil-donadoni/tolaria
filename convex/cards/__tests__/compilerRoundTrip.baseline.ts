// Guard C's BASELINE — the hand-written cards that do not round-trip through
// the Oracle compiler today (issue #2701, PRD #2693), split by DIRECTION OF
// DEFECT (issue #3050, ADR 0114 §5).
//
// ── What this list is ──────────────────────────────────────────────────────
//
// Guard C (`compilerRoundTrip.test.ts`) requires every hand-written card to
// either compile back into its own definition or name the fragment that stops
// it in a `compiler-gap: <fragment> (#issue)` marker. Grammar v0 reads a
// minority of the catalogue, so imposing that on 1756 pre-existing cards
// at once would mean 1756 markers written blind in one commit — noise that
// would say nothing about any card and would have to be re-derived every time
// a grammar slot ships. This file is the one-time amnesty instead.
//
// ── DIRECTION OF DEFECT ────────────────────────────────────────────────────
//
// A row records that a card does not round-trip. That single fact covers two
// OPPOSITE defects, and merging them is how a card bug ends up parked in a list
// labelled "the compiler can't read this yet" — a bug nobody is looking for
// (ADR 0114 §5). So the rows live in three arrays:
//
//   COMPILER_GAP_ROWS — the compiler refused the card outright (`unparsed`,
//     every row here today), or read it and got it wrong. Feeds the grammar
//     backlog with its fragment.
//   CARD_DEFECT_ROWS — the defect is on the HAND-WRITTEN side. Feeds a fix
//     ticket. Two shapes: the compiler produced a definition that disagrees and
//     the corpus sides with the compiler (#3046, #3047, #3073, #3074), and the
//     definition carries no `oracleText` at all, so the compiler's input is
//     missing rather than empty (#3075).
//   UNDETERMINED_ROWS — the compiler produced a definition, the two disagree,
//     and nobody has yet decided which encoding is canonical. A legitimate
//     terminal state for a row, but a QUEUE, not a resting place.
//
// What MOVES a row between them: an adjudication, recorded in the diff. A row
// leaves `UNDETERMINED_ROWS` for one of the other two when somebody decides
// which side is wrong; a `card-defect` row leaves the file entirely when its
// card is fixed; a `compiler-gap` row leaves when the grammar catches up. A row
// never arrives in the FILE — see SHRINK-ONLY below — but it may move BETWEEN
// the arrays, and one such move has already happened: issue #3075 backfilled
// `oracleText` on the 23 `no-oracle-text` rows, 15 of which round-trip
// immediately (deleted) while 8 became `unparsed` (Berserk, Channel,
// Conservator, Dwarven Warriors, Fear, Samite Healer, The Hive, Tireless
// Tracker) and moved to `COMPILER_GAP_ROWS`. That is the shape such a move
// takes: the union shrinks by the graduates alone, and the 8 are now ranked
// with every other grammar gap.
//
// The limit, stated rather than overclaimed: on a `mismatch` the table
// constrains nothing — all three directions are legal — so a card defect
// downgraded to `undetermined` passes this gate. What catches that is the same
// thing that catches a bogus baseline edit: the diff, under review, plus
// `KNOWN_DIVERGENCES` in `convex/oracle/__tests__/gold.test.ts`, which no card
// can start mismatching without joining, in prose.
//
// The eight rows the compiler DID read and disagreed with are the same eight
// `KNOWN_DIVERGENCES` enumerates in `convex/oracle/__tests__/gold.test.ts`, and
// that list is where each one's argument is written out in full. Six resolved
// against the card, two are encoding ties; this file records the verdict, that
// one records the reasoning.
//
// The direction is not decorative. `scripts/lib/baseline-triage.ts` enumerates
// the live `RoundTripVerdict` kinds each direction may rest on, recomputed
// through the same single comparator Guard C and the gold harness use, and the
// guard reds on a row whose verdict cannot support its declared direction. Read
// that file's header for why the table is asymmetric; the short version is that
// `unparsed` can only ever mean the compiler (there is no twin to argue with)
// and `no-oracle-text` can only ever mean the card (no grammar was involved).
//
// `bun run oracle:triage` prints the per-class counts and lists the two small
// classes by name.
//
// ── SHRINK-ONLY ────────────────────────────────────────────────────────────
//
// Generated ONCE, at the commit that introduced Guard C. It has no generator
// script on purpose: a regeneration command is a re-baseline command, and a
// baseline anybody can re-take is not a baseline. Three mechanisms hold it
// one-directional, all asserted in `compilerRoundTrip.test.ts`:
//
//   1. A card that starts round-tripping must LEAVE — a stale row (a card that
//      passes, or a name no card carries) reds the guard. So the list drains
//      by itself as grammar slots ship.
//   2. A card whose gap gets DOCUMENTED must leave — a valid `compiler-gap:`
//      marker and a baseline row are mutually exclusive, so writing the marker
//      is what removes the row.
//   3. It may never GROW (issue #5942), in two halves. Every row must be a
//      name in the frozen `compilerRoundTrip.amnesty.ts` (the names this file
//      held at birth, hash-pinned), so a new hand-written card cannot be
//      parked here, neither appended nor swapped into a graduating row's
//      freed slot. And `check:baseline-shrink`, in the lane, refuses a diff
//      that adds ANY name — the one case the amnesty cannot see, a graduated
//      card coming back after a compiler regression; that card carries a
//      marker naming the fragment instead. Both read names on the UNION, so
//      moving a row between the three arrays is free.
//
// A graduation is therefore a pure deletion here and nothing else: no count to
// lower, no log to append, so two grammar PRs graduating different cards touch
// disjoint lines.
//
// Each array is sorted by name (code-unit order), one per line, so a diff reads
// as the list of cards a change graduated.

import type { BaselineRow } from "../../../scripts/lib/baseline-triage";

/**
 * The compiler could not read the card, or read it and got it wrong. The
 * dominant class by three orders of magnitude, and the one PRD #2693 user
 * story 9 drains: each row's `unparsed` verdict carries the Oracle fragment
 * that beat the grammar, which is what ranks the next grammar rule.
 */
export const COMPILER_GAP_ROWS: readonly string[] = [
    "Abu Ja'far",
    "Adarkar Unicorn",
    "Addle",
    "Adeline, Resplendent Cathar",
    "Adventurers' Guildhouse",
    "Aegis of the Meek",
    "Aerathi Berserker",
    "Aether Rift",
    "Aggression",
    "Agonizing Demise",
    "Akron Legionnaire",
    "Alabaster Potion",
    "Aladdin's Lamp",
    "Ali from Cairo",
    "Allied Strategies",
    "Alloy Golem",
    "Amnesia",
    "Ancient Cornucopia",
    "Angelic Voices",
    "Angry Mob",
    "Angus Mackenzie",
    "Animate Artifact",
    "Animate Wall",
    "Ankh of Mishra",
    "Anti-Magic Aura",
    "Arboria",
    "Arcades Sabboth",
    "Arctic Foxes",
    "Arctic Merfolk",
    "Arcum's Sleigh",
    "Arcum's Weathervane",
    "Arcum's Whistle",
    "Argivian Blacksmith",
    "Argothian Pixies",
    "Argothian Treefolk",
    "Armageddon Clock",
    "Army of Allah",
    "Artifact Possession",
    "Artifact Ward",
    "Arwen, Mortal Queen",
    "Ashen Ghoul",
    "Ashes to Ashes",
    "Ashnod's Battle Gear",
    "Aspect of Wolf",
    "Aurochs",
    "Aurora Griffin",
    "Backfire",
    "Backlash",
    "Balduvian Hydra",
    "Balduvian Shaman",
    "Balm of Restoration",
    "Banshee",
    "Barbarian Guides",
    "Barbed Sextant",
    "Bartel Runeaxe",
    "Battering Ram",
    "Bend or Break",
    "Berserk",
    "Black Mana Battery",
    "Black Scarab",
    "Black Vise",
    "Blaze of Glory",
    "Blizzard",
    "Blood Lust",
    "Blue Mana Battery",
    "Blue Scarab",
    "Bog Down",
    "Bog Rats",
    "Bone Shaman",
    "Bottomless Vault",
    "Brand of Ill Omen",
    "Brassclaw Orcs",
    "Breath of Dreams",
    "Brothers of Fire",
    "Brown Ouphe",
    "Burnt Offering",
    "Call to Arms",
    "Callous Giant",
    "Camel",
    "Camouflage",
    "Candelabra of Tawnos",
    "Carnage Interpreter",
    "Cathedral of Serra",
    "Caverns of Despair",
    "Channel",
    "Chaos Lord",
    "Chaos Moon",
    "Chaoslace",
    "Chromatic Armor",
    "Chromium",
    "City of Shadows",
    "Clairvoyance",
    "Clergy of the Holy Nimbus",
    "Cloak of Confusion",
    "Clockwork Avian",
    "Clockwork Beast",
    "Clone",
    "Cloud Cover",
    "Coalition Victory",
    "Cockatrice",
    "Cocoon",
    "Collapsing Borders",
    "Collective Restraint",
    "Confound",
    "Consecrate Land",
    "Conservator",
    "Consult the Star Charts",
    "Consuming Aetherborn",
    "Conversion",
    "Copy Artifact",
    "Cori-Steel Cutter",
    "Corpse Dance",
    "Cosmic Horror",
    "Courser of Kruphix",
    "Craw Giant",
    "Crimson Acolyte",
    "Crown of the Ages",
    "Cuombajj Witches",
    "Currency Converter",
    "Curse Artifact",
    "Cursed Land",
    "Cursed Rack",
    "Cyclone",
    "Cyclopean Tomb",
    "Dance of Many",
    "Dance of the Dead",
    "Dark Sphere",
    "Dark Suspicions",
    "Death or Glory",
    "Death-Greeter's Champion",
    "Deathgrip",
    "Deathlace",
    "Deceit",
    "Deep Forest Hermit",
    "Deep Spawn",
    "Deep Water",
    "Delif's Cone",
    "Delif's Cube",
    "Demonic Consultation",
    "Demonic Hordes",
    "Desert",
    "Desert Nomads",
    "Despotic Scepter",
    "Destructive Flow",
    "Detonate",
    "Diabolic Vision",
    "Dingus Egg",
    "Disciple of Kangee",
    "Disintegrate",
    "Divine Intervention",
    "Divine Presence",
    "Do or Die",
    "Dominaria's Judgment",
    "Doomsday Specter",
    "Draco",
    "Drafna's Restoration",
    "Dragon Whelp",
    "Drain Life",
    "Drain Power",
    "Dralnu's Crusade",
    "Dread Wight",
    "Dreams of the Dead",
    "Dromar, the Banisher",
    "Drop of Honey",
    "Drought",
    "Dueling Grounds",
    "Dust to Dust",
    "Dwarven Armorer",
    "Dwarven Armory",
    "Dwarven Catapult",
    "Dwarven Hold",
    "Dwarven Song",
    "Earthbind",
    "Earthlink",
    "Earthlore",
    "Eater of the Dead",
    "Ebony Horse",
    "Echo of Eons",
    "Electric Eel",
    "Elkin Bottle",
    "Elven Riders",
    "Elves of Deep Shadow",
    "Elvish Champion",
    "Elvish Healer",
    "Elvish Scout",
    "Emperor of Bones",
    "Emrakul, the Aeons Torn",
    "Enchanted Being",
    "Enduring Innocence",
    "Enduring Renewal",
    "Energy Storm",
    "Energy Tap",
    "Ephemerate",
    "Equinox",
    "Erhnam Djinn",
    "Erosion",
    "Errantry",
    "Essence Filter",
    "Essence Vortex",
    "Eternal Flame",
    "Exotic Curse",
    "Eye for an Eye",
    "Falling Timber",
    "False Orders",
    "Fanatic of Rhonas",
    "Farrel's Mantle",
    "Farrelite Priest",
    "Fasting",
    "Feedback",
    "Fiery Justice",
    "Fight or Flight",
    "Fire Covenant",
    "Fire and Brimstone",
    "Fireball",
    "Flash",
    "Flashfires",
    "Flooded Woodlands",
    "Flow of Maggots",
    "Force of Nature",
    "Force of Negation",
    "Forcefield",
    "Forgotten Lore",
    "Fork",
    "Fortified Area",
    "Foxfire",
    "Freyalise Supplicant",
    "Freyalise's Winds",
    "Frost Giant",
    "Fylgja",
    "Gaea's Liege",
    "Gaea's Touch",
    "Game of Chaos",
    "Gangrenous Zombies",
    "General Jarkeld",
    "Generous Plunderer",
    "Ghazbán Ogre",
    "Ghitu Fire",
    "Ghostly Flame",
    "Giant Shark",
    "Giant Tortoise",
    "Giant Trap Door Spider",
    "Giant Turtle",
    "Glacial Chasm",
    "Glaciers",
    "Glyph of Destruction",
    "Glyph of Life",
    "Goblin Artisans",
    "Goblin Cadets",
    "Goblin Caves",
    "Goblin Flotilla",
    "Goblin King",
    "Goblin Kites",
    "Goblin Lyre",
    "Goblin Mutant",
    "Goblin Rock Sled",
    "Goblin Sappers",
    "Goblin Shrine",
    "Goblin Ski Patrol",
    "Goblin Snowman",
    "Goblin Wizard",
    "Goblins of the Flarg",
    "Goham Djinn",
    "Golgothian Sylex",
    "Gravity Sphere",
    "Great Defender",
    "Great Wall",
    "Green Mana Battery",
    "Green Scarab",
    "Grist, the Hunger Tide",
    "Grizzled Wolverine",
    "Guard Dogs",
    "Guardian Angel",
    "Guardian Beast",
    "Guardian Scalelord",
    "Gut, True Soul Zealot",
    "Halam Djinn",
    "Halfdane",
    "Halls of Mist",
    "Harsh Judgment",
    "Hasran Ogress",
    "Haunting Wind",
    "Headliner Scarlett",
    "Hecatomb",
    "Hellfire",
    "Heroic Defiance",
    "Heroism",
    "High Tide",
    "Hipparion",
    "Hobble",
    "Hogaak, Arisen Necropolis",
    "Hollow Trees",
    "Holy Light",
    "Homarid",
    "Homarid Spawning Bed",
    "Homarid Warrior",
    "Honden of Seeing Winds",
    "Honorable Scout",
    "Howling Mine",
    "Hunding Gjornersen",
    "Hunting Kavu",
    "Hypnotic Cloud",
    "Icatian Skirmishers",
    "Icatian Store",
    "Ice Cauldron",
    "Ice Floe",
    "Iceberg",
    "Icequake",
    "Icy Prison",
    "Illusionary Mask",
    "Illusionary Presence",
    "Illusionary Terrain",
    "Implements of Sacrifice",
    "In the Eye of Chaos",
    "Indestructible Aura",
    "Infernal Darkness",
    "Infernal Denizen",
    "Infinite Authority",
    "Infinite Hourglass",
    "Initiates of the Ebon Hand",
    "Inquisition",
    "Instill Energy",
    "Inti, Seneschal of the Sun",
    "Invisibility",
    "Ironclaw Orcs",
    "Island of Wak-Wak",
    "Ivory Guardians",
    "Jace, the Mind Sculptor",
    "Jade Monolith",
    "Jade Statue",
    "Jandor's Ring",
    "Jester's Mask",
    "Jeweled Amulet",
    "Jihad",
    "Johtull Wurm",
    "Jovial Evil",
    "Juggernaut",
    "Juntu Stakes",
    "Justice",
    "Kappa Cannoneer",
    "Karplusan Yeti",
    "Kavu Lair",
    "Kavu Runner",
    "Kavu Scout",
    "Keldon Twilight",
    "Khabál Ghoul",
    "Kjeldoran Elite Guard",
    "Kjeldoran Frostbeast",
    "Kjeldoran Guard",
    "Kjeldoran Royal Guard",
    "Kobold Drill Sergeant",
    "Kormus Bell",
    "Krovikan Elementalist",
    "Krovikan Sorcerer",
    "Krovikan Vampire",
    "Kudzu",
    "Laelia, the Blade Reforged",
    "Land Cap",
    "Lashknife Barrier",
    "Lava Tubes",
    "Ledger Shredder",
    "Legions of Lim-Dûl",
    "Leshrac's Sigil",
    "Library of Leng",
    "Lich",
    "Lifelace",
    "Lim-Dûl's Cohort",
    "Lim-Dûl's Hex",
    "Living Armor",
    "Living Artifact",
    "Living Lands",
    "Livonya Silone",
    "Loafing Giant",
    "Lobotomy",
    "Loran of the Third Path",
    "Lord of Atlantis",
    "Lord of the Pit",
    "Lorehold Charm",
    "Lost Order of Jarkeld",
    "Lure",
    "Lurker",
    "Lutri, the Spellchaser",
    "Magma Burst",
    "Magnetic Mountain",
    "Magnigoth Treefolk",
    "Magus of the Unseen",
    "Malicious Advice",
    "Mana Clash",
    "Mana Vortex",
    "Marauding Mako",
    "March of Souls",
    "Marhault Elsdragon",
    "Martyr's Cry",
    "Martyrs of Korlis",
    "Master of Death",
    "Master of the Hunt",
    "Maze of Ith",
    "Meekstone",
    "Melee",
    "Melting",
    "Mercenaries",
    "Merieke Ri Berit",
    "Merseine",
    "Metamorphosis",
    "Metathran Aerostat",
    "Metathran Transport",
    "Meteor Crater",
    "Meteor Shower",
    "Mijae Djinn",
    "Mind Bomb",
    "Mind Warp",
    "Mind Whip",
    "Minion of Leshrac",
    "Minion of Tevesh Szat",
    "Minsc & Boo, Timeless Heroes",
    "Miracle Worker",
    "Mirror Universe",
    "Mirrorwood Treefolk",
    "Mishra's Bauble",
    "Mishra's War Machine",
    "Mistfolk",
    "Moat",
    "Mogg Jailer",
    "Mold Demon",
    "Mole Worms",
    "Monsoon",
    "Morale",
    "Mountain Stronghold",
    "Mountain Titan",
    "Mudslide",
    "Musician",
    "Mystic Remora",
    "Márton Stromgald",
    "Nafs Asp",
    "Naked Singularity",
    "Nameless Race",
    "Natural Emergence",
    "Natural Order",
    "Necrite",
    "Necropolis",
    "Necropotence",
    "Nether Shadow",
    "Nether Void",
    "Nethergoyf",
    "Nettling Imp",
    "Nicol Bolas",
    "No More Lies",
    "Norritt",
    "Oath of Lim-Dûl",
    "Obelisk of Undoing",
    "Obsidian Acolyte",
    "Ocelot Pride",
    "Oko, Thief of Crowns",
    "Old Man of the Sea",
    "Omnath, Locus of Creation",
    "Orcish Artillery",
    "Orcish Cannoneers",
    "Orcish Captain",
    "Orcish Conscripts",
    "Orcish Farmer",
    "Orcish Spy",
    "Orcish Veteran",
    "Orgg",
    "Orim's Chant",
    "Orim's Touch",
    "Osai Vultures",
    "Otharri, Suns' Glory",
    "Oubliette",
    "Panic",
    "Paralyze",
    "Part Water",
    "Pendelhaven",
    "Pentad Prism",
    "Personal Incarnation",
    "Pestilence",
    "Petra Sphinx",
    "Phantasmal Mount",
    "Phantasmal Terrain",
    "Phlage, Titan of Fire's Fury",
    "Phyrexian Gremlins",
    "Phyrexian Infiltrator",
    "Phyrexian Tyranny",
    "Piety",
    "Plague Rats",
    "Plague Spores",
    "Planeswalker's Fury",
    "Planeswalker's Mischief",
    "Polar Kraken",
    "Portent",
    "Power Artifact",
    "Power Leak",
    "Power Sink",
    "Power Surge",
    "Powerleech",
    "Pox",
    "Preacher",
    "Priest of Yawgmoth",
    "Primal Clay",
    "Primordial Ooze",
    "Prismatic Ward",
    "Prison Barricade",
    "Psionic Blast",
    "Psionic Entity",
    "Psychic Allergy",
    "Psychic Frog",
    "Psychic Venom",
    "Purelace",
    "Pyramids",
    "Questing Beast",
    "Questing Phelddagrif",
    "Rabid Wombat",
    "Radiant Kavu",
    "Rag Man",
    "Ragavan, Nimble Pilferer",
    "Raging River",
    "Raiding Party",
    "Rainbow Vale",
    "Rally",
    "Rapid Fire",
    "Rasputin Dreamweaver",
    "Ray of Command",
    "Reality Twist",
    "Recall",
    "Reclamation",
    "Recoil",
    "Red Mana Battery",
    "Red Scarab",
    "Reflecting Mirror",
    "Remove Enchantments",
    "Reset",
    "Reverse Damage",
    "Reverse Polarity",
    "Reviving Vapors",
    "Rime Dryad",
    "Rith's Charm",
    "Rith, the Awakener",
    "Ritual of Subdual",
    "River Delta",
    "Robber of the Rich",
    "Rock Hydra",
    "Rocket Launcher",
    "Root Greevil",
    "Rooting Kavu",
    "Rout",
    "Ruham Djinn",
    "Rukh Egg",
    "Runed Arch",
    "Sacred Boon",
    "Sacrifice",
    "Safe Haven",
    "Samite Elder",
    "Samite Pilgrim",
    "Sand Silos",
    "Sandstorm",
    "Saproling Infestation",
    "Saproling Symbiosis",
    "Satya, Aetherflux Genius",
    "Savaen Elves",
    "Savage Offensive",
    "Scarecrow",
    "Scarred Puma",
    "Scarwood Bandits",
    "Scavenging Ghoul",
    "Scorching Lava",
    "Scythecat Cub",
    "Sea Kings' Blessing",
    "Seafarer's Quay",
    "Searing Rays",
    "Seasinger",
    "Season of the Witch",
    "Seeker",
    "Seer's Vision",
    "Seizures",
    "Seraph",
    "Serendib Djinn",
    "Sevinne's Reclamation",
    "Shapeshifter",
    "Shelkin Brownie",
    "Shelldock Isle",
    "Shield of the Ages",
    "Shyft",
    "Sibilant Spirit",
    "Simulacrum",
    "Sin, Spira's Punishment",
    "Singe",
    "Singing Tree",
    "Sinister Strength",
    "Siren's Call",
    "Skittish Kavu",
    "Skizzik",
    "Skyship Weatherlight",
    "Sleeper's Robe",
    "Smoke",
    "Sneak Attack",
    "Snow Devil",
    "Snow Fortress",
    "Snow Hound",
    "Snowblind",
    "Snowfall",
    "Soldevi Golem",
    "Soldevi Machinist",
    "Sorin, Lord of Innistrad",
    "Sorrow's Path",
    "Soul Barrier",
    "Soul Burn",
    "Soul Exchange",
    "Soul Kiss",
    "Sparring Golem",
    "Spectral Cloak",
    "Spectral Shield",
    "Spinal Embrace",
    "Spirit Shield",
    "Spiritual Sanctuary",
    "Spitting Slug",
    "Splinter Twin",
    "Spoils of Evil",
    "Spoils of War",
    "Spore Cloud",
    "Spreading Plague",
    "Springheart Nantuko",
    "Staff of the Ages",
    "Stampede",
    "Stand or Fall",
    "Star Compass",
    "Stench of Evil",
    "Stone Giant",
    "Storm Seeker",
    "Stormscape Battlemage",
    "Strength of Unity",
    "Stromgald Cabal",
    "Stunted Growth",
    "Sulam Djinn",
    "Sulfuric Vortex",
    "Sunfall",
    "Sunglasses of Urza",
    "Sunken Hope",
    "Surprise Deployment",
    "Sway of Illusion",
    "Sylvan Paradise",
    "Syphon Soul",
    "Tahngarth, Talruum Hero",
    "Tamiyo, Inquisitive Student",
    "Tangle",
    "Tawnos's Coffin",
    "Tawnos's Weaponry",
    "Teferi's Moat",
    "Teferi, Hero of Dominaria",
    "Tek",
    "Teleport",
    "Tetravus",
    "The Abyss",
    "The Fallen",
    "The Tabernacle at Pendrell Vale",
    "Thelon's Chant",
    "Thelon's Curse",
    "Thelonite Druid",
    "Thelonite Monk",
    "Thermokarst",
    "Thicket Basilisk",
    "Thoughtlace",
    "Thoughtleech",
    "Thrull Retainer",
    "Thrull Wizard",
    "Tidal Flats",
    "Tidal Influence",
    "Timberline Ridge",
    "Time Bomb",
    "Time Spiral",
    "Time Vault",
    "Timetwister",
    "Tinder Wall",
    "Titania's Song",
    "Tolaria",
    "Total War",
    "Touch of Darkness",
    "Touch of Vitae",
    "Tourach's Chant",
    "Tourach's Gate",
    "Tower of Coireall",
    "Toxic Deluge",
    "Tracker",
    "Transmute Artifact",
    "Traveler's Cloak",
    "Treva, the Renewer",
    "Tsabo's Assassin",
    "Twilight Diviner",
    "Twilight's Call",
    "Two-Headed Giant of Foriys",
    "Typhoon",
    "Umezawa's Jitte",
    "Uncle Istvan",
    "Undermine",
    "Undertow",
    "Unholy Citadel",
    "Uro, Titan of Nature's Wrath",
    "Urza's Avenger",
    "Urza's Filter",
    "Urza's Guilt",
    "Urza's Mine",
    "Urza's Power Plant",
    "Urza's Rage",
    "Urza's Tower",
    "Urza, Lord High Artificer",
    "Vaultborn Tyrant",
    "Veldt",
    "Venarian Gold",
    "Venom",
    "Venomous Breath",
    "Vesuvan Doppelganger",
    "Veteran Bodyguard",
    "Vexing Arcanix",
    "Vibrance",
    "Vibrating Sphere",
    "Vicious Rivalry",
    "Vile Consumption",
    "Viridian Joiner",
    "Visions",
    "Vodalian War Machine",
    "Voice of All",
    "Volcanic Eruption",
    "Walking Wall",
    "Wall of Tombstones",
    "Wall of Vapor",
    "Wall of Wonder",
    "Wandering Stream",
    "Warp Artifact",
    "Warped Devotion",
    "Wash Out",
    "Wayfaring Giant",
    "Well-Laid Plans",
    "Wheel of Fortune",
    "White Mana Battery",
    "White Scarab",
    "Whiteout",
    "Wiitigo",
    "Winds of Change",
    "Winnow",
    "Winter Blast",
    "Winter's Chill",
    "Wistfulness",
    "Withering Wisps",
    "Wolverine Pack",
    "Woolly Spider",
    "Word of Blasting",
    "Word of Command",
    "Word of Undoing",
    "Worms of the Earth",
    "Wormwood Treefolk",
    "Wrath of Marit Lage",
    "Xenic Poltergeist",
    "Yawgmoth Demon",
    "Ydwen Efreet",
    "Zanam Djinn",
    "Zelyon Sword",
    "Zur's Weirding",
];

/**
 * The defect is on the HAND-WRITTEN side: the compiler's reading is the
 * CR-faithful one.
 *
 * Usually that means fixing the card graduates the row — but not always:
 * Ashnod's Altar, the last row here, was the counter-example. Its reading was
 * right and the remedy was engine-side first (issue #3455 taught the non-stack
 * mana path to pay a filtered sacrifice), and only then the card flip that
 * graduated it (issue #3047). "Card-defect" names the SIDE the defect is on,
 * never the shape of its fix.
 *
 * Every row is now an adjudicated mismatch carrying its ticket inline. The
 * `no-oracle-text` half — 23 definitions that omitted `oracleText` entirely, so
 * the compiler's input was missing rather than empty — is gone: issue #3075
 * backfilled the field, 15 graduated on the spot and the 8 with real rules text
 * moved to `COMPILER_GAP_ROWS` as `unparsed`, which is what a card with an
 * Oracle line no grammar slot reads has always meant. The class cannot reopen:
 * `convex/oracle/__tests__/gold.test.ts` pins `withoutOracleText` at zero, and
 * that assertion is the durable guard, not the backfill.
 */
export const CARD_DEFECT_ROWS: readonly string[] = [];

/**
 * The compiler produced a definition, the two disagree, and which encoding is
 * canonical is an open question rather than a defect on either side.
 *
 * Empty since issue #3823: its last two rows (Horror of Horrors, Lava Dart)
 * were one question — a sacrifice cost naming a LAND TYPE written as
 * `{ types: ["Land"], subtypes: [...] }` beside the compiler's
 * `{ subtypes: [...] }`. CR 205.3i puts land types on lands only, so both
 * cards now write the subtype alone.
 */
export const UNDETERMINED_ROWS: readonly string[] = [];

const rows = (
    names: readonly string[],
    direction: BaselineRow["direction"]
): BaselineRow[] => names.map((name) => ({ name, direction }));

/**
 * The three classes as one list, sorted by name — what `triageBaseline` and
 * Guard C consume. Derived, never hand-maintained: a name appears here because
 * it appears in exactly one of the arrays above.
 */
export const BASELINE_ROWS: readonly BaselineRow[] = [
    ...rows(COMPILER_GAP_ROWS, "compiler-gap"),
    ...rows(CARD_DEFECT_ROWS, "card-defect"),
    ...rows(UNDETERMINED_ROWS, "undetermined"),
].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

/** The baseline's names alone — the exemption lookup Guard C does per card. */
export const COMPILER_ROUND_TRIP_BASELINE: readonly string[] =
    BASELINE_ROWS.map((row) => row.name);

// ── PER-LINE MISMATCHES ON MARKED CARDS (issue #11079) ─────────────────────
//
// A `compiler-gap:` / `hand-tail:` marker exempts the line it names, never its
// siblings: Guard C compares every other line the compiler reads with the
// hand-written ability it maps onto (`roundTripLines`, `convex/oracle/gold.ts`).
// These are the mismatches that stood when that comparison shipped. The list
// only SHRINKS — a row whose line now compares equal reds as stale, and the
// row count is pinned by `LINE_MISMATCH_CEILING` — and each row carries the
// same direction discipline as the card rows above:
//
//   compiler-gap — the compiled line is the side to change (it reads the line
//     wrong, or alone it cannot see what a sibling line supplies).
//   card-defect  — the hand-written side is wrong; `issue` names the fix.
//   undetermined — both bodies behave alike, spelled two ways (a dual
//     encoding, or a keyword the card builds from its own expansion); `note`
//     names the two spellings.
//
// `line` is the NORMALISED Oracle line, as `compileCardLines` reports it
// (`{self}` for the card's name, `-` for a loyalty minus).

export interface LineMismatchRow {
    readonly card: string;
    readonly line: string;
    readonly direction: "compiler-gap" | "card-defect" | "undetermined";
    readonly note: string;
    /** Required for `card-defect`: the issue that fixes the card. */
    readonly issue?: number;
}

export const LINE_MISMATCH_ROWS: readonly LineMismatchRow[] = [
    {
        card: "Bolas's Citadel",
        line: "{T}, Sacrifice ten nonland permanents: Each opponent loses 10 life.",
        direction: "undetermined",
        note: "nonland filter: `excludeTypes` alone vs the permanent types plus `excludeTypes`",
    },
    {
        card: "Cromat",
        line: "{G}{U}: Put {self} on top of its owner's library.",
        direction: "undetermined",
        note: "library top: omitted `position` (top by default) vs `position: 1`",
    },
    {
        card: "Hexdrinker",
        line: "Protection from everything",
        direction: "compiler-gap",
        note: "a level band's keyword, read alone as an unconditional printed keyword",
    },
    {
        card: "Hexdrinker",
        line: "Protection from instants",
        direction: "compiler-gap",
        note: "a level band's keyword, read alone as an unconditional printed keyword",
    },
    {
        card: "Keen-Eyed Curator",
        line: "{1}: Exile target card from a graveyard.",
        direction: "compiler-gap",
        note: "the exile links to its source for the sibling line that counts those cards; alone the line cannot see that",
    },
    {
        card: "Liliana of the Veil",
        line: "+1: Each player discards a card.",
        direction: "undetermined",
        note: "hand pick: `choice` kind `choose-hand-card` vs `discard-hand`",
    },
    {
        card: "Sword of the Meek",
        line: "Equip {2}",
        direction: "undetermined",
        note: "generic mana: `X: 2` vs `generic: 2`",
    },
];

/** The row count when the per-line comparison shipped. Lower it as rows
 *  leave; never raise it — a new mismatch is fixed or filed, not parked. */
export const LINE_MISMATCH_CEILING = 8;
