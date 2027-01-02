// Editing a debug scenario must not DELETE any spec field (issue #3462,
// widened by issue #3463).
//
// `updateDebugScenario` patches the row's `spec` wholesale, so the editor's
// assembled spec is the whole stored spec: a field it omits is gone. Issue
// #3462 classified the seven fields the form rendered nothing for as
// `preserved` so they were carried through untouched; issue #3463 then gave
// every one of them an input, so they are `form-owned` and survive by being
// INFLATED into the draft and re-emitted — a different mechanism with the same
// obligation, and one the `preserved` path no longer covers. Hence the round
// trip below sweeps every key of `ScenarioSpec`, not just the preserved ones
// (which are, by construction, none today).
//
// The table below is typed `Required<ScenarioSpec>`, so a spec field added
// tomorrow reds this file at `tsc` until it is given a value here — and the
// per-key assertions are driven by the ownership table itself, so it is then
// tested by whichever classification it was given, not by a hand-written list.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import type { Id } from "@convex/_generated/dataModel";
import type { ScenarioSpec } from "@convex/debugScenarioSpec";
import { cardToDraft, draftToCard } from "../scenario-draft";

import {
    SCENARIO_SPEC_FIELD_OWNER,
    PRESERVED_SCENARIO_SPEC_KEYS,
    assembleScenarioSpec,
    scenarioSpecFieldOwner,
} from "../scenario-spec-ownership";

const mutationCalls: { ref: unknown; args: unknown }[] = [];

vi.mock("convex/react", () => ({
    useQuery: () => undefined,
    useMutation: (ref: unknown) => (args: unknown) => {
        mutationCalls.push({ ref, args });
        return Promise.resolve(null);
    },
    useAction: () => () => Promise.resolve(null),
}));

// A Proxy stands in for the whole generated `api`, so every ref the form
// reaches for resolves to a named marker instead of crashing on `undefined`.
vi.mock("@convex/_generated/api", () => {
    const namespace = (prefix: string) =>
        new Proxy(
            {},
            { get: (_t, key) => ({ name: `${prefix}.${String(key)}` }) }
        );
    return {
        api: new Proxy({}, { get: (_t, key) => namespace(String(key)) }),
    };
});

const DebugSaveScenario = (await import("../debug-save-scenario")).default;

/** A stored scenario carrying EVERY spec field — the curated/golden shape the
 *  editor is most likely to be pointed at (ADR 0044). `Required` is what makes
 *  a newly added spec field a compile error here. */
