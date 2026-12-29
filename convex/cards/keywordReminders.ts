// Keyword Reminders — one player-facing sentence per implemented keyword of
// the Mechanics Registry (`mechanicsRegistry.ts`), issue #11689 (PRD issue
// #11670, story 42–44). Reminder text in the CR 207.2a sense: a short
// summary of the rule a keyword stands for, written for the player who has
// never met the keyword.
//
// Kept apart from the registry's `binding` / `note` on purpose: those are
// developer notes (module paths, issue numbers, simplifications) and a player
// must never read them. A sentence here is DATA, never derived from a note.
//
// Source: the vendored Comprehensive Rules (ADR 0098). The rules document
// prints no reminder text of its own, so each sentence summarises the
// definitional rule its `source` names — a rule id (`bun run cr <id>`) or, for
// a keyword that exists only as a glossary entry, `glossary:<Term>`. The
// static guard (`__tests__/keywordReminders.test.ts`) resolves every source
// against the vendored text and reds on an implemented keyword with no
// sentence, a sentence for a keyword that is not implemented, a sentence
// that is not one sentence, or one that leaks a developer note.

import type { MechanicRow } from "./mechanicsRegistry";

export interface KeywordReminder {
    /** The vendored rule the sentence summarises: a rule id ("702.9b") or
     *  `glossary:<Term>` for a glossary-only keyword. */
    readonly source: string;
    /** One player-facing sentence. */
    readonly text: string;
}

/** The registry rows that owe a reminder sentence: every IMPLEMENTED keyword
 *  ability or keyword action. Ability words, cast riders and the other
 *  non-keyword kinds never print as a keyword on a card. */
export function owesKeywordReminder(row: MechanicRow): boolean {
    return (
        row.status === "implemented" &&
        (row.kind === "keyword-ability" || row.kind === "keyword-action")
    );
}

