// Issue #12476 — a Bot decision on a board holding a standing shield a
// resolved effect left lowers with it instead of refusing
// `state-not-captured`. The shields leave every move legal and change what the
// move DOES (an attack into a Fog), so each one rides the Scenario Spec:
//
//  - on the card, `ScenarioCard.overlays`: CR 701.19a regeneration shields,
//    CR 701.19c "can't be regenerated this turn", CR 615.12 / 614.9 the
//    damage lock;
//  - on the game, `spec.damageShields`, one key per engine list, every object
//    a zone reference and every player a seat: CR 615 prevention (one-shot,
//    targeted, source-, recipient- and player-scoped, the tallies, "prevent
//    all combat damage this turn", "damage can't be prevented this turn"),
//    CR 614.9 redirection, CR 615 combat-damage caps and immunity, and the
//    CR 614.1a destroy, graveyard-bound and draw replacements.
//
// Every shield comes back the same through `specFromState` →
// `buildStateFromScenario`, the candidate list equal to the live one, and a
// shield naming an object the spec cannot place refuses by name.

import { describe, expect, it } from "vitest";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { applyAllCombatDamage } from "../../phases";
import {
    destroyWithReplacements,
    type CardInstanceState,
    type GameState,
} from "../../state";
import {
    normalizeScenarioSpec,
    type ScenarioSpec,
} from "../../../debugScenarioSpec";

const GIANT = "Hill Giant";
const BEARS = "Grizzly Bears";

/** `me`'s declare-blockers step, `me`'s Grizzly Bears attacking unblocked
 *  into the opponent, who has a Hill Giant at home; `me` holds priority with
 *  a Bolt and a Terror so the decision has more than one candidate. */