const STORED: Required<ScenarioSpec> = {
    // CR 602.5 (issue #3448) — the card carries a per-turn activation tally,
    // the one `ScenarioCard` field the form renders no input for. It is
    // `preserved` at CARD level by the draft round trip rather than by
    // `assembleScenarioSpec`, which classifies SPEC-level fields only.
    cards: [
        {
            name: "Psychatog",
            owner: "me",
            zone: "battlefield",
            activations: { "psychatog-pump": 2 },
            // CR 608.2 (issue #3453) — the same treatment for the per-turn
            // triggered-ability resolution tally: no input renders it either,
            // and the card-level draft round trip is what carries it.
            abilityResolutions: { "psychatog-dies": 1 },
            // CR 606.3 — the per-permanent loyalty tally, carried opaquely by
            // the card-level draft round trip like the two tallies above.
            loyaltyActivations: 1,
            // CR 106.4 / 603.3 / 502.1 (issue #3451) — the tap-state trio.
            // Unlike the two tallies above these DO render an input (three
            // checkboxes under "More"), so what this row proves is the other
            // half of the same contract: a rendered card field still has to
            // survive the draft round trip, because the save path re-emits the
            // card array wholesale.
            tapped: true,
            manaCommitted: true,
            tapTriggerCommitted: true,
            startedTurnUntapped: true,
            // CR 208.2 / 611.1 (issue #3459) — the animate CALL: the third card
            // field with no input of its own, and the one whose loss is
            // invisible on the board (the permanent simply comes back a
            // non-creature).
            animated: {
                power: 2,
                toughness: 2,
                subtype: "Assembly-Worker",
                additionalTypes: ["Artifact"],
                duration: { phase: "end-of-turn" },
            },
        },
    ],
    phase: "POSTCOMBAT_MAIN",
    landCount: 4,
    libraryCount: 30,
    // CR 400.2 (issue #3452) — asymmetric on purpose: the two seats are
    // independent counts, so a round trip that mirrored them would pass on a
    // symmetric fixture.
    hiddenHand: { me: 2, opp: 6 },
    turn: 7,
    markLastDrawn: true,
    rngSeed: 4242,
    poison: { me: 3, opp: 1 },
    speed: { me: 4, opp: 1 },
    enduringStory: { me: true },
    life: { me: 5, opp: 2 },
    experience: { me: 2, opp: 0 },
    energy: { me: 3, opp: 0 },
    // CR 305.2 (issue #3446) — a curated row whose "me" has already used its
    // land drop, the post-drop main phase PRD #3397 exists to judge.
    landsPlayed: { me: 1, opp: 0 },
    // CR 305.2 / 305.1 — an Explore turn's extra drop, a Turf Wound lock.
    extraLandDropsThisTurn: { me: 1 },
    cannotPlayLandsThisTurn: { opp: true },
    // CR 601.2i / 118.9 / 702.40a (issue #3449) — a curated row whose seat has
    // already cast: no free Once Upon a Time, and a storm count of three.
    spellsCastThisTurn: { me: 2, opp: 1 },
    spellsCastThisGame: { me: 6, opp: 4 },
    stormCount: 3,
    // CR 120.3a / 119.3 / 700.4 / 508.1a (issue #3453) — a curated row where
    // the turn has already HAPPENED to both seats: damage taken, life gained,
    // a creature dead and an attack declared.
    damageDealtToPlayerThisTurn: { me: 4, opp: 2 },
    artifactDamageToPlayerThisTurn: { me: 2, opp: 0 },
    lifeGainedThisTurn: { me: 3, opp: 0 },
    deathsThisTurn: 2,
    permanentsToGraveyardThisTurn: 3,
    creatureAttackedThisTurn: true,
    // CR 508.1c / 500.1 / 207.2c (issue #3450) — a curated row whose
    // opponent did nothing last turn (no attack against them with an Arboria
    // out), on an extra turn, with a permanent already gone this turn.
    // Only the TRUE side of each flag pair: `false` is exactly what the
    // builder's clear leaves, so the form writes only what it must and an
    // `opp: false` would not survive — by design, and the same board.
    qualifyingActionThisTurn: { me: true },
    qualifyingActionLastTurn: { me: true },
    turnsTaken: { me: 4, opp: 3 },
    // CR 103.5 — an opening hand judged after two mulligans.
    mulligansTaken: { me: 2 },
    revolt: { me: true },
    // Landfall, an ability word (CR 207.2c) — a land already dropped this
    // turn, the Searing Blaze position.
    landfall: { me: true },
    // CR 102.1 / 117.1 / 117.4 (issue #3454) — a curated row pinning an
    // instant-speed decision on the opponent's turn.
    activePlayer: "opp",
    priority: "me",
    passCount: 1,
    startingPlayer: "me",
    turnControl: { controlled: "opp", controller: "me" },
    // CR 508.1 / 509.1 (issue #3458) — a curated row captured mid-combat: the
    // first field classified `preserved` since issue #3463, so it is also the
    // first real exercise of the carry-through path below.
    combat: {
        attackers: ["Psychatog"],
        confirmed: true,
        blockers: [{ blocker: "Shivan Dragon", blocking: [0] }],
        blockersConfirmed: false,
        attackedThisTurn: { me: ["Savannah Lions"] },
        blockedThisTurn: { opp: ["Grizzly Bears"] },
    },
    // CR 106.4 / 106.6 (issue #3460) — a curated row captured mid-turn with
    // mana still floating: two unrestricted, plus a unit spendable only on a
    // creature spell. `preserved` like `combat`, so this exercises the
    // carry-through path too.
    manaPool: { me: { G: 1, W: 2 }, opp: { U: 1 } },
    restrictedMana: {
        me: [{ color: "R", amount: 2, restriction: "creature-spell" }],
    },
    // CR 601.3b — a curated row captured after Teferi, Time Raveler's +1
    // resolved. `preserved`, so this exercises the carry-through path.
    castTimingFlashGrants: [{ player: "me", cardTypes: ["Sorcery"] }],
    grantedAbilities: [
        {
            player: "me",
            card: "Channel",
            abilityId: "channel-mana",
            duration: { phase: "end-of-turn" },
        },
    ],
    // CR 114.2 / 726.1 / 702.131c — an emblem, the monarch with its
    // crown-change count and a Palace Jailer watch, and the city's blessing,
    // all `preserved`.
    emblems: [{ owner: "me", emblem: "sorin-lord-of-innistrad-emblem" }],
    monarch: "me",
    monarchCrownings: 1,
    monarchReturnWatch: [
        {
            source: { zone: "battlefield", name: "Psychatog", seat: "me" },
            controller: "me",
        },
    ],
    dayNight: "night",
    cityBlessing: { opp: true },
    // CR 601.3 / 602.5 / 611.2a / 402.2 — the player restrictions a resolved
    // effect left behind, all `preserved`.
    cannotCastSpellsThisTurn: [{ player: "opp", cardTypes: ["Creature"] }],
    cannotActivateAbilitiesThisTurn: { opp: true },
    spellCounterImmunityThisTurn: { me: true },
    nextSpellCounterImmunityThisTurn: { opp: true },
    playerProtectionFromEverything: { me: true },
    namedLibrary: { me: true },
    playerRestrictions: [{ player: "opp", kind: "cantGainLife" }],
    maxHandSizeOverride: { me: "unlimited" },
    // CR 117.3c / 733.1a — the client automation fields, all `preserved`.
    singleShotAutoPass: "opp",
    autoPassPlayers: ["opp"],
    queuedEndTurn: ["me"],
    passUntilAction: [{ player: "opp", ignoredStack: [0] }],
    queuedPassUntilAction: [{ player: "opp", ignoredStack: [] }],
    playerPreferences: { me: { discardRouting: "graveyard" } },
    seatSkipPrefs: { opp: { END_STEP: { self: false, opponent: true } } },
    autoOrderSeats: ["me"],
    // CR 601.3 / 400.11b — the player-wide permissions, all `preserved`.
    graveyardPlayPermissionThisTurn: [{ player: "me", actions: ["cast"] }],
    graveyardPlayPermissionUsesThisTurn: [{ player: "me", permission: 0 }],
    outsideGamePlaysThisTurn: { me: 1 },
    // CR 610.3 (issue #12466) — an exile-and-return record, `preserved`: its
    // objects cross-reference the card list.
    exileHeld: [
        {
            source: { zone: "battlefield", name: "Psychatog", seat: "me" },
            host: { zone: "exile", name: "Grizzly Bears", seat: "opp" },
        },
    ],
    // CR 603.7a (issue #12470) — a pending delayed trigger, a turn-scoped
    // trigger grant and a lifegain watch, `preserved`: each names a seat or
    // cross-references the card list.
    delayedTriggers: [
        {
            card: "Psychatog",
            triggerId: "inline",
            controller: "me",
            timing: "next-end-step",
            payload: {
                victim: {
                    kind: "object",
                    ref: { zone: "battlefield", name: "Psychatog", seat: "me" },
                },
            },
        },
    ],
    turnScopedTriggerGrants: ["opp"],
    damageTriggeredLifegain: [
        {
            watch: { zone: "battlefield", name: "Psychatog", seat: "me" },
            controller: "me",
            duration: { phase: "end-of-turn" },
        },
    ],
    damageShields: {
        preventAllCombatDamageThisTurn: true,
        damageCapShields: [{ player: "opp", maxDamage: 1 }],
    },
    combatRules: {
        allCreaturesCantBlockThisTurn: true,
        playerAttackRequirements: "opp",
    },
    turnStructure: {
        extraTurns: ["me"],
        skipNextTurn: { opp: 1 },
    },
    manaModifiers: {
        spellCostReductionsThisTurn: [
            { player: "me", costReduction: { X: 2 } },
        ],
        manaProductionColorThisTurn: { opp: "W" },
    },
    // CR 611.2a / 613.4c (issue #3488) — a curated row captured after a pump
    // resolved: the spell has left, so nothing on the board could re-derive
    // this. `preserved`, and its affected names resolve against the assembled
    // battlefield below, so this exercises the CARRY rather than
    // `dropStaleContinuousEffects`.
    continuousEffects: [
        {
            layer: 7,
            sublayer: "7c",
            affected: { me: ["Psychatog"] },
            controller: "me",
            duration: { phase: "end-of-turn" },
            payload: { kind: "pt-modify", power: 3, toughness: 3 },
            characteristicDefining: false,
        },
    ],
    // CR 405.1 / 601.2c (issue #3513) — the objects IN FLIGHT: an activated
    // ability whose source is on the battlefield above, and a spell answering
    // it. A carried stack is dropped when its references no longer resolve
    // against `cards` (`dropStaleStack`), so both names must be present in the
    // form's own assembly below or this fixture would exercise the DROP and
    // never the carry.
    stack: [
        {
            kind: "ability",
            name: "Psychatog",
            controller: "me",
            abilityId: "psychatog-pump",
        },
        {
            kind: "spell",
            name: "Lightning Bolt",
            controller: "opp",
            targets: [{ kind: "permanent", name: "Psychatog", seat: "me" }],
            castOffSorceryTiming: true,
        },
    ],
    // CR 603.3d (issue #12196) — a fact about the declared stack, carried and
    // dropped with it.
    triggerTargetAnnouncement: true,
    // `landEntry` — a land entry in progress, naming a card of the
    // list by seat, zone and position.
    landEntry: {
        land: { zone: "battlefield", name: "Savannah Lions", seat: "me" },
        player: "me",
        awaiting: "entry-payment",
    },
    companion: { name: "Lurrus of the Dream-Den", owner: "me", used: true },
    // CR 400.11a — a seat's cards outside the game (the Wish pool).
    outsideGame: [{ name: "Lightning Bolt", owner: "me" }],
    // Issue #12463 — the turn-history block: a blue-black spell and a
    // colourless one cast, the opponent's life lost, the speed stamp.
    turnHistory: {
        me: {
            spellColorsCastThisTurn: [["U", "B"], []],
            spellTypesCastThisTurn: { Instant: 1, Artifact: 1 },
            manaSpentOnSpellsThisTurn: 4,
        },
        opp: { lifeLostThisTurn: 3, leftGraveyardThisTurn: 1 },
        speedTriggeredOnTurn: 5,
        lastSpellCastColors: [],
    },
};

