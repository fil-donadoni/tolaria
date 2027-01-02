// LLM debug-scenario generator — PURE CORE (issue #771, ADR 0044). The
// natural-language → `debugScenarios` spec pipeline, split into a pure,
// network-free core (unit-tested directly by mocking the LLM call — the
// project's no-convex-test-harness convention, prior art `banlistSync.ts`) and
// a thin `"use node"` action wrapper (`convex/debugScenarioGenerator.ts`) that
// injects the real Anthropic call.
//
// The pipeline is three stages, and generation NEVER happens inside a mutation:
//   1. `runScenarioGeneration` asks the model (injected `generate`) for a spec
//      in the `debugScenarios` shape, constrained to a card allow-list.
//   2. Resolve / validate — LOADABILITY, not legality (ADR 0044). Each card
//      name is checked against the implemented registry (`tryGetCardByName`,
//      injected as `resolves`). Unknown names are surfaced for edit, never
//      silently inserted; SBA / legality are intentionally NOT run (illegal
//      debug states are the whole point).
//   3. The WRITE goes through the existing `assertIsAdmin`-gated
//      `saveDebugScenario` mutation (issue #769) — after the human confirms in
//      the preview/edit UI. This core does no writes.
//
// Allow-list note: the model is constrained to `getAllCardNames()` — the
// implemented catalogue. That set is a verified SUBSET of the broader
// `data/card-index.json` catalogue (every registered card is catalogued), so
// "in card-index.json AND resolves in the registry" (the AC's intersection)
// reduces to "resolves in the registry". Constraining the model to the loadable
// subset up front minimizes rejected names while staying within the card-index
// allow-list.

import {
    normalizeScenarioSpec,
    SCENARIO_PHASES,
    type ScenarioSpec,
} from "./debugScenarioSpec";

export { SCENARIO_PHASES };

/**
 * JSON Schema handed to Anthropic structured output (`output_config.format`).
 * A faithful subset of `scenarioSpecValidator` (`convex/debugScenarioSpec.ts`):
 * every object is `additionalProperties: false` so the model can't invent keys.
 * `counters` (a dynamic-key record) is intentionally OMITTED — structured
 * output doesn't support `additionalProperties: <type>`, and counters are rarely
 * needed to describe a board; a user can add them in the preview/edit step. The
 * tolerant load path (`normalizeScenarioSpec`) still accepts them if present.
 */