function board(): { state: GameState; botId: string; oppId: string } {
    const state = buildBladeState({
        label: "damage-shield lowering fixture",
        spec: {
            cards: [
                { name: "Mountain", owner: "me" },
                { name: "Swamp", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Terror", owner: "me", zone: "hand" },
                { name: BEARS, owner: "me" },
                { name: GIANT, owner: "opp" },
            ],
            phase: "DECLARE_BLOCKERS",
            activePlayer: "me",
            priority: "me",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
            combat: {
                attackers: [BEARS],
                confirmed: true,
                blockersConfirmed: true,
            },
        },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, botId: state.players[0].id, oppId: state.players[1].id };
}

function named(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = player.battlefield.find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} on the board`);
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

/** The lowering the verdict pipeline runs, refusing loudly. */
function lowered(state: GameState, botId: string): ScenarioSpec {
    const outcome = lowerDecision(
        structuredClone(state),
        botId,
        describeMove(candidateMoves(state, botId)[0], state)
    );
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    return outcome.lowered.spec;
}

function uncaptured(state: GameState, botId: string): string[] {
    return specFromState(state, { mySeatId: botId }).notCaptured.map(
        (n) => n.field
    );
}

/** The spec through the stored-document normalizer, as a saved scenario is. */
function stored(spec: ScenarioSpec): ScenarioSpec {
    return normalizeScenarioSpec(JSON.parse(JSON.stringify(spec)));
}

/** `value` with every player id replaced by its seat and every battlefield
 *  instance id by its card's name and seat, so a live and a rebuilt field
 *  compare across the ids a rebuild reassigns. */
function canon(state: GameState, mySeatId: string, value: unknown): unknown {
    const names = new Map<string, string>();
    for (const player of state.players) {
        const seat = player.id === mySeatId ? "me" : "opp";
        names.set(player.id, `seat:${seat}`);
        for (const card of player.battlefield) {
            names.set(card.id, `card:${cardNameOf(card)}@${seat}`);
        }
    }
    const walk = (v: unknown): unknown => {
        if (typeof v === "string") return names.get(v) ?? v;
        if (Array.isArray(v)) return v.map(walk);
        if (v && typeof v === "object") {
            return Object.fromEntries(
                Object.entries(v).map(([k, x]) => [names.get(k) ?? k, walk(x)])
            );
        }
        return v;
    };
    return walk(value);
}

const TURN = { phase: "end-of-turn" } as const;

/** One standing shield per engine list, armed on the live board. */
type GameShieldRow = {
    field: keyof GameState;
    arm: (s: GameState, me: string, opp: string) => void;
};

const GAME_SHIELDS: GameShieldRow[] = [
    {
        // CR 615.1 / 615.5 / 609.7b — Circle of Protection's shield, and one
        // with a CR 615.5 rider dealt by a resolved spell's last known
        // information (CR 608.2h).
        field: "preventionEffects",
        arm: (s, me, opp) => {
            const giant = named(s, GIANT);
            s.preventionEffects = [
                {
                    sourceInstanceId: giant.id,
                    playerId: me,
                    duration: TURN,
                    match: { colors: ["R"] },
                },
                {
                    sourceInstanceId: giant.id,
                    playerId: me,
                    duration: { phase: "end-of-turn", playerId: opp },
                    then: {
                        dealPreventedAmountTo: "source-controller",
                        dealer: {
                            instanceId: "inst-gone",
                            controllerId: me,
                            ownerId: me,
                            cardId: "some-definition",
                            types: ["Instant"],
                            subtypes: [],
                            staticAbilities: [],
                        },
                    },
                },
            ];
        },
    },
    {
        // CR 615.1 — "prevent the next N damage" on a permanent and a player.
        field: "targetPreventionShields",
        arm: (s, me) => {
            s.targetPreventionShields = [
                {
                    targetType: "permanent",
                    targetId: named(s, BEARS).id,
                    remaining: 2,
                    amount: 3,
                    duration: TURN,
                    tallyId: "tally-1",
                },
                {
                    targetType: "player",
                    targetId: me,
                    remaining: 1,
                    duration: TURN,
                },
            ];
        },
    },
    {
        // CR 615.1 — the player-scoped shields with a source match.
        field: "playerDamagePrevention",
        arm: (s, me) => {
            s.playerDamagePrevention = [
                {
                    playerId: me,
                    match: { sourceInstanceId: named(s, GIANT).id },
                    mode: "half-down",
                    remaining: 1,
                    duration: TURN,
                },
                {
                    playerId: me,
                    match: { sourceStaticAbility: "flying" },
                    mode: "all",
                    remaining: 1,
                    duration: TURN,
                },
            ];
        },
    },
    {
        // CR 615.1 — the damage a tagged shield has prevented so far.
        field: "preventionTallies",
        arm: (s) => {
            s.preventionTallies = { "tally-1": 2 };
        },
    },
    {
        // CR 615 — Fog.
        field: "preventAllCombatDamageThisTurn",
        arm: (s) => {
            s.preventAllCombatDamageThisTurn = true;
        },
    },
    {
        // CR 615.12 — Stomp.
        field: "damageUnpreventableThisTurn",
        arm: (s) => {
            s.damageUnpreventableThisTurn = true;
        },
    },
    {
        // CR 615 / 510.1c — source-scoped prevention, by id and by filter.
        field: "sourcePreventionShields",
        arm: (s, me) => {
            s.sourcePreventionShields = [
                {
                    sourceIds: [named(s, GIANT).id],
                    combatOnly: true,
                    assignsNone: true,
                },
                {
                    match: { colors: ["U", "B"], cardType: "Creature" },
                    recipientPlayerId: me,
                    preventionWatchId: "delayed-3",
                },
            ];
        },
    },
    {
        // CR 615.1a — recipient-scoped prevention.
        field: "recipientPreventionShields",
        arm: (s, me) => {
            s.recipientPreventionShields = [
                {
                    match: {
                        controllerId: me,
                        cardType: "Creature",
                        sourceColors: ["R"],
                    },
                    combatOnly: true,
                },
            ];
        },
    },
    {
        // CR 614.9 — every redirection kind.
        field: "damageRedirections",
        arm: (s, me, opp) => {
            const giant = named(s, GIANT).id;
            const bears = named(s, BEARS).id;
            s.damageRedirections = [
                {
                    kind: "prevent-from-source-gain-life",
                    sourceInstanceId: giant,
                    playerId: me,
                    duration: TURN,
                    origin: "Reverse Damage",
                },
                {
                    kind: "to-self-redirect-to-owner",
                    targetInstanceId: bears,
                    remaining: 1,
                    duration: TURN,
                },
                {
                    kind: "from-source-to-permanent-redirect",
                    sourceInstanceId: giant,
                    targetInstanceId: bears,
                    redirectTo: { type: "player", id: me },
                    remaining: 1,
                    duration: TURN,
                },
                {
                    kind: "from-source-to-permanent-redirect",
                    targetInstanceId: bears,
                    redirectTo: { type: "permanent", id: giant },
                    remaining: 2,
                    duration: TURN,
                },
                {
                    kind: "next-n-to-recipient-redirect",
                    from: { type: "player", id: opp },
                    redirectTo: { type: "permanent", id: giant },
                    remaining: 3,
                    duration: TURN,
                },
                {
                    kind: "reflect-to-source-controller",
                    sourceInstanceId: giant,
                    playerId: me,
                    remaining: 1,
                    duration: TURN,
                },
            ];
        },
    },
    {
        // CR 614.6 — Kjeldoran Royal Guard.
        field: "combatDamageRedirectToPermanent",
        arm: (s, me) => {
            s.combatDamageRedirectToPermanent = [
                { playerId: me, toPermanentId: named(s, BEARS).id },
            ];
        },
    },
    {
        // CR 615 — Forcefield.
        field: "damageCapShields",
        arm: (s, me) => {
            s.damageCapShields = [{ playerId: me, maxDamage: 1 }];
        },
    },
    {
        // CR 615 — Ebony Horse.
        field: "combatDamageImmunity",
        arm: (s) => {
            s.combatDamageImmunity = [
                { instanceId: named(s, BEARS).id, duration: TURN },
            ];
        },
    },
    {
        // CR 614 — Pyramids.
        field: "destroyReplacementShields",
        arm: (s) => {
            s.destroyReplacementShields = [
                {
                    targetInstanceId: named(s, GIANT).id,
                    remaining: 1,
                    duration: TURN,
                },
            ];
        },
    },
    {
        // CR 614 — Yawgmoth's Will.
        field: "graveyardBoundRedirectThisTurn",
        arm: (s, me) => {
            s.graveyardBoundRedirectThisTurn = [
                { ownerId: me },
                { ownerId: me, tagCounters: { time: 2 } },
            ];
        },
    },
    {
        // CR 614 — Aladdin's Lamp.
        field: "drawLookReplacements",
        arm: (s, me, opp) => {
            s.drawLookReplacements = [
                { playerId: me, x: 3 },
                { playerId: opp, x: 1 },
            ];
        },
    },
];

/** CR 701.19a / 701.19c / 615.12 — the card-scope shields. */
const CARD_SHIELDS: {
    field: keyof CardInstanceState;
    value: number | true;
}[] = [
    { field: "regenerationShields", value: 2 },
    { field: "cantBeRegeneratedThisTurn", value: true },
    { field: "damageLockThisTurn", value: true },
];

describe("prevention, redirection, regeneration and replacement shields lower (issue #12476)", () => {
    it("a regenerating creature lowers its shield, and Terror-free destruction on the rebuilt board regenerates it as on the live one (CR 701.19a)", () => {
        const { state, botId } = board();
        named(state, GIANT).regenerationShields = 1;
        expect(uncaptured(state, botId)).not.toContain("regenerationShields");
        const liveMoves = describedMoves(state, botId);

        const spec = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === GIANT)!;
        expect(entry.overlays?.regenerationShields).toBe(1);
        expect(stored(spec).cards.find((c) => c.name === GIANT)).toEqual(entry);

        const rebuilt = buildVerdictPosition(spec);
        expect(named(rebuilt, GIANT).regenerationShields).toBe(1);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
        for (const s of [state, rebuilt]) {
            const giant = named(s, GIANT);
            expect(destroyWithReplacements(s, giant.id)).toBe(false);
            expect(giant.tapped).toBe(true);
            expect(giant.regenerationShields ?? 0).toBe(0);
        }
    });

    it("an attack into a Fog lowers the Fog, and the rebuilt combat deals no damage as the live one does not (CR 615)", () => {
        const { state, botId, oppId } = board();
        state.preventAllCombatDamageThisTurn = true;
        expect(uncaptured(state, botId)).not.toContain(
            "preventAllCombatDamageThisTurn"
        );
        const liveMoves = describedMoves(state, botId);

        const spec = lowered(state, botId);
        expect(spec.damageShields?.preventAllCombatDamageThisTurn).toBe(true);
        expect(stored(spec).damageShields).toEqual(spec.damageShields);

        const rebuilt = buildVerdictPosition(spec);
        const rebuiltOpp = rebuilt.players[1].id;
        expect(rebuilt.preventAllCombatDamageThisTurn).toBe(true);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
        const lifeBefore = state.players[1].life;
        applyAllCombatDamage(state, {
            [named(state, BEARS).id]: { [oppId]: 2 },
        });
        applyAllCombatDamage(rebuilt, {
            [named(rebuilt, BEARS).id]: { [rebuiltOpp]: 2 },
        });
        expect(state.players[1].life).toBe(lifeBefore);
        expect(rebuilt.players[1].life).toBe(state.players[1].life);
    });

    it("a Fog under a Stomp lowers both, and the rebuilt combat deals its damage through the Fog as the live one does (CR 615.12)", () => {
        const { state, botId, oppId } = board();
        state.preventAllCombatDamageThisTurn = true;
        state.damageUnpreventableThisTurn = true;
        const spec = lowered(state, botId);
        const rebuilt = buildVerdictPosition(spec);
        const lifeBefore = state.players[1].life;
        applyAllCombatDamage(state, {
            [named(state, BEARS).id]: { [oppId]: 2 },
        });
        applyAllCombatDamage(rebuilt, {
            [named(rebuilt, BEARS).id]: { [rebuilt.players[1].id]: 2 },
        });
        expect(state.players[1].life).toBe(lifeBefore - 2);
        expect(rebuilt.players[1].life).toBe(state.players[1].life);
    });

    it.each(GAME_SHIELDS.map((row) => [row.field, row] as const))(
        "%s survives specFromState → buildStateFromScenario, the stored spec and the candidate list unchanged",
        (_field, row) => {
            const { state, botId, oppId } = board();
            row.arm(state, botId, oppId);
            expect(uncaptured(state, botId)).not.toContain(row.field);
            const liveMoves = describedMoves(state, botId);

            const spec = lowered(state, botId);
            expect(spec.damageShields).toBeDefined();
            expect(stored(spec).damageShields).toEqual(spec.damageShields);

            const rebuilt = buildVerdictPosition(spec);
            const meId = rebuilt.players[0].id;
            const live = canon(state, botId, state[row.field]);
            const back = canon(rebuilt, meId, rebuilt[row.field]);
            if (row.field === "preventionEffects") {
                // The rider's dealer is a departed object (CR 608.2h): the
                // rebuild mints it a fresh id, nothing on the board names it.
                const dealerIds = (rebuilt.preventionEffects ?? [])
                    .map((p) => p.then?.dealer.instanceId)
                    .filter((id) => id !== undefined);
                expect(dealerIds).toHaveLength(1);
                expect(dealerIds[0]).not.toBe("inst-gone");
                expect(
                    JSON.parse(
                        JSON.stringify(back).replace(dealerIds[0]!, "inst-gone")
                    )
                ).toEqual(live);
            } else {
                expect(back).toEqual(live);
            }
            expect(describedMoves(rebuilt, meId)).toEqual(liveMoves);
        }
    );

    it.each(CARD_SHIELDS.map((row) => [row.field, row] as const))(
        "%s on a permanent survives specFromState → buildStateFromScenario, the stored spec and the candidate list unchanged",
        (_field, row) => {
            const { state, botId } = board();
            (named(state, GIANT) as unknown as Record<string, unknown>)[
                row.field
            ] = row.value;
            expect(uncaptured(state, botId)).not.toContain(row.field);
            const liveMoves = describedMoves(state, botId);

            const spec = lowered(state, botId);
            const entry = spec.cards.find((c) => c.name === GIANT)!;
            expect(stored(spec).cards.find((c) => c.name === GIANT)).toEqual(
                entry
            );
            const rebuilt = buildVerdictPosition(spec);
            expect(named(rebuilt, GIANT)[row.field]).toEqual(row.value);
            expect(named(rebuilt, BEARS)[row.field]).toBeUndefined();
            expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
                liveMoves
            );
        }
    );

    it("a shield naming an object the spec cannot place refuses by name (CR 615.1)", () => {
        const { state, botId } = board();
        state.combatDamageImmunity = [
            { instanceId: "inst-nowhere", duration: TURN },
        ];
        expect(uncaptured(state, botId)).toContain("combatDamageImmunity");
    });

    it("a rebuild onto a game holding shields keeps only the spec's (CR 615 / 614)", () => {
        const { state, botId, oppId } = board();
        const spec = lowered(state, botId);
        expect(spec.damageShields).toBeUndefined();
        for (const row of GAME_SHIELDS) row.arm(state, botId, oppId);
        const rebuilt = buildStateFromScenario(state, spec, botId);
        for (const row of GAME_SHIELDS) {
            expect(rebuilt[row.field], row.field).toBeUndefined();
        }
    });
});
