// `debugSetupScenario`'s own `args` validator (`convex/game.ts`) and
// `scenarioSpecValidator` (`convex/debugScenarioSpec.ts`) are declared as
// mirror shapes ("the shape mirrors `debugSetupScenario`'s `args` minus
// `gameId`; keep the two in lock-step" — `debugScenarioSpec.ts`'s own header
// comment) but NOTHING enforced that in code. Issue #2147's first pass added
// `life` to `scenarioSpecValidator` (the WRITE path, `saveDebugScenario` /
// `seedScenarioDirect`) and to the pure builder (`buildStateFromScenario`),
// but missed the mutation's OWN `args` validator — the sixth site, caught only
// on review. Both live load paths
// (`src/components/debug/debug-db-scenarios.tsx`,
// `src/hooks/useScenarioTestGame.ts`) spread a `normalizeScenarioSpec(...)`
// result straight into `debugSetupScenario`'s args, so a field present on
// `scenarioSpecValidator` and absent from the mutation's `args` throws
// `ArgumentValidationError` at the Convex function boundary BEFORE the
// handler runs — a scenario saved with `life` could never be loaded.
//
// The project has no convex-test harness (see `adminAuth.test.ts`), so a
// mutation can't literally be invoked through a deployment here. What this
// file does instead is the same idiom `limitedEventViewValidator.test.ts`
// uses for `returns` validators: walk the validator's OWN `.json`
// description — the exact thing Convex validates arguments against at the
// real boundary — via `mutationGeneric`'s `exportArgs()` (see
// `node_modules/convex/dist/esm/server/impl/registration_impl.js`), which is
// plain JS with no backend involved. A hand-copied list of expected fields
// would not catch this: it would just be the same mistake made twice.
import { describe, it, expect } from "vitest";
import { debugSetupScenario } from "../game";
import {
    normalizeScenarioSpec,
    SCENARIO_CAST_MODE_FLAGS,
    SCENARIO_SPELL_DEPARTURE_FLAGS,
    scenarioSpecValidator,
    scenarioStackItemValidator,
    type ScenarioSpec,
} from "../debugScenarioSpec";
import {
    validatorJsonOf,
    validationErrors,
    type FieldJson,
} from "./fixtures/validatorWalk.fixture";

type ExportsArgs = { exportArgs: () => string };

/** The REAL args validator `debugSetupScenario` is registered with, in the
 *  same `.json` shape Convex's own argument-validation boundary reads. */
const argsJson = JSON.parse(
    (debugSetupScenario as unknown as ExportsArgs).exportArgs()
);
const argsFields = (argsJson as { value: Record<string, FieldJson> }).value;

const specJson = validatorJsonOf(scenarioSpecValidator);
const specFields = (specJson as { value: Record<string, FieldJson> }).value;

