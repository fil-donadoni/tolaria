// Capability Registry — the closed, code-side vocabulary of named card
// properties the Bot Drafter's synergy model matches on (ADR 0072 "Card
// synergy as computed Capability matching, not enumerated card pairs", PRD
// #1607 slice 1, issue #1608).
//
// It lives beside the Mechanics Registry, not in the Limited subsystem
// (ADR 0130 §3): ONE vocabulary for both Bots. The drafter and Auto-Build
// match on it; the play Bot reads it without importing from Limited. So each
// row also declares what the play Bot reads of it — a `magnitude` (or none)
// and whether it is `bound` (`CapabilityRow`).
//
// A Capability is a goal (ADR 0192 Amendment I), and a card sits on one of its
// two sides, named as players name them: the ENABLER makes the goal true, the
// PAYOFF is paid when it is. Fit between two cards is computed by matching one
// card's side of a row against the other side on another card — never
// authored as an enumerated pair. Absence of a match is itself the veto (ADR
// 0072's Worldspine Wurm / Animate Dead example): a reanimation spell is the
// enabler of `reanimatable`, Worldspine Wurm is not its payoff (oracle text:
// "When Worldspine Wurm is put into a graveyard from anywhere, shuffle it into
// its owner's library" — it is never sitting in the graveyard to reanimate),
// so the pair scores nothing even though both cards sit in a "cheat a fatty
// into play" archetype.
//
// WHO STATES THE CONDITION (`CapabilityRow.statedBy`). One side of each row
// carries the card whose text checks the goal: Knight of the Reliquary counts
// land cards in the graveyard (the payoff states it), Animate Dead asks for
// a creature card to return (the enabler states it). That card is the one
// that NEEDS the other side in its deck; the other side MEETS it. The draft
// Bot's matching, Auto-Build and the Deck Needs read needs and meets
// (`capabilityNeeds` / `capabilityMeets`); the editor, the seed, the samples
// and the Generated Vector's columns speak of sides.
//
// This is the SINGLE authority on Capability names, the same authority-plus-
// CI-guard shape `convex/cards/mechanicsRegistry.ts` (ADR 0046) already
// establishes for keyword/Op names: a catalogue-wide guard test
// (`__tests__/capabilityRegistry.bot.test.ts`) rejects any `enabler`/
// `payoff` string in the checked-in Card Capabilities seed file
// (`data/card-profiles/capabilities.json`) that isn't a row here. Without this
// guard the vocabulary silently forks into `value-on-death`, `dies-value`
// and `death-trigger`, which no longer match each other; the model then
// degrades to nothing while every test stays green.
//
// EVERY row must be reachable from BOTH sides (ADR 0072: fit is computed by
// matching one card's side against another's) — someone can enable it,
// someone is paid by it, and each row's `description` says which side is
// which. A row documenting only one side can never match anything and is
// dead weight — cut it, don't keep it "for coverage".
// A standalone card-quality attribute (is this removal cheap, is this
// creature evasive) belongs to ADR 0073's derivable quality scale, not this
// relational vocabulary — this registry models RELATIONSHIPS between an
// enabler card and a payoff card, not one card's own goodness.
//
// The vocabulary stays small (ADR 0072 Consequences: growth beyond
// ~15-25 rows is the signal to check whether a proposed Capability is
// really a Combo Edge — an explicit, signed, two-card loop, Painter's
// Servant + Grindstone — or really an Archetype, a coarse named strategy
// like `reanimator`/`artifacts`/`jeskai-tempo` — instead). There is no
// LOWER bound: a smaller, fully-participating vocabulary is the correct
// outcome, never padded to hit a row-count target. This slice ships the
// registry and its guard ONLY — no Card Profile row references any of
// these names yet (zero behaviour change, issue #1608's acceptance).

import { CASTABLE_PERMANENT_TYPES, PERMANENT_TYPES } from "./types";

/** The clusters a row is filed under, in the order a reader walks them (the
 *  Admin editor, the Profile Census prompt, the Draft Lab). A cluster is
 *  presentation: it groups rows by the enabler family they serve and never
 *  enters matching. */
export const CAPABILITY_CLUSTERS = [
    "Reanimator / graveyard",
    "Cheat into play",
    "Artifacts",
    "Spells",
    "Bodies",
    "Lands",
] as const;

export type CapabilityCluster = (typeof CAPABILITY_CLUSTERS)[number];

/** The two sides of a Capability (ADR 0192 Amendment I, point 2): the card
 *  that can make the goal true, and the card that is paid when it is. */
export const CAPABILITY_SIDES = ["enabler", "payoff"] as const;

export type CapabilitySide = (typeof CAPABILITY_SIDES)[number];

/** What a Capability Sample can ask of a card (ADR 0192, Decision 6): one
 *  side of a goal, or its hate (Amendment I, point 5), the third role, which
 *  is no side: no card of the hate's own deck needs it or meets it. */
export const CAPABILITY_SAMPLE_RELATIONS = [
    ...CAPABILITY_SIDES,
    "hate",
] as const;

export type CapabilitySampleRelation =
    (typeof CAPABILITY_SAMPLE_RELATIONS)[number];

/** A card's Capabilities, per side — the shape a Card Capabilities row, the
 *  seed file and the editor carry. */
export interface CapabilitySides {
    enabler: readonly string[];
    payoff: readonly string[];
}

/** A row's two one-line halves — the compact form of `description`, one per
 *  side, for the surfaces with room for a line, not a paragraph. */
export interface CapabilityGloss {
    enabler: string;
    payoff: string;
}

/** One real card on each side of the row, by printed name. The side that
 *  MEETS a derived row (`CapabilityRow.bound`) is `null`: no card is set on
 *  it by hand, its base capability within the ceiling meets it. */
export interface CapabilityExample {
    enabler: string | null;
    payoff: string | null;
}

/** What the card meeting a row offers beyond the bare fact of meeting it,
 *  read by the play Bot as a column beside the Capability (ADR 0192 §3): its
 *  mana value (a cheap spell, an artifact to count), its strength once in play
 *  (a card cheated in, in `WORTH_CHEATING_BODY` units) or the number of tokens
 *  it makes (a go-wide or sacrifice-fodder enabler). The row states the fact;
 *  what a magnitude is worth is the reader's to learn. */
export const CAPABILITY_MAGNITUDES = [
    "mana-value",
    "strength",
    "tokens-made",
] as const;

export type CapabilityMagnitude = (typeof CAPABILITY_MAGNITUDES)[number];

/** How much an ENABLER gives (ADR 0192 Amendment I, point 6), read from its
 *  structure beside the tag, never written by hand: how many cards it moves
 *  (a literal count; one computed in play is reported unread and counts
 *  nothing), whether its controller chooses them (a discard of their choice,
 *  a search) or not (the top of the library, a random discard, a sweep), and
 *  whether it does it again (an ability that stays) or once (a spell, a card
 *  that spends itself). Each is one more item of the goal's enabler side in
 *  the Generated Vector; what a count is worth in land cards depends on the
 *  list, and is the Deck Needs' to compute. */
export const CAPABILITY_QUANTITIES = ["cards", "chosen", "repeatable"] as const;

export type CapabilityQuantity = (typeof CAPABILITY_QUANTITIES)[number];

/** A MANA-VALUE-BOUNDED need (issue #1677): a refinement of the `capability`
 *  row on the side that states it, met by a card that meets `capability` AND
 *  has mana value <= `maxManaValue` (a reanimation spell
 *  with a mana-value ceiling can only return cheap targets, so it must not
 *  pair with an 8-drop it can never touch). The names stay a closed set; the
 *  numeric constraint lives here, beside the row, and `capabilitySatisfiedBy`
 *  is the one place that reads it. */
export interface CapabilityBound {
    capability: string;
    maxManaValue: number;
}

/** One row of the closed Capability vocabulary. `id` is the exact string a
 *  `cardCapabilities` row's `enabler`/`payoff` array carries (kebab-case,
 *  matching this repo's other closed-vocabulary ids —
 *  `MechanicRow.id`/`EffectOpRow.op` discipline). `description` is the
 *  PRECISE meaning of each side — this is what makes a
 *  later census repeatable (ADR 0072), so every row spells out both
 *  directions in full; `gloss` is the one-line form beside it, never a
 *  substitute for it. */
