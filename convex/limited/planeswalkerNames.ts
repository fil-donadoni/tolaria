// Bot Drafter Seat names (issue #6912). Static data, generated once from
// Scryfall's `catalog/planeswalker-types` with the funny/Un-set entries and the
// non-character values (Duck, Dungeon, B.O.B., Comet, …) removed — no runtime
// fetch. Order is part of the contract: the seeded pick indexes into it, so
// reordering or editing the list reshuffles names for a given event seed.
export const PLANESWALKER_NAMES: readonly string[] = [
    "Ajani",
    "Aminatou",
    "Ashiok",
    "Basri",
    "Chandra",
    "Dack",
    "Daretti",
    "Davriel",
    "Domri",
    "Dovin",
    "Elspeth",
    "Estrid",
    "Freyalise",
    "Garruk",
    "Gideon",
    "Huatli",
    "Jace",
    "Jaya",
    "Jeska",
    "Karn",
    "Kasmina",
    "Kaya",
    "Kiora",
    "Koth",
    "Liliana",
    "Lukka",
    "Nahiri",
    "Narset",
    "Nicol Bolas",
    "Nissa",
    "Nixilis",
    "Oko",
    "Ob Nixilis",
    "Ral",
    "Rowan",
    "Saheeli",
    "Samut",
    "Sarkhan",
    "Sorin",
    "Szat",
    "Tamiyo",
    "Tezzeret",
    "Teferi",
    "Tibalt",
    "Ugin",
    "Venser",
    "Vivien",
    "Vraska",
    "Will",
    "Wrenn",
    "Xenagos",
    "Yanggu",
    "Yanling",
];

/** One fixed Scryfall print per name (PRD #11670, issue #11679): the card whose
 *  art is the Bot's avatar. A planeswalker of that name (the oracle subtype),
 *  main-set print preferred. Edited only with a guard run: every name owes a
 *  row (`planeswalkerNames.test.ts`). */
