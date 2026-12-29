/**
 * One value for EVERY optional `CardInstanceState` key (issue #4453).
 *
 * The return type is a mapped type over the optional keys with `-?`, so
 * adding an optional field to `CardInstanceState` without a value here reds
 * `check:ts` — the fixture can never silently fall behind the type it covers.
 * Every value is chosen so `compactCard` EMITS it: truthy scalars, non-zero
 * numbers, non-empty arrays and records, a live `faceDownBy` producer (a
 * retired one is dropped on expand together with `knownTo`, issue #3001).
 *
 * `bestowed` is the one row a caller usually strips: a bestowed object is an
 * Aura with no power or toughness (CR 208.3), and `expandCard` re-clears both
 * when it sees the marker — so "every field, bestowed included" cannot
 * round-trip to itself by construction. `cardFieldLifecycle.test.ts` covers
 * the bestowed shape as its own case.
 */
import type { OptionalCardInstanceKey } from "../../state/cardFieldLifecycle";
import type { CardInstanceState } from "../../state/declarations";

export type EveryOptionalCardField = {
    [K in OptionalCardInstanceKey]-?: NonNullable<CardInstanceState[K]>;
};

export function everyOptionalCardField(): EveryOptionalCardField {
    return {
        isToken: true,
        power: 5,
        toughness: 6,
        chosenMana: { G: 1 },
        chosenManaGrant: { sourceCardId: "granter", abilityId: "granted" },
        manaCounterRemoval: { type: "charge", count: 1 },
        lifePaidThisTap: 2,
        exertedThisTap: true,
        exhaustedThisTap: "ab-1",
        manaPaidThisTap: { R: 1 },
        tapBonusMana: { C: 1 },
        chosenModeId: "mode-a",
        chosenName: "Lightning Bolt",
        manaCommitted: true,
        tapTriggerCommitted: true,
        isSummoningSick: true,
        enteredOnTurn: 3,
        echoPending: true,
        isAttacking: true,
        isBlocking: true,
        hasAttackedThisTurn: true,
        hasBlockedThisTurn: true,
        attackedDuringLastTurn: true,
        dealtDamageToOpponentThisTurn: true,
        startedTurnUntapped: true,
        grantedActivatedAbilities: [
            {
                sourceCardId: "src-1",
                abilityId: "ab-1",
                origin: "grant-template",
                seq: 4,
            },
        ],
        grantedTriggeredAbilities: [
            { sourceCardId: "src-2", abilityId: "tr-1", seq: 5 },
        ],
        abilitiesSuppressedBy: [{ sourceId: "src-3", seq: 6 }],
        abilityLossHolds: [{ sourceId: "src-4", seq: 7 }],
        baseStaticAbilities: ["flying"],
        damageMarked: 1,
        loyaltyActivationsThisTurn: 1,
        dealtDeathtouchDamage: true,
        regenerationShields: 1,
        damagedBySources: ["src-5"],
        damagedPermanentsThisGame: ["pw-1"],
        attachedTo: "host-1",
        grantedEnchantRestriction: { types: ["Creature"] },
        controlChanges: [
            {
                auraId: "aura-1",
                previousControllerId: "p1",
                controllerId: "p2",
                seq: 8,
            },
        ],
        animation: {
            seq: 9,
            savedPower: 2,
            savedToughness: 2,
            setPower: 0,
            setToughness: 0,
            addedCreatureType: true,
            addedTypes: ["Artifact"],
            addedSubtype: "Golem",
            duration: { phase: "end-of-turn" },
            colors: ["G"],
            grantedAbilities: ["haste"],
        },
        temporarySubtypeChange: {
            subtypes: ["Elf"],
            restoreSubtypes: ["Bear"],
            duration: { phase: "end-of-turn" },
            seq: 10,
            family: "creature",
        },
        entersAsTypeLine: { types: ["Enchantment"], subtypes: [] },
        entryAdditions: {
            subtypes: ["Spirit"],
            basePower: 1,
            baseToughness: 1,
            controllerId: "p1",
        },
        indefiniteSubtypeSet: {
            restoreSubtypes: ["Bear"],
            seq: 11,
            subtypes: ["Spirit"],
        },
        sourceTappedPTMods: [{ power: 1, toughness: 1, sourceId: "src-6" }],
        untapLockedBy: ["src-7"],
        skipNextUntap: true,
        returnToHandAtUntapOf: "p1",
        canAttackDespiteDefenderThisTurn: true,
        counters: { "+1/+1": 2 },
        classLevel: 2,
        monstrous: true,
        saddled: true,
        solved: true,
        countersAtLeave: { "+1/+1": 1 },
        keywordsAtLeave: ["undying"],
        abilitiesAtLeave: { suppressedBy: [{ sourceId: "src-8", seq: 15 }] },
        capturedBindings: { exiled: ["inst-x"] },
        worldSeq: 12,
        staticSeq: 13,
        zoneStaticSeq: 14,
        activationsThisTurn: { "ab-1": 1 },
        exhaustedAbilities: ["ab-1"],
        triggersThisTurn: { "tr-1": 1 },
        actionsTakenThisTurn: ["tr-1"],
        manaAddedByAbilitiesThisTurn: ["tr-1"],
        exileOnDeath: true,
        damageLockThisTurn: true,
        exileOnLeave: true,
        cantBeRegeneratedThisTurn: true,
        mustAttackThisTurn: true,
        grantedAttackRequirements: [{ seq: 14 }],
        grantedColors: [{ color: "U", sourceId: "src-8" }],
        colorSet: { colors: ["R"], sourceId: "src-8" },
        grantedSupertypes: [{ supertype: "Snow", sourceId: "src-9" }],
        removedSupertypes: [{ supertype: "Legendary", sourceId: "src-10" }],
        baseControllerId: "p1",
        baseTypes: ["Creature"],
        baseSubtypes: ["Bear"],
        textChangeHolds: [
            {
                change: { kind: "land-type", from: "Island", to: "Swamp" },
                seq: 15,
            },
        ],
        typeLineHolds: [{ types: ["Artifact"], seq: 16 }],
        subtypeAddHolds: [{ subtype: "Zombie", seq: 17 }],
        supertypeHolds: [{ add: ["Snow"], remove: ["Legendary"], seq: 18 }],
        faceDown: true,
        faceDownOf: "def-front",
        adventureOf: "def-adv",
        splitHalfOf: "def-split",
        faceDownBy: "morph",
        transformed: true,
        transformedFrom: "def-tf",
        meldedFrom: [
            { cardId: "def-meld-a", ownerId: "p1", instanceId: "i-meld-a" },
            {
                cardId: "def-meld-b",
                ownerId: "p2",
                instanceId: "i-meld-b",
                imagePrintId: "print-meld-b",
            },
        ],
        meldGroupId: "i-meld-group",
        transformedAtDelayedSeq: 19,
        transformCount: 2,
        pileLabel: "A",
        canBlockAdditional: 1,
        mustBlockAllThisTurn: true,
        mustBlockAttackersThisTurn: ["att-1"],
        mustBlockAttackersThisCombat: ["att-1"],
        cantBlockThisTurn: true,
        cantAttackThisTurn: true,
        cantBeBlockedThisTurn: true,
        cantBeBlockedBySubtypesThisTurn: ["Wall"],
        cantBeBlockedExceptByThisTurn: [{ requireAbility: "haste" }],
        chosenPlayerId: "p2",
        chosenSubtypes: ["Elf", "Goblin"],
        colorOverride: ["R"],
        colorOverrideSeq: 7,
        manaCostOverride: {},
        imagePrintId: "print-1",
        sourcePrintId: "print-2",
        temporaryColorOverrides: [
            { colors: ["B"], seq: 3 },
            { colors: ["R"], duration: { phase: "end-of-turn" }, seq: 7 },
        ],
        copiedFrom: "def-orig",
        preCopyImagePrintId: "print-own",
        copyExcept: { basePower: 1, baseToughness: 1 },
        copyOptions: { copyColor: true },
        fullTextAnchor: {
            underlyingDefId: "def-under",
            underlyingImagePrintId: "print-under",
        },
        timedCopyEffects: {
            underlying: null,
            effects: [
                {
                    sourceDefId: "def-c",
                    opts: {},
                    duration: { phase: "end-of-turn" },
                },
            ],
        },
        createdBy: "src-11",
        linkedTokenId: "tok-1",
        knownTo: ["p1"],
        libraryPositionKnownTo: ["p1"],
        notedMana: { mana: { U: 1 }, castableCardId: "def-n" },
        castableFromExileBy: "p1",
        castableFromExileIncludesLand: true,
        castFromExileManaSubstitution: "any-color",
        castFromExileCostIncrease: { generic: 2 },
        castFromExileAlternativeCost: { X: 2 },
        castableFromExileCondition: {
            kind: "control",
            filter: { subtypes: ["Wizard"] },
        },
        castableFromExileUntilTurn: 20,
        castableFromExileUntilOwnTurn: 21,
        castableFromExileUntilOwnUpkeep: 23,
        castableFromExileFromTurn: 22,
        castableFromExileFromOwnTurn: 22,
        plottedOnTurn: 24,
        foretold: true,
        foretoldOnTurn: 25,
        castDeclinedExileRoute: true,
        castUnderGraveyardPermission: true,
        grantedForetellCost: { X: 1, U: 1 },
        castFromExileWithoutPayingManaCost: true,
        castFromExileNotAsAdventure: true,
        prepared: true,
        preparedCopyOf: "perm-722",
        encodedOn: { permanentId: "perm-702", seq: 99 },
        castCopyOfCard: true,
        castableFromGraveyardBy: "p1",
        castableFromGraveyardUntilTurn: 23,
        castableFromGraveyardIncludesLand: true,
        castFromGraveyardWithoutPayingManaCost: true,
        castFromGraveyardExilesOnResolve: true,
        entryGrantRiders: [{ sourceCardId: "def-serra", abilityId: "rider-1" }],
        entryCounterRiders: ["finality"],
        castSpellInGraveyard: true,
        putIntoGraveyardThisTurn: true,
        discardedOnTurn: 3,
        // The controller its `controlChanges` row installs (CR 701.54a ends
        // the designation of any other player).
        ringBearerOf: "p2",
        exiledBySourceId: "src-12",
        grantedFlashback: { R: 1 },
        escaped: true,
        madnessExiled: true,
        madnessTriggerPending: true,
        reboundExiled: true,
        evoked: true,
        overloaded: true,
        dashed: true,
        warped: true,
        impended: true,
        warpExiledOnTurn: 26,
        enterAttackingTarget: "p2",
        acceptedEntryCounters: { "+1/+1": 1 },
        declinedEntryKeywords: ["haste"],
        bestowed: true,
        castOffSorceryTiming: true,
        notedManaSpentOnCast: { G: 2 },
        wasKicked: true,
        kickerPayments: { kicker: 1 },
        unkickedCostPayments: { offspring: 1 },
        chosenXOnCast: 3,
    };
}

/** `everyOptionalCardField()` minus `bestowed` — the shape that round-trips to
 *  itself (see the module comment). */
export function everyRoundTrippableCardField(): Omit<
    EveryOptionalCardField,
    "bestowed"
> {
    const every: Partial<EveryOptionalCardField> = everyOptionalCardField();
    delete every.bestowed;
    return every as Omit<EveryOptionalCardField, "bestowed">;
}