interface CapabilityRowFields {
    id: string;
    description: string;
    gloss: CapabilityGloss;
    cluster: CapabilityCluster;
    example: CapabilityExample;
    /** The side whose card's text states the condition — the card that NEEDS
     *  the other side in its deck (Knight of the Reliquary counts land cards
     *  in the graveyard: `payoff`; Animate Dead asks for a creature card to
     *  return: `enabler`). A bounded row states it on its base row's side. */
    statedBy: CapabilitySide;
    /** Set on a row whose NEEDING card can put the card meeting it onto the
     *  battlefield without its mana cost being paid — a reanimation spell, a cheat from
     *  hand or library, Sneak Attack, Flash, Tinker. Auto-Build reads it
     *  (`costCheatedBy`): a card the deck cannot cast on its land drops is
     *  still maindecked beside such an enabler (issue #9978). Accepted
     *  imprecision: a row whose enablers are mixed — `value-on-death` is
     *  enabled by Flash and by Goblin Bombardment, `value-on-etb` by Sneak
     *  Attack and by Flickerwisp — is flagged, so a sacrifice outlet or a
     *  blink effect keeps such a payoff too: the build then does what it did
     *  before the flag existed, never worse. A bounded row reads its base
     *  row's flag. */
    cheatsManaCost?: true;
    /** The goal the play Bot reads this row as (ADR 0192 Amendment I, point
     *  4): a family of `CAPABILITY_FAMILIES` and one of its variants — or
     *  `retired`, with the reason it derives nothing. The row id stays the
     *  draft Bot's stored vocabulary (the seed, `cardCapabilities`, the
     *  editor); the derivator, the samples and the Generated Vector speak of
     *  the goal, and read a stored row through this mapping. */
    goal: CapabilityRowGoal;
}

/** Where an old row went: the family and variant it is read as — `variant`
 *  null for a family with no variants — or retired, with its reason. */
export type CapabilityRowGoal =
    | { family: string; variant: string | null }
    | { retired: string };

/** Why a bounded row derives nothing: a mana-value ceiling on its base row's
 *  need is the draft Bot's matcher (`capabilitySatisfiedBy`); the play Bot
 *  reads the base row's goal and its magnitude, and a ceiling written as a
 *  rule would be the threshold ADR 0192 Decision 3 forbids. */
const BOUNDED_ROW =
    "a mana-value ceiling on its base row, the draft Bot's: the play Bot reads the base row's goal and magnitude";

/** Every row declares, in fields the compiler demands, what the play Bot
 *  reads of it: its `magnitude` (or `null`) and its `bound` (or `null`). A
 *  bounded row stays the draft Bot's — it derives no column, so its
 *  magnitude is `null` by type. */
export type CapabilityRow = CapabilityRowFields &
    (
        | { bound: null; magnitude: CapabilityMagnitude | null }
        | { bound: CapabilityBound; magnitude: null }
    );

/** The closed Capability vocabulary (ADR 0072). Each row names its
 *  `cluster`; `CAPABILITY_REGISTRY` stays a flat array so a lookup never
 *  needs to know which cluster a name lives in. */