/** What the form itself would assemble after the admin edits a card — only the
 *  form-owned fields, deliberately different from `STORED`. */
const FORM_ASSEMBLED: ScenarioSpec = {
    cards: [
        { name: "Upheaval", owner: "me", zone: "hand" },
        // CR 508.1a / 509.1a (issue #3458) — the permanents `STORED.combat`
        // names, still on the battlefield the form assembled. A carried combat
        // is dropped when its names no longer resolve against `cards`
        // (`dropStaleCombat`), so a fixture missing them would exercise the
        // DROP and never the carry.
        { name: "Psychatog", owner: "me", zone: "battlefield" },
        { name: "Shivan Dragon", owner: "opp", zone: "battlefield" },
        { name: "Savannah Lions", owner: "me", zone: "battlefield" },
        { name: "Grizzly Bears", owner: "opp", zone: "battlefield" },
    ],
    phase: "PRECOMBAT_MAIN",
    landCount: 1,
    libraryCount: 2,
    turn: 3,
};

const SPEC_KEYS = Object.keys(SCENARIO_SPEC_FIELD_OWNER) as Extract<
    keyof ScenarioSpec,
    string
>[];

describe("scenario spec field ownership", () => {
    it("classifies every key of ScenarioSpec", () => {
        // The `satisfies` in the module is the real guard (tsc reds on a
        // missing key); this pins the runtime list the assembler iterates.
        expect(SPEC_KEYS.length).toBeGreaterThan(0);
        for (const key of SPEC_KEYS) {
            expect(["form-owned", "preserved"]).toContain(
                SCENARIO_SPEC_FIELD_OWNER[key]
            );
        }
        expect(PRESERVED_SCENARIO_SPEC_KEYS).toEqual(
            SPEC_KEYS.filter((k) => scenarioSpecFieldOwner(k) === "preserved")
        );
    });

    it.each(SPEC_KEYS)(
        "assembleScenarioSpec resolves `%s` from its owner",
        (key) => {
            const assembled = assembleScenarioSpec(FORM_ASSEMBLED, STORED);
            const expected =
                scenarioSpecFieldOwner(key) === "preserved"
                    ? STORED[key]
                    : FORM_ASSEMBLED[key];
            expect(assembled[key]).toEqual(expected);
        }
    );

    it("lets the form CLEAR a field it owns", () => {
        // A form-owned field absent from the form's value means the admin
        // cleared it — the loaded value must not resurrect it.
        const cleared = assembleScenarioSpec({ cards: [] }, STORED);
        for (const key of SPEC_KEYS) {
            if (scenarioSpecFieldOwner(key) === "form-owned") continue;
            // CR 508.1a (issue #3458) / CR 611.2a (issue #3488) / CR 405.1
            // (issue #3513) — the three exceptions, and not a hole in the rule:
            // each REFERENCES the form-owned card list, so carrying one onto a
            // board with no cards would save a row `buildStateFromScenario`
            // throws on. Their own tests are below.
            if (
                key === "combat" ||
                key === "continuousEffects" ||
                key === "stack" ||
                // CR 603.3d — raised on the stack, so dropped with it.
                key === "triggerTargetAnnouncement" ||
                // `landEntry` names a card of the list, gone with it.
                key === "landEntry"
            ) {
                expect(cleared[key]).toBeUndefined();
                continue;
            }
            expect(cleared[key]).toEqual(STORED[key]);
        }
        expect(cleared.turn).toBeUndefined();
        expect(cleared.phase).toBeUndefined();
        expect(cleared.landCount).toBeUndefined();
        expect(cleared.libraryCount).toBeUndefined();
    });

    it("drops only the STALE continuous-effect entries, never the whole list (issue #3488)", () => {
        // PER ENTRY, unlike the combat record: a combat is one declaration
        // whose attacker list and blocker indexes only mean anything together,
        // while each registry entry is an independent continuous effect —
        // dropping the list would discard pumps the edit never touched.
        const carried = assembleScenarioSpec(FORM_ASSEMBLED, {
            ...STORED,
            continuousEffects: [
                ...STORED.continuousEffects,
                {
                    layer: 6,
                    affected: { opp: ["Nicol Bolas"] },
                    controller: "opp",
                    payload: { kind: "keyword-grant", keyword: "flying" },
                },
            ],
        });
        expect(carried.continuousEffects).toEqual(STORED.continuousEffects);
    });

    it("carries a land entry while its land is listed, and drops it once the land is gone", () => {
        expect(assembleScenarioSpec(FORM_ASSEMBLED, STORED).landEntry).toEqual(
            STORED.landEntry
        );
        const removed = assembleScenarioSpec(
            {
                ...FORM_ASSEMBLED,
                cards: FORM_ASSEMBLED.cards.filter(
                    (card) => card.name !== "Savannah Lions"
                ),
            },
            STORED
        );
        expect(removed.landEntry).toBeUndefined();
    });

    it("carries the declared stack when its references still resolve (issue #3513)", () => {
        const carried = assembleScenarioSpec(FORM_ASSEMBLED, STORED);
        expect(carried.stack).toEqual(STORED.stack);
    });

    it("drops the WHOLE declared stack when a reference stops resolving (issue #3513)", () => {
        // The whole array, unlike the registry entries above: the stack is one
        // position whose order and whose `{ kind: "stack" }` index references
        // only mean anything together, so dropping one entry would renumber the
        // rest and silently re-point every reference above it.
        const renamed = assembleScenarioSpec(
            {
                ...FORM_ASSEMBLED,
                cards: FORM_ASSEMBLED.cards.map((card) =>
                    card.name === "Psychatog"
                        ? { ...card, name: "Upheaval" }
                        : card
                ),
            },
            STORED
        );
        expect(renamed.stack).toBeUndefined();
        // CR 603.3d (issue #12196) — the announcement goes with its stack: the
        // builder throws on one with no trigger behind it.
        expect(renamed.triggerTargetAnnouncement).toBeUndefined();

        // By SEAT too, not just by presence: `seedDeclaredStack` looks the
        // ability's source up on ONE battlefield.
        const movedSeat = assembleScenarioSpec(
            {
                ...FORM_ASSEMBLED,
                cards: FORM_ASSEMBLED.cards.map((card) =>
                    card.name === "Psychatog"
                        ? { ...card, owner: "opp" as const }
                        : card
                ),
            },
            STORED
        );
        expect(movedSeat.stack).toBeUndefined();

        // And by COUNT: a reference carrying `nth: 1` needs a SECOND Psychatog.
        const tooFew = assembleScenarioSpec(FORM_ASSEMBLED, {
            ...STORED,
            stack: [
                {
                    kind: "ability",
                    name: "Psychatog",
                    controller: "me",
                    abilityId: "psychatog-pump",
                    sourceNth: 1,
                },
            ],
        });
        expect(tooFew.stack).toBeUndefined();
    });

    it("carries a keyword trigger only while its SUBJECT is still placed (issue #9875)", () => {
        // CR 702.88a — a Rebound cast-trigger names the exiled card it acts
        // on, and `seedDeclaredStack` throws on a subject it cannot find.
        const stack: ScenarioSpec["stack"] = [
            {
                kind: "keywordTrigger",
                name: "Ephemerate",
                controller: "me",
                keyword: "rebound",
                subject: { zone: "exile", name: "Ephemerate", seat: "me" },
            },
        ];
        const exiled = {
            name: "Ephemerate",
            owner: "me" as const,
            zone: "exile" as const,
            reboundExiled: true,
        };
        const kept = assembleScenarioSpec(
            { ...FORM_ASSEMBLED, cards: [...FORM_ASSEMBLED.cards, exiled] },
            { ...STORED, stack }
        );
        expect(kept.stack).toEqual(stack);

        const removed = assembleScenarioSpec(FORM_ASSEMBLED, {
            ...STORED,
            stack,
        });
        expect(removed.stack).toBeUndefined();

        // …and the flag the trigger's resolution re-checks survives the
        // card's own draft round trip, which has no input for it.
        expect(draftToCard(cardToDraft(exiled))).toEqual(exiled);
        const warped = { name: "Pinnacle Emissary", owner: "me" as const };
        expect(
            draftToCard(
                cardToDraft({ ...warped, warped: true, madnessExiled: true })
            )
        ).toEqual({ ...warped, warped: true, madnessExiled: true });
    });

    it("carries a departed card's last known counters and graveyard stamp through the draft (CR 608.2h)", () => {
        // A dies trigger declared with `source: { zone: "graveyard" }` reads
        // the counters its card left with; the form renders no input for
        // either field, so only the draft round trip keeps them.
        const departed = {
            name: "Zabaz, the Glimmerwasp",
            owner: "me" as const,
            zone: "graveyard" as const,
            countersAtLeave: { "+1/+1": 2 },
            putIntoGraveyardThisTurn: true,
            castSpellInGraveyard: true,
            controlChangedThisTurn: true,
            castRoute: { escaped: true, chosenXOnCast: 3 },
            zoneChange: {
                exiledBy: {
                    zone: "battlefield" as const,
                    name: "Banishing Light",
                    seat: "opp" as const,
                },
                keywordsAtLeave: ["flying"],
            },
            plotted: true,
            warpExiled: true,
            castPermission: {
                castableFromExileBy: "opp" as const,
                castFromExileCostIncrease: { X: 2 },
            },
            prepared: false,
            cardChoices: {
                chosenName: "Lightning Bolt",
                capturedBindings: [
                    {
                        name: "$exiled",
                        values: [
                            { kind: "scalar" as const, value: "2" },
                            { kind: "player" as const, seat: "opp" as const },
                        ],
                    },
                ],
            },
            overlays: { subtypeAdds: ["Orc"], monstrous: true as const },
            timestamps: { static: 2, subtypeAdds: [1] },
            notedMana: {
                mana: { U: 2 },
                castableCard: {
                    zone: "exile" as const,
                    name: "Hill Giant",
                    seat: "me" as const,
                },
            },
            history: {
                exhaustedAbilities: ["exhaust"],
                damagedBySources: [
                    {
                        zone: "battlefield" as const,
                        name: "Grizzly Bears",
                        seat: "opp" as const,
                    },
                ],
            },
        };
        expect(draftToCard(cardToDraft(departed))).toEqual(departed);
    });

    it("keeps an Adventured Card's permission shape through the draft round trip (CR 716.3d)", () => {
        // The form has no input for it, and `castableFromExile` cannot stand
        // in: a save that dropped it would re-offer the Adventure.
        const adventured = {
            name: "Brazen Borrower",
            owner: "me" as const,
            zone: "exile" as const,
            adventured: true,
        };
        expect(draftToCard(cardToDraft(adventured))).toEqual(adventured);
    });

    it("drops an entry the edit made unresolvable by SEAT or by COUNT (issue #3488)", () => {
        // `seedContinuousEffects` resolves an entry's names against ONE
        // battlefield and consumes one instance per name, so a presence-only
        // check waves through two edits the builder then throws on.
        const movedSeat = assembleScenarioSpec(
            {
                ...FORM_ASSEMBLED,
                cards: FORM_ASSEMBLED.cards.map((card) =>
                    card.name === "Psychatog"
                        ? { ...card, owner: "opp" as const }
                        : card
                ),
            },
            STORED
        );
        expect(movedSeat.continuousEffects).toBeUndefined();

        const tooFew = assembleScenarioSpec(FORM_ASSEMBLED, {
            ...STORED,
            continuousEffects: [
                {
                    ...STORED.continuousEffects[0],
                    affected: { me: ["Psychatog", "Psychatog"] },
                },
            ],
        });
        expect(tooFew.continuousEffects).toBeUndefined();

        // …and a `count: 2` entry makes the same pair resolvable again, so the
        // rule is about the COUNT and not about a repeated name.
        const enough = assembleScenarioSpec(
            {
                ...FORM_ASSEMBLED,
                cards: FORM_ASSEMBLED.cards.map((card) =>
                    card.name === "Psychatog" ? { ...card, count: 2 } : card
                ),
            },
            {
                ...STORED,
                continuousEffects: [
                    {
                        ...STORED.continuousEffects[0],
                        affected: { me: ["Psychatog", "Psychatog"] },
                    },
                ],
            }
        );
        expect(enough.continuousEffects).toHaveLength(1);
    });

    it("preserves nothing when creating a new scenario", () => {
        expect(assembleScenarioSpec(FORM_ASSEMBLED, null)).toEqual(
            FORM_ASSEMBLED
        );
    });
});

