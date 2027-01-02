// The positions that, together, carry EVERY `lowered` field of the disposition
// tables with a value (ADR 0189, issue #12485): the fixture behind
// `loweringRoundTrip.test.ts`. One board cannot hold them all (a face-down
// permanent is not transformed, a settled stack is not mid-resolution), so each
// specimen carries the fields that can stand together.
//
// A field newly marked `lowered` reds that test until a specimen here carries
// it: add it to the specimen whose board it fits, as scenario data.

import { getCardByName } from "../../../cards";
import { makeState } from "../../../cards/__tests__/setup.helper";
import type { ScenarioSpec } from "../../../debugScenarioSpec";
import { buildStateFromScenario } from "../../scenarioBuilder";
import type { GameState } from "../../state";

const BEARS = "Grizzly Bears";
const GIANT = "Hill Giant";
const LIONS = "Savannah Lions";
const BOLT = "Lightning Bolt";
const PINGER = "Prodigal Sorcerer";
const PINGER_ABILITY = getCardByName(PINGER).activatedAbilities![0].id;
const SHIVAN_PUMP = getCardByName("Shivan Dragon").activatedAbilities![0].id;
const END_OF_TURN = { phase: "end-of-turn" } as const;

const onMine = (name: string) =>
    ({ zone: "battlefield", name, seat: "me" }) as const;
const onTheirs = (name: string) =>
    ({ zone: "battlefield", name, seat: "opp" }) as const;

/** The seats, the turn and what each seat did: every ledger that names no
 *  object. */
const TURN_LEDGERS: ScenarioSpec = {
    cards: [
        { name: BEARS, owner: "me", controlChangedThisTurn: true },
        { name: GIANT, owner: "opp" },
        {
            name: PINGER,
            owner: "me",
            abilityResolutions: { [PINGER_ABILITY]: 2 },
        },
        { name: BOLT, owner: "me", zone: "hand" },
        { name: "Lightning Helix", owner: "me", zone: "hand" },
    ],
    turn: 7,
    phase: "POSTCOMBAT_MAIN",
    activePlayer: "opp",
    startingPlayer: "opp",
    priority: "me",
    passCount: 1,
    rngSeed: 4242,
    landCount: 2,
    libraryCount: 20,
    markLastDrawn: true,
    life: { me: 5, opp: 2 },
    poison: { me: 3, opp: 1 },
    speed: { me: 4, opp: 1 },
    enduringStory: { me: true },
    experience: { me: 2 },
    energy: { me: 3 },
    landsPlayed: { me: 1 },
    extraLandDropsThisTurn: { me: 1 },
    cannotPlayLandsThisTurn: { opp: true },
    spellsCastThisTurn: { me: 2, opp: 1 },
    spellsCastThisGame: { me: 6, opp: 4 },
    stormCount: 3,
    damageDealtToPlayerThisTurn: { me: 4, opp: 2 },
    artifactDamageToPlayerThisTurn: { me: 2 },
    lifeGainedThisTurn: { me: 3 },
    deathsThisTurn: 2,
    permanentsToGraveyardThisTurn: 3,
    creatureAttackedThisTurn: true,
    qualifyingActionThisTurn: { me: true },
    qualifyingActionLastTurn: { me: true },
    turnsTaken: { me: 4, opp: 3 },
    revolt: { me: true },
    landfall: { me: true },
    turnControl: { controlled: "opp", controller: "me" },
    manaPool: { me: { G: 1, W: 2 }, opp: { U: 1 } },
    restrictedMana: {
        me: [{ color: "R", amount: 2, restriction: "creature-spell" }],
    },
    turnHistory: {
        me: {
            spellRecordsCastThisTurn: [
                {
                    cardId: "ce2d603a-3231-4a8c-bf39-1617586ea870",
                    subtypes: ["Bear"],
                },
            ],
            spellColorsCastThisTurn: [["U", "B"], []],
            spellTypesCastThisTurn: { Instant: 1, Artifact: 1 },
            manaSpentOnSpellsThisTurn: 4,
            nontokenCreaturesToGraveyardThisTurn: 1,
            creaturesDiedUnderControlThisTurn: 1,
            creaturesExiledUnderControlThisTurn: 1,
            equipActivationsThisTurn: 1,
            spellsWarpedThisTurn: 1,
            hasDrawnFromEmpty: true,
            keywordsUntilEndOfTurn: ["hexproof"],
        },
        opp: {
            lifeLostThisTurn: 3,
            leftGraveyardThisTurn: 1,
            cardsPutIntoGraveyardThisTurn: 3,
            cardsDiscardedThisTurn: 2,
            sacrificedThisTurn: [{ types: ["Artifact"], subtypes: ["Food"] }],
            enteredUnderControlThisTurn: [
                { types: ["Creature"], subtypes: ["Bird"], count: 2 },
            ],
        },
        speedTriggeredOnTurn: 7,
        lastSpellCastColors: ["U", "R"],
    },
    companion: { name: "Lurrus of the Dream-Den", owner: "me", used: true },
    outsideGame: [{ name: BOLT, owner: "me" }],
};