export const CAPABILITY_REGISTRY: CapabilityRow[] = [
    // ── Reanimator / graveyard cluster ──────────────────────────────────
    {
        id: "reanimatable",
        goal: { family: "cheat", variant: "creature-from-graveyard" },
        magnitude: "strength",
        bound: null,
        cheatsManaCost: true,
        statedBy: "enabler",
        cluster: "Reanimator / graveyard",
        gloss: {
            enabler:
                "A graveyard-to-battlefield effect needs this from its target.",
            payoff: "A body worth cheating out of the graveyard, that actually STAYS there.",
        },
        example: { enabler: "Animate Dead", payoff: "Griselbrand" },
        description:
            "ENABLER: a graveyard-to-battlefield effect (Animate Dead, Reanimate) needs this from its target; a target lacking it scores nothing from the effect regardless of shared archetype. PAYOFF: a creature/permanent that is disproportionately powerful put onto the battlefield directly from a graveyard (the graveyard subset of `cheat-target`), and that will actually still BE in the graveyard when a reanimation effect looks for it — no ability that removes it from the graveyard on its own (e.g. shuffling itself into its library on death, the reason Worldspine Wurm does not meet this).",
    },
    {
        id: "reanimatable-mv-2",
        goal: { retired: BOUNDED_ROW },
        magnitude: null,
        statedBy: "enabler",
        cluster: "Reanimator / graveyard",
        gloss: {
            enabler: "A reanimation effect capped at mana value 2.",
            payoff: "Never set by hand: a `reanimatable` card with mana value ≤ 2 satisfies it.",
        },
        example: { enabler: "Lorehold Charm", payoff: null },
        bound: { capability: "reanimatable", maxManaValue: 2 },
        description:
            "ENABLER: a graveyard-to-battlefield effect with a mana-value ceiling of 2 (a charm returning a permanent with mana value 2 or less) needs this from its target instead of `reanimatable`: a big reanimation target above the ceiling can never be returned, so that pair scores nothing. PAYOFF: nothing directly — a card meeting `reanimatable` satisfies this row exactly when its mana value is 2 or less (see `reanimatable` for the meeting side).",
    },
    {
        id: "reanimatable-mv-3",
        goal: { retired: BOUNDED_ROW },
        magnitude: null,
        statedBy: "enabler",
        cluster: "Reanimator / graveyard",
        gloss: {
            enabler: "A reanimation effect capped at mana value 3.",
            payoff: "Never set by hand: a `reanimatable` card with mana value ≤ 3 satisfies it.",
        },
        example: { enabler: "Unearth", payoff: null },
        bound: { capability: "reanimatable", maxManaValue: 3 },
        description:
            "ENABLER: a graveyard-to-battlefield effect with a mana-value ceiling of 3 (returns a permanent with mana value 3 or less) needs this from its target instead of `reanimatable`: a big reanimation target above the ceiling can never be returned, so that pair scores nothing. PAYOFF: nothing directly — a card meeting `reanimatable` satisfies this row exactly when its mana value is 3 or less (see `reanimatable` for the meeting side).",
    },
    {
        id: "self-mills",
        goal: { family: "in-graveyard", variant: "any" },
        magnitude: null,
        bound: null,
        statedBy: "payoff",
        cluster: "Reanimator / graveyard",
        gloss: {
            enabler:
                "Puts cards from the top of a library into a graveyard, unchosen.",
            payoff: "A cost or effect that scales with graveyard size names this directly.",
        },
        example: { enabler: "Hermit Druid", payoff: "Abhorrent Oculus" },
        description:
            "ENABLER: puts one or more cards from the top of a library into a graveyard (its own or a target player's) without choosing which cards — mill, self-mill, or a fetch land's crack-back — the RANDOM graveyard-fueling enabler for reanimator strategies. PAYOFF: a card whose own cost or effect scales with graveyard size (delve, threshold, flashback, escape) declares this directly in ITS OWN `payoff` array — there is no separate 'graveyard-scaling' capability name; the needing card names its enabler(s) directly (this row, and/or `discard-outlet` below).",
    },
    {
        id: "discard-outlet",
        goal: { family: "discard", variant: null },
        magnitude: null,
        bound: null,
        statedBy: "payoff",
        cluster: "Reanimator / graveyard",
        gloss: {
            enabler:
                "Puts a CHOSEN card from hand or library into the graveyard on demand.",
            payoff: "A graveyard-scaling card names this directly as its enabler.",
        },
        example: { enabler: "Faithless Looting", payoff: "Treasure Cruise" },
        description:
            "ENABLER: lets its controller (or another player) put a SPECIFIC, chosen card into a graveyard on demand, from hand (looting, discard-for-effect, cycling) or from library (a search whose destination is the graveyard, e.g. Entomb) — the reliable enabler that gets a KNOWN reanimation/flashback target into the graveyard on purpose, distinct from self-mills' random top-of-library dump. PAYOFF: same discipline as `self-mills` — a graveyard-scaling card needs this directly, by name, in its own `payoff` array.",
    },

    // ── Cheat-into-play cluster (ADR 0072's motivating example) ─────────
    {
        id: "cheat-target",
        goal: { family: "cheat", variant: "permanent-from-hand" },
        magnitude: "strength",
        bound: null,
        cheatsManaCost: true,
        statedBy: "enabler",
        cluster: "Cheat into play",
        gloss: {
            enabler:
                "A permanent cheat from hand or library (Show and Tell) needs this from its target.",
            payoff: "A permanent worth having for good without paying its cost.",
        },
        example: { enabler: "Show and Tell", payoff: "Griselbrand" },
        description:
            "ENABLER: an effect that puts a permanent onto the battlefield from HAND or LIBRARY for good, with no sacrifice or return clause (Show and Tell, Natural Order, Oath of Druids) needs this from its target. The one-shot cheats (Sneak Attack, Through the Breach, Flash) do NOT need it: their target is sacrificed, so they keep needing `value-on-etb` / `value-on-attack` / `value-on-death`. Accepted imprecision: the row carries no colour or type axis, so a needing card restricted to a subset (Natural Order finds only a GREEN creature) also matches a card meeting it it can never fetch (Griselbrand). PAYOFF: a permanent (creature, artifact or enchantment) far more powerful than its mana value lets the deck cast on curve — by what it does in play, not by its cost — and worth having PERMANENTLY on the battlefield without paying its cost (Griselbrand, an eight-drop that draws seven). Every card meeting `reanimatable` on its size also meets this; the converse does not hold — Emrakul, the Aeons Torn, Worldspine Wurm and Blightsteel Colossus never stay in a graveyard, so they meet this and not `reanimatable`.",
    },
    {
        id: "value-on-etb",
        goal: { family: "trigger", variant: "enters" },
        magnitude: null,
        bound: null,
        cheatsManaCost: true,
        statedBy: "enabler",
        cluster: "Cheat into play",
        gloss: {
            enabler:
                "A one-shot cheat (Sneak Attack) or a flicker/blink (Flickerwisp) needs this.",
            payoff: "An enters trigger that pays even if the permanent leaves at once.",
        },
        example: { enabler: "Sneak Attack", payoff: "Craterhoof Behemoth" },
        description:
            "ENABLER: a cheat-into-play effect that only guarantees the permanent briefly touches the battlefield (Sneak Attack — '{R}: You may put a creature card from your hand onto the battlefield... Sacrifice the creature at the beginning of the next end step', usg/red.cards.ts — one attack and it is gone) needs this from its target; Show and Tell, by contrast, puts its target into play PERMANENTLY (no sacrifice/return clause) and does not need this. A flicker or blink effect needs it too (issue #9324): an effect that exiles and returns, or bounces and replays, its controller's own permanent (Flickerwisp, Parallax Wave, Displacer Kitten, Recurring Nightmare) gains nothing from the move itself — it re-buys the enters trigger, so it pays off exactly on a target that meets this. That is the same property seen from a second needing card, never a separate 'repeatable-etb' row. PAYOFF: an enters-the-battlefield trigger or immediate static effect that pays off even if the permanent leaves play again right away (draws cards, deals damage, creates tokens) — independent of the permanent sticking around.",
    },
    {
        id: "value-on-attack",
        goal: { family: "trigger", variant: "attacks" },
        magnitude: null,
        bound: null,
        cheatsManaCost: true,
        statedBy: "enabler",
        cluster: "Cheat into play",
        gloss: {
            enabler: "A one-combat cheat needs this from its target.",
            payoff: "An attack trigger that pays the instant it attacks (Annihilator).",
        },
        example: { enabler: "Sneak Attack", payoff: "Emrakul, the Aeons Torn" },
        description:
            "ENABLER: a one-combat cheat effect (Sneak Attack — sacrifices its target at the beginning of the next end step, AFTER one attack) needs this from its target; Griselbrand does NOT meet it — its only ability is 'Pay 7 life: Draw seven cards' (avr/black.ts), an activated ability usable any time, not gated on attacking — so the pair scores nothing despite Griselbrand being a fine reanimation target on its own stats. (Worldspine Wurm's payoff fires on DEATH, not attack — see `value-on-death`.) PAYOFF: an attack trigger or attack-scaling effect that pays off the instant the permanent attacks, independent of whether it survives past that combat (token creation, direct damage, a forced-sacrifice trigger) — Emrakul, the Aeons Torn's Annihilator 6 (CR 702.86, 'Whenever this creature attacks, defending player sacrifices six permanents'; shipped in roe/colorless.ts) is the canonical case, ADR 0072's own worked example ('a fine reanimation and Sneak Attack target') — even a one-combat cheat gets full value from it.",
    },
    {
        id: "value-on-death",
        goal: { family: "trigger", variant: "dies" },
        magnitude: null,
        bound: null,
        cheatsManaCost: true,
        statedBy: "enabler",
        cluster: "Cheat into play",
        gloss: {
            enabler:
                "An effect that sacrifices or trades permanents profitably.",
            payoff: "A death trigger that pays however it died.",
        },
        example: { enabler: "Flash", payoff: "Worldspine Wurm" },
        description:
            "ENABLER: an effect that wants to sacrifice or trade away permanents profitably needs this from its fodder. PAYOFF: a death trigger, or an effect elsewhere keyed off this permanent dying / being put into a graveyard from the battlefield, that pays off regardless of the cause of death (draws cards, creates tokens, deals damage) — the Worldspine Wurm shape (ADR 0072's Flash pairing): 'When this creature dies, create three 5/5 green Wurm creature tokens with trample' (rtr/green.cards.ts) fires no matter how it died, making it an excellent Flash target — even though it ALSO shuffles itself out of the graveyard afterward, so it does NOT meet `reanimatable` (see that row).",
    },
    {
        id: "value-on-cast",
        goal: { family: "spells-cast", variant: null },
        magnitude: null,
        bound: null,
        statedBy: "payoff",
        cluster: "Cheat into play",
        gloss: {
            enabler:
                "Pays on CAST, countered or not: cast triggers, cascade, cantrips.",
            payoff: "Storm payoffs and cast-trigger creatures need this from the spells feeding them.",
        },
        example: { enabler: "Gitaxian Probe", payoff: "Tendrils of Agony" },
        description:
            "ENABLER: a spell whose payoff is realized the moment it is CAST, independent of whether it resolves, is countered, or sticks around (a cast trigger, cascade, a storm-count contribution, a cantrip that replaces itself on resolution). PAYOFF: an effect that cares about spells being cast rather than resolved permanents (storm payoffs, cascade, a cast-trigger creature) needs this from the spells feeding it.",
    },

    // ── Artifacts cluster ────────────────────────────────────────────────
    {
        id: "cheap-artifact",
        goal: { family: "artifact-count", variant: null },
        magnitude: "mana-value",
        bound: null,
        statedBy: "payoff",
        cluster: "Artifacts",
        gloss: {
            enabler:
                "A low-cost artifact whose value is filling the artifact count.",
            payoff: "An artifact-count / Metalcraft payoff names this directly.",
        },
        example: { enabler: "Mox Pearl", payoff: "Tolarian Academy" },
        description:
            "ENABLER: a low mana-value artifact whose primary draft value is filling the artifact-count column for an artifact-count payoff (Moxen, Signets, cantrip artifacts) rather than its standalone rate. PAYOFF: an artifact-count/Metalcraft payoff card (its cost or effect scales with artifacts controlled) declares this directly, by name, in ITS OWN `payoff` array — there is no separate 'artifact-payoff' capability name, matching the `self-mills`/`discard-outlet` discipline above.",
    },
    {
        id: "cheap-artifact-mv-1",
        goal: { retired: BOUNDED_ROW },
        magnitude: null,
        statedBy: "payoff",
        cluster: "Artifacts",
        gloss: {
            enabler:
                "Never set by hand: a `cheap-artifact` card with mana value ≤ 1 satisfies it.",
            payoff: "An artifact tutor or recursion capped at mana value 1.",
        },
        example: { enabler: null, payoff: "Urza's Saga" },
        bound: { capability: "cheap-artifact", maxManaValue: 1 },
        description:
            "ENABLER: nothing directly — a card meeting `cheap-artifact` satisfies this row exactly when its mana value is 1 or less (see `cheap-artifact` for the meeting side). PAYOFF: an effect that finds or returns an artifact with mana value 1 or less (a tutor for an artifact costing {0} or {1}, a recursion of an artifact card with mana value 1 or less) needs this instead of `cheap-artifact`: a two-mana Signet or Talisman can never be fetched, so that pair scores nothing. Accepted imprecision: a tutor reading mana COST ({0} or {1}) also misses an `{X}` artifact whose mana value is 0, which this bound would accept; no such artifact meets `cheap-artifact`, so the bound loses nothing.",
    },
    {
        id: "big-artifact",
        goal: { family: "cheat", variant: "artifact-from-library" },
        magnitude: "strength",
        bound: null,
        cheatsManaCost: true,
        statedBy: "enabler",
        cluster: "Artifacts",
        gloss: {
            enabler:
                "An artifact cheat from library, graveyard or by swap (Tinker, Goblin Welder) needs this.",
            payoff: "An artifact far above the deck's curve, worth putting onto the battlefield for free.",
        },
        example: { enabler: "Tinker", payoff: "Blightsteel Colossus" },
        description:
            "ENABLER: an effect that puts an ARTIFACT onto the battlefield without paying its cost — from library (Tinker sacrifices a cheap artifact to fetch one), from graveyard or by swapping it with an artifact already in play (Goblin Welder) — or that sets the cheat up by putting the chosen big artifact where such an effect reaches it (Goblin Engineer's enters trigger puts one into the graveyard for the Welder) needs this from its target. Distinct from `cheap-artifact`, the opposite end (a Signet fills the artifact count and is Tinker's sacrifice, never its target); from `cheat-target`, which carries no type axis — Tinker needs this row INSTEAD, so it never pairs with Griselbrand; and from `reanimatable`, which speaks of graveyards only: Tinker never touches one, and Blightsteel Colossus shuffles itself out of the graveyard yet is Tinker's best target. Accepted imprecision: a graveyard needing card (Goblin Welder) also matches a card meeting it that never stays in the graveyard (Blightsteel Colossus), as `cheat-target` accepts for its subset-restricted needing cards. PAYOFF: an artifact far stronger in play than what the deck casts, and that is worth having on the battlefield without paying for it (Blightsteel Colossus, a twelve-drop for Tinker's three mana; Myr Battlesphere, Portal to Phyrexia).",
    },

    // ── Spells cluster ───────────────────────────────────────────────────
    {
        id: "cheap-spell",
        goal: { family: "cheap-spell", variant: null },
        magnitude: "mana-value",
        bound: null,
        statedBy: "payoff",
        cluster: "Spells",
        gloss: {
            enabler:
                "A cheap instant or sorcery (mana value ≤ 2) cast often in a game.",
            payoff: "Prowess, a noncreature-cast trigger or a spell rebuy needs these beside it.",
        },
        example: { enabler: "Lightning Bolt", payoff: "Snapcaster Mage" },
        description:
            "ENABLER: an instant or sorcery with mana value 2 or less — cheap enough that a deck casts it, often more than one a turn, across a normal game, and worth its card on resolution (Lightning Bolt deals its 3 damage and feeds a prowess trigger on the way). Distinct from `value-on-cast`, which pays the moment it is cast whether or not it resolves (the storm/cascade feeder): Lightning Bolt does not meet that row, yet it is exactly what this row's needing cards want. PAYOFF: a card that pays off CASTING instants and sorceries or noncreature spells (prowess, magecraft, a 'whenever you cast a noncreature spell' trigger) or that replays or copies them (Snapcaster Mage granting one flashback, Lutri copying one on the stack) needs this from the spells beside it — it is worth its cost only with cheap instants and sorceries in the deck, whatever plan the deck carries.",
    },

    // ── Bodies cluster ───────────────────────────────────────────────────
    {
        id: "go-wide",
        goal: { family: "go-wide", variant: null },
        magnitude: "tokens-made",
        bound: null,
        statedBy: "payoff",
        cluster: "Bodies",
        gloss: {
            enabler:
                "Puts two or more creature bodies onto the battlefield, at once or over turns.",
            payoff: "A payoff that scales with the number of creatures its controller has.",
        },
        example: { enabler: "Lingering Souls", payoff: "Gaea's Cradle" },
        description:
            "ENABLER: a card that puts two or more creature bodies onto the battlefield under its controller's control — at once (a spell or enters trigger creating two or more creature tokens, Lingering Souls) or over turns (a repeating trigger or activated ability creating one each time, Third Path Iconoclast; a creature that leaves bodies behind when it dies, Worldspine Wurm). One creature, however large, does not meet it. PAYOFF: a payoff whose amount reads the NUMBER of creatures its controller has — mana per creature (Gaea's Cradle), power or damage per creature, an anthem or team pump that is worth more the more bodies it touches, convoke — needs this from the cards around it. The bodies must STAY: a sacrifice outlet that wants expendable bodies to throw away does not need this row, even though the same token makers feed it.",
    },
    {
        id: "sacrifice-fodder",
        goal: { family: "sacrifice-fodder", variant: null },
        magnitude: "tokens-made",
        bound: null,
        statedBy: "payoff",
        cluster: "Bodies",
        gloss: {
            enabler:
                "Cheap or token permanents whose loss costs their controller little.",
            payoff: "A sacrifice outlet or sacrifice cost that turns its controller's own permanents into value.",
        },
        example: { enabler: "Lingering Souls", payoff: "Goblin Bombardment" },
        description:
            "ENABLER: a card that gives its controller permanents cheap enough to throw away — creature or artifact tokens (Lingering Souls' four Spirits for two cards' worth of mana, a Servo or Eldrazi Spawn), or a body that has already left its value behind (an enters trigger that drew or made tokens). The point is expendability: losing the permanent costs its controller almost nothing. PAYOFF: a sacrifice outlet or a sacrifice cost that turns its controller's OWN permanents into value — a free repeatable outlet (Goblin Bombardment, one damage per creature), a spell or ability with a sacrifice-a-permanent additional cost (Bone Shards, Natural Order, Recurring Nightmare), or a payoff that cashes in a body's death (Skullclamp) — needs this from the cards around it. Distinct from `value-on-death` (a death trigger ON the fodder, Worldspine Wurm: that card is the payoff of dying, not a body worth little) and from `go-wide`, whose payoff counts creatures and wants bodies that STAY on the battlefield where this row's needing card wants bodies to throw away.",
    },

    // ── Lands cluster ────────────────────────────────────────────────────
    {
        id: "land-enters",
        goal: { family: "land-enters", variant: null },
        magnitude: null,
        bound: null,
        statedBy: "payoff",
        cluster: "Lands",
        gloss: {
            enabler:
                "Makes more than one land enter per turn: fetch lands, extra land plays, lands put onto the battlefield, and a permanent card that can be a land (Sun Titan).",
            payoff: "A landfall payoff, triggered whenever a land enters under your control.",
        },
        example: { enabler: "Polluted Delta", payoff: "Tireless Tracker" },
        description:
            "ENABLER: makes MORE land entries than the one land drop a turn gives — a fetch land (two land entries from one land drop: the fetch itself, then the land it searches for), an extra land play (Escape to the Wilds, a 'you may play an additional land' static), or a land put onto the battlefield from library, hand or graveyard by an effect (Knight of the Reliquary, Uro's enters/attacks trigger). By ADR 0192 Amendment I the goal is the entry, whatever the means: an effect that puts 'a permanent card' onto the battlefield, or exiles a permanent and returns it, meets it when a land can be that card (Sun Titan, Flickerwisp, Show and Tell). A land card on its own, and a permission to play lands from another zone (Crucible of Worlds), spend the turn's one land drop and meet nothing here. PAYOFF: a landfall payoff — a trigger on 'whenever a land you control enters' (Tireless Tracker's Clue, Omnath's escalating landfall) — needs this from its deck-mates: every extra land entry is one more trigger. Distinct from `self-mills` (a fetch land meets both): this row's needing card wants a land ENTERING, never land cards sitting in the graveyard.",
    },
    {
        id: "lands-in-graveyard",
        goal: { family: "in-graveyard", variant: "land" },
        magnitude: null,
        bound: null,
        statedBy: "payoff",
        cluster: "Lands",
        gloss: {
            enabler:
                "Can put a land card into your graveyard, by any means: a land that sacrifices itself, a sacrifice or a discard a land can answer, cards off the top of your library.",
            payoff: "Counts land cards in your graveyard, or returns or plays them from there.",
        },
        example: { enabler: "Wasteland", payoff: "Knight of the Reliquary" },
        description:
            "ENABLER: puts LAND cards into its controller's graveyard by choice, as a cost or as the point of the card — a land that sacrifices itself (a fetch land, Strip Mine, Wasteland), a sacrifice-a-land cost on a spell or ability (Crop Rotation, Zuran Orb, Orcish Lumberjack, Elvish Reclaimer, Knight of the Reliquary), an alternative cost that sacrifices lands (Fireblast's two Mountains, Mine Collapse, Lava Dart's flashback), or an effect that makes every player sacrifice a land of their own choice (Tremble, Mana Vortex): its controller picks the land and can build around it. Also an effect that destroys every land, or every land its controller has (Armageddon, Jokulhaups, Desolation Angel): its controller picks the moment. By ADR 0192 Amendment I the goal is the land card in the graveyard, whatever the means: a sacrifice of 'a permanent' (Claws of Gix), a discard of a card of its controller's choice, of their whole hand or at random (Faithless Looting, Wheel of Fortune), a search into the graveyard (Entomb) and cards off the top of their own library (Thought Scour, Satyr Wayfinder) meet it too, whenever a land can be the card moved. NOT an enabler: a discard or a sacrifice of creature cards only (Survival of the Fittest), a discard asked of a target player, a land paid as a tax on casting or attacking (Drought), a card that destroys one land type (Boil) or a target land (Stone Rain), a land lost to an opponent's choice or only for not paying (Demonic Hordes, Rupture Spire), or an opponent's land (Yawning Fissure). PAYOFF: a card that counts land cards in its controller's graveyard (Knight of the Reliquary's +1/+1 per land card, Elvish Reclaimer's three-land threshold), returns or plays them from there (Wrenn and Six, Marwyn, the Preserver, Serra Paragon, Titania's enters trigger, a play-lands-from-graveyard permission such as Icetill Explorer's), spends them as a resource (Deathrite Shaman exiles a land card for mana), or triggers on a land going to the graveyard from the battlefield (Titania's 5/3 Elemental) needs this from its deck-mates. Distinct from `self-mills`, which carries no card type: it fills the graveyard with whatever sits on top, so a mill of spells does nothing for Knight of the Reliquary; and from `land-enters`, which is the entry, never the graveyard — a fetch land meets both, Tireless Tracker needs one and Knight of the Reliquary the other. Accepted imprecision: Deathrite Shaman reads any graveyard, so an opponent's lands would serve it too; a card stocking its controller's graveyard still satisfies it.",
    },
];

