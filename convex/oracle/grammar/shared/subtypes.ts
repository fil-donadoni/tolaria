/**
 * CR 205.3 subtype tables — the only place the compiler decides that a
 * capitalised noun in a rules sentence is a SUBTYPE rather than a word it does
 * not know.
 *
 * ── Why a vendored table and not a heuristic ───────────────────────────────
 *
 * "Destroy target Wall." and "Sacrifice a Forest" name a subtype where the
 * grammar expects a noun, and nothing in the sentence says which card type is
 * implied — the reader is expected to know that Wall is a creature type and
 * Forest a land type. A heuristic ("a capitalised word is a creature type")
 * fails OPEN on exactly the cases that matter: it would read "target Aura" as
 * a creature and "target Urza's Tower" as a creature named Tower. So the
 * lists are transcribed from the vendored Comprehensive Rules and a word that
 * is in none of them is refused.
 *
 * Transcribed verbatim from data/cr/comprehensive-rules.txt (ADR 0098) —
 * CR 205.3g (artifact), CR 205.3h (enchantment), CR 205.3i (land),
 * CR 205.3k (spell) and CR 205.3m (creature). Planeswalker types (CR 205.3j)
 * joined them when a Grammar Rule first read one ("a Jace you control", CR
 * 701.4a behold, issue #10531); the engine's `gre/constants.ts` re-exports
 * the same table rather than keeping a second copy.
 *
 * Wizards adds subtypes with most sets, so this table goes stale the same way
 * a CR citation does: `bun run cr 205.3m` prints the current list, and
 * `scripts/__tests__/oracle-subtypes.test.ts` re-derives every list from the
 * vendored document and fails when the two disagree — so a `bun run cr:sync`
 * that brings in a new set reds the gate here instead of silently leaving a
 * new creature type unparseable.
 */

function set(csv: string): ReadonlySet<string> {
    return new Set(csv.split(","));
}

/** CR 205.3m — creature (and kindred) types. */
export const CREATURE_SUBTYPES: ReadonlySet<string> = set(
    "Advisor,Aenar,Aetherborn,Alien,Ally,Andorian,Android,Angel," +
        "Antelope,Ape,Archer,Archon,Armadillo,Army,Artificer,Assassin," +
        "Assembly-Worker,Astartes,Atog,Aurochs,Avatar,Azra,Badger,Bajoran," +
        "Balloon,Barbarian,Bard,Basilisk,Bat,Bear,Beast,Beaver,Beeble," +
        "Beholder,Berserker,Betazoid,Bird,Bison,Blinkmoth,Boar,Bolian,Borg," +
        "Brikar,Bringer,Brushwagg,C'tan,Caitian,Camarid,Camel,Capybara," +
        "Cardassian,Caribou,Carrier,Cat,Centaur,Child,Chimera,Citizen," +
        "Cleric,Clown,Cockatrice,Construct,Coward,Coyote,Crab,Crocodile," +
        "Custodes,Cyberman,Cyclops,Dalek,Dauthi,Demigod,Demon,Denobulan," +
        "Deserter,Detective,Devil,Dinosaur,Djinn,Doctor,Dog,Dragon,Drake," +
        "Dreadnought,Drix,Drone,Druid,Dryad,Dwarf,Echidna,Edosian,Efreet," +
        "Egg,El-Aurian,Elder,Eldrazi,Elemental,Elephant,Elf,Elk,Employee," +
        "Eternal,Excalbian,Eye,Faerie,Ferengi,Ferret,Fish,Flagbearer,Fox," +
        "Fractal,Frog,Fungus,Gamer,Gamma,Gargoyle,Germ,Giant,Giraffe,Gith," +
        "Glimmer,Gnoll,Gnome,Goat,Goblin,God,Golem,Gorgon,Gorn,Graveborn," +
        "Gremlin,Griffin,Guest,Hag,Halfling,Hamster,Harpy,Hedgehog,Hellion," +
        "Hero,Hippo,Hippogriff,Hirogen,Homarid,Homunculus,Horror,Horse," +
        "Human,Hydra,Hyena,Illusion,Illyrian,Imp,Incarnation,Inhuman," +
        "Inkling,Inquisitor,Insect,Jackal,Jellyfish,Jem'Hadar,Juggernaut," +
        "Kangaroo,Kavu,Kelpien,Kirin,Kithkin,Klingon,Knight,Kobold,Kor," +
        "Kraken,Kree,Kwejian,Lamia,Lammasu,Lanthanite,Leech,Lemur," +
        "Leviathan,Lhurgoyf,Licid,Lizard,Llama,Lobster,Manticore,Masticore," +
        "Medusan,Melkotian,Mercenary,Merfolk,Metathran,Minion,Minotaur," +
        "Mite,Mole,Monger,Mongoose,Monk,Monkey,Moogle,Moonfolk,Mount,Mouse," +
        "Mutant,Myr,Mystic,Na'kuhl,Nautilus,Necron,Nephilim,Nightmare," +
        "Nightstalker,Ninja,Noble,Noggle,Nomad,Nymph,Ocampa,Octopus," +
        "Officer,Ogre,Ooze,Orb,Orc,Orgg,Orion,Otter,Ouphe,Ox,Oyster," +
        "Pangolin,Peasant,Pegasus,Pentavite,Performer,Pest,Phelddagrif," +
        "Phoenix,Phyrexian,Pilot,Pincher,Pirate,Plant,Platypus,Porcupine," +
        "Possum,Praetor,Primarch,Prism,Processor,Q,Qu,Rabbit,Raccoon," +
        "Ranger,Rat,Rebel,Reflection,Rhino,Rigger,Robot,Rogue,Romulan," +
        "Sable,Salamander,Samurai,Sand,Saproling,Satyr,Scarecrow,Scientist," +
        "Scion,Scorpion,Scout,Sculpture,Seal,Serf,Serpent,Servo,Shade," +
        "Shaman,Shapeshifter,Shark,Sheep,Shi'ar,Siren,Skeleton,Skrull," +
        "Skunk,Slith,Sliver,Sloth,Slug,Snail,Snake,Soldier,Soltari," +
        "Sorcerer,Spawn,Specter,Spellshaper,Sphinx,Spider,Spike,Spirit," +
        "Splinter,Sponge,Spy,Squid,Squirrel,Starfish,Surrakar,Survivor," +
        "Symbiote,Synth,Talaxian,Talosian,Tamarian,Tellarite,Tentacle," +
        "Tetravite,Thalakos,Tholian,Thopter,Thrull,Tiefling,Time Lord,Tosk," +
        "Toy,Treefolk,Tribble,Trill,Trilobite,Triskelavite,Troll,Turtle," +
        "Tyranid,Unicorn,Utrom,Vampire,Varmint,Vau-N'Akat,Vedalken,Villain," +
        "Volver,Vorta,Vulcan,Wall,Walrus,Warlock,Warrior,Weasel,Weird," +
        "Werewolf,Whale,Wizard,Wolf,Wolverine,Wombat,Worm,Wraith,Wurm," +
        "Xindi,Yeti,Zombie,Zubera"
);