/** What resolved effects left standing on the players and the game. */
const STANDING_EFFECTS: ScenarioSpec = {
    cards: [
        { name: BEARS, owner: "me" },
        { name: LIONS, owner: "me" },
        { name: GIANT, owner: "opp" },
        { name: "Worms of the Earth", owner: "opp" },
        { name: "Gray Ogre", owner: "opp", zone: "exile" },
        { name: "Through the Breach", owner: "me", zone: "graveyard" },
        { name: BOLT, owner: "me", zone: "hand" },
    ],
    turn: 5,
    landCount: 1,
    libraryCount: 20,
    castTimingFlashGrants: [{ player: "me", cardTypes: ["Sorcery"] }],
    grantedAbilities: [
        {
            player: "me",
            card: "Channel",
            abilityId: "channel-mana",
            duration: END_OF_TURN,
        },
    ],
    emblems: [
        { owner: "me", emblem: "sorin-lord-of-innistrad-emblem" },
        { owner: "opp", emblem: "the-ring", temptations: 2 },
    ],
    monarch: "me",
    monarchCrownings: 1,
    monarchReturnWatch: [{ source: onMine(BEARS), controller: "me" }],
    dayNight: "night",
    cityBlessing: { opp: true },
    cannotCastSpellsThisTurn: [{ player: "opp", cardTypes: ["Creature"] }],
    cannotActivateAbilitiesThisTurn: { opp: true },
    spellCounterImmunityThisTurn: { me: true },
    nextSpellCounterImmunityThisTurn: { opp: true },
    playerProtectionFromEverything: { me: true },
    playerRestrictions: [{ player: "opp", kind: "cantGainLife" }],
    maxHandSizeOverride: { me: "unlimited" },
    singleShotAutoPass: "opp",
    autoPassPlayers: ["opp"],
    queuedEndTurn: ["me"],
    passUntilAction: [{ player: "opp", ignoredStack: [] }],
    queuedPassUntilAction: [{ player: "opp", ignoredStack: [] }],
    playerPreferences: { me: { discardRouting: "graveyard" } },
    seatSkipPrefs: { opp: { END_STEP: { self: false, opponent: true } } },
    autoOrderSeats: ["me"],
    exileHeld: [
        {
            source: onMine(BEARS),
            host: { zone: "exile", name: "Gray Ogre", seat: "opp" },
        },
    ],
    delayedTriggers: [
        {
            card: "Through the Breach",
            triggerId: "inline",
            controller: "me",
            timing: "next-end-step",
            payload: { captured: { kind: "object", ref: onMine(BEARS) } },
            effects: [{ op: "sacrifice", target: { ref: "$captured" } }],
            oracleText: "Sacrifice the creature.",
        },
    ],
    turnScopedTriggerGrants: ["opp"],
    damageTriggeredLifegain: [
        { watch: onMine(BEARS), controller: "me", duration: END_OF_TURN },
    ],
    damageShields: {
        preventionEffects: [
            { source: onTheirs(GIANT), player: "me", duration: END_OF_TURN },
        ],
        targetPreventionShields: [
            {
                target: { type: "permanent", ref: onMine(BEARS) },
                remaining: 2,
                duration: END_OF_TURN,
            },
        ],
        playerDamagePrevention: [
            { player: "me", mode: "all", remaining: 1, duration: END_OF_TURN },
        ],
        preventionTallies: { tally: 2 },
        preventAllCombatDamageThisTurn: true,
        damageUnpreventableThisTurn: true,
        sourcePreventionShields: [{ sources: [onTheirs(GIANT)] }],
        recipientPreventionShields: [{ match: { controller: "me" } }],
        damageRedirections: [
            {
                kind: "to-self-redirect-to-owner",
                target: onMine(BEARS),
                remaining: 1,
                duration: END_OF_TURN,
            },
        ],
        combatDamageRedirectToPermanent: [{ player: "me", to: onMine(LIONS) }],
        damageCapShields: [{ player: "opp", maxDamage: 1 }],
        combatDamageImmunity: [
            { permanent: onMine(BEARS), duration: END_OF_TURN },
        ],
        destroyReplacementShields: [
            {
                permanent: onMine(BEARS),
                remaining: 1,
                duration: END_OF_TURN,
            },
        ],
        graveyardBoundRedirectThisTurn: [{ owner: "opp" }],
        drawLookReplacements: [{ player: "me", x: 2 }],
    },
    continuousEffects: [
        {
            layer: 7,
            sublayer: "7c",
            affected: { me: [BEARS] },
            controller: "me",
            duration: END_OF_TURN,
            payload: { kind: "pt-modify", power: 3, toughness: 3 },
        },
    ],
};