export const SCENARIO_JSON_SCHEMA = {
    type: "object",
    additionalProperties: false,
    properties: {
        cards: {
            type: "array",
            description: "The card placements that make up the board.",
            items: {
                type: "object",
                additionalProperties: false,
                properties: {
                    name: {
                        type: "string",
                        description:
                            "Exact card name, copied verbatim from the allow-list.",
                    },
                    owner: {
                        type: "string",
                        enum: ["me", "opp"],
                        description:
                            "'me' is the viewer, 'opp' is the opponent.",
                    },
                    zone: {
                        type: "string",
                        enum: [
                            "hand",
                            "battlefield",
                            "library",
                            "graveyard",
                            "exile",
                        ],
                        description: "Defaults to battlefield when omitted.",
                    },
                    tapped: { type: "boolean" },
                    count: {
                        type: "integer",
                        description: "How many copies to place (default 1).",
                    },
                    position: { type: "integer" },
                    attachedTo: {
                        type: "string",
                        description:
                            "For Auras/Equipment: the name of the host permanent.",
                    },
                    copyOf: {
                        type: "string",
                        description: "Name of the card this is a copy of.",
                    },
                    damageMarked: { type: "integer" },
                    summoningSick: { type: "boolean" },
                    attackedLastTurn: { type: "boolean" },
                    faceDown: { type: "boolean" },
                },
                required: ["name", "owner"],
            },
        },
        phase: {
            type: "string",
            enum: [...SCENARIO_PHASES],
            description:
                "The phase the board opens in (default PRECOMBAT_MAIN).",
        },
        landCount: {
            type: "integer",
            description:
                "Untapped basic lands to add to 'me' for paying costs (default 0).",
        },
        libraryCount: { type: "integer" },
        turn: { type: "integer" },
        poison: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
        },
        speed: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
        },
        // CR 702.195b — a seat's enduring story (Storied), which outlives
        // the permanents that gave it.
        enduringStory: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "boolean" },
                opp: { type: "boolean" },
            },
            description:
                "Whether each seat already has an enduring story (Storied; default false).",
        },
        life: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "Starting life totals, if the description names one (default 20 each).",
        },
        // CR 122.1 (issue #1969) — the scaling state a "for each experience
        // counter you have" card reads (Otharri, Suns' Glory).
        experience: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "Experience counters on a player, if the description names them (default none).",
        },
        // CR 107.14 — the pool an {E} cost is paid from.
        energy: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "Energy counters on a player, if the description names them (default none).",
        },
        // CR 305.2 (issue #3446) — "you've already played your land this
        // turn" is a board a description names, and the only way to get it.
        landsPlayed: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "Lands a player has already played this turn (default 0 each). Set me: 1 when the description says the land drop is spent.",
        },
        // CR 305.2 / 305.1 — the turn-scoped land-play grant and lock a
        // resolved spell leaves behind (Explore, Turf Wound).
        extraLandDropsThisTurn: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "Extra land plays a resolved spell granted a player for the rest of this turn (default 0 each). Set me: 1 when the description says an Explore-style 'play an additional land this turn' already resolved; never for a permanent such as Exploration.",
        },
        cannotPlayLandsThisTurn: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "boolean" },
                opp: { type: "boolean" },
            },
            description:
                "Whether a player can't play lands this turn because a resolved spell said so (default false).",
        },
        // CR 601.2i / 118.9 / 702.40a (issue #3449) — a description that says
        // "you have already cast a spell this turn" or "storm count is three"
        // is a real board, and these are the only fields that can hold it.
        spellsCastThisTurn: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "Spells each seat has cast THIS TURN, if the description names them (default none).",
        },
        spellsCastThisGame: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "Spells each seat has cast this GAME, never reset — 1 or more denies Once Upon a Time's free cast (default none).",
        },
        stormCount: {
            type: "integer",
            description:
                "Storm count: spells cast by ANY player this turn, the number of copies a storm spell would make (default 0).",
        },
        // CR 120.3a / 119.3 / 700.4 / 508.1a (issue #3453) — a description
        // that says "you have already gained life this turn" or "two creatures
        // have died" is a real board, and these are the fields that hold it.
        damageDealtToPlayerThisTurn: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "Damage already dealt to each seat THIS TURN, if the description names it (default none).",
        },
        artifactDamageToPlayerThisTurn: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "The share of this turn's damage to each seat that came from ARTIFACT sources (default none).",
        },
        lifeGainedThisTurn: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "Life each seat has GAINED this turn — what 'if you gained life this turn' reads (default none).",
        },
        deathsThisTurn: {
            type: "integer",
            description:
                "Creatures that have died this turn, any controller (default 0).",
        },
        permanentsToGraveyardThisTurn: {
            type: "integer",
            description:
                "Permanents put into any graveyard from the battlefield this turn, tokens included — what gravestorm reads (default 0).",
        },
        creatureAttackedThisTurn: {
            type: "boolean",
            description:
                "True when any player has already declared an attacker this turn (default false).",
        },
        // CR 508.1c / 500.1 / 207.2c (issue #3450) — the per-seat turn
        // history. A description that says "the opponent did nothing last
        // turn" (Arboria) or "a creature died this turn" (Revolt) is a real
        // board, and these are the only fields that can hold it.
        qualifyingActionThisTurn: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "boolean" },
                opp: { type: "boolean" },
            },
            description:
                "Whether each seat has cast a spell or put a nontoken permanent onto the battlefield during its current turn (default false).",
        },
        qualifyingActionLastTurn: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "boolean" },
                opp: { type: "boolean" },
            },
            description:
                "Whether each seat did so during its LAST turn — Arboria forbids attacking a player who did not (default false).",
        },
        hiddenHand: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "How many cards of UNKNOWN identity each seat holds, ADDED to whatever `cards` places in that hand (CR 400.2 — the hand is a hidden zone). They rebuild as opaque placeholders: never castable, never targetable, they only give the hand its size. Use it for 'opponent holds three unknown cards'; name the cards instead whenever the description names them.",
        },
        turnsTaken: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "integer" },
                opp: { type: "integer" },
            },
            description:
                "Each seat's OWN turn count — roughly half of `turn` in normal play, pulled further apart by extra turns (CR 500.7) and skipped turns (CR 614.10).",
        },
        revolt: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "boolean" },
                opp: { type: "boolean" },
            },
            description:
                "Revolt: whether a permanent each seat controlled has left the battlefield this turn — set it when the description says something died or was sacrificed (default false).",
        },
        landfall: {
            type: "object",
            additionalProperties: false,
            properties: {
                me: { type: "boolean" },
                opp: { type: "boolean" },
            },
            description:
                "Landfall: whether a land entered the battlefield under each seat's control this turn, even one that has since left — set it when the description says a land was played or put onto the battlefield this turn (default false).",
        },
        // CR 702.139c / ADR 0064 (issue #1392).
        companion: {
            type: "object",
            additionalProperties: false,
            properties: {
                name: {
                    type: "string",
                    description:
                        "Exact card name of the companion, from the allow-list.",
                },
                owner: {
                    type: "string",
                    enum: ["me", "opp"],
                    description: "Whose companion slot it goes in.",
                },
                used: {
                    type: "boolean",
                    description:
                        "true stages the 'already put into hand' state (default false).",
                },
            },
            required: ["name"],
            description:
                "Declare a companion into a slot. Omit unless the description names a companion.",
        },
        // CR 400.11a (issue #6523) — the sideboard a Wish brings a card in from.
        outsideGame: {
            type: "array",
            items: {
                type: "object",
                additionalProperties: false,
                properties: {
                    name: {
                        type: "string",
                        description:
                            "Exact card name, copied verbatim from the allow-list.",
                    },
                    owner: {
                        type: "string",
                        enum: ["me", "opp"],
                        description:
                            "Who owns the card outside the game (default 'me').",
                    },
                },
                required: ["name"],
            },
            description:
                "Cards a seat owns outside the game (its sideboard), the pool a Wish fetches from. Omit unless the description names a Wish target or a sideboard.",
        },
        // CR 102.1 / 117.1 / 117.4 (issue #3454) — a description that says
        // "it's your opponent's turn and you're holding up removal" is a real
        // board the model can be asked for, and the only way to get it.
        activePlayer: {
            type: "string",
            enum: ["me", "opp"],
            description:
                "Whose turn it is (default 'me'). Set 'opp' when the description places the board on the opponent's turn.",
        },
        priority: {
            type: "string",
            enum: ["me", "opp"],
            description:
                "Who holds priority (default: the active player). 'me' with activePlayer 'opp' is an instant-speed decision on the opponent's turn.",
        },
        passCount: {
            type: "integer",
            description:
                "Passes already banked in this priority round (default 0).",
        },
        // CR 103.1 — "you're on the draw" is a fact a description can state.
        startingPlayer: {
            type: "string",
            enum: ["me", "opp"],
            description:
                "Who took the game's first turn, the seat on the play. Omit unless the description says who is on the play or on the draw.",
        },
        // CR 724.1 (issue #8446) — "your opponent controls your turn" is a
        // board a description can ask for, and the only way to get it.
        turnControl: {
            type: "object",
            additionalProperties: false,
            properties: {
                controlled: { type: "string", enum: ["me", "opp"] },
                controller: { type: "string", enum: ["me", "opp"] },
            },
            required: ["controlled", "controller"],
            description:
                "An active Turn Control: `controller` makes every decision of `controlled` for the turn in progress (Mindslaver). Set activePlayer to the controlled seat. Omit unless the description says one player controls the other's turn.",
        },
        markLastDrawn: {
            type: "boolean",
            description:
                "Mark 'me's last hand card as the card drawn this turn, so a 'discard the last card you drew' cost (Jandor's Ring) is payable.",
        },
    },
    required: ["cards"],
};