// ── Families and variants (ADR 0192 Amendment I, point 4) ───────────────
//
// What the play Bot reads. A Capability is a GOAL, defined by the card whose
// text checks it; goals come in FAMILIES, and a family's VARIANT is a filter
// on the card the goal is about (a land card in the graveyard, a creature
// card). One derivation rule per family reads which variants a card enables
// or is paid by; the Deck Needs join compares them. A family with no variants
// is a goal of its own.
//
// A family whose rule is not yet rewritten keeps the reading of the rows it
// replaces, each wrapped as its one goal.
//
// An older row is read as ONE goal. Where its family cut it finer — the
// `cheat` rows each spanned several kinds or zones — it is read as the
// variant its own example sits in (`cheat-target` as Show and Tell's
// `permanent-from-hand`, `big-artifact` as Tinker's `artifact-from-library`):
// the side that meets it is read the same, the enabler side on that one zone.

/** What a variant asks of the card the goal is about, as data: its card types
 *  (ORed; absent = any card), the zone a cheat takes it from, the event a
 *  trigger pays on. */
export interface CapabilityVariantFilter {
    readonly cardTypes?: readonly string[];
    readonly from?: readonly ("hand" | "library" | "graveyard")[];
    readonly event?: "enters" | "attacks" | "leaves" | "dies";
    /** Where the card a removal answers is: a spell on the stack, a card in
     *  an opponent's hand. Absent: a permanent on the battlefield. */
    readonly zone?: "stack" | "hand";
}