describe("editing a scenario through the real form", () => {
    beforeEach(() => {
        cleanup();
        mutationCalls.length = 0;
    });

    /** Open the stored row in the editor, change a card name, press Update. */
    const editAndSave = () => {
        render(
            <DebugSaveScenario
                editing={{
                    id: "row1" as Id<"debugScenarios">,
                    label: "Golden row",
                    spec: STORED,
                }}
            />
        );
        const nameField = screen.getByDisplayValue("Psychatog");
        fireEvent.change(nameField, { target: { value: "Upheaval" } });
        fireEvent.click(screen.getByText("Update"));
        const call = mutationCalls.at(-1)?.args as
            | { spec: ScenarioSpec }
            | undefined;
        expect(call).toBeDefined();
        return call!.spec;
    };

    // `combat`, `continuousEffects` and `stack` are excluded for the reason
    // their own tests below state: they are the spec fields that REFERENCE the
    // card list, and this edit renames the card they name — so keeping any of
    // them would save a row that cannot load. `triggerTargetAnnouncement` goes
    // with the stack it is raised on.
    it.each(
        SPEC_KEYS.filter(
            (key) =>
                key !== "cards" &&
                key !== "combat" &&
                key !== "continuousEffects" &&
                key !== "stack" &&
                key !== "triggerTargetAnnouncement" &&
                // `landEntry` names a card the stored list does not hold;
                // its carry and drop are pinned in the ownership block.
                key !== "landEntry"
        )
    )("keeps `%s` across an edit", (key) => {
        expect(editAndSave()[key]).toEqual(STORED[key]);
    });

    it("still writes the edit the admin made", () => {
        const saved = editAndSave();
        expect(saved.cards).toEqual([
            {
                name: "Upheaval",
                owner: "me",
                tapped: true,
                manaCommitted: true,
                tapTriggerCommitted: true,
                startedTurnUntapped: true,
                activations: { "psychatog-pump": 2 },
                abilityResolutions: { "psychatog-dies": 1 },
                loyaltyActivations: 1,
                animated: {
                    power: 2,
                    toughness: 2,
                    subtype: "Assembly-Worker",
                    additionalTypes: ["Artifact"],
                    duration: { phase: "end-of-turn" },
                },
            },
        ]);
        // The form-owned knobs inflate from the row and come back unchanged.
        expect(saved.turn).toBe(STORED.turn);
        expect(saved.phase).toBe(STORED.phase);
    });

    // CR 602.5 (issue #3448) — the CARD-level half of this file's obligation.
    // `assembleScenarioSpec` resolves spec-level keys only, so a card field
    // with no input survives an edit for exactly one reason: `cardToDraft` /
    // `draftToCard` carry it opaquely. Drop either half and the tally is gone
    // from the row the admin just pressed Update on, silently.
    it("keeps a card field the form renders no input for", () => {
        expect(editAndSave().cards[0]?.activations).toEqual({
            "psychatog-pump": 2,
        });
        // CR 608.2 (issue #3453) — the second such field, carried the same way.
        expect(editAndSave().cards[0]?.abilityResolutions).toEqual({
            "psychatog-dies": 1,
        });
        // CR 606.3 — the loyalty tally, carried the same way.
        expect(editAndSave().cards[0]?.loyaltyActivations).toBe(1);
        // CR 208.2 / 611.1 (issue #3459) — the third: an edit that dropped it
        // would rebuild the staged manland as a non-creature.
        expect(editAndSave().cards[0]?.animated).toEqual({
            power: 2,
            toughness: 2,
            subtype: "Assembly-Worker",
            additionalTypes: ["Artifact"],
            duration: { phase: "end-of-turn" },
        });
        // CR 106.4 / 603.3 / 502.1 (issue #3451) — the rendered trio survives
        // the same round trip, checkbox and all.
        const saved = editAndSave().cards[0];
        expect(saved?.tapped).toBe(true);
        expect(saved?.manaCommitted).toBe(true);
        expect(saved?.tapTriggerCommitted).toBe(true);
        expect(saved?.startedTurnUntapped).toBe(true);
    });

    it("drops a carried `combat` the admin renamed the cards out from under", () => {
        // The hazard `preserved` creates, and the reason `dropStaleCombat`
        // exists: `cards` is form-owned and `combat` references it by name, so
        // renaming the attacker would otherwise save
        // `{ cards: [Upheaval], combat: { attackers: ["Psychatog"] } }` — a row
        // `buildStateFromScenario` THROWS on rather than rebuilding a combat
        // one attacker short. The golden row would simply stop loading.
        expect(PRESERVED_SCENARIO_SPEC_KEYS).toContain("combat");
        expect(editAndSave().combat).toBeUndefined();
    });

    it("drops a carried continuous effect whose permanent the admin renamed away (CR 611.2a, issue #3488)", () => {
        // The `dropStaleCombat` hazard, one field over: `continuousEffects`
        // names its affected permanents by presented name, and
        // `buildStateFromScenario` THROWS on one it cannot resolve — so a
        // renamed Psychatog would take the golden row out of service.
        expect(PRESERVED_SCENARIO_SPEC_KEYS).toContain("continuousEffects");
        expect(editAndSave().continuousEffects).toBeUndefined();
    });

    it("carries a `preserved` field through when its references still resolve", () => {
        // The other half: the same carry path, on a board that still has the
        // permanents the record names. An `it.each` over an empty list
        // registers no test at all, which is the silent kind of green this
        // repo does not accept — so this asserts the list is non-empty too.
        expect(PRESERVED_SCENARIO_SPEC_KEYS.length).toBeGreaterThan(0);
        for (const key of PRESERVED_SCENARIO_SPEC_KEYS) {
            expect(assembleScenarioSpec(FORM_ASSEMBLED, STORED)[key]).toEqual(
                STORED[key]
            );
        }
    });
});