/**
 * The spec-level keys the schema deliberately does NOT offer the model, each
 * with the reason (issue #3463). `scenarioGeneratorSchemaCoverage.test.ts`
 * sweeps `SCENARIO_SPEC_KEYS` and demands every key be either a
 * `SCENARIO_JSON_SCHEMA.properties` entry or a row here — so the next
 * spec-widening under PRD #3397 has to make the call explicitly instead of
 * leaving the generator quietly a field behind, which is how `experience`,
 * `companion` and `markLastDrawn` sat unreachable since they shipped.
 *
 * `Partial<Record<keyof ScenarioSpec, string>>` and not a bare `string[]`: a
 * row naming a key that no longer exists reds `tsc` rather than silently
 * exempting nothing.
 */
export const SCENARIO_SCHEMA_EXCLUSIONS = {
    // CR 705 / ADR 0023 — the seed decides every coin flip and shuffle the
    // board will produce. A model asked for a board has no basis to pick one,
    // and a hallucinated seed reads as deliberate determinism it is not: the
    // admin sets it in the form (`scenario-spec-ownership.ts` classifies it
    // `form-owned`) when a scenario actually needs a pinned outcome.
    rngSeed: "the model has no basis to invent a PRNG seed — admin-set only",
    // CR 508.1 / 509.1 (issue #3458) — a declared combat has to COHERE with
    // the board it sits on: its attackers tapped (CR 508.1f), its blockers
    // untapped (CR 509.1a), the phase a combat step, the damage its triggers
    // already put. A model given the fields would produce combinations the
    // engine can hold but no game could reach, and the spec's own contract is
    // that coherence is the author's. It is CAPTURED from a live position
    // (`specFromState`) or hand-written in a blade entry.
    combat: "a declared combat must cohere with the board that produced it — captured, never generated",
    // CR 106.4 (issue #3460) — a DYNAMIC-KEY record (one entry per colour), the
    // same shape as a card's `counters` and excluded for the same mechanical
    // reason stated at the top of this file: structured output does not support
    // `additionalProperties: <type>`, so there is no schema to offer. An admin
    // adds floating mana in the preview/edit step; the tolerant load path still
    // accepts it if it somehow arrives.
    manaPool:
        "a colour-keyed record — structured output has no `additionalProperties: <type>` (the `counters` exclusion)",
    // CR 106.6 (issue #3460) — restricted mana has to cohere with the board
    // that produced it the way `combat` does: the restriction comes from the
    // source that made the mana (Metamorphosis, Mishra's Workshop, a
    // cumulative-upkeep payment), so a model handed the field would invent
    // restricted mana no permanent on the board could have produced.
    restrictedMana:
        "a spend restriction comes from the source that made the mana — captured, never generated",
    // CR 601.3b — a cast-timing flash grant is left behind by a resolved
    // effect (Teferi, Time Raveler's +1), so it has to cohere with the
    // position's history the way `restrictedMana` coheres with its sources.
    castTimingFlashGrants:
        "a flash grant is left behind by a resolved effect — captured, never generated",
    // CR 113.1b — a player-granted ability is left behind by a resolved
    // effect (Channel), the same way.
    grantedAbilities:
        "a player-granted ability is left behind by a resolved effect — captured, never generated",
    // CR 114.2 / 726.1 / 702.131c — an emblem, the monarch and the city's
    // blessing are each left behind by a resolved effect (a planeswalker's
    // ability, a monarch card, ten permanents and Ascend), and the watch names
    // the card a Palace Jailer exiled: captured, never generated.
    emblems:
        "an emblem is left behind by a resolved planeswalker ability — captured, never generated",
    monarch:
        "the monarch is made by a resolved effect — captured, never generated",
    monarchCrownings:
        "the crown-change count is the game's crowning history — captured, never generated",
    monarchReturnWatch:
        "a monarch watch must name the permanent holding a card it exiled — captured, never generated",
    dayNight:
        "day or night comes from a daybound permanent and the spells cast each turn — captured, never generated",
    cityBlessing:
        "the city's blessing is earned by a resolved Ascend check — captured, never generated",
    // CR 601.3 / 602.5 / 611.2a / 402.2 — the player restrictions are each
    // left behind by a resolved effect (Xantid Swarm, Abeyance, The One Ring,
    // Skullcrack, an epic spell): captured, never generated.
    cannotCastSpellsThisTurn:
        "a can't-cast-spells lock is left behind by a resolved effect — captured, never generated",
    cannotActivateAbilitiesThisTurn:
        "a can't-activate lock is left behind by a resolved effect — captured, never generated",
    spellCounterImmunityThisTurn:
        "a can't-be-countered effect is left behind by a resolved spell — captured, never generated",
    nextSpellCounterImmunityThisTurn:
        "a pending next-spell grant is left behind by a resolved spell — captured, never generated",
    playerProtectionFromEverything:
        "a player's protection from everything is left behind by a resolved effect — captured, never generated",
    // CR 701.23a — the searched library of a captured open search.
    namedLibrary:
        "a library named in full belongs to a captured open search — captured, never generated",
    playerRestrictions:
        "a player restriction is left behind by a resolved effect — captured, never generated",
    maxHandSizeOverride:
        "a player-scoped hand size override is left behind by a resolved effect — captured, never generated",
    // CR 117.3c / 733.1a / 614.1a / 603.3b — how a seat asked the engine to
    // act for it: a client's auto-pass intents, preferences and orderings,
    // which no card on the board implies.
    singleShotAutoPass:
        "the caster's single-shot auto-pass is set by a client's cast — captured, never generated",
    autoPassPlayers:
        "a Pass Turn is a client's intent — captured, never generated",
    queuedEndTurn:
        "a queued Pass Turn is a client's intent — captured, never generated",
    passUntilAction:
        "a Pass Until Action is a client's intent indexing the stack — captured, never generated",
    queuedPassUntilAction:
        "a queued Pass Until Action is a client's intent indexing the stack — captured, never generated",
    playerPreferences:
        "a replacement opt-out is a player's preference — captured, never generated",
    seatSkipPrefs:
        "Phase Stops are a player's preference — captured, never generated",
    autoOrderSeats:
        "automatic ordering is a player's setting — captured, never generated",
    // CR 601.3 / 400.11b — what a resolved effect let a player cast or play
    // from a graveyard or from outside the game this turn.
    graveyardPlayPermissionThisTurn:
        "a player-wide graveyard permission names the object that granted it — captured, never generated",
    graveyardPlayPermissionUsesThisTurn:
        "a spent use names the permission it was spent under — captured, never generated",
    outsideGamePlaysThisTurn:
        "the plays left from outside the game are granted by a resolved effect — captured, never generated",
    // CR 610.3 — an exile-and-return record names its holding permanent and
    // the card it exiled, so it has to cohere with both the battlefield and
    // the exile zone the way `combat` coheres with the attackers it names.
    exileHeld:
        "an exile-and-return record must name the permanent holding a card it exiled — captured, never generated",
    // CR 603.7a (issue #12470) — a delayed trigger, a turn-scoped trigger
    // grant and a lifegain watch are each left behind by a resolved effect and
    // name the cards and seats it acted on, so they cohere with the board's
    // history the way `castTimingFlashGrants` does.
    delayedTriggers:
        "a delayed trigger is created by a resolved effect and names what it captured — captured, never generated",
    turnScopedTriggerGrants:
        "a turn-scoped trigger grant is left behind by a resolved effect — captured, never generated",
    damageTriggeredLifegain:
        "a lifegain watch is left behind by a resolved effect and names its permanent — captured, never generated",
    // CR 615 / 614 — a standing shield is left behind by a resolved effect
    // and names what it protects, the same way.
    damageShields:
        "a prevention, redirection or replacement shield is left behind by a resolved effect and names what it protects — captured, never generated",
    // CR 508.1 / 509.1 — a standing combat rule is left behind by a resolved
    // effect, the same way.
    combatRules:
        "a rule about who must or cannot attack or block is left behind by a resolved effect — captured, never generated",
    // CR 500.7 / 500.8 / 504.1 / 614.10 — an extra turn or phase and a skipped
    // step or turn are left behind by a resolved effect, the same way.
    turnStructure:
        "an extra turn or phase and a skipped step or turn are left behind by a resolved effect — captured, never generated",
    // CR 601.2f / 609.4b / 614.1a — a standing cost or mana modifier, the same
    // way.
    manaModifiers:
        "a change to what spells cost or what mana pays for them is left behind by a resolved effect — captured, never generated",
    // CR 611.2a / 613 (issue #3488) — a registry entry left behind by a
    // RESOLVED spell has to cohere with the board the way `combat` does: its
    // affected permanents must be on the battlefield it names them on, its
    // layer must match its payload, and the spell that made it must be one the
    // position could plausibly have cast. A model handed the fields would
    // produce pumps no card on the board could have made — and a board
    // describable in words ("a 2/2 that is currently 5/5") is one it can
    // already express by asking for the creature itself. Captured
    // (`specFromState`) or hand-written in a blade entry.
    continuousEffects:
        "a resolved spell's continuous effect must cohere with the board that produced it — captured, never generated",
    // CR 405.1 / 601.2 (issue #3513) — the objects in flight have to COHERE
    // with the board the way `combat` does, and harder: the spell must be one
    // its controller could have paid for and legally targeted, the ability one
    // its source actually has, and an on-stack reference must point at an
    // object lower in the same array. A model handed the fields would produce
    // stacks the engine can hold and no game could reach. It is CAPTURED from
    // a live position (`specFromState`) or hand-written in a blade entry.
    stack: "a declared stack must cohere with the board and the announcements that produced it — captured, never generated",
    // CR 603.3d — a fact about the declared stack, captured with it.
    triggerTargetAnnouncement:
        "a target announcement belongs to a captured stack's trigger — captured with that stack, never generated",
    // CR 305.1 / 614.12a — a land entry in progress is a fact about a captured
    // decision: the land, its zone and the answers already given.
    landEntry:
        "a land entry in progress belongs to a captured decision — captured, never generated",
    // CR 103.5 — a fact of an opening-hand question; a board in play has none.
    mulligansTaken:
        "mulligans taken belong to an opening-hand question, not to a board in play — never generated",
    // Issue #12463 — the turn-history ledgers have to cohere with the turn
    // that produced them the way `restrictedMana` coheres with its sources:
    // a colour list per spell cast, a per-type split of the cast total, an
    // expend tally that must match the mana those spells cost. A model handed
    // them would invent histories no sequence of plays could leave; the
    // per-type record is also a keyed record structured output cannot type.
    turnHistory:
        "a turn's history must cohere with the plays that made it — captured, never generated",
} as const satisfies Partial<Record<keyof ScenarioSpec, string>>;