/** What a permanent on the battlefield carries about itself. */
const PERMANENTS: ScenarioSpec = {
    cards: [
        {
            name: BEARS,
            owner: "me",
            tapped: true,
            summoningSick: true,
            counters: { "+1/+1": 1 },
            damageMarked: 1,
            activations: { a: 1 },
            attackedLastTurn: true,
            manaCommitted: true,
            tapTriggerCommitted: true,
            startedTurnUntapped: true,
            wasKicked: true,
            kickerPayments: { kicker: 1 },
            unkickedCostPayments: { offspring: 1 },
            notedManaSpentOnCast: { G: 2 },
            warped: true,
            evoked: true,
            castSpellInGraveyard: true,
            castRoute: {
                castOffSorceryTiming: true,
                chosenXOnCast: 3,
                overloaded: true,
                dashed: true,
                impended: true,
                escaped: true,
                echoPending: true,
                madnessTriggerPending: true,
                castDeclinedExileRoute: true,
                castUnderGraveyardPermission: true,
                acceptedEntryCounters: { "+1/+1": 1 },
                declinedEntryKeywords: ["haste"],
                entryGrantRiders: [
                    { sourceCardId: "def-serra", abilityId: "rider-1" },
                ],
                entryCounterRiders: ["finality"],
            },
            history: {
                dealtDamageToOpponentThisTurn: true,
                dealtDeathtouchDamage: true,
                exhaustedAbilities: ["ab-1"],
                triggersThisTurn: { "tr-1": 1 },
                actionsTakenThisTurn: ["tr-1"],
                manaAddedByAbilitiesThisTurn: ["tr-1"],
                damagedBySources: [onTheirs(GIANT)],
                damagedPermanentsThisGame: [onTheirs(GIANT)],
            },
            cardChoices: {
                chosenName: BOLT,
                chosenSubtypes: ["Elf"],
                chosenModeId: "mode-a",
                pileLabel: "A",
            },
            zoneChange: {
                createdBy: onTheirs(GIANT),
                linkedToken: onTheirs(GIANT),
                exileOnDeath: true,
                exileOnLeave: true,
            },
            combatRules: {
                mustAttackThisTurn: true,
                canAttackDespiteDefenderThisTurn: true,
                cantAttackThisTurn: true,
                cantBlockThisTurn: true,
                cantBeBlockedThisTurn: true,
                mustBlockAllThisTurn: true,
                grantedAttackRequirements: [{ defender: "opp" }],
                canBlockAdditional: 1,
                mustBlockAttackersThisTurn: [onTheirs(GIANT)],
                mustBlockAttackersThisCombat: [onTheirs(GIANT)],
                cantBeBlockedBySubtypesThisTurn: ["Wall"],
                cantBeBlockedExceptByThisTurn: [{ requireAbility: "haste" }],
            },
        },
        {
            name: LIONS,
            owner: "me",
            overlays: {
                subtypeAdds: ["Zombie"],
                monstrous: true,
                ringBearer: true,
                saddled: true,
                solved: true,
                classLevel: 2,
                regenerationShields: 1,
                cantBeRegeneratedThisTurn: true,
                damageLockThisTurn: true,
                supertypeChanges: [{ add: ["Snow"] }],
                typeLineSets: [["Creature", "Artifact"]],
                textChanges: [
                    { kind: "color-word", from: "White", to: "Black" },
                    {
                        kind: "land-type",
                        from: "Swamp",
                        to: "Island",
                        duration: END_OF_TURN,
                    },
                ],
                colorSets: [{ colors: ["U"], duration: END_OF_TURN }],
                subtypeSets: [
                    { subtypes: ["Spirit"], restoreSubtypes: ["Cat"] },
                    {
                        subtypes: ["Elf"],
                        restoreSubtypes: ["Spirit"],
                        duration: END_OF_TURN,
                        family: "creature",
                    },
                ],
                sourceTappedPT: [
                    { power: 1, toughness: 1, source: onMine(BEARS) },
                ],
            },
        },
        {
            name: "Pacifism",
            owner: "me",
            attachedTo: GIANT,
            overlays: {
                enchantRestriction: { types: ["Creature"] },
            },
        },
        { name: GIANT, owner: "opp" },
    ],
    turn: 5,
    landCount: 1,
    libraryCount: 20,
};

/** Cards that are something other than their printed selves, and cards whose
 *  zone says how they got there. */