/** Keyed by `MechanicRow.id`. */
export const KEYWORD_REMINDERS: Readonly<Record<string, KeywordReminder>> = {
    // ── Keyword actions ──────────────────────────────────────────────────
    activate: {
        source: "701.2a",
        text: "To activate an ability is to put it on the stack and pay its costs so that it will resolve and have its effect.",
    },
    attach: {
        source: "701.3a",
        text: "To attach an Aura, Equipment, or Fortification is to move it onto the object or player it will enchant, equip, or fortify.",
    },
    behold: {
        source: "701.4a",
        text: "To behold a quality is to reveal a card with that quality from your hand or choose a permanent with that quality you control.",
    },
    cast: {
        source: "701.5a",
        text: "To cast a spell is to take it from where it is (usually your hand), put it on the stack, and pay its costs.",
    },
    counter: {
        source: "701.6a",
        text: "A countered spell or ability is removed from the stack without resolving, and none of its effects happen.",
    },
    create: {
        source: "701.7a",
        text: "To create a token is to put a token with the stated characteristics onto the battlefield.",
    },
    destroy: {
        source: "701.8a",
        text: "A destroyed permanent is moved from the battlefield to its owner’s graveyard.",
    },
    discard: {
        source: "701.9a",
        text: "To discard a card is to move it from your hand to your graveyard.",
    },
    double: {
        source: "701.10a",
        text: "To double a value is to add as much again: a creature’s power gets +X, where X is its power as the effect applies.",
    },
    exchange: {
        source: "701.12a",
        text: "To exchange two things, such as control of two permanents, is to swap them, and if the whole exchange can’t happen, none of it does.",
    },
    exile: {
        source: "701.13a",
        text: "To exile a card is to move it to the exile zone, apart from the rest of the game.",
    },
    fight: {
        source: "701.14a",
        text: "When two creatures fight, each deals damage equal to its power to the other.",
    },
    investigate: {
        source: "701.16a",
        text: "To investigate is to create a Clue token, an artifact with “{2}, Sacrifice this token: Draw a card.”",
    },
    mill: {
        source: "701.17a",
        text: "To mill N is to put the top N cards of your library into your graveyard.",
    },
    play: {
        source: "701.18b",
        text: "To play a card is to play it as a land or cast it as a spell, whichever fits.",
    },
    regenerate: {
        source: "701.19a",
        text: "The next time a regenerated permanent would be destroyed this turn, instead it is tapped, all damage is removed from it, and it is removed from combat.",
    },
    reveal: {
        source: "701.20a",
        text: "To reveal a card is to show it to all players without moving it from its zone.",
    },
    sacrifice: {
        source: "701.21a",
        text: "To sacrifice a permanent you control is to put it into its owner’s graveyard, which isn’t destroying it, so regeneration and indestructible can’t save it.",
    },
    scry: {
        source: "701.22a",
        text: "To scry N, look at the top N cards of your library, then put any number of them on the bottom and the rest on top in any order.",
    },
    search: {
        source: "701.23a",
        text: "To search a zone is to look through all the cards in it, even a hidden one, for a card that matches the description.",
    },
    shuffle: {
        source: "701.24a",
        text: "To shuffle a library is to randomize its cards so that no player knows their order.",
    },
    surveil: {
        source: "701.25a",
        text: "To surveil N, look at the top N cards of your library, then put any number of them into your graveyard and the rest on top in any order.",
    },
    "tap-and-untap": {
        source: "701.26a",
        text: "To tap a permanent is to turn it sideways, and to untap it is to turn it back upright.",
    },
    transform: {
        source: "701.27a",
        text: "To transform a permanent is to turn it over so that its other face is up.",
    },
    fateseal: {
        source: "701.29a",
        text: "To fateseal N, look at the top N cards of an opponent’s library, then put any number of them on the bottom and the rest on top in any order.",
    },
    proliferate: {
        source: "701.34a",
        text: "To proliferate, choose any number of permanents and players that have counters, then give each one more counter of each kind it already has.",
    },
    monstrosity: {
        source: "701.37a",
        text: "If this permanent isn’t monstrous, put N +1/+1 counters on it and it becomes monstrous.",
    },
    meld: {
        source: "701.42a",
        text: "To meld a meld pair, put both cards onto the battlefield back face up and combined into a single permanent.",
    },
    exert: {
        source: "701.43a",
        text: "An exerted permanent won’t untap during your next untap step.",
    },
    explore: {
        source: "701.44a",
        text: "When a permanent explores, reveal the top card of your library: put it into your hand if it’s a land, otherwise put a +1/+1 counter on that permanent and you may put the card into your graveyard.",
    },
    adapt: {
        source: "701.46a",
        text: "If this permanent has no +1/+1 counters on it, put N +1/+1 counters on it.",
    },
    amass: {
        source: "701.47a",
        text: "To amass N, put N +1/+1 counters on an Army you control, first creating a 0/0 black Army creature token if you control none.",
    },
    learn: {
        source: "701.48a",
        text: "To learn, you may discard a card to draw a card, or else you may reveal a Lesson card you own from outside the game and put it into your hand.",
    },
    connive: {
        source: "701.50a",
        text: "When a permanent connives, its controller draws a card, then discards a card, and if a nonland card was discarded, puts a +1/+1 counter on it.",
    },
    incubate: {
        source: "701.53a",
        text: "To incubate N, create an Incubator artifact token with N +1/+1 counters on it that can transform for {2} into a 0/0 Phyrexian artifact creature.",
    },
    cloak: {
        source: "701.58a",
        text: "To cloak a card, put it onto the battlefield face down as a 2/2 creature with ward {2}, which you may turn face up for its mana cost if it’s a creature card.",
    },
    "collect-evidence": {
        source: "701.59a",
        text: "To collect evidence N, exile any number of cards from your graveyard with total mana value N or greater.",
    },
    forage: {
        source: "701.61a",
        text: "To forage, exile three cards from your graveyard or sacrifice a Food.",
    },
    "the-ring-tempts-you": {
        source: "701.54a",
        text: "Each time the Ring tempts you, choose a creature you control; it becomes your Ring-bearer until another creature becomes your Ring-bearer or another player gains control of it.",
    },
    "manifest-dread": {
        source: "701.62a",
        text: "To manifest dread, look at the top two cards of your library, put one onto the battlefield face down as a 2/2 creature, and put the other into your graveyard.",
    },
    blight: {
        source: "701.68a",
        text: "To blight N, put N -1/-1 counters on a creature you control.",
    },
    heal: {
        source: "701.69a",
        text: "To heal damage dealt to a permanent, remove all damage marked on it.",
    },
    "empower-jace": {
        source: "701.71a",
        text: "To empower Jace N, put N loyalty counters on a Jace planeswalker token you control, first creating a blue Jace token with 0 loyalty if you control none.",
    },
    airbend: {
        source: "701.65a",
        text: "To airbend a permanent or spell is to exile it, and for as long as it stays exiled its owner may cast it by paying {2} rather than its mana cost.",
    },
    waterbend: {
        source: "701.67a",
        text: "While paying a waterbend cost, you may tap an untapped artifact or creature you control for each generic mana in it instead of paying that mana.",
    },
    earthbend: {
        source: "701.66a",
        text: "Target land you control becomes a 0/0 creature with haste and gets N +1/+1 counters, and when it dies or is exiled, it returns to the battlefield tapped under your control.",
    },

    // ── Keyword abilities ────────────────────────────────────────────────
    deathtouch: {
        source: "702.2b",
        text: "Any amount of damage this deals to a creature is enough to destroy it.",
    },
    defender: {
        source: "702.3b",
        text: "This creature can’t attack.",
    },
    "double-strike": {
        source: "702.4b",
        text: "This creature deals both first-strike and regular combat damage.",
    },
    enchant: {
        source: "702.5a",
        text: "An Aura can target and be attached only to the kind of object or player its enchant ability names.",
    },
    equip: {
        source: "702.6a",
        text: "Pay the equip cost to attach this Equipment to target creature you control, only any time you could cast a sorcery.",
    },
    "first-strike": {
        source: "702.7b",
        text: "This creature deals combat damage before creatures without first strike.",
    },
    flash: {
        source: "702.8a",
        text: "You may cast this spell any time you could cast an instant.",
    },
    flying: {
        source: "702.9b",
        text: "This creature can’t be blocked except by creatures with flying or reach.",
    },
    haste: {
        source: "702.10b",
        text: "This creature can attack and {T} as soon as it comes under your control.",
    },
    hexproof: {
        source: "702.11b",
        text: "This permanent can’t be the target of spells or abilities your opponents control.",
    },
    "hexproof-from": {
        source: "702.11d",
        text: "This permanent can’t be the target of spells your opponents control with the named quality, or of abilities they control from sources with it.",
    },
    indestructible: {
        source: "702.12b",
        text: "Damage and effects that say “destroy” don’t destroy this permanent.",
    },
    intimidate: {
        source: "702.13b",
        text: "This creature can’t be blocked except by artifact creatures and/or creatures that share a color with it.",
    },
    landwalk: {
        source: "702.14c",
        text: "This creature can’t be blocked as long as the defending player controls a land of the named type.",
    },
    lifelink: {
        source: "702.15b",
        text: "Damage dealt by this also causes you to gain that much life.",
    },
    protection: {
        source: "702.16b",
        text: "This can’t be blocked, targeted, dealt damage, enchanted, or equipped by anything with the named quality.",
    },
    reach: {
        source: "702.17b",
        text: "This creature can block creatures with flying.",
    },
    shroud: {
        source: "702.18a",
        text: "This permanent or player can’t be the target of spells or abilities.",
    },
    trample: {
        source: "702.19b",
        text: "Once this attacking creature has assigned lethal damage to all its blockers, it can assign the rest of its combat damage to the player, planeswalker, or battle it’s attacking.",
    },
    vigilance: {
        source: "702.20b",
        text: "Attacking doesn’t cause this creature to tap.",
    },
    ward: {
        source: "702.21a",
        text: "Whenever this permanent becomes the target of a spell or ability an opponent controls, counter it unless that player pays the ward cost.",
    },
    banding: {
        source: "702.22c",
        text: "Any creatures with banding, and up to one without, can attack as a band, and when a creature with banding blocks or is in a blocked band, its controller divides the opposing creatures’ combat damage as they choose.",
    },
    rampage: {
        source: "702.23a",
        text: "Whenever this creature becomes blocked, it gets +N/+N until end of turn for each creature blocking it beyond the first.",
    },
    "cumulative-upkeep": {
        source: "702.24a",
        text: "At the beginning of your upkeep, put an age counter on this permanent, then sacrifice it unless you pay its upkeep cost once for each age counter on it.",
    },
    flanking: {
        source: "702.25a",
        text: "Whenever a creature without flanking blocks this creature, the blocking creature gets -1/-1 until end of turn.",
    },
    phasing: {
        source: "702.26a",
        text: "This phases in or out before you untap during each of your untap steps, and while it’s phased out it’s treated as though it doesn’t exist.",
    },
    buyback: {
        source: "702.27a",
        text: "You may pay an additional buyback cost as you cast this spell, and if you do, it returns to your hand instead of your graveyard as it resolves.",
    },
    shadow: {
        source: "702.28b",
        text: "This creature can block or be blocked by only creatures with shadow.",
    },
    cycling: {
        source: "702.29a",
        text: "Pay the cycling cost and discard this card from your hand to draw a card.",
    },
    typecycling: {
        source: "702.29e",
        text: "Pay the typecycling cost and discard this card from your hand to search your library for a card of the named type, reveal it, and put it into your hand, then shuffle.",
    },
    echo: {
        source: "702.30a",
        text: "At the beginning of your upkeep, if this came under your control since your last upkeep, sacrifice it unless you pay its echo cost.",
    },
    horsemanship: {
        source: "702.31b",
        text: "This creature can’t be blocked except by creatures with horsemanship.",
    },
    fading: {
        source: "702.32a",
        text: "This permanent enters with N fade counters on it, and at the beginning of your upkeep you remove one or, if you can’t, sacrifice it.",
    },
    kicker: {
        source: "702.33a",
        text: "You may pay an additional kicker cost as you cast this spell, and a kicked spell gets its extra effect.",
    },
    multikicker: {
        source: "702.33c",
        text: "You may pay an additional multikicker cost any number of times as you cast this spell, and its effect counts each payment.",
    },
    flashback: {
        source: "702.34a",
        text: "You may cast this card from your graveyard for its flashback cost, and then it’s exiled.",
    },
    madness: {
        source: "702.35a",
        text: "If you discard this card, discard it into exile, and you may then cast it for its madness cost or put it into your graveyard.",
    },
    fear: {
        source: "702.36b",
        text: "This creature can’t be blocked except by artifact creatures and/or black creatures.",
    },
    morph: {
        source: "702.37a",
        text: "You may cast this card face down as a 2/2 creature for {3}, and turn it face up any time for its morph cost.",
    },
    provoke: {
        source: "702.39a",
        text: "Whenever this creature attacks, you may have target creature defending player controls untap and block it if able.",
    },
    storm: {
        source: "702.40a",
        text: "When you cast this spell, copy it for each spell cast before it this turn.",
    },
    affinity: {
        source: "702.41a",
        text: "This spell costs {1} less to cast for each permanent of the named kind you control.",
    },
    modular: {
        source: "702.43a",
        text: "This enters with N +1/+1 counters on it, and when it’s put into a graveyard from the battlefield, you may put its +1/+1 counters on target artifact creature.",
    },
    sunburst: {
        source: "702.44a",
        text: "This enters with a +1/+1 counter on it, or a charge counter if it isn’t a creature, for each color of mana spent to cast it.",
    },
    splice: {
        source: "702.47a",
        text: "As you cast a spell of the named kind, you may reveal this card from your hand and pay its splice cost to add this card’s effects to that spell.",
    },
    ninjutsu: {
        source: "702.49a",
        text: "Pay the ninjutsu cost and return an unblocked attacker you control to its owner’s hand to put this card onto the battlefield from your hand tapped and attacking.",
    },
    epic: {
        source: "702.50a",
        text: "For the rest of the game you can’t cast spells, and at the beginning of each of your upkeeps you copy this spell except for its epic ability.",
    },
    convoke: {
        source: "702.51a",
        text: "Each creature you tap while casting this spell pays for {1} or one mana of that creature’s color.",
    },
    transmute: {
        source: "702.53a",
        text: "Pay the transmute cost and discard this card, only as a sorcery, to search your library for a card with the same mana value, reveal it, and put it into your hand, then shuffle.",
    },
    replicate: {
        source: "702.56a",
        text: "When you cast this spell, copy it for each time you paid its replicate cost, and you may choose new targets for the copies.",
    },
    "split-second": {
        source: "702.61a",
        text: "As long as this spell is on the stack, players can’t cast spells or activate abilities that aren’t mana abilities.",
    },
    suspend: {
        source: "702.62a",
        text: "Rather than cast this card from your hand, you may pay its suspend cost and exile it with N time counters, removing one at the beginning of each of your upkeeps, and when the last is removed you may cast it without paying its mana cost.",
    },
    vanishing: {
        source: "702.63a",
        text: "This permanent enters with N time counters on it, you remove one at the beginning of your upkeep, and when the last is removed you sacrifice it.",
    },
    delve: {
        source: "702.66a",
        text: "Each card you exile from your graveyard while casting this spell pays for {1}.",
    },
    gravestorm: {
        source: "702.69a",
        text: "When you cast this spell, copy it for each permanent put into a graveyard from the battlefield this turn.",
    },
    changeling: {
        source: "702.73a",
        text: "This object is every creature type.",
    },
    evoke: {
        source: "702.74a",
        text: "You may cast this spell for its evoke cost, and if you do, it’s sacrificed when it enters.",
    },
    dredge: {
        source: "702.52a",
        text: "As long as you have at least N cards in your library, if you would draw a card, you may instead mill N cards and return this card from your graveyard to your hand.",
    },
    hideaway: {
        source: "702.75a",
        text: "When this permanent enters, look at the top N cards of your library, exile one of them face down, and put the rest on the bottom in a random order.",
    },
    conspire: {
        source: "702.78a",
        text: "As you cast this spell, you may tap two untapped creatures you control that share a color with it, and if you do, copy it.",
    },
    persist: {
        source: "702.79a",
        text: "When this permanent is put into a graveyard from the battlefield, if it had no -1/-1 counters on it, return it to the battlefield with a -1/-1 counter on it.",
    },
    wither: {
        source: "702.80a",
        text: "This deals damage to creatures in the form of -1/-1 counters.",
    },
    retrace: {
        source: "702.81a",
        text: "You may cast this card from your graveyard by discarding a land card in addition to paying its other costs.",
    },
    exalted: {
        source: "702.83a",
        text: "Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.",
    },
    unearth: {
        source: "702.84a",
        text: "Pay the unearth cost, only as a sorcery, to return this card from your graveyard to the battlefield with haste, exiling it at the next end step or if it would leave the battlefield.",
    },
    cascade: {
        source: "702.85a",
        text: "When you cast this spell, exile cards from the top of your library until you exile a nonland card with lesser mana value, which you may cast without paying its mana cost, then put the rest on the bottom in a random order.",
    },
    annihilator: {
        source: "702.86a",
        text: "Whenever this creature attacks, defending player sacrifices N permanents.",
    },
    "level-up": {
        source: "702.87a",
        text: "Pay the level up cost, only as a sorcery, to put a level counter on this permanent.",
    },
    rebound: {
        source: "702.88a",
        text: "If you cast this spell from your hand, exile it as it resolves, and at the beginning of your next upkeep you may cast it from exile without paying its mana cost.",
    },
    "umbra-armor": {
        source: "702.89a",
        text: "If enchanted permanent would be destroyed, instead remove all damage from it and destroy this Aura.",
    },
    infect: {
        source: "702.90b",
        text: "This deals damage to creatures in the form of -1/-1 counters and to players in the form of poison counters.",
    },
    "battle-cry": {
        source: "702.91a",
        text: "Whenever this creature attacks, each other attacking creature gets +1/+0 until end of turn.",
    },
    "living-weapon": {
        source: "702.92a",
        text: "When this Equipment enters, create a 0/0 black Phyrexian Germ creature token, then attach this Equipment to it.",
    },
    undying: {
        source: "702.93a",
        text: "When this permanent is put into a graveyard from the battlefield, if it had no +1/+1 counters on it, return it to the battlefield with a +1/+1 counter on it.",
    },
    miracle: {
        source: "702.94a",
        text: "If this is the first card you drew this turn, you may reveal it and cast it right away for its miracle cost.",
    },
    overload: {
        source: "702.96a",
        text: "You may cast this spell for its overload cost, and if you do, change its text by replacing every instance of “target” with “each”.",
    },
    unleash: {
        source: "702.98a",
        text: "You may have this permanent enter with an additional +1/+1 counter on it, and it can’t block as long as it has a +1/+1 counter on it.",
    },
    cipher: {
        source: "702.99a",
        text: "You may exile this spell card encoded on a creature you control, and whenever that creature deals combat damage to a player, you may cast a copy of the encoded card without paying its mana cost.",
    },
    evolve: {
        source: "702.100a",
        text: "Whenever a creature you control enters, if it has greater power or greater toughness than this creature, put a +1/+1 counter on this creature.",
    },
    extort: {
        source: "702.101a",
        text: "Whenever you cast a spell, you may pay {W/B}, and if you do, each opponent loses 1 life and you gain that much life.",
    },
    fuse: {
        source: "702.102a",
        text: "You may cast one or both halves of this card from your hand.",
    },
    bestow: {
        source: "702.103a",
        text: "If you cast this card for its bestow cost, it’s an Aura spell with enchant creature, and it becomes a creature again if it isn’t attached to a creature.",
    },
    dethrone: {
        source: "702.105a",
        text: "Whenever this creature attacks the player with the most life or tied for most life, put a +1/+1 counter on it.",
    },
    prowess: {
        source: "702.108a",
        text: "Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.",
    },
    dash: {
        source: "702.109a",
        text: "You may cast this spell for its dash cost, and if you do, it gains haste and returns to its owner’s hand at the beginning of the next end step.",
    },
    menace: {
        source: "702.111b",
        text: "This creature can’t be blocked except by two or more creatures.",
    },
    devoid: {
        source: "702.114a",
        text: "This card has no color.",
    },
    ingest: {
        source: "702.115a",
        text: "Whenever this creature deals combat damage to a player, that player exiles the top card of their library.",
    },
    myriad: {
        source: "702.116a",
        text: "Whenever this creature attacks, for each opponent other than defending player, you may create a token copy of it tapped and attacking that player or a planeswalker they control, and the tokens are exiled at end of combat.",
    },
    skulk: {
        source: "702.118b",
        text: "This creature can’t be blocked by creatures with greater power.",
    },
    emerge: {
        source: "702.119a",
        text: "You may cast this spell by sacrificing a creature and paying its emerge cost reduced by that creature’s mana value.",
    },
    escalate: {
        source: "702.120a",
        text: "Pay the escalate cost for each mode you choose beyond the first.",
    },
    melee: {
        source: "702.121a",
        text: "Whenever this creature attacks, it gets +1/+1 until end of turn for each opponent you attacked with a creature this combat.",
    },
    crew: {
        source: "702.122a",
        text: "Tap any number of other untapped creatures you control with total power N or more to make this Vehicle an artifact creature until end of turn.",
    },
    undaunted: {
        source: "702.125a",
        text: "This spell costs {1} less to cast for each opponent you have.",
    },
    improvise: {
        source: "702.126a",
        text: "Each artifact you tap while casting this spell pays for {1}.",
    },
    eternalize: {
        source: "702.129a",
        text: "Pay the eternalize cost and exile this card from your graveyard, only as a sorcery, to create a token copy of it that’s a 4/4 black Zombie with no mana cost.",
    },
    ascend: {
        source: "702.131b",
        text: "If you control ten or more permanents, you get the city’s blessing for the rest of the game.",
    },
    assist: {
        source: "702.132a",
        text: "Another player can pay any amount of the generic mana in this spell’s cost.",
    },
    "jump-start": {
        source: "702.133a",
        text: "You may cast this card from your graveyard by discarding a card in addition to paying its other costs, and then it’s exiled.",
    },
    mentor: {
        source: "702.134a",
        text: "Whenever this creature attacks, put a +1/+1 counter on target attacking creature with lesser power.",
    },
    riot: {
        source: "702.136a",
        text: "This permanent enters with your choice of a +1/+1 counter or haste.",
    },
    "daybound-and-nightbound": {
        source: "702.145b",
        text: "This permanent turns to its nightbound face as it becomes night and back to its daybound face as it becomes day: it becomes night after a turn whose player cast no spells, and day after one whose player cast two or more.",
    },
    spectacle: {
        source: "702.137a",
        text: "You may cast this spell for its spectacle cost rather than its mana cost if an opponent lost life this turn.",
    },
    escape: {
        source: "702.138a",
        text: "You may cast this card from your graveyard for its escape cost.",
    },
    companion: {
        source: "702.139a",
        text: "If your starting deck meets this card’s condition, you may reveal it from outside the game before the game begins, and once during the game you may pay {3} to put it into your hand during your main phase while the stack is empty.",
    },
    boast: {
        source: "702.142a",
        text: "You can activate this boast ability only if this creature attacked this turn, and only once each turn.",
    },
    foretell: {
        source: "702.143a",
        text: "During your turn, you may pay {2} and exile this card from your hand face down, then cast it on a later turn for its foretell cost.",
    },
    demonstrate: {
        source: "702.144a",
        text: "When you cast this spell, you may copy it, and if you do, choose an opponent to copy it too.",
    },
    training: {
        source: "702.149a",
        text: "Whenever this creature attacks alongside a creature with greater power, put a +1/+1 counter on this creature.",
    },
    reconfigure: {
        source: "702.151a",
        text: "Pay the reconfigure cost, only as a sorcery, to attach this to another target creature you control or to unattach it, and while it’s attached it isn’t a creature.",
    },
    enlist: {
        source: "702.154a",
        text: "As this creature attacks, you may tap a nonattacking creature you control without summoning sickness, and if you do, this creature gets +X/+0 until end of turn, where X is the tapped creature’s power.",
    },
    ravenous: {
        source: "702.156a",
        text: "This creature enters with X +1/+1 counters on it, and if X is 5 or more, you draw a card when it enters.",
    },
    squad: {
        source: "702.157a",
        text: "As an additional cost to cast this spell, you may pay its squad cost any number of times, and when it enters, create a token copy of it for each time you paid.",
    },
    "for-mirrodin": {
        source: "702.163a",
        text: "When this Equipment enters, create a 2/2 red Rebel creature token, then attach this Equipment to it.",
    },
    backup: {
        source: "702.165a",
        text: "When this creature enters, put N +1/+1 counters on target creature, and if that’s another creature, it also gains the abilities printed below backup until end of turn.",
    },
    bargain: {
        source: "702.166a",
        text: "You may sacrifice an artifact, enchantment, or token as you cast this spell.",
    },
    plot: {
        source: "702.170a",
        text: "During your main phase while the stack is empty, you may pay the plot cost and exile this card from your hand, then cast it without paying its mana cost on a later turn as a sorcery.",
    },
    saddle: {
        source: "702.171a",
        text: "Tap any number of other untapped creatures you control with total power N or more, only as a sorcery, to make this Mount saddled until end of turn.",
    },
    spree: {
        source: "702.172a",
        text: "Choose one or more modes as you cast this spell, and pay the cost listed before each one as an additional cost.",
    },
    gift: {
        source: "702.174a",
        text: "You may promise an opponent a gift as you cast this spell, and if you do, they get the gift and the spell gets its extra effect.",
    },
    offspring: {
        source: "702.175a",
        text: "You may pay an additional offspring cost as you cast this spell, and if you do, when this creature enters, create a 1/1 token copy of it.",
    },
    impending: {
        source: "702.176a",
        text: "If you cast this for its impending cost, it enters with N time counters and isn’t a creature while it has any, and you remove one at the beginning of your end step.",
    },
    exhaust: {
        source: "702.177a",
        text: "You can activate this exhaust ability only once.",
    },
    "start-your-engines": {
        source: "702.179a",
        text: "If you have no speed, it starts at 1, and it rises by 1, up to 4, once on each of your turns in which an opponent loses life.",
    },
    harmonize: {
        source: "702.180a",
        text: "You may cast this card from your graveyard for its harmonize cost, tapping up to one untapped creature you control to reduce that cost by its power, and then it’s exiled.",
    },
    // The bare keyword is the costless form; "Mayhem [cost]" is a definition
    // field, not this string.
    mayhem: {
        source: "702.187c",
        text: "If you discarded this card this turn, you may play it from your graveyard.",
    },
    mobilize: {
        source: "702.181a",
        text: "Whenever this creature attacks, create N tapped and attacking 1/1 red Warrior creature tokens, and sacrifice them at the beginning of the next end step.",
    },
    "job-select": {
        source: "702.182a",
        text: "When this Equipment enters, create a 1/1 colorless Hero creature token, then attach this Equipment to it.",
    },
    tiered: {
        source: "702.183a",
        text: "Choose one mode as you cast this spell, and pay the cost listed with it as an additional cost.",
    },
    station: {
        source: "702.184a",
        text: "Tap another untapped creature you control, only as a sorcery, to put charge counters equal to its power on this permanent.",
    },
    solved: {
        source: "702.169a",
        text: "This ability functions only while this Case is solved, which happens at the beginning of your end step if its “To solve” condition is met.",
    },
    warp: {
        source: "702.185a",
        text: "You may cast this card from your hand for its warp cost, and if you do, it’s exiled at the beginning of the next end step, and you may cast it from exile on a later turn.",
    },
    "web-slinging": {
        source: "702.188a",
        text: "You may cast this spell for its web-slinging cost rather than its mana cost if you also return a tapped creature you control to its owner’s hand.",
    },
    firebending: {
        source: "702.189a",
        text: "Whenever this creature attacks, add N {R}, and you don’t lose this mana until end of combat.",
    },
    paradigm: {
        source: "702.192a",
        text: "After the first spell you control with this name resolves, at the beginning of each of your precombat main phases you may cast a copy of it from exile without paying its mana cost; this spell is exiled as it resolves.",
    },
    storied: {
        source: "702.195a",
        text: "Once you control three or more artifacts, Sagas, and/or legendary permanents, you have an enduring story for the rest of the game.",
    },
    "chapter-ability": {
        source: "715.2b",
        text: "When lore counters bring this Saga up to this chapter’s number, this chapter’s ability triggers.",
    },
    "class-level-bar": {
        source: "717.2a",
        text: "Pay this level’s cost, only as a sorcery and only while this Class is at the level before it, to raise it to this level and give it this level’s abilities.",
    },
    unblockable: {
        source: "glossary:Unblockable (Obsolete)",
        text: "This creature can’t be blocked.",
    },
};