/** One variant of a family: its id and its filter. */
export interface CapabilityVariant {
    readonly id: string;
    readonly filter: CapabilityVariantFilter;
}

/** What a Capability Sample of a whole family asks of one card on one side, in
 *  the owner's words, and a card that is a plain yes. */
export interface CapabilityQuestion {
    readonly text: string;
    readonly example: string;
}

/** One family of goals. `statedBy` and `magnitude` are the family's, and
 *  every row read as one of its goals agrees with them. */
export interface CapabilityFamily {
    readonly id: string;
    readonly statedBy: CapabilitySide;
    readonly magnitude: CapabilityMagnitude | null;
    /** What the family's enabler reads of how much it gives
     *  (`CAPABILITY_QUANTITIES`): empty for a family whose enabler rule
     *  reads none yet, and for one stated by its enabler (the side that
     *  meets it is the payoff). */
    readonly quantities: readonly CapabilityQuantity[];
    /** Empty for a family that is one goal. */
    readonly variants: readonly CapabilityVariant[];
    /** Set on a family with ONE side only (ADR 0192 Amendment I, point 4:
     *  `removal` answers a card of the other deck, and no card of its own
     *  deck is paid by it; `aggro` has no payoff stated): its rule reads the
     *  card that meets the goal, on the enabler side, and no card needs it.
     *  Its hate, when it declares one, is a role apart (`hate`). */
    readonly oneRole?: true;
    /** Set on a goal a card of the other deck can DENY (Amendment I, point
     *  5): the third role, hate — graveyard hate on `in-graveyard`, an attack
     *  tax on `go-wide`, a land destruction on `ramp`. Its rule
     *  (`HATE_RULES`) tags the card that denies the goal and names the shapes
     *  it could not read; no column reads it until a consumer holds the
     *  other deck's list (Sideboarding). */
    readonly hate?: true;
    /** What a sample of the hate role asks, on a family with `hate`: the goal
     *  denied whole, not only the shapes the rule reads, so the recall half
     *  shows what it misses. Its yes is the question's own (`affirmed`
     *  `<family>.hate`), as a family sampled whole's is. */
    readonly hateQuestion?: CapabilityQuestion;
    /** Set on a family sampled WHOLE, its rule judged and not each variant
     *  (ADR 0192 Amendment I, point 4): its sample is keyed by the family id,
     *  and its yes answers are the question's own (`affirmed` on a Card
     *  Capabilities row), never a registry row the draft Bot reads. Null on a
     *  family sampled goal by goal, each judged on the registry row it is
     *  stored as (the Lands wave), or not sampled yet. */
    readonly question: Readonly<
        Record<CapabilitySide, CapabilityQuestion | null>
    > | null;
}

/** The mana value from which a card is a payoff of `ramp` (ADR 0192
 *  Amendment I, point 4: "costly cards, mana value as the magnitude"). The
 *  owner's ruling of 2026-12-18 (issue #13356), over 3, the first mana value a
 *  ramp casts before the land drops would: at 3 a third of every list is a
 *  payoff, ramp or not. A spell with a variable {X} is a payoff whatever its
 *  mana value. How far above the bar a card has to be is the magnitude's. */
export const RAMP_PAYOFF_MANA_VALUE = 4;

/** The highest mana value at which a creature is an enabler of `aggro` by its
 *  attack score: its power and combat keywords against its mana value. The
 *  owner's ruling of 2026-12-20 (issue #13718): mana value alone is not the
 *  point, it is mana value against power and combat abilities, and the bar
 *  reaches 5 (Glorybringer). Above it a creature is a late threat, however
 *  hard it hits (Force of Nature). */
export const AGGRO_SCORE_MANA_VALUE = 5;

/** The highest mana value of a "cheap" `aggro` card, a 1- to 3-drop (the
 *  owner's ruling of 2026-12-19, issue #13549): the bar for a lord or an
 *  anthem and for a creature that grows (prowess, a self-pump). */
export const AGGRO_CHEAP_MANA_VALUE = 3;

/** The mana value of a 1-drop: a creature with power at this cost is an
 *  `aggro` enabler whatever its score (the owner's ruling of 2026-12-20,
 *  issue #13718: Mogg Fanatic). */
export const AGGRO_ONE_DROP_MANA_VALUE = 1;

/** The vanilla body a card has to beat, once in play, to be worth cheating in
 *  (Hill Giant), and the unit of the `strength` magnitude. The owner's ruling
 *  of 2026-12-17, the one threshold of the registry set by hand (ADR 0192,
 *  Amendment III): a bar on what a card does, never on what it costs. How far
 *  above it a card has to be is the deck's and the format's, read off the
 *  magnitude. */
export const WORTH_CHEATING_BODY = { power: 3, toughness: 3 } as const;

/** What the cheapest cheat costs (Reanimate): a card that costs no more saves
 *  nothing by being cheated in, however strong (Ragavan, Mother of Runes). A
 *  cost read as a cost, the only use the `cheat` payoff makes of a mana value
 *  (ADR 0192, Amendment III). */
export const CHEAPEST_CHEAT_MANA_VALUE = 1;

/** The `cheat` family's variants (ADR 0192 Amendment I, point 4): WHAT is put
 *  onto the battlefield — a creature card, an artifact card, any nonland
 *  permanent card (`CASTABLE_PERMANENT_TYPES`) — by WHERE FROM, one zone
 *  each: `creature-from-graveyard`. The narrower kinds come first: an
 *  enabler is read as the first kind whose card types hold every type its
 *  pick lets through. */
function cheatVariants(): CapabilityVariant[] {
    const kinds: [string, readonly string[]][] = [
        ["creature", ["Creature"]],
        ["artifact", ["Artifact"]],
        ["permanent", CASTABLE_PERMANENT_TYPES],
    ];
    const zones = ["hand", "library", "graveyard"] as const;
    return kinds.flatMap(([kind, cardTypes]) =>
        zones.map((zone) => ({
            id: `${kind}-from-${zone}`,
            filter: { cardTypes, from: [zone] },
        }))
    );
}