const ZONES_AND_IDENTITIES: ScenarioSpec = {
    cards: [
        {
            name: BEARS,
            owner: "me",
            counters: { "+1/+1": 1 },
            animated: {
                power: 4,
                toughness: 4,
                colors: ["U"],
                additionalTypes: ["Artifact"],
                duration: END_OF_TURN,
            },
        },
        { name: "Savannah Lions", owner: "me", copyOf: GIANT },
        { name: "Jace Beleren", owner: "me", loyaltyActivations: 1 },
        { name: "Exalted Angel", owner: "me", faceDown: true },
        // CR 709.5c — a Room's lock state rides its presented id.
        {
            name: "Walk-In Closet // Forgotten Cellar",
            owner: "me",
            unlockedDoors: ["right"],
        },
        { name: "Blood Moon", owner: "me" },
        { name: "Arboria", owner: "me" },
        { name: "The Rack", owner: "me" },
        { name: "Zombie Master", owner: "me" },
        { name: "Scathe Zombies", owner: "me" },
        {
            name: "Super-Soldier Serum",
            owner: "me",
            attachedTo: "Scathe Zombies",
        },
        { name: "Energy Flux", owner: "opp" },
        { name: "Melting", owner: "opp" },
        { name: "Snow-Covered Forest", owner: "opp" },
        {
            name: "Sinister Strength",
            owner: "opp",
            attachedTo: "Zombie Master",
        },
        {
            name: "Serra Angel",
            owner: "opp",
            overlays: { abilityLosses: [{}, { source: onMine(BEARS) }] },
        },
        {
            name: "Llanowar Elves",
            owner: "me",
            overlays: {
                abilityGrants: [
                    {
                        kind: "activated",
                        card: "Urza's Saga",
                        abilityId: "urzas-saga-construct",
                    },
                    {
                        kind: "triggered",
                        card: "Energy Flux",
                        abilityId: "energy-flux-upkeep",
                    },
                ],
            },
        },
        { name: "Taiga", owner: "opp" },
        {
            name: GIANT,
            owner: "me",
            overlays: {
                control: {
                    owner: "opp",
                    base: "opp",
                    changes: [
                        {
                            controller: "me",
                            previous: "opp",
                            source: onMine(BEARS),
                        },
                    ],
                },
            },
        },
        {
            name: "Goblin",
            owner: "opp",
            token: true,
        },
        {
            name: "Skyclave Apparition",
            owner: "me",
            cardChoices: {
                capturedBindings: [
                    {
                        name: "$exiled",
                        values: [
                            { kind: "scalar", value: "3" },
                            { kind: "scalar", value: "3" },
                            { kind: "player", seat: "opp" },
                            {
                                kind: "object",
                                ref: {
                                    zone: "exile",
                                    name: GIANT,
                                    seat: "opp",
                                },
                            },
                            { kind: "scalar", value: "4" },
                            { kind: "player", seat: "opp" },
                            { kind: "scalar", value: "1" },
                            { kind: "scalar", value: "Creature" },
                            { kind: "scalar", value: "Giant" },
                            { kind: "scalar", value: GIANT },
                        ],
                    },
                ],
            },
        },
        { name: "Anger", owner: "me", zone: "graveyard" },
        {
            name: "Walking Ballista",
            owner: "me",
            zone: "graveyard",
            countersAtLeave: { "+1/+1": 2, flying: 1 },
            putIntoGraveyardThisTurn: true,
            zoneChange: { keywordsAtLeave: ["flying"] },
        },
        {
            name: GIANT,
            owner: "opp",
            zone: "exile",
            zoneChange: { exiledBy: onMine(BEARS) },
        },
        { name: LIONS, owner: "me", zone: "exile", plotted: true },
        { name: BEARS, owner: "me", zone: "exile", warpExiled: true },
        { name: BOLT, owner: "me", zone: "exile", castableFromExile: true },
        {
            name: "Forest",
            owner: "me",
            zone: "exile",
            castableFromExile: true,
            castableFromExileIncludesLand: true,
        },
        { name: "Ephemerate", owner: "me", zone: "exile", reboundExiled: true },
        {
            name: "Basking Rootwalla",
            owner: "me",
            zone: "exile",
            madnessExiled: true,
        },
        { name: "Gray Ogre", owner: "me", zone: "exile", faceDownExile: true },
        {
            name: "Bonecrusher Giant",
            owner: "me",
            zone: "exile",
            adventured: true,
        },
    ],
    turn: 6,
    landCount: 0,
    libraryCount: 20,
};

/** Permissions to cast or play a card from where it is (CR 601.3). */
const CAST_PERMISSIONS: ScenarioSpec = {
    cards: [
        { name: BEARS, owner: "me" },
        { name: "Emeritus of Truce", owner: "me", prepared: true },
        {
            name: BOLT,
            owner: "opp",
            zone: "exile",
            castPermission: {
                castableFromExileBy: "me",
                castableFromExileUntilTurn: 7,
                castableFromExileFromTurn: 6,
                castableFromExileIncludesLand: true,
                castFromExileNotAsAdventure: true,
                castFromExileWithoutPayingManaCost: true,
                castFromExileManaSubstitution: "any-color",
                castFromExileCostIncrease: { X: 2 },
                castFromExileAlternativeCost: { X: 2 },
                castableFromExileCondition: { kind: "your-turn" },
            },
        },
        {
            name: "Gray Ogre",
            owner: "me",
            zone: "exile",
            castPermission: {
                castableFromExileBy: "me",
                castableFromExileUntilOwnTurn: 4,
                castableFromExileUntilOwnUpkeep: 4,
                castableFromExileFromOwnTurn: 3,
            },
        },
        {
            name: LIONS,
            owner: "me",
            zone: "exile",
            castPermission: {
                foretold: true,
                foretoldOnTurn: 4,
                grantedForetellCost: { W: 1 },
            },
        },
        {
            name: GIANT,
            owner: "me",
            zone: "graveyard",
            castPermission: {
                castableFromGraveyardBy: "me",
                castableFromGraveyardUntilTurn: 7,
                castableFromGraveyardIncludesLand: true,
                castFromGraveyardWithoutPayingManaCost: true,
                castFromGraveyardExilesOnResolve: true,
            },
        },
        {
            name: BOLT,
            owner: "me",
            zone: "graveyard",
            castPermission: { grantedFlashback: { R: 1 } },
        },
        {
            name: BOLT,
            owner: "me",
            zone: "graveyard",
            castPermission: { discardedOnTurn: 6 },
        },
    ],
    turn: 6,
    turnsTaken: { me: 3, opp: 3 },
    landCount: 1,
    libraryCount: 20,
    graveyardPlayPermissionThisTurn: [
        {
            player: "me",
            source: onMine(BEARS),
            actions: ["cast"],
            additionalCost: "forage",
            entersWithCounter: "finality",
        },
    ],
    graveyardPlayPermissionUsesThisTurn: [
        { player: "me", source: onMine(BEARS) },
    ],
    outsideGamePlaysThisTurn: { me: 1 },
};