/** Signature of the injected LLM call: given a system prompt and the user's
 *  board description, return the raw model text (expected to be the JSON spec).
 *  The action wraps the real Anthropic call; tests pass a stub. */
export type ScenarioGenerateFn = (
    systemPrompt: string,
    userDescription: string
) => Promise<string>;

/**
 * Build the system prompt that constrains the model to the card allow-list and
 * the `debugScenarios` shape. The allow-list is embedded verbatim so the model
 * only ever picks catalogued, loadable cards.
 */
export function buildScenarioSystemPrompt(
    allowList: readonly string[]
): string {
    return [
        "You set up Magic: The Gathering debug board states for a rules engine.",
        "Given a natural-language description of a board, produce a scenario spec",
        "as JSON matching the provided schema.",
        "",
        "YOUR GOAL: build a FULLY PLAYABLE scenario that lets the user immediately",
        "reproduce the described situation — end to end, with no missing pieces.",
        "A half-built scenario is a FAILURE. If the description implies an action,",
        "the board MUST contain everything needed to actually perform it right now:",
        "the card to play, the mana to pay for it, and the surrounding board it",
        "acts on. Infer and add the obvious prerequisites the user did NOT spell",
        "out — that is the whole point of this tool.",
        "",
        "Concretely, to make a described play performable:",
        "- Put the key spell in 'me' hand (zone: hand) so it can be cast, unless",
        "  the description clearly wants it already resolved on the battlefield.",
        "- Add enough UNTAPPED lands of the RIGHT COLORS to pay its FULL mana cost.",
        "  `landCount` seeds basic lands whose colors automatically match the",
        "  cards you place — so include the spell (or other cards of its colors)",
        "  and raise `landCount` to at least the spell's total mana value. If the",
        "  spell needs a color NOT otherwise present, ALSO place explicit basic",
        "  lands of that color (Plains=W, Island=U, Swamp=B, Mountain=R,",
        "  Forest=G) on 'me' battlefield, untapped.",
        "- Add the board context the effect operates on: e.g. 'Balance with",
        "  creatures and lands' means put creatures and lands in play (for the",
        "  relevant players) AND the mana to cast Balance ({1}{W}, so a Plains",
        "  or two on 'me'), with Balance in 'me' hand.",
        "- Prefer to slightly OVER-provide resources over under-providing; the",
        "  user must never be one land or one card short of the described play.",
        "",
        "Rules:",
        "- Use ONLY card names from the ALLOWED CARDS list below, copied EXACTLY",
        "  (same capitalization and punctuation). Never invent a card name.",
        "- If the description names a card not in the list, pick the closest",
        "  allowed card, or omit it — never emit a name outside the list.",
        "- 'me' is the player whose board is being set up; 'opp' is the opponent.",
        "- Default zone is battlefield; default phase is PRECOMBAT_MAIN.",
        "- Intentionally illegal boards are fine — do not 'fix' the description;",
        "  but 'playable' (the resources to perform the play exist) is REQUIRED.",
        "- If the description names a life total ('me at 4 life', 'opp at 2'),",
        "  set `life.me` / `life.opp` to that exact number; omit `life` entirely",
        "  when no life total is mentioned (default 20 each).",
        "- The same omit-unless-named discipline applies to `experience`, `energy`,",
        "  `landsPlayed`, `companion`, `outsideGame`, `markLastDrawn`, `activePlayer`,",
        "  `priority`, `passCount`, `spellsCastThisTurn`,",
        "  `spellsCastThisGame`, `stormCount`,",
        "  `damageDealtToPlayerThisTurn`,",
        "  `artifactDamageToPlayerThisTurn`, `lifeGainedThisTurn`,",
        "  `deathsThisTurn`, `permanentsToGraveyardThisTurn`, `creatureAttackedThisTurn`,",
        "  `qualifyingActionThisTurn`, `qualifyingActionLastTurn`,",
        "  `hiddenHand`, `turnsTaken`, `revolt`, `landfall`,",
        "  `extraLandDropsThisTurn` and `cannotPlayLandsThisTurn`: emit them",
        "  ONLY when the description",
        "  actually calls for them, never as decoration. An",
        "  explicit 0 is a CLAIM, not a default — `stormCount: 0` says",
        "  'no spell has been cast this turn'.",
        "",
        `ALLOWED CARDS (${allowList.length}):`,
        allowList.join(", "),
    ].join("\n");
}