export const PLANESWALKER_PRINT_IDS: Readonly<Record<string, string>> = {
    Ajani: "2d911053-a026-4b20-ba2d-dbcc367c1413", // Ajani Goldmane
    Aminatou: "b7599783-c240-4425-9f3d-bd6970658a82", // Aminatou, the Fateshifter
    Ashiok: "f2df3258-c053-48a8-974f-d80899b2cd93", // Ashiok, Dream Render
    Basri: "ca854101-5a9b-455d-bf47-ad8f3d57afa7", // Basri Ket
    Chandra: "43da8995-77da-4ec4-94a5-5e7932a3c969", // Chandra Ablaze
    Dack: "0fa3fa12-531b-41a1-a71b-a1a2670cf2db", // Dack Fayden
    Daretti: "ad30aec2-cb67-4c92-9694-d33bef1884ee", // Daretti, Ingenious Iconoclast
    Davriel: "5b1a44f0-1db8-406a-b7d9-f883f947f7bd", // Davriel, Rogue Shadowmage
    Domri: "21b48170-99dd-440f-9954-fc229d6094d3", // Domri Rade
    Dovin: "2344e710-4570-41b6-af84-a3e7d784003a", // Dovin Baan
    Elspeth: "7c606af0-f3d1-44a4-b24e-ee1263569b1f", // Elspeth Resplendent
    Estrid: "3340b83e-72dc-42e2-9f93-92f732c047df", // Estrid, the Masked
    Freyalise: "52311be7-b484-4b14-a091-904c6b0c83d1", // Freyalise, Llanowar's Fury
    Garruk: "b4160322-ff40-41a4-887a-73cd6b85ae45", // Garruk Relentless
    Gideon: "39d51c5e-26cb-4276-a676-fabfef866248", // Gideon Blackblade
    Huatli: "6a5a6f7b-149d-46d3-9814-d38a302db17c", // Huatli, Dinosaur Knight
    Jace: "441af393-2f70-4765-ae95-730c1e1d864f", // Jace Beleren
    Jaya: "fa25fedc-6038-48c8-b42a-817ac186492e", // Jaya Ballard
    Jeska: "48caf4c4-745c-4072-bf3d-1a3fa7c3bc9c", // Jeska, Thrice Reborn
    Karn: "f9287151-95df-4f5a-b32a-4b0aea825452", // Karn Liberated
    Kasmina: "178bf300-38cf-4ab2-9e66-6fcaa112b649", // Kasmina, Enigma Sage
    Kaya: "166c0bd1-b59d-4644-832f-888a4ca3a0aa", // Kaya the Inexorable
    Kiora: "7a61b1a6-a75f-47b0-b215-de9708b6d773", // Kiora, Behemoth Beckoner
    Koth: "af8b9c79-a161-4d7d-944d-82a44a5f2ab9", // Koth of the Hammer
    Liliana: "6087f146-f468-472a-b248-fc7386ea3e63", // Liliana Vess
    Lukka: "6df77017-c4a7-4b79-a16b-26463bd6a96a", // Lukka, Bound to Ruin
    Nahiri: "408be425-b8a6-4c03-b2a6-7ff7bd6555e0", // Nahiri, Heir of the Ancients
    Narset: "4816d092-e34b-4397-8599-43d8e85a8f39", // Narset Transcendent
    "Nicol Bolas": "98b68dea-a7be-4f99-8a50-4c8cf0e0f7a9", // Nicol Bolas, Dragon-God
    Nissa: "1b4c26ab-0f7b-4163-b9e4-a415b91352a6", // Nissa Revane
    Nixilis: "14916e2d-73af-4747-a927-d2d4cb3e32db", // Ob Nixilis, the Hate-Twisted
    Oko: "1dab370a-1067-4d94-be1f-10362d4abf5a", // Oko, Lorwyn Liege
    "Ob Nixilis": "53b2d6e9-2a43-4ebe-9ae8-944375b46cce", // Ob Nixilis Reignited
    Ral: "fcdbb062-0b0b-4b4c-b4db-dd149f744baa", // Ral Zarek
    Rowan: "bcf0514e-63b3-4695-93ae-527524d48c25", // Rowan Kenrith
    Saheeli: "94b38464-39cd-4ee6-b9bf-a0bc1e128d9a", // Saheeli Rai
    Samut: "e0457e3f-56c1-401b-8e08-f04b95c55e2d", // Samut, Tyrant Smasher
    Sarkhan: "192452f8-93c2-4a20-a52b-0093741a9e45", // Sarkhan Unbroken
    Sorin: "e25b3a89-3a99-4e02-bf0c-a3cf450da1a1", // Sorin Markov
    Szat: "08768cf1-872c-40c5-87cb-e58d4cff8f50", // Tevesh Szat, Doom of Fools
    Tamiyo: "76776b24-a2e1-4590-88e7-8a421baf2fc4", // Tamiyo, Collector of Tales
    Tezzeret: "58265203-bc16-41d2-875c-2ff3b4870824", // Tezzeret the Schemer
    Teferi: "5d10b752-d9cb-419d-a5c4-d4ee1acb655e", // Teferi, Hero of Dominaria
    Tibalt: "7f9a24dc-8bc3-4528-8780-57fb108fdfbf", // Tibalt, Rakish Instigator
    Ugin: "64a5d494-efa1-446b-bebe-2ad36e154376", // Ugin, Eye of the Storms
    Venser: "24c9aafe-95d0-47c1-996e-21befbcaa578", // Venser, Visionary Traveler
    Vivien: "38769247-42a1-4571-9071-6d59fe28650a", // Vivien Reid
    Vraska: "8971938c-cd26-4b83-96d7-1408cd0b0de6", // Vraska the Unseen
    Will: "406a3ae5-f57e-40ff-8eac-a01781f2329f", // Will Kenrith
    Wrenn: "0aec3061-91cd-4454-be4c-9d4443f091dc", // Wrenn and One
    Xenagos: "3aecfe99-9c4b-4087-84ee-fb208fd22820", // Xenagos, the Reveler
    Yanggu: "eb8dae9a-dac2-4b80-b546-852b989bd8c1", // Jiang Yanggu
    Yanling: "a2ee3c3c-768b-434b-a121-6d897b2ae345", // Mu Yanling
};

/** FNV-1a over the seed string → a stable non-negative index source. */
function hashSeed(seed: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) {
        h ^= seed.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

/** The Bot's planeswalker name in a constructed game (issue #11679): a pure
 *  function of the game's seed, so the same game always reads the same name.
 *  Names equal (case-insensitive) to one in `avoid` — the human's nickname —
 *  are skipped. */
export function pickBotPlaneswalkerName(
    seed: string,
    avoid: readonly string[] = []
): string {
    const taken = new Set(avoid.map((n) => n.toLowerCase()));
    const pool = PLANESWALKER_NAMES.filter((n) => !taken.has(n.toLowerCase()));
    const names = pool.length > 0 ? pool : PLANESWALKER_NAMES;
    return names[hashSeed(seed) % names.length]!;
}

/** The art print of a planeswalker name, or `null` for any other name. */
export function planeswalkerPrintId(name: string): string | null {
    return PLANESWALKER_PRINT_IDS[name] ?? null;
}