describe("debugSetupScenario args validator declares `life` (issue #2147, sixth site)", () => {
    it("accepts the exact args BOTH load paths build from a saved spec carrying life", () => {
        // Mirrors `debug-db-scenarios.tsx`'s `handleLoad` and
        // `useScenarioTestGame.ts`'s load effect: `{ gameId, ...normalizeScenarioSpec(spec) }`
        // handed straight to `debugSetupScenario`.
        const savedRow = {
            spec: {
                cards: [{ name: "Plains", owner: "me", zone: "battlefield" }],
                life: { me: 4, opp: 17 },
            },
        };
        const args = {
            gameId: "game-1",
            ...normalizeScenarioSpec(savedRow.spec),
        };
        // Sanity: the fixture really carries life through normalization —
        // otherwise this test would pass for the wrong reason.
        expect(args.life).toEqual({ me: 4, opp: 17 });

        expect(validationErrors(args, argsJson, "<args>")).toEqual([]);
    });

    it("would REJECT the load-path args if `life` were missing from the args validator", () => {
        // Proves the check above has teeth: simulates the actual bug by
        // walking against a validator description with `life` stripped out,
        // the exact shape `debugSetupScenario`'s args validator had before
        // this fix.
        const withoutLife = {
            ...argsJson,
            value: Object.fromEntries(
                Object.entries(argsFields).filter(([key]) => key !== "life")
            ),
        };
        const args = {
            gameId: "game-1",
            ...normalizeScenarioSpec({
                cards: [{ name: "Plains", owner: "me", zone: "battlefield" }],
                life: { me: 4, opp: 17 },
            }),
        };
        expect(validationErrors(args, withoutLife, "<args>")).toEqual([
            "<args>.life: EXTRA field, absent from the returns validator",
        ]);
    });

    // Guard B: mechanically keep the two validators in lock-step so the NEXT
    // field added to one and forgotten on the other reds here instead of
    // waiting for a reviewer to notice by hand (issue #2147 review, point 3).
    it("carries the same optional field names as scenarioSpecValidator, minus gameId (drift guard)", () => {
        const argsKeys = Object.keys(argsFields)
            .filter((key) => key !== "gameId")
            .sort();
        const specKeys = Object.keys(specFields).sort();
        expect(argsKeys).toEqual(specKeys);
    });

    // Issue #9875 review — the same drift one level down. The mutation keeps
    // its own copy of the CARD validator too, and a card field the lowering
    // emits (`reboundExiled`) that this copy lacks is rejected at the function
    // boundary exactly as a missing top-level field is.
    it("carries the same CARD field names as scenarioSpecValidator (drift guard)", () => {
        const cardKeys = (fields: Record<string, FieldJson>): string[] => {
            const cards = fields.cards.fieldType as unknown as {
                value: { value: Record<string, unknown> };
            };
            return Object.keys(cards.value.value).sort();
        };
        expect(cardKeys(specFields)).toContain("reboundExiled");
        expect(cardKeys(argsFields)).toEqual(cardKeys(specFields));
    });

    // Guard C (issue #3513 review): the SEVENTH site. `normalizeScenarioSpec`
    // is the tolerant READ path — `debugScenarios.spec` is stored `v.any()` on
    // purpose — and it copies known fields only, building a fresh object. A
    // field added to the validator and forgotten here is accepted at WRITE and
    // silently STRIPPED on every read: the admin form reopens the row without
    // it and saves it back over the golden row, and the two live loaders hand
    // the mutation a spec the field never reached. Nothing else would fail.
    //
    // `Required<ScenarioSpec>` is what makes a newly added field a COMPILE
    // error here, the same mechanism `scenario-spec-preservation.test.tsx`
    // uses on the form side.
    it("carries every spec field through the tolerant read path (drift guard)", () => {
        const EVERY_FIELD: Required<ScenarioSpec> = {
            cards: [{ name: "Plains", owner: "me", zone: "battlefield" }],
            phase: "PRECOMBAT_MAIN",
            landCount: 1,
            libraryCount: 2,
            hiddenHand: { me: 1 },
            turn: 3,
            markLastDrawn: true,
            rngSeed: 7,
            poison: { me: 1 },
            speed: { me: 1 },
            enduringStory: { me: true },
            life: { me: 4, opp: 17 },
            experience: { me: 1 },
            energy: { me: 1 },
            landsPlayed: { me: 1 },
            extraLandDropsThisTurn: { me: 1 },
            cannotPlayLandsThisTurn: { opp: true },
            spellsCastThisTurn: { me: 1 },
            spellsCastThisGame: { me: 1 },
            stormCount: 1,
            damageDealtToPlayerThisTurn: { me: 1 },
            artifactDamageToPlayerThisTurn: { me: 1 },
            lifeGainedThisTurn: { me: 1 },
            deathsThisTurn: 1,
            permanentsToGraveyardThisTurn: 1,
            creatureAttackedThisTurn: true,
            qualifyingActionThisTurn: { me: true },
            qualifyingActionLastTurn: { me: true },
            turnsTaken: { me: 2 },
            mulligansTaken: { me: 1 },
            revolt: { me: true },
            landfall: { me: true },
            turnHistory: {
                me: {
                    spellColorsCastThisTurn: [["U", "B"]],
                    spellTypesCastThisTurn: { Instant: 1 },
                    lifeLostThisTurn: 2,
                    nontokenCreaturesToGraveyardThisTurn: 1,
                    creaturesDiedUnderControlThisTurn: 1,
                    creaturesExiledUnderControlThisTurn: 1,
                    leftGraveyardThisTurn: 1,
                    cardsPutIntoGraveyardThisTurn: 1,
                    cardsDiscardedThisTurn: 1,
                    equipActivationsThisTurn: 1,
                    spellsWarpedThisTurn: 1,
                    manaSpentOnSpellsThisTurn: 2,
                    hasDrawnFromEmpty: true,
                },
                speedTriggeredOnTurn: 3,
                lastSpellCastColors: ["U"],
            },
            activePlayer: "me",
            startingPlayer: "opp",
            priority: "me",
            passCount: 1,
            turnControl: { controlled: "me", controller: "opp" },
            combat: { attackers: ["Plains"], confirmed: true },
            manaPool: { me: { R: 1 } },
            restrictedMana: { me: [{ amount: 1, color: "R" }] },
            castTimingFlashGrants: [{ player: "me", cardTypes: ["Sorcery"] }],
            grantedAbilities: [
                {
                    player: "me",
                    card: "Channel",
                    abilityId: "channel-mana",
                    duration: { phase: "end-of-turn" },
                },
            ],
            emblems: [
                { owner: "me", emblem: "sorin-lord-of-innistrad-emblem" },
            ],
            monarch: "opp",
            monarchCrownings: 2,
            monarchReturnWatch: [
                {
                    source: { zone: "battlefield", name: "Plains", seat: "me" },
                    controller: "me",
                },
            ],
            dayNight: "night",
            cityBlessing: { me: true },
            cannotCastSpellsThisTurn: [
                { player: "opp", cardTypes: ["Instant", "Sorcery"] },
                { player: "me", excludeCardTypes: ["Creature"] },
            ],
            cannotActivateAbilitiesThisTurn: { opp: true },
            spellCounterImmunityThisTurn: { me: true },
            nextSpellCounterImmunityThisTurn: { opp: true },
            playerProtectionFromEverything: { me: true },
            namedLibrary: { me: true },
            playerRestrictions: [
                { player: "opp", kind: "cantGainLife" },
                { player: "me", kind: "cantCastSpells", duration: "turn" },
            ],
            maxHandSizeOverride: { me: "unlimited", opp: 5 },
            exileHeld: [
                {
                    source: { zone: "battlefield", name: "Plains", seat: "me" },
                    host: { zone: "exile", name: "Plains", seat: "opp" },
                    returnTapped: true,
                },
            ],
            delayedTriggers: [
                {
                    id: "delayed-3",
                    card: "Plains",
                    triggerId: "inline",
                    controller: "me",
                    timing: "next-end-step",
                    payload: {
                        it: {
                            kind: "object",
                            ref: {
                                zone: "battlefield",
                                name: "Plains",
                                seat: "me",
                            },
                        },
                        who: { kind: "player", seat: "opp" },
                    },
                    effects: [{ op: "draw", player: "controller", count: 1 }],
                    oracleText:
                        "At the beginning of the next end step, draw a card.",
                    targetPlayer: "opp",
                    blockerColors: ["R"],
                },
            ],
            turnScopedTriggerGrants: ["me"],
            singleShotAutoPass: "opp",
            autoPassPlayers: ["opp", "me"],
            queuedEndTurn: ["me"],
            passUntilAction: [{ player: "opp", ignoredStack: [0] }],
            queuedPassUntilAction: [{ player: "me", ignoredStack: [] }],
            playerPreferences: { opp: { discardRouting: "graveyard" } },
            seatSkipPrefs: { me: { UPKEEP: { self: true, opponent: false } } },
            autoOrderSeats: ["opp"],
            graveyardPlayPermissionThisTurn: [
                { player: "opp", actions: ["cast"], maxManaValue: 2 },
            ],
            graveyardPlayPermissionUsesThisTurn: [
                { player: "opp", permission: 0 },
            ],
            outsideGamePlaysThisTurn: { opp: 1 },
            damageTriggeredLifegain: [
                {
                    watch: { zone: "battlefield", name: "Plains", seat: "me" },
                    controller: "opp",
                    duration: { phase: "end-of-turn", player: "me" },
                },
            ],
            damageShields: {
                preventAllCombatDamageThisTurn: true,
                combatDamageImmunity: [
                    {
                        permanent: {
                            zone: "battlefield",
                            name: "Plains",
                            seat: "me",
                        },
                        duration: { phase: "end-of-turn" },
                    },
                ],
            },
            turnStructure: {
                extraTurns: ["opp"],
                scheduledExtraTurns: [
                    { player: "me", afterNextTurnOf: "opp", armed: true },
                ],
                extraPhases: [{ kind: "combat" }],
                extraCombatsThisTurn: 1,
                skipDrawStepThisTurn: ["me"],
                skipNextTurn: { opp: 1 },
            },
            combatRules: {
                cantAttackThisTurn: true,
                allCreaturesMustAttack: "opp",
                combatBlockRestrictions: [
                    {
                        attacker: {
                            zone: "battlefield",
                            name: "Plains",
                            seat: "me",
                        },
                        allowedPileLabel: "left",
                    },
                ],
            },
            manaModifiers: {
                spellCostReductionsThisTurn: [
                    {
                        player: "me",
                        costReduction: { X: 2 },
                        filter: { types: ["Artifact"] },
                    },
                ],
                spellManaSubstitutionGrants: { opp: ["any-type"] },
                landManaRidersThisTurn: [
                    { player: "me", color: "U", mode: "override" },
                ],
            },
            continuousEffects: [
                {
                    layer: 7,
                    sublayer: "7c",
                    affected: { me: ["Plains"] },
                    controller: "me",
                    payload: { kind: "pt-modify", power: 1, toughness: 1 },
                },
            ],
            stack: [
                {
                    kind: "spell",
                    name: "Lightning Bolt",
                    controller: "opp",
                    targets: [
                        { kind: "permanent", name: "Plains", seat: "me" },
                    ],
                    castOffSorceryTiming: true,
                    // CR 601.2a / 601.2b (issue #10405) — the spell-only cast
                    // facts; the read path used to strip `castFromZone`.
                    castFromZone: "exile",
                    ...Object.fromEntries(
                        SCENARIO_CAST_MODE_FLAGS.map((flag) => [flag, true])
                    ),
                    // CR 702.34a / 702.133a — the stack-departure records.
                    ...Object.fromEntries(
                        SCENARIO_SPELL_DEPARTURE_FLAGS.map((flag) => [
                            flag,
                            true,
                        ])
                    ),
                    // CR 607.2q / 118.8 (issue #10906) — the cost-payment
                    // record, every field of the snapshot set.
                    castExiled: [
                        { name: "Lightning Bolt", seat: "opp", nth: 1 },
                    ],
                    additionalSacrificeSnapshot: {
                        card: {
                            zone: "exile",
                            name: "Lightning Bolt",
                            seat: "opp",
                        },
                        mv: 1,
                        subtypes: [],
                        power: 2,
                        toughness: 2,
                        colors: [],
                        types: ["Instant"],
                        supertypes: ["Snow"],
                    },
                    // CR 702.33d / 601.2h / 700.2a (issue #12196) — the Kicker
                    // payment records, the mana spent and the chosen modes.
                    kickerPayments: { kicker: 1 },
                    unkickedCostPayments: { offspring: 1 },
                    notedManaSpent: { R: 1 },
                    chosenModeIds: ["mode-a", "mode-b"],
                    modeTargetCounts: [1, 0],
                },
            ],
            triggerTargetAnnouncement: true,
            landEntry: {
                land: { zone: "hand", name: "Plains", seat: "me" },
                player: "me",
                awaiting: "entry-payment",
                answers: { chosenSubtypes: ["Island"] },
            },
            companion: { name: "Lurrus of the Dream-Den", owner: "me" },
            outsideGame: [{ name: "Lightning Bolt", owner: "me" }],
        };
        const normalized = normalizeScenarioSpec(
            JSON.parse(JSON.stringify(EVERY_FIELD))
        );
        for (const key of Object.keys(specFields)) {
            expect({
                key,
                present: normalized[key as keyof ScenarioSpec],
            }).toHaveProperty("present");
            expect(
                normalized[key as keyof ScenarioSpec],
                `normalizeScenarioSpec dropped "${key}"`
            ).not.toBeUndefined();
        }
        // And the declared stack specifically, in full: a shallow presence
        // check would pass on a branch that kept `kind` and lost the targets.
        expect(normalized.stack).toEqual(EVERY_FIELD.stack);
    });

    // Issue #10405 — the cast-mode flag list is DERIVED (from the exhaustive
    // `CastModeMarkers` table), the validator is written out by hand: a flag
    // the table gains and the validator lacks is refused at the mutation
    // boundary on every load.
    it("declares every derived cast-mode flag on the stack item validator", () => {
        const stackItemFields = (
            validatorJsonOf(scenarioStackItemValidator) as {
                value: Record<string, FieldJson>;
            }
        ).value;
        for (const flag of SCENARIO_CAST_MODE_FLAGS) {
            expect(stackItemFields, flag).toHaveProperty(flag);
        }
    });

    // CR 702.34a / 702.133a — the stack-departure records are a list the
    // normalizer, the lowering and the rebuild iterate, beside a validator
    // written out by hand.
    it("declares every stack-departure record on the stack item validator", () => {
        const stackItemFields = (
            validatorJsonOf(scenarioStackItemValidator) as {
                value: Record<string, FieldJson>;
            }
        ).value;
        for (const flag of SCENARIO_SPELL_DEPARTURE_FLAGS) {
            expect(stackItemFields, flag).toHaveProperty(flag);
        }
    });
});