/** Mid-declaration combat: attackers confirmed, blocks locked in, one
 *  combatant of each side gone since (CR 506.4). */
const COMBAT: ScenarioSpec = {
    cards: [
        { name: BEARS, owner: "me", tapped: true },
        { name: LIONS, owner: "me", tapped: true },
        { name: GIANT, owner: "opp" },
        { name: "Jace Beleren", owner: "opp" },
        { name: "Gray Ogre", owner: "me", zone: "graveyard" },
        { name: BOLT, owner: "opp", zone: "hand" },
    ],
    turn: 6,
    phase: "DECLARE_BLOCKERS",
    activePlayer: "me",
    priority: "me",
    landCount: 0,
    libraryCount: 20,
    combat: {
        attackers: [BEARS, LIONS],
        confirmed: true,
        attackTargets: [{ attacker: 1, target: "Jace Beleren" }],
        blockers: [{ blocker: GIANT, blocking: [0] }],
        blockersConfirmed: true,
        departed: {
            attackers: [
                {
                    slot: 2,
                    now: { zone: "graveyard", name: "Gray Ogre", seat: "me" },
                },
            ],
        },
        attackedThisTurn: { me: [BEARS, LIONS] },
        blockedThisTurn: { opp: [GIANT] },
    },
};

/** A declaration still open (CR 508.1g / 508.1h / 702.22c): an exert and an
 *  enlist chosen, a band formed, and the declaration parked on both attack
 *  taxes with a source tapped and a land picked; a blocker already selected
 *  (CR 509.1a). The builder places what is written, so one position holds
 *  them all. */
const OPEN_DECLARATION: ScenarioSpec = {
    cards: [
        { name: "Glorybringer", owner: "me" },
        { name: "Coalition Skyknight", owner: "me" },
        { name: "Timber Wolves", owner: "me" },
        { name: "Benalish Hero", owner: "me" },
        { name: BEARS, owner: "me" },
        { name: "Mountain", owner: "me", tapped: true },
        { name: "Forest", owner: "me" },
        { name: "Forest", owner: "me" },
        { name: "Propaganda", owner: "opp" },
        { name: "Flooded Woodlands", owner: "opp" },
        { name: GIANT, owner: "opp" },
    ],
    turn: 6,
    phase: "DECLARE_ATTACKERS",
    activePlayer: "me",
    priority: "me",
    landCount: 0,
    libraryCount: 20,
    combat: {
        attackers: [
            "Glorybringer",
            "Coalition Skyknight",
            "Timber Wolves",
            "Benalish Hero",
        ],
        confirmed: false,
        exerted: [0],
        enlists: [{ attacker: 1, enlisted: BEARS }],
        bands: [[2, 3]],
        attackTax: {
            mana: { tapped: ["Mountain"] },
            sacrifice: { picked: [{ name: "Forest", nth: 1 }] },
        },
        pendingBlocker: GIANT,
    },
};

/** An open combat damage assignment (CR 510.1 / 702.22j): one attacker
 *  dividing its damage among its blockers, the player and a planeswalker, a
 *  blocker dividing its own, and one seat already confirmed. */
const OPEN_DAMAGE: ScenarioSpec = {
    cards: [
        { name: BEARS, owner: "me", tapped: true },
        { name: LIONS, owner: "me", tapped: true },
        { name: GIANT, owner: "opp" },
        { name: GIANT, owner: "opp" },
        { name: "Jace Beleren", owner: "opp" },
    ],
    turn: 6,
    phase: "COMBAT_DAMAGE",
    activePlayer: "me",
    priority: "me",
    landCount: 0,
    libraryCount: 20,
    combat: {
        attackers: [BEARS, LIONS],
        confirmed: true,
        blockers: [
            { blocker: GIANT, blocking: [0] },
            { blocker: GIANT, blocking: [0, 1] },
        ],
        blockersConfirmed: true,
        damage: {
            assignments: [
                {
                    source: { attacker: 0 },
                    assigner: "me",
                    split: [
                        { to: { blocker: 0 }, amount: 1 },
                        { to: { blocker: 1 }, amount: 0 },
                        { to: { player: "opp" }, amount: 1 },
                    ],
                },
                {
                    source: { blocker: 1 },
                    assigner: "opp",
                    split: [
                        { to: { attacker: 0 }, amount: 2 },
                        { to: { attacker: 1 }, amount: 1 },
                    ],
                },
                {
                    source: { attacker: 1 },
                    split: [{ to: { permanent: "Jace Beleren" }, amount: 1 }],
                },
            ],
            confirmedBy: ["opp"],
        },
    },
};