/** The player-facing sentence for a registry keyword, or `undefined` when the
 *  id owes none (not a keyword, or not implemented). */
export function keywordReminderText(mechanicId: string): string | undefined {
    return KEYWORD_REMINDERS[mechanicId]?.text;
}

/** The `staticAbilities` strings of a parametrized keyword, by registry row id
 *  — a verbatim copy of that row's `bindingPattern`. It lives here, not read
 *  from the registry, because the client resolves a keyword on a card to its
 *  sentence and the registry's rows carry developer notes a player's bundle
 *  must never hold (the guard in `__tests__/keywordReminders.test.ts` pins each
 *  copy to the registry's pattern). */
export const KEYWORD_REMINDER_PATTERNS: Readonly<Record<string, RegExp>> = {
    "hexproof-from":
        /^hexproof from (white|blue|black|red|green|monocolored|multicolored)$/,
    "daybound-and-nightbound": /^(?:daybound|nightbound)$/,
    landwalk:
        /^(snow )?(plains|island|swamp|mountain|forest|desert)walk$|^legendary landwalk$/,
    protection: /^protection from /,
    ward: /^ward(?: \{[1-9]\d*\}|—pay [1-9]\d* life|—discard a card|—sacrifice a food|—sacrifice three nonland permanents)$/,
    banding: /^bands with other:/,
    rampage: /^rampage \d+$/,
    typecycling: /^[a-z]+cycling$/i,
    fading: /^fading \d+$/,
    affinity: /^affinity for /,
    modular: /^modular \d+$/,
    suspend: /^suspend \d+$/,
    vanishing: /^vanishing \d+$/,
    dredge: /^dredge \d+$/i,
    hideaway: /^hideaway \d+$/i,
    annihilator: /^annihilator \d+$/,
    crew: /^crew \d+$/,
    backup: /^backup \d+$/,
    saddle: /^saddle \d+$/,
    impending: /^impending \d+$/,
    mobilize: /^mobilize \d+$/,
    firebending: /^firebending \d+$/i,
    airbend: /^airbend\b/i,
    waterbend: /^waterbend \d+$/i,
    earthbend: /^earthbend \d+$/i,
};

/** The player-facing sentence for a keyword as a card declares it
 *  (`staticAbilities`: "flying", "first strike", "ward {2}", "protection from
 *  red"), or `undefined` for a string that is no keyword with a sentence — an
 *  engine slug such as "does-not-untap" included. Case-insensitive on the
 *  plain name; a parametrized keyword matches its row's pattern. */
export function keywordReminderForDeclared(
    declared: string
): string | undefined {
    const plain = declared.trim().toLowerCase().replace(/\s+/g, "-");
    const byName = KEYWORD_REMINDERS[plain];
    if (byName) return byName.text;
    const trimmed = declared.trim();
    const id = Object.keys(KEYWORD_REMINDER_PATTERNS).find((key) =>
        KEYWORD_REMINDER_PATTERNS[key].test(trimmed)
    );
    return id === undefined ? undefined : keywordReminderText(id);
}