/**
 * Parse the raw model output into an untyped object. Tolerates a JSON payload
 * wrapped in markdown code fences (```json … ```), which some models emit even
 * under structured output. Throws a clear error the UI can surface if the text
 * isn't JSON at all.
 */
export function parseLlmScenarioText(raw: string): unknown {
    const trimmed = raw.trim();
    const unfenced = trimmed
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
    try {
        return JSON.parse(unfenced);
    } catch {
        throw new Error("Model did not return valid JSON");
    }
}

/**
 * Build the effective description for a REGENERATE / VARY run (issue #772, ADR
 * 0044). Regenerate re-runs a row's stored prompt verbatim to produce a NEW
 * scenario (the saved row never drifts — re-running yields a distinct row).
 * "Vary" appends a tweak so the model re-prompts with an adjustment. Pure and
 * trimmed so the same combined text is what gets stored on the new row,
 * documenting the varied intent for a further re-vary.
 */
export function buildRegenerateDescription(
    prompt: string,
    tweak?: string
): string {
    const base = prompt.trim();
    const extra = tweak?.trim();
    return extra ? `${base}\n\nAdjustment: ${extra}` : base;
}

/** The generator's result: the tolerantly-normalized spec ready for the
 *  preview/edit step, plus the card names that don't resolve (surfaced as
 *  validation errors, never written). */