/** The families the derivator reads, in the order its rules run. */
export const CAPABILITY_FAMILIES: readonly CapabilityFamily[] = [
    {
        id: "in-graveyard",
        statedBy: "payoff",
        magnitude: null,
        quantities: CAPABILITY_QUANTITIES,
        hate: true,
        hateQuestion: {
            text: "Denies the other deck its graveyard: exiles cards from a graveyard that is not only its controller's, all of them or one at a time (Tormod's Crypt, Relic of Progenitus, Scavenging Ooze, Bojuka Bog), shuffles them into a library, keeps cards from going to a graveyard (Rest in Peace, Leyline of the Void), or stops cards being cast or put onto the battlefield from a graveyard (Grafdigger's Cage). NO: a card that exiles or uses only its controller's own graveyard (delve, escape).",
            example: "Rest in Peace",
        },
        variants: [
            { id: "any", filter: {} },
            { id: "land", filter: { cardTypes: ["Land"] } },
            { id: "creature", filter: { cardTypes: ["Creature"] } },
        ],
        question: {
            enabler: {
                text: "Can put a card into its controller's graveyard, by any means: itself as a cost it chooses to pay (a fetch land, cycling), a sacrifice, a discard, cards off the top of the library (a mill, surveil, explore), a search. YES only if the goals listed are the right ones: a land card, a creature card, any card. NO: a permanent an opponent picks, a permanent lost only for not paying or when something else happens, a target player made to discard, a spell that goes there because it resolved.",
                example: "Entomb",
            },
            payoff: {
                text: "Reads its controller's graveyard and is paid by the cards there: it counts them (threshold), spends them (delve, escape, an exile cost), or takes them back, casts them, puts them onto the battlefield or shuffles them away for its controller's sake (Soldevi Digger). YES only if the goals listed are the right ones: land cards, creature cards, any card. NO: a card that only exiles from graveyards, or only comes back itself (flashback).",
                example: "Treasure Cruise",
            },
        },
    },
    {
        id: "cheat",
        statedBy: "enabler",
        magnitude: "strength",
        quantities: [],
        variants: cheatVariants(),
        question: {
            enabler: {
                text: "Puts a nonland card from hand, library or a graveyard onto the battlefield without its mana cost being paid, whatever happens to it after: sacrificed or exiled at end of turn, or at once (Sneak Attack, Goryo's Vengeance, Flash), is still YES. Casting or playing it without paying its mana cost is YES too: off the top of a library (Etali, Primal Conqueror), searched out of it, hidden away, or an opponent's card. A limit on which card (a colour, a type) is still YES. A limit on its mana value is YES only above what its controller could pay for by then: a one-mana spell returning a card of mana value 3 (Unearth). YES only if the goals listed are the right ones: which kind of card, from which zone. NO: one that finds lands only (a basic land or a Planet), one that returns or casts only itself (suspend), a free cast of instants or sorceries only, cascade, a card found at about its price: its mana value bounded by the X paid (Green Sun's Zenith), or by what three mana on turn three would cast anyway (Goblin Engineer, Rathi Fiend).",
                example: "Animate Dead",
            },
            payoff: {
                text: "Is a card worth putting onto the battlefield with a cheat: a nonland permanent card that is strong once in play, by its body, its keywords or what it does (Snapcaster Mage's flashback), whatever its mana cost above one: Barrowgoyf costs three and is a YES. YES only if the goals listed are the right ones: a card that never stays in a graveyard (Worldspine Wurm) keeps the hand and library goals only. NO: a weak permanent, no better in play than a plain 3/3, however much it costs; one that costs one mana or less, which any cheat costs too (Ragavan); one that sacrifices itself on entering; an instant, a sorcery, a land that is nothing else.",
                example: "Griselbrand",
            },
        },
    },
    // The event a permanent's own trigger pays on. `leaves` holds `dies`
    // (CR 700.4: dying is leaving to a graveyard): what kills a permanent
    // enables both, a bounce or a flicker only `leaves`.
    {
        id: "trigger",
        statedBy: "enabler",
        magnitude: null,
        quantities: [],
        variants: [
            { id: "enters", filter: { event: "enters" } },
            { id: "attacks", filter: { event: "attacks" } },
            { id: "leaves", filter: { event: "leaves" } },
            { id: "dies", filter: { event: "dies" } },
        ],
        question: null,
    },
    // The discard itself, watched by its payoff (madness, a trigger on
    // discarding); a discard that only fills the graveyard is `in-graveyard`'s.
    {
        id: "discard",
        statedBy: "payoff",
        magnitude: null,
        quantities: [],
        variants: [],
        question: {
            enabler: {
                text: "Makes its controller discard a card, by any means: a cost, an effect, a whole hand, at random, every player at once, or the card discarding itself (cycling). A target player made to discard is YES only when aiming it at its controller is the point (Dack Fayden, Chain of Smog). NO: an opponent made to discard, a card put into the graveyard from anywhere but the hand (Entomb, a mill).",
                example: "Faithless Looting",
            },
            payoff: {
                text: "Is paid when its controller discards: madness, a trigger on discarding, or a trigger on cycling this very card (landcycling and its kin too). NO: a card that only uses what the discard left in the graveyard (delve, threshold, reanimation), a trigger on an opponent's discard, or a card that only cycles.",
                example: "Basking Rootwalla",
            },
        },
    },
    {
        id: "land-enters",
        statedBy: "payoff",
        magnitude: null,
        quantities: [],
        variants: [],
        question: null,
    },
    // More mana than the land drops give. Its enabler states the goal, as a
    // cheat does: a mana creature asks for something to cast with the mana.
    // An enabler of `land-enters` enables it only when it nets a land (a
    // fetch land does not); its payoff is a costly card, its mana value the
    // magnitude (`RAMP_PAYOFF_MANA_VALUE`), or a spell with a variable {X}.
    {
        id: "ramp",
        statedBy: "enabler",
        magnitude: "mana-value",
        quantities: [],
        variants: [],
        hate: true,
        hateQuestion: {
            text: "Denies the other deck its mana: destroys or removes lands that are not only its controller's, one or all (Stone Rain, Wasteland, Armageddon), by an Aura on the land (Blight) or a sacrifice each player makes (Destructive Flow, Global Ruin); keeps lands from untapping (Winter Orb, Choke); changes the type of lands (Blood Moon, Glaciers, Sea's Claim, Jinx) or the mana they make (Infernal Darkness); or makes them enter tapped (Kismet). NO: creatures kept from untapping (Smoke, Blizzard); lands with an activated ability kept from untapping (Tsabo's Web); damage for nonbasic lands (Price of Progress); a land made a Forest by counters (Gaea's Liege).",
            example: "Blood Moon",
        },
        question: {
            enabler: {
                text: "Gives its controller more mana than the land drops give: a creature, an artifact or another permanent that is not a land with a mana ability (Llanowar Elves, Sol Ring, an Aura that makes a land tap for more), one more land drop (Exploration), a land card put onto the battlefield (Rampant Growth, Sakura-Tribe Elder), control of a land (Annex), a Treasure or another token sacrificed for mana, however the card makes it (Gild, a creature that makes a Treasure as it enters, Treasure Dredger), a permanent that spends itself or dies for more mana than its ability costs (Darigaaz's Attendant, Cathodion), or mana once that nets more than the card costs (Black Lotus, Dark Ritual, Simian Spirit Guide). NO: a land, unless it nets more than one mana (Ancient Tomb, a storage land) or puts another land in without spending itself (a fetch land nets no land); mana once that only pays the card back (Manamorphose, Chromatic Sphere, a creature that adds mana as it enters); control of any permanent (Lay Claim).",
                example: "Llanowar Elves",
            },
            payoff: {
                text: "Is a card its controller would cast earlier with more mana: a nonland card of mana value 4 or more, or a spell with {X} in its mana cost (Fireball, Walking Ballista), whatever its mana value. NO: a land, a card of mana value 3 or less without {X}.",
                example: "Primeval Titan",
            },
        },
    },
    // Enabled by a spell paid the moment it is cast (a trigger on its own
    // casting, cascade, storm), never by a cantrip alone.
    {
        id: "spells-cast",
        statedBy: "payoff",
        magnitude: null,
        quantities: [],
        variants: [],
        question: null,
    },
    // `cheap-artifact`, renamed; its bounded `cheap-artifact-mv-1` stays the
    // draft Bot's.
    {
        id: "artifact-count",
        statedBy: "payoff",
        magnitude: "mana-value",
        quantities: [],
        variants: [],
        question: null,
    },
    {
        id: "cheap-spell",
        statedBy: "payoff",
        magnitude: "mana-value",
        quantities: [],
        variants: [],
        question: null,
    },
    {
        id: "go-wide",
        statedBy: "payoff",
        magnitude: "tokens-made",
        quantities: [],
        variants: [],
        hate: true,
        hateQuestion: {
            text: "Denies the other deck a wide board: a tax or a cap on each attacking creature (Ghostly Prison, Propaganda, Silent Arbiter), an attack restriction on every creature (Moat), or a sweep that destroys, exiles or damages every creature or every token, not only its controller's (Pyroclasm, Wrath of God). NO: a removal of one creature at a time (Swords to Plowshares); a card that stops only large attackers (Ensnaring Bridge, left to the Playbook by the owner's ruling).",
            example: "Ghostly Prison",
        },
        question: null,
    },
    {
        id: "sacrifice-fodder",
        statedBy: "payoff",
        magnitude: "tokens-made",
        quantities: [],
        variants: [],
        question: null,
    },
    // One role only: a removal answers a card of the other deck, and no card
    // of its own deck is paid by it. Its variant is what it answers and
    // where: a creature, a land, any other permanent, a spell on the stack
    // (a counterspell), a card in an opponent's hand (hand disruption, apart
    // from `discard` of its controller's own cards).
    {
        id: "removal",
        statedBy: "payoff",
        magnitude: null,
        quantities: [],
        variants: [
            { id: "creature", filter: { cardTypes: ["Creature"] } },
            { id: "land", filter: { cardTypes: ["Land"] } },
            { id: "permanent", filter: { cardTypes: PERMANENT_TYPES } },
            { id: "spell", filter: { zone: "stack" } },
            { id: "hand", filter: { zone: "hand" } },
        ],
        oneRole: true,
        question: {
            enabler: {
                text: "Answers a card of an opponent's: destroys, exiles, bounces, deals damage to, or makes its controller sacrifice a permanent (one target, or every one a sweep takes), counters a spell, or makes an opponent discard. YES only if the goals listed are the right ones: a creature (damage to any target included), a land, any other permanent (an artifact, an enchantment, several types), a spell on the stack, a card in hand. NO: a card that answers only its controller's own permanents, a graveyard card, a player's life.",
                example: "Swords to Plowshares",
            },
            payoff: null,
        },
    },
    // Damage or life loss dealt to an opponent outside combat (the owner's
    // ruling of 2026-12-19, issue #13548). Its payoff states the goal, as a
    // discard payoff does: "whenever an opponent is dealt damage" asks for
    // something to deal it; a payoff on combat damage to a player is read
    // too, as the owner judged it.
    {
        id: "direct-damage",
        statedBy: "payoff",
        magnitude: null,
        quantities: [],
        variants: [],
        question: {
            enabler: {
                text: "Deals damage to an opponent, or makes an opponent lose life, outside combat: damage to a target player or to any target (Lightning Bolt, Lava Spike, Fireball), to each player or each opponent (Earthquake), to the controller of a permanent it targets, or a loss of life (Bloodchief Ascension). NO: damage only to creatures or planeswalkers (Pyroclasm), damage or life loss only to its controller, combat damage.",
                example: "Lightning Bolt",
            },
            payoff: {
                text: "Wants an opponent dealt damage or losing life: a trigger whenever an opponent is dealt damage (Massacre Girl, Most Wanted) or loses life (Exquisite Blood); a trigger whenever this creature, or a creature you control, deals damage or combat damage to a player (Psychic Frog, Questing Beast, Hypnotic Specter, Professional Face-Breaker); or a condition on an opponent having lost life this turn (spectacle, a creature that enters with a counter or triggers only then) or on this creature having dealt damage to an opponent this turn (Whirling Dervish). NO: a trigger on its controller's own life loss, or on damage dealt to a creature (Screaming Nemesis).",
                example: "Psychic Frog",
            },
        },
    },
    // A sweep (the owner's ruling of 2026-12-19, issue #13547): every
    // creature, or every permanent of a kind, an opponent controls, taken at
    // once. One role only, as `removal` is — a sweep answers the other
    // deck's board, and no card of its own deck is paid by it — and a hate
    // role: indestructibility or protection given to a whole board.
    // `removal` keeps counting sweeps, `go-wide` hate keeps its own.
    {
        id: "mass-removal",
        statedBy: "payoff",
        magnitude: null,
        quantities: [],
        variants: [],
        oneRole: true,
        hate: true,
        hateQuestion: {
            text: "Denies the other deck its sweep: makes a group of its controller's permanents, or of every player's, indestructible, or gives them protection: its creatures, a creature type, or every permanent of a kind (Unbreakable Formation, Teferi's Protection, Heroic Intervention, Selfless Spirit, Avacyn, Angel of Hope, Crested Sunmare, Darksteel Forge, Terra Eternal), from a spell, a mode, an ability or a static effect; or prevents all damage that would be dealt to its creatures (Surge of Salvation, Divine Light). NO: one creature's own indestructibility or protection (Svyelun of Sea and Sky, Voice of All), or one target creature's (Ephemeral Shields); hexproof, which no sweep targets, even for a group (Asceticism, Veil of Summer); combat damage prevented (Holy Day, Spore Cloud); regeneration.",
            example: "Selfless Spirit",
        },
        question: {
            enabler: {
                text: "Takes every creature, or every permanent of a kind, that an opponent controls at once, not one at a time: destroys, exiles, bounces, shrinks or deals damage to each of them (Wrath of God, Pyroclasm, Damnation, Toxic Deluge, Akroma's Vengeance, Armageddon), or does it when overloaded (Cyclonic Rift). NO: a removal of one target, or of several chosen targets (Swords to Plowshares); a sweep of its controller's own permanents only (Retract).",
                example: "Wrath of God",
            },
            payoff: null,
        },
    },
    // Winning early by attacking (the owner's ruling of 2026-12-19, issue
    // #13549), apart from `go-wide`: many aggro decks attack with a few large
    // creatures, not many small ones. One side only, as `removal`: the owner
    // stated no payoff. Its hate overlaps `go-wide`'s, and shares its
    // reading.
    {
        id: "aggro",
        statedBy: "payoff",
        magnitude: null,
        quantities: [],
        variants: [],
        oneRole: true,
        hate: true,
        hateQuestion: {
            text: "Denies the other deck its early attacks: a tax or a cap on each attacking creature (Ghostly Prison, Propaganda), an attack restriction on every creature (Moat, Ensnaring Bridge), a sweep of creatures, small ones included (Pyroclasm, Wrath of God, an overload), the damage of attackers prevented (Holy Day, Maze of Ith, Solitary Confinement), or life gain (Absorb, Lightning Helix, Kitchen Finks, a lifelink creature). NO: a removal of one creature at a time (Swords to Plowshares); a sweep of artifacts or enchantments only (Tranquility); life given to an opponent, gained by a token it makes (a Food) or by a keyword chosen among others; an ability any player may activate (Warmonger).",
            example: "Ghostly Prison",
        },
        question: {
            enabler: {
                text: "Pressures early through attacks: a creature that hits hard for its cost, its power and combat abilities (haste, evasion, trample, first or double strike, deathtouch, an attack rewarded or forced) above its mana value, up to mana value 5 (Jackal Pup, Ball Lightning, Glorybringer, Goblin Rabblemaster); any 1-drop with power (Mogg Fanatic); a cheap creature that grows (Monastery Swiftspear, Steppe Lynx, Figure of Destiny); a lord or an anthem at mana value 3 or less (Goblin King, Glorious Anthem); a card that grants haste, forces attacks or rewards one (Fires of Yavimaya, Umezawa's Jitte). NO: a creature that cannot attack (defender), one whose power and abilities only match its cost (Grizzly Bears) or that costs more than 5 (Force of Nature), a trigger that punishes any player's attack (Total War).",
                example: "Goblin Guide",
            },
            payoff: null,
        },
    },
];