/** Turns, phases and untap steps added, owed or skipped (CR 500.7 / 614.10). */
const TURN_STRUCTURE: ScenarioSpec = {
    cards: [
        { name: GIANT, owner: "opp", tapped: true },
        {
            name: BEARS,
            owner: "me",
            tapped: true,
            turnStructure: {
                skipNextUntap: true,
                untapLockedBy: [onTheirs(GIANT)],
            },
        },
    ],
    turn: 6,
    landCount: 0,
    libraryCount: 20,
    turnStructure: {
        extraTurns: ["me", "opp"],
        scheduledExtraTurns: [
            { player: "me", afterNextTurnOf: "me", armed: true },
        ],
        extraPhases: [{ kind: "combat" }],
        extraCombatsThisTurn: 1,
        skipDrawStepThisTurn: ["me"],
        skipNextTurn: { opp: 1 },
    },
};

/** What spells cost and what mana pays for them, this turn (CR 601.2f /
 *  609.4b / 614.1a), and the mana a battery noted. */
const MANA_MODIFIERS: ScenarioSpec = {
    cards: [
        { name: "Jeweled Amulet", owner: "me", notedMana: { mana: { G: 1 } } },
        {
            name: "Ice Cauldron",
            owner: "me",
            notedMana: {
                mana: { U: 2 },
                castableCard: { zone: "exile", name: GIANT, seat: "me" },
            },
        },
        { name: GIANT, owner: "me", zone: "exile" },
    ],
    landCount: 2,
    libraryCount: 20,
    manaModifiers: {
        spellCostReductionsThisTurn: [
            {
                player: "me",
                costReduction: { X: 1 },
                filter: { types: ["Creature", "Artifact"] },
            },
        ],
        spellCostReductionsUntilNextTurn: [
            {
                player: "opp",
                costReduction: { X: 2 },
                filter: { types: "Creature" },
                expiresAtTurnOf: "me",
            },
        ],
        spellManaSubstitutionGrants: { me: ["any-type", "any-color"] },
        manaSubstitutionGrantsThisTurn: {
            opp: [{ from: "U", breadth: "any-color" }],
        },
        manaProductionColorThisTurn: { me: "R" },
        landManaRidersThisTurn: [
            { player: "me", color: "R", mode: "override", controller: "me" },
            {
                subtype: "Island",
                color: "U",
                mode: "additional",
                controller: "opp",
            },
        ],
    },
};

/** What an effect has said about combat for the whole board. */
const COMBAT_RULES: ScenarioSpec = {
    cards: [
        { name: BEARS, owner: "me" },
        { name: GIANT, owner: "opp" },
    ],
    turn: 6,
    landCount: 0,
    libraryCount: 20,
    combatRules: {
        combatBlockRestrictions: [
            { attacker: onMine(BEARS), allowedPileLabel: "A" },
        ],
        blocksPredeterminedThisCombat: true,
        blocksDeclaredByAttacker: true,
        playerAttackRequirements: "opp",
        allCreaturesMustAttack: "opp",
        cantAttackThisTurn: true,
        cantAttackThisCombat: true,
        allCreaturesCantBlockThisTurn: true,
    },
};

const STACK_BOARD: ScenarioSpec = {
    cards: [
        { name: BEARS, owner: "me" },
        { name: PINGER, owner: "me", counters: { "+1/+1": 1 } },
        { name: GIANT, owner: "opp" },
        { name: BOLT, owner: "me", zone: "hand" },
    ],
    turn: 6,
    activePlayer: "opp",
    priority: "me",
    landCount: 2,
    libraryCount: 20,
};