export interface GeneratedScenario {
    spec: ScenarioSpec;
    unresolved: string[];
}

/**
 * The card-catalogue seam the generator needs, as an injected PORT rather than
 * an import — the whole reason this file (and the `"use node"` action that
 * wraps it) can stay off the card registry's module graph.
 *
 * Both members are ASYNC on purpose. The only production implementation is the
 * action's, and an action has no `ctx.db`: it answers both by `ctx.runQuery`
 * into `convex/debugScenarios.ts`, which runs in the ISOLATE bundle where the
 * registry — and with it `convex/cards/compiledPool.ts`, ~1.9 MB of compiled
 * definitions before source maps — is already resident. A synchronous port
 * would force the action to import the registry itself, and a `"use node"`
 * module's esbuild graph is SEPARATE, so that import inlines the whole pool a
 * SECOND time into the pushed bundle (issue #3444, ADR 0113 § Amendment).
 * `scripts/__tests__/convex-node-bundle-seam.test.ts` pins that it does not.
 */
export type ScenarioCardAuthority = {
    /** Every card name the model may pick from — `getAllCardNames()`, the
     *  implemented (loadable) catalogue. Embedded verbatim in the prompt. */
    allowList: () => Promise<readonly string[]>;
    /** The names in `spec` that do NOT resolve to a placeable card, surfaced
     *  for the human edit step and never written through. */
    unresolved: (spec: ScenarioSpec) => Promise<string[]>;
};