/** CR 205.3i — land types. */
export const LAND_SUBTYPES: ReadonlySet<string> = set(
    "Cave,Desert,Forest,Gate,Island,Lair,Locus,Mine,Mountain,Plains," +
        "Planet,Power-Plant,Sphere,Swamp,Tower,Town,Urza's"
);

/**
 * CR 305.6 — the five basic land types, in the ORDER the rule prints them.
 *
 * A LIST rather than a set, and ordered rather than alphabetical, because
 * this is what "the basic land type of your choice" (CR 608.2d) lowers to:
 * one `optionChoice` mode per entry, in this order. The order is therefore a
 * compiled byte, not a presentation detail — reordering it rewrites every
 * definition the land-type rule emits.
 *
 * It is the grammar's own copy of the catalogue's `BASIC_LAND_SUBTYPES`
 * (`cards/types.ts`) for the reason the tables above are vendored — the
 * compiler's source must live where `compilerHash` walks (`convex/oracle/**`,
 * `scripts/lib/oracle-lockfile.ts` § DRIVER_FILES), and the catalogue's card
 * type module is not somewhere a lockfile can be pinned to without going
 * stale on every unrelated card edit. `landTypeChange.test.ts` asserts the
 * two lists are identical, so a divergence is a red test rather than a
 * silent one-mode-out-of-order difference between a compiled card and the
 * hand-written one beside it (issue #4138).
 */
export const BASIC_LAND_SUBTYPE_ORDER: readonly string[] = [
    "Plains",
    "Island",
    "Swamp",
    "Mountain",
    "Forest",
];

/** CR 205.3j — planeswalker types. */
export const PLANESWALKER_TYPES: ReadonlySet<string> = new Set(
    (
        "Ajani,Aminatou,Angrath,Arlinn,Arzakon,Ashiok,Bahamut,Basri,Bolas," +
        "Calix,Chandra,Comet,Dack,Dakkon,Daretti,Davriel,Dellian,Dihada," +
        "Domri,Dovin,Dyfed,Ellywick,Elminster,Elspeth,Estrid,Feroz," +
        "Freyalise,Garruk,Gideon,Greensleeves,Grist,Guff,Huatli,Jace,Jared," +
        "Jaya,Jeska,Kaito,Karn,Kasmina,Kaya,Kiora,Koth,Liliana,Lolth,Lukka," +
        "Minsc,Mordenkainen,Nahiri,Narset,Niko,Nissa,Nixilis,Oko," +
        "Quintorius,Ral,Rowan,Saheeli,Samut,Sarkhan,Serra,Sifa,Sivitri," +
        "Sorin,Szat,Tamiyo,Tasha,Teferi,Teyo,Tezzeret,Thomil,Tibalt,Tyvar," +
        "Ugin,Urza,Venser,Vivien,Vraska,Vronos,Will,Windgrace,Worzel,Wrenn," +
        "Xenagos,Yanggu,Yanling,Zariel"
    ).split(",")
);