/** A spell that carries every answer its cast gave. */
const SPELLS_ON_STACK: ScenarioSpec = {
    ...STACK_BOARD,
    cards: [...STACK_BOARD.cards, { name: BOLT, owner: "opp", zone: "exile" }],
    stack: [
        {
            kind: "spell",
            name: BOLT,
            controller: "opp",
            targets: [{ kind: "permanent", name: BEARS, seat: "me" }],
            x: 3,
            castOffSorceryTiming: true,
            castFromZone: "graveyard",
            castExiled: [{ name: BOLT, seat: "opp" }],
            kickerPayments: { kicker: 1 },
            unkickedCostPayments: { offspring: 1 },
            notedManaSpent: { R: 1 },
            chosenModeIds: ["mode-a", "mode-b"],
            modeTargetCounts: [1, 0],
            additionalSacrificeSnapshot: {
                mv: 3,
                subtypes: ["Thrull"],
                types: ["Creature"],
                power: 2,
                toughness: 1,
                colors: [],
            },
            overloaded: true,
            dashed: true,
            evoked: true,
            warped: true,
            impended: true,
            exileAnyTimeLeavesStack: true,
            exileOnResolve: true,
            castSpellInGraveyard: true,
            grantedFlashback: { R: 1 },
            foretold: true,
            buybackPaid: true,
            reboundFromHand: true,
            dynamicCantBeCountered: true,
            dynamicHasteFromMana: true,
            hasteWhileControlledBy: "opp",
            originalCaster: "me",
            actingPlayer: "me",
            restrictedXManaOwed: 2,
            // Through the Breach (CHK), spliced onto the spell.
            splicedCardIds: ["6da09e6a-2965-4855-bd41-41b41ba188fb"],
            targetAmounts: [3],
        },
        { kind: "spell", name: "Serra Angel", controller: "opp" },
        {
            kind: "spell",
            name: "Counterspell",
            controller: "me",
            targets: [{ kind: "stack", index: 0 }],
        },
    ],
};

/** Activated and triggered abilities, one of whose sources is gone. */
const ABILITIES_ON_STACK: ScenarioSpec = {
    ...STACK_BOARD,
    cards: [
        ...STACK_BOARD.cards,
        { name: "Karplusan Yeti", owner: "me", zone: "graveyard" },
        { name: "Elvish Visionary", owner: "me" },
        // Sources under layers 4 and 6, whose clones keep the bases.
        {
            name: "Zombie Master",
            owner: "me",
            summoningSick: true,
            overlays: { subtypeAdds: ["Elf"] },
        },
        { name: "Scathe Zombies", owner: "me", summoningSick: true },
        { name: "Clue", owner: "me", token: true },
        { name: "Karn, the Great Creator", owner: "me" },
        {
            name: "Shivan Dragon",
            owner: "me",
            overlays: { abilityLosses: [{}] },
        },
    ],
    stack: [
        {
            kind: "ability",
            name: PINGER,
            controller: "me",
            abilityId: PINGER_ABILITY,
            targets: [{ kind: "player", seat: "opp" }],
            costTapped: { card: onTheirs(GIANT), lkiPower: 3 },
        },
        {
            kind: "ability",
            name: "Karplusan Yeti",
            controller: "me",
            abilityId: "karplusan-yeti-fight",
            source: { zone: "graveyard", seat: "me" },
            sourceLki: { power: 4, tapped: true },
            targets: [{ kind: "permanent", seat: "opp", name: GIANT }],
        },
        {
            kind: "ability",
            name: "Scathe Zombies",
            controller: "me",
            abilityId: "zombie-master-regenerate",
        },
        {
            kind: "ability",
            name: "Clue",
            controller: "me",
            abilityId: "sacrifice-draw",
        },
        {
            kind: "ability",
            name: "Karn, the Great Creator",
            controller: "me",
            abilityId: "karn-the-great-creator-plus1",
        },
        {
            kind: "ability",
            name: "Shivan Dragon",
            controller: "me",
            abilityId: SHIVAN_PUMP,
        },
        {
            kind: "trigger",
            name: "Elvish Visionary",
            controller: "me",
            abilityId: "elvish-visionary-trigger",
            event: {
                type: "PERMANENT_ENTERED",
                fields: {
                    instanceId: {
                        kind: "object",
                        ref: onMine("Elvish Visionary"),
                    },
                    controllerId: { kind: "player", seat: "me" },
                },
            },
        },
    ],
};

/** The reflexive triggers no card definition declares, by keyword. */
const KEYWORD_TRIGGERS_ON_STACK: ScenarioSpec = {
    ...STACK_BOARD,
    cards: [
        ...STACK_BOARD.cards,
        { name: "Ephemerate", owner: "me", zone: "exile", reboundExiled: true },
        {
            name: "Basking Rootwalla",
            owner: "me",
            zone: "exile",
            madnessExiled: true,
        },
        { name: "Pinnacle Emissary", owner: "me", warped: true },
    ],
    stack: [
        {
            kind: "keywordTrigger",
            name: "Ephemerate",
            controller: "me",
            keyword: "rebound",
            subject: { zone: "exile", name: "Ephemerate", seat: "me" },
        },
        {
            kind: "keywordTrigger",
            name: "Basking Rootwalla",
            controller: "me",
            keyword: "madness",
            subject: { zone: "exile", name: "Basking Rootwalla", seat: "me" },
        },
        {
            kind: "keywordTrigger",
            name: "Pinnacle Emissary",
            controller: "me",
            keyword: "warp",
            subject: onMine("Pinnacle Emissary"),
        },
    ],
};