/** The key of one goal: the family id, or `<family>.<variant>` — the word the
 *  derivator, the samples and the Generated Vector use for it. */
export function capabilityGoalKey(
    family: string,
    variant: string | null
): string {
    return variant === null ? family : `${family}.${variant}`;
}

/** One goal: a family, one of its variants (null for a family that is one
 *  goal), and its key. */
export interface CapabilityGoal {
    readonly key: string;
    readonly family: CapabilityFamily;
    readonly variant: CapabilityVariant | null;
}

/** Every goal, family by family, variants in declaration order. */
export const CAPABILITY_GOALS: readonly CapabilityGoal[] =
    CAPABILITY_FAMILIES.flatMap<CapabilityGoal>((family) =>
        family.variants.length === 0
            ? [{ key: family.id, family, variant: null }]
            : family.variants.map((variant) => ({
                  key: capabilityGoalKey(family.id, variant.id),
                  family,
                  variant,
              }))
    );

const GOAL_BY_KEY: ReadonlyMap<string, CapabilityGoal> = new Map(
    CAPABILITY_GOALS.map((goal) => [goal.key, goal] as const)
);

/** The goal `key` names, or undefined. */
export function capabilityGoal(key: string): CapabilityGoal | undefined {
    return GOAL_BY_KEY.get(key);
}

/** The goals of `family`, in declaration order. */
export function familyGoals(family: string): readonly CapabilityGoal[] {
    return CAPABILITY_GOALS.filter((goal) => goal.family.id === family);
}

/** The side of goal `key` whose card NEEDS the other side (its family's
 *  `statedBy`); a family id reads the same. `payoff` for an unknown key. */
export function goalNeedingSide(key: string): CapabilitySide {
    return (
        GOAL_BY_KEY.get(key)?.family.statedBy ??
        CAPABILITY_FAMILIES.find((family) => family.id === key)?.statedBy ??
        "payoff"
    );
}

/** The side of goal `key` whose card MEETS the need — the other one. */
export function goalMeetingSide(key: string): CapabilitySide {
    return goalNeedingSide(key) === "enabler" ? "payoff" : "enabler";
}

/** What a sample of `capability` asks on each side when `capability` is a
 *  family sampled whole (`CapabilityFamily.question`); null for a goal of a
 *  family sampled goal by goal, or a name outside the registry. */
export function familyQuestion(
    capability: string
): Readonly<Record<CapabilitySide, CapabilityQuestion | null>> | null {
    return (
        CAPABILITY_FAMILIES.find((family) => family.id === capability)
            ?.question ?? null
    );
}

/** The question a sample of `capability` asks on `relation`: a family's own
 *  on a side (`familyQuestion`), or its hate question (`hateQuestion`) —
 *  null when the family asks nothing there, or for a goal of a family
 *  sampled goal by goal, judged on the registry row it is stored as. */
export function sampleQuestionOf(
    capability: string,
    relation: CapabilitySampleRelation
): CapabilityQuestion | null {
    if (relation === "hate") {
        return (
            CAPABILITY_FAMILIES.find((family) => family.id === capability)
                ?.hateQuestion ?? null
        );
    }
    return familyQuestion(capability)?.[relation] ?? null;
}