/**
 * Run the full generate → normalize → validate pipeline (stages 1–2 above).
 * Dependency-injected so it is fully unit-testable with a stubbed `generate`
 * and `cards` — no network, no Convex ctx. Does NOT write: it returns the
 * spec plus any unresolved names for the human-in-the-loop preview/edit step.
 */
export async function runScenarioGeneration(deps: {
    description: string;
    generate: ScenarioGenerateFn;
    cards: ScenarioCardAuthority;
}): Promise<GeneratedScenario> {
    const { description, generate, cards } = deps;
    const systemPrompt = buildScenarioSystemPrompt(await cards.allowList());
    const raw = await generate(systemPrompt, description);
    const parsed = parseLlmScenarioText(raw);
    // Tolerant normalize (ADR 0044): drop unknown fields, default missing ones.
    const spec = normalizeScenarioSpec(parsed);
    // Loadability validation, NOT legality (ADR 0044): reject names that don't
    // resolve to a real CardDefinition; also scans attachedTo / copyOf hosts.
    // No token resolver is used on purpose: the generator's prompt offers a
    // CARD allow-list only (CR 111 / 707.2 tokens are not in it), so a `token`
    // entry the model invented is surfaced as unresolved for the human review
    // step rather than written through.
    const unresolved = await cards.unresolved(spec);
    return { spec, unresolved };
}