/** A resolution stopped on the choice it asks for (CR 608.2c). */
const MID_RESOLUTION: ScenarioSpec = {
    ...STACK_BOARD,
    stack: [
        {
            kind: "spell",
            name: "Careful Study",
            controller: "me",
            resolution: { step: 1 },
        },
    ],
};

/** The same for a trigger, its source's snapshot already collected. */
const TRIGGER_MID_RESOLUTION: ScenarioSpec = {
    ...STACK_BOARD,
    cards: [
        ...STACK_BOARD.cards,
        { name: "Llanowar Wastes", owner: "me" },
        { name: "Treva's Ruins", owner: "me" },
    ],
    stack: [
        {
            kind: "trigger",
            name: "Treva's Ruins",
            controller: "me",
            abilityId: "treva-s-ruins-trigger",
            event: {
                type: "PERMANENT_ENTERED",
                fields: {
                    instanceId: {
                        kind: "object",
                        ref: onMine("Treva's Ruins"),
                    },
                    controllerId: { kind: "player", seat: "me" },
                },
            },
            resolution: {
                step: 0,
                collected: {
                    "0:$source": [
                        { kind: "scalar", value: "0" },
                        { kind: "scalar", value: "0" },
                        { kind: "player", seat: "me" },
                        { kind: "object", ref: onMine("Treva's Ruins") },
                        { kind: "scalar", value: "0" },
                        { kind: "player", seat: "me" },
                        { kind: "scalar", value: "1" },
                        { kind: "scalar", value: "Land" },
                        { kind: "scalar", value: "Lair" },
                        { kind: "scalar", value: "Treva's Ruins" },
                    ],
                },
            },
        },
    ],
};

/** A trigger still waiting for its target (CR 603.3d). */
const TRIGGER_ANNOUNCEMENT: ScenarioSpec = {
    ...STACK_BOARD,
    cards: [
        ...STACK_BOARD.cards,
        {
            name: "Thornscape Battlemage",
            owner: "me",
            wasKicked: true,
            kickerPayments: { "kicker-r": 1 },
        },
    ],
    activePlayer: "me",
    stack: [
        {
            kind: "trigger",
            name: "Thornscape Battlemage",
            controller: "me",
            abilityId: "thornscape-battlemage-trigger",
            event: {
                type: "PERMANENT_ENTERED",
                fields: {
                    instanceId: {
                        kind: "object",
                        ref: onMine("Thornscape Battlemage"),
                    },
                    controllerId: { kind: "player", seat: "me" },
                },
            },
        },
    ],
    triggerTargetAnnouncement: true,
};

/** A land played with an empty stack, parked on its own "as it enters"
 *  choice (CR 305.1 / 614.12a): the rebuild replays the play, so the
 *  position carries a staged entry. */
const LAND_ENTRY: ScenarioSpec = {
    cards: [
        { name: BEARS, owner: "me" },
        { name: GIANT, owner: "opp" },
        { name: "Cavern of Souls", owner: "me", zone: "hand" },
    ],
    phase: "PRECOMBAT_MAIN",
    activePlayer: "me",
    priority: "me",
    landCount: 1,
    libraryCount: 20,
    landEntry: {
        land: { zone: "hand", name: "Cavern of Souls", seat: "me" },
        player: "me",
        awaiting: "as-enters",
    },
};

/** Past every number a specimen states as a value, so no scalar of a captured
 *  row reads as an instance id. */
const FIRST_LIVE_ID = 500;

export type LoweringSpecimen = {
    /** What the position carries, as the failure message names it. */
    label: string;
    state: () => GameState;
};

const fromSpec = (label: string, spec: ScenarioSpec): LoweringSpecimen => ({
    label,
    state: () =>
        buildStateFromScenario(
            makeState({ nextInstanceId: FIRST_LIVE_ID }),
            spec
        ),
});

export const LOWERING_SPECIMENS: readonly LoweringSpecimen[] = [
    fromSpec("turn ledgers", TURN_LEDGERS),
    fromSpec("standing effects", STANDING_EFFECTS),
    fromSpec("permanents", PERMANENTS),
    fromSpec("zones and identities", ZONES_AND_IDENTITIES),
    fromSpec("cast permissions", CAST_PERMISSIONS),
    fromSpec("combat", COMBAT),
    fromSpec("open declaration", OPEN_DECLARATION),
    fromSpec("open damage assignment", OPEN_DAMAGE),
    fromSpec("combat rules", COMBAT_RULES),
    fromSpec("turn structure", TURN_STRUCTURE),
    fromSpec("mana modifiers", MANA_MODIFIERS),
    fromSpec("spells on the stack", SPELLS_ON_STACK),
    fromSpec("abilities on the stack", ABILITIES_ON_STACK),
    fromSpec("keyword triggers on the stack", KEYWORD_TRIGGERS_ON_STACK),
    fromSpec("mid-resolution", MID_RESOLUTION),
    fromSpec("trigger mid-resolution", TRIGGER_MID_RESOLUTION),
    fromSpec("trigger announcement", TRIGGER_ANNOUNCEMENT),
    fromSpec("land entry", LAND_ENTRY),
];