/** The goals a sample of `capability` draws from: every goal of a family
 *  sampled whole, else the goal `capability` names; empty for neither. */
export function sampleGoalKeys(capability: string): readonly string[] {
    if (familyQuestion(capability) !== null) {
        return familyGoals(capability).map((goal) => goal.key);
    }
    return GOAL_BY_KEY.has(capability) ? [capability] : [];
}

/** The variants of `family`, each as its id and its filter, in declaration
 *  order. */
export function familyVariantFilters(
    family: string
): readonly (readonly [string, CapabilityVariantFilter])[] {
    return (
        CAPABILITY_FAMILIES.find((f) => f.id === family)?.variants ?? []
    ).map((variant) => [variant.id, variant.filter] as const);
}

/** Where registry row `rowId` went (`CapabilityRow.goal`), or undefined for a
 *  name outside the registry. */
export function capabilityRowGoal(
    rowId: string
): CapabilityRowGoal | undefined {
    return CAPABILITY_REGISTRY.find((row) => row.id === rowId)?.goal;
}

/** The goal key a registry row is read as, or null for a retired row (or a
 *  name outside the registry). */
export function goalOfRow(rowId: string): string | null {
    const goal = capabilityRowGoal(rowId);
    if (goal === undefined || "retired" in goal) return null;
    return capabilityGoalKey(goal.family, goal.variant);
}

/** The registry row a goal is stored as in the Card Capabilities layer, or
 *  null for a goal no row maps to (a variant new with its family). */
export function storedRowOfGoal(key: string): string | null {
    return (
        CAPABILITY_REGISTRY.find((row) => goalOfRow(row.id) === key)?.id ?? null
    );
}

/** Fast id -> row lookup, built once at module load — mirrors
 *  `mechanicsRegistry.ts`'s registry-array-plus-lookup-set shape. */
const CAPABILITY_IDS: ReadonlySet<string> = new Set(
    CAPABILITY_REGISTRY.map((row) => row.id)
);

/** True iff `name` is a row in the closed Capability vocabulary — the single
 *  authority Card Capabilities authoring (and its catalogue-wide guard test)
 *  consults before writing an `enabler`/`payoff` string. Case-SENSITIVE:
 *  Capability ids are internal engine vocabulary, not user-facing text, so
 *  there is no reason to tolerate a casing typo silently matching (unlike
 *  `scope`, which IS user-facing/data-driven and normalizes to lowercase). */
export function isRegisteredCapability(name: string): boolean {
    return CAPABILITY_IDS.has(name);
}

/** True iff `name` is a derived row — a mana-value-bounded refinement no
 *  card is set on by hand on the side that meets it (`CapabilityRow.bound`),
 *  so the editor can show it read-only there. */
export function isDerivedCapability(name: string): boolean {
    const row = CAPABILITY_REGISTRY.find((r) => r.id === name);
    return row !== undefined && row.bound !== null;
}

const STATED_BY: ReadonlyMap<string, CapabilitySide> = new Map(
    CAPABILITY_REGISTRY.map((row) => [row.id, row.statedBy] as const)
);

/** The side of `capability` whose card NEEDS the other side
 *  (`CapabilityRow.statedBy`); `payoff` for a name outside the registry. */
export function needingSide(capability: string): CapabilitySide {
    return STATED_BY.get(capability) ?? "payoff";
}

/** The side of `capability` whose card MEETS the need — the other one. */
export function meetingSide(capability: string): CapabilitySide {
    return needingSide(capability) === "enabler" ? "payoff" : "enabler";
}

/** The Capabilities a card NEEDS from its deck-mates: the ones it sits on the
 *  side that states the condition of — enabler ids first, then payoff ids,
 *  each in its own order. */
export function capabilityNeeds(sides: CapabilitySides): string[] {
    return [
        ...sides.enabler.filter((c) => needingSide(c) === "enabler"),
        ...sides.payoff.filter((c) => needingSide(c) === "payoff"),
    ];
}

/** The Capabilities a card MEETS for its deck-mates: the ones it sits on the
 *  other side of. */
export function capabilityMeets(sides: CapabilitySides): string[] {
    return [
        ...sides.enabler.filter((c) => meetingSide(c) === "enabler"),
        ...sides.payoff.filter((c) => meetingSide(c) === "payoff"),
    ];
}

/** True iff a card meeting `meets`, at mana value `manaValue`, meets a card
 *  that needs `needed` (issue #1677). A plain row is met by a card listing it;
 *  a mana-value-bounded row (`CapabilityRow.bound`) by a card meeting its base
 *  capability whose mana value is within the ceiling. */
export function capabilitySatisfiedBy(
    needed: string,
    meets: readonly string[],
    manaValue: number
): boolean {
    const bound =
        CAPABILITY_REGISTRY.find((row) => row.id === needed)?.bound ?? null;
    // A bounded row is never met by listing it: only the base capability
    // within the ceiling counts, so a profile cannot dodge it.
    if (bound === null) {
        return meets.includes(needed);
    }
    return meets.includes(bound.capability) && manaValue <= bound.maxManaValue;
}

/** True when a card NEEDING `needed` can put the card meeting it onto the
 *  battlefield without that card's mana cost being paid
 *  (`CapabilityRow.cheatsManaCost`); a bounded row reads its base row. */
export function capabilityCheatsManaCost(needed: string): boolean {
    const row = CAPABILITY_REGISTRY.find((r) => r.id === needed);
    if (!row) return false;
    if (row.cheatsManaCost) return true;
    return row.bound !== null
        ? capabilityCheatsManaCost(row.bound.capability)
        : false;
}

/** A card's sides read off a row stored before ADR 0192 Amendment I, whose
 *  `provides`/`requires` named who states the condition: `requires` is the
 *  side that states it, `provides` the other — so on a row stated by its
 *  enabler (the cheat and trigger rows) the two swap. The one reading of a
 *  legacy row: the seed migration and the Convex fold both go through it. */
export function sidesFromLegacy(legacy: {
    provides: readonly string[];
    requires: readonly string[];
}): { enabler: string[]; payoff: string[] } {
    const enabler: string[] = [];
    const payoff: string[] = [];
    legacy.requires.forEach((c) => {
        (needingSide(c) === "enabler" ? enabler : payoff).push(c);
    });
    legacy.provides.forEach((c) => {
        (meetingSide(c) === "enabler" ? enabler : payoff).push(c);
    });
    return { enabler, payoff };
}

/** A Card Capabilities row as stored: its sides, or — on a row saved before
 *  ADR 0192 Amendment I and not yet migrated — the legacy pair. */
export interface StoredCapabilitySides {
    enabler?: readonly string[];
    payoff?: readonly string[];
    provides?: readonly string[];
    requires?: readonly string[];
}

/** The sides of a stored row: its own when it has them, else the legacy pair
 *  read through `sidesFromLegacy`. */
export function storedCapabilitySides(row: StoredCapabilitySides): {
    enabler: string[];
    payoff: string[];
} {
    if (row.enabler !== undefined || row.payoff !== undefined) {
        return {
            enabler: [...(row.enabler ?? [])],
            payoff: [...(row.payoff ?? [])],
        };
    }
    return sidesFromLegacy({
        provides: row.provides ?? [],
        requires: row.requires ?? [],
    });
}

/** A judged Capability Sample question as stored before ADR 0192 Amendment I
 *  — `<row>.provides` / `<row>.requires`, or `<row>.<enabler|payoff>` keyed by
 *  a registry row — on the side and the goal it asks of
 *  (`lands-in-graveyard.requires` is `in-graveyard.land.payoff`), or keyed
 *  by a goal named after the row its family wrapped (`cheat.reanimatable.
 *  enabler` is `cheat.creature-from-graveyard.enabler`); a question already
 *  keyed by a goal, or on a retired row, unchanged. */
export function judgedFromLegacy(question: string): string {
    const dot = question.lastIndexOf(".");
    if (dot < 0) return question;
    const capability = question.slice(0, dot);
    const relation = question.slice(dot + 1);
    const side =
        relation === "requires"
            ? needingSide(capability)
            : relation === "provides"
              ? meetingSide(capability)
              : relation;
    const goal =
        goalOfRow(capability) ?? goalOfWrappedRow(capability) ?? capability;
    return `${goal}.${side}`;
}

/** The goal a key named after a row its family once wrapped
 *  (`cheat.reanimatable`, before the family's own rule) is read as now — or
 *  null for any other key. */
function goalOfWrappedRow(key: string): string | null {
    const dot = key.indexOf(".");
    if (dot < 0 || capabilityGoal(key) !== undefined) return null;
    const row = capabilityRowGoal(key.slice(dot + 1));
    if (row === undefined || "retired" in row) return null;
    return row.family === key.slice(0, dot)
        ? capabilityGoalKey(row.family, row.variant)
        : null;
}
