// The Trigger Descriptor escape census — the numbers `triggerEscapes.test.ts`
// reads (ADR 0182 §5). A ratchet, not a baseline: every escape still carries
// its own marker; these two values only make a change in the count a change
// to this file.

/**
 * How many declared escape SITES — a card's narrowing predicates and headless
 * `matches`, plus one per `keywordHeadlessTrigger(...)` call in a keyword
 * expander (however many cards print the keyword). A PR that adds one raises
 * this number; a Grammar Rule that lets a site drop one lowers it. Either way
 * the diff shows it.
 */
export const TRIGGER_ESCAPE_COUNT = 34;

/**
 * The open Grammar Gap issues an escape marker may name: one per missing
 * vocabulary item, never one per card. When an issue closes, its row leaves
 * here in the same change that removes the escapes waiting on it — a marker
 * still naming it then reds. The lane cannot ask GitHub (it is offline), so
 * this list is the record it reads.
 */
export const TRIGGER_ESCAPE_OPEN_ISSUES: readonly number[] = [
    // "the last time counter is removed": Vanishing, Suspend.
    12291,
    // "a creature dealt damage by this creature this turn dies": Sengir
    // Vampire, Seraph, Krovikan Vampire.
    12721,
    // "if they entered or were cast from a graveyard": Twilight Diviner.
    12722,
    // "becomes blocked by a Wall", "blocked by blue and/or black
    // creatures", "blocks or becomes blocked by a creature with toughness 3
    // or less": Battering Ram, Amphibious Kavu, Infinite Authority.
    12736,
    // "if at least one other Wall creature is blocking that creature and no
    // non-Wall creatures are blocking that creature": Wall of Caltrops.
    12814,
    // "if it wasn't sacrificed": Urza's Miter.
    12737,
    // "if this creature attacked or blocked this combat": Clockwork Avian,
    // Clockwork Beast.
    12738,
    // "cast a spell from exile": Appa, Steadfast Guardian.
    12741,
    // "doesn't trigger if it came under your control this turn": Erg Raiders.
    12781,
    // "the chosen player controls no nontoken permanents of the chosen
    // color": Jihad.
    12782,
    // "when this creature dies, if it isn't a token": Vaultborn Tyrant,
    // Sphinx of False Conclusions.
    12776,
    // "one or more creatures an opponent controls attack you and aren't
    // blocked": Coveted Jewel.
    12777,
    // "you or a permanent you control becomes the target": Leovold.
    12778,
    // "when this is put into a graveyard from anywhere": Emrakul, the Aeons
    // Torn, Worldspine Wurm.
    12779,
    // "when enchanted creature dies … that creature's toughness": Creature
    // Bond.
    12789,
    // "draws their second card each turn": Faerie Mastermind.
    12792,
    // "during your turn" on a cards-exiled head: Ketramose, the New Dawn.
    12793,
    // "if a card left your graveyard this turn": Gau, Feral Youth.
    12794,
    // "if you've drawn more than one card this turn": Proft's Eidetic
    // Memory.
    12795,
    // "a spell with mana value equal to the number of charge counters on
    // this": Chalice of the Void.
    12798,
    // "if this creature dealt damage to an opponent this turn": Whirling
    // Dervish.
    12810,
    // "the chosen color isn't the most common color among nontoken
    // permanents the chosen player controls": Call to Arms.
    12811,
    // "when the token leaves the battlefield": Dance of Many.
    12812,
    // "Until end of turn, whenever a creature you control attacks and isn't
    // blocked": Gaze of Pain.
    12803,
    // "if you haven't added mana with this ability this turn": Carpet of
    // Flowers.
    12755,
    // "a spell or ability an opponent controls destroys": Karmic Justice.
    12815,
];

/**
 * The CEILING on how many triggers card files still author as a raw
 * `TriggeredAbility` — a factory call or a hand-written `matches` — instead
 * of a Trigger Descriptor (ADR 0182 §1). The per-set migration lowers the
 * count to zero, and then the authored `triggeredAbilities` key leaves the
 * Card Definition (§8). A ceiling, not a pin: the migration's PRs run per set
 * and in parallel, and none of them should have to edit this line; a raise
 * past it is a new raw trigger, which is a descriptor instead. Lower it
 * whenever the count has fallen.
 */
export const UNMIGRATED_TRIGGER_COUNT = 735;