/** CR 205.3g — artifact types. */
export const ARTIFACT_SUBTYPES: ReadonlySet<string> = set(
    "Attraction,Blood,Bobblehead,Book,Clue,Communicator,Contraption," +
        "Equipment,Food,Fortification,Gold,Heartwood,Incubator,Infinity," +
        "Junk,Lander,Map,Mutagen,Powerstone,Spacecraft,Stone,Treasure," +
        "Vehicle,Vibranium"
);

/** CR 700.12 — "outlaw": an object with the Assassin, Mercenary, Pirate,
 *  Rogue and/or Warlock creature types. A word that names a GROUP of creature
 *  types, never a subtype of its own. */
export const OUTLAW_SUBTYPES: readonly string[] = [
    "Assassin",
    "Mercenary",
    "Pirate",
    "Rogue",
    "Warlock",
];

/** CR 205.3h — enchantment types. */
export const ENCHANTMENT_SUBTYPES: ReadonlySet<string> = set(
    "Aura,Background,Cartouche,Case,Class,Curse,Plan,Role,Room,Rune,Saga," +
        "Shard,Shrine"
);

/** CR 205.3k — spell types (instant and sorcery). */
export const SPELL_SUBTYPES: ReadonlySet<string> = set(
    "Adventure,Arcane,Lesson,Omen,Trap"
);

/**
 * True for a subtype a PERMANENT noun can be built on: creature, land,
 * artifact or planeswalker (CR 205.3m / 205.3i / 205.3g / 205.3j). An
 * enchantment or spell subtype is deliberately outside — it implies no card
 * type these readers have a fixture for.
 */
export function isPermanentSubtype(token: string): boolean {
    return (
        CREATURE_SUBTYPES.has(token) ||
        LAND_SUBTYPES.has(token) ||
        ARTIFACT_SUBTYPES.has(token) ||
        PLANESWALKER_TYPES.has(token)
    );
}

/**
 * CR 205.3m — a creature type whose plural is its singular ("Merfolk"). The
 * descriptor grammar marks a noun plural only by its trailing "s", so a bare
 * "Merfolk you control" reads singular; a frame whose own words ("get", "the
 * number of") make the noun a set asks here. Only a lone bare subtype
 * qualifies: a card type beside it keeps the "s" test.
 */
const INVARIANT_PLURAL_SUBTYPES: ReadonlySet<string> = new Set([
    "Merfolk",
    "Treefolk",
]);

export function isInvariantPluralSubject(value: {
    readonly types?: readonly string[];
    readonly subtypes?: readonly string[];
}): boolean {
    return (
        (value.types ?? []).length === 0 &&
        value.subtypes?.length === 1 &&
        INVARIANT_PLURAL_SUBTYPES.has(value.subtypes[0]!)
    );
}

/**
 * The plural nouns of CR 205.3 subtypes that are not the singular plus "s",
 * plural → singular. Only a spelling a cluster has measured is listed: an
 * irregular noun changes how every card printing it reads. The "-ves" and
 * "-ies" nouns came with the counted set ("the number of Elves on the
 * battlefield", "for each of the Allies …").
 */
const IRREGULAR_SUBTYPE_PLURALS: ReadonlyMap<string, string> = new Map([
    ["Mice", "Mouse"],
    ["Elves", "Elf"],
    ["Dwarves", "Dwarf"],
    ["Wolves", "Wolf"],
    ["Werewolves", "Werewolf"],
    ["Allies", "Ally"],
    ["Faeries", "Faerie"],
    ["Mercenaries", "Mercenary"],
]);

/**
 * The singular of a plural permanent-subtype noun ("Rats" → "Rat", "Mice" →
 * "Mouse"), or `null` when the word is no such plural.
 */
export function singularOfPermanentSubtype(word: string): string | null {
    const irregular = IRREGULAR_SUBTYPE_PLURALS.get(word);
    if (irregular !== undefined) return irregular;
    if (!word.endsWith("s")) return null;
    const singular = word.slice(0, -1);
    return isPermanentSubtype(singular) ? singular : null;
}
