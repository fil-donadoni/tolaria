// Issue #12465 — a Bot decision on a board where creatures have already dealt
// and been dealt damage lowers with that history instead of refusing
// `state-not-captured`. The history a card keeps about ITSELF
// (`ScenarioCard.history`): which sources dealt it damage this turn and which
// permanents it has dealt damage to (CR 120.1, two lists of OTHER objects'
// instance ids, lowered as spec references and resolved again by the builder),
// whether it dealt damage to an opponent this turn (CR 120.3) or was dealt
// deathtouch damage (CR 702.2b), and which of its once-only abilities are
// spent — exhaust (CR 702.177a), a capped trigger (CR 603.2), a "do this only
// once each turn" action (CR 603.2h).
//
// The live position is a blade-built combat: the opponent's Veteran Bodyguard
// attacked, `me` blocked with Sengir Vampire, and combat damage has been
// dealt through the real engine — each creature survived holding the other's
// id in its damage history. `me` holds priority in the combat damage step
// with a Lightning Bolt: killing the Bodyguard now is a creature "dealt damage
// by Sengir Vampire this turn" dying, which Sengir's trigger reads off that
// very history.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { enumerateMoves } from "../../moves";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { applyMoveInSearch } from "../../search";
import {
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../../state";
import { clearTurnScopedHistory } from "../verdicts/pairDerivation";
import {
    SCENARIO_CARD_HISTORY_REF_KEYS,
    SCENARIO_CARD_HISTORY_VALUE_KEYS,
    normalizeScenarioSpec,
    type ScenarioCard,
    type ScenarioCardHistory,
} from "../../../debugScenarioSpec";

const SENGIR = "Sengir Vampire";
const BODYGUARD = "Veteran Bodyguard";
const MERFOLK = "Mindspring Merfolk";

/** Opp's Veteran Bodyguard (2/5) attacked into `me`'s Sengir Vampire (4/4),
 *  which blocked; combat damage is dealt and `me` holds priority in the
 *  combat damage step with a Bolt and a Mountain. */
function combatBoard(): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "card-history lowering fixture",
        spec: {
            cards: [
                { name: SENGIR, owner: "me" },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                // An exhaust ability `me` can afford, so whether it is spent
                // shows in the candidate list (CR 702.177a).
                { name: MERFOLK, owner: "me" },
                { name: "Island", owner: "me" },
                { name: "Island", owner: "me" },
                { name: BODYGUARD, owner: "opp" },
            ],
            phase: "DECLARE_ATTACKERS",
            activePlayer: "opp",
            priority: "opp",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [
            { kind: "declare-attackers", cards: [BODYGUARD] },
            {
                kind: "declare-blockers",
                blocks: [{ blocker: SENGIR, attacker: BODYGUARD }],
            },
            { kind: "pass", seat: "opp" },
            { kind: "pass", seat: "me" },
            { kind: "pass", seat: "opp" },
        ],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, botId: state.players[0].id };
}

function named(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = player.battlefield.find((c) => cardNameOf(c) === name);
        if (found) return found;
    }
    throw new Error(`no ${name} on the battlefield`);
}

/** Each id of a reference list, as the name of the object it names — what
 *  "comes back identical" means across a rebuild that reassigns ids. */
function namesOf(state: GameState, ids: readonly string[] | undefined) {
    return (ids ?? []).map((id) => {
        for (const player of state.players) {
            const zones = [
                player.battlefield,
                player.graveyard,
                player.exile,
                player.hand,
            ];
            for (const zone of zones) {
                const card = zone.find((c) => c.id === id);
                if (card) return cardNameOf(card);
            }
        }
        return `<unplaced ${id}>`;
    });
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

/** Cast Lightning Bolt at the Veteran Bodyguard through the real move
 *  pipeline and let it resolve: the Bodyguard, 4 damage already marked, dies
 *  to the Bolt's 3. */
function boltBodyguard(state: GameState): void {
    const me = state.players[0].id;
    const opp = state.players[1].id;
    const bolt = enumerateMoves(state, me).find(
        (move) =>
            describeMove(move, state) === `cast Lightning Bolt → ${BODYGUARD}`
    );
    if (!bolt) throw new Error("no Bolt at the Bodyguard on offer");
    applyMoveInSearch(state, me, bolt);
    applyMoveInSearch(state, opp, { kind: "pass" });
}

/** One value per field, in the engine's own shape, and the card it is
 *  stamped on. A reference list names objects by their live ids, so it is
 *  built from the board. */
const VALUE_SAMPLES: {
    [K in (typeof SCENARIO_CARD_HISTORY_VALUE_KEYS)[number]]: {
        on: string;
        value: NonNullable<ScenarioCardHistory[K]>;
    };
} = {
    dealtDamageToOpponentThisTurn: { on: SENGIR, value: true },
    dealtDeathtouchDamage: { on: BODYGUARD, value: true },
    exhaustedAbilities: { on: MERFOLK, value: ["mindspring-merfolk-ability"] },
    triggersThisTurn: { on: SENGIR, value: { "sengir-vampire-counter": 2 } },
    actionsTakenThisTurn: { on: SENGIR, value: ["sengir-vampire-counter"] },
    manaAddedByAbilitiesThisTurn: {
        on: SENGIR,
        value: ["sengir-vampire-counter"],
    },
};

describe("per-card damage and action history lowers (issue #12465)", () => {
    it("a position after combat damage lowers instead of refusing, and a creature dealt damage by Sengir Vampire this turn dying still counts on the rebuild (CR 120.1)", () => {
        const { state, botId } = combatBoard();
        const sengir = named(state, SENGIR);
        const bodyguard = named(state, BODYGUARD);
        expect(bodyguard.damagedBySources).toEqual([sengir.id]);
        expect(sengir.damagedPermanentsThisGame).toEqual([bodyguard.id]);
        const liveMoves = describedMoves(state, botId);

        const outcome = lowerDecision(
            withoutUncapturedState(structuredClone(state)),
            botId,
            describeMove(candidateMoves(state, botId)[0], state)
        );
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        const entryOf = (name: string) =>
            outcome.lowered.spec.cards.find((c) => c.name === name);
        expect(entryOf(BODYGUARD)?.history).toEqual({
            damagedBySources: [
                { zone: "battlefield", name: SENGIR, seat: "me" },
            ],
            damagedPermanentsThisGame: [
                { zone: "battlefield", name: SENGIR, seat: "me" },
            ],
        });
        expect(entryOf(SENGIR)?.history).toEqual({
            damagedBySources: [
                { zone: "battlefield", name: BODYGUARD, seat: "opp" },
            ],
            damagedPermanentsThisGame: [
                { zone: "battlefield", name: BODYGUARD, seat: "opp" },
            ],
        });

        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        expect(
            namesOf(rebuilt, named(rebuilt, BODYGUARD).damagedBySources)
        ).toEqual([SENGIR]);
        expect(
            namesOf(rebuilt, named(rebuilt, SENGIR).damagedPermanentsThisGame)
        ).toEqual([BODYGUARD]);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        // "Whenever a creature dealt damage by this creature this turn dies":
        // the Bolt finishes the Bodyguard, and Sengir's trigger reads the
        // dying creature's history — on both boards alike.
        for (const board of [state, rebuilt]) {
            boltBodyguard(board);
            expect(
                board.players[1].graveyard.map((c) => cardNameOf(c))
            ).toContain(BODYGUARD);
            expect(board.stack.map((item) => item.triggeredAbilityId)).toEqual([
                "sengir-vampire-counter",
            ]);
            resolveTopOfStack(board);
            expect(named(board, SENGIR).counters?.["+1/+1"]).toBe(1);
        }
    });

    it.each(SCENARIO_CARD_HISTORY_VALUE_KEYS)(
        "`%s` survives specFromState → buildStateFromScenario, candidates unchanged",
        (field) => {
            const { state, botId } = combatBoard();
            const { on, value } = VALUE_SAMPLES[field];
            (named(state, on) as Record<string, unknown>)[field] =
                structuredClone(value);
            const live = describedMoves(state, botId);

            const { spec, notCaptured } = specFromState(state, {
                mySeatId: botId,
            });
            expect(notCaptured.map((n) => n.field)).not.toContain(field);
            const entry = spec.cards.find((c) => c.name === on);
            expect(entry?.history?.[field]).toEqual(value);

            const rebuilt = buildStateFromScenario(state, spec);
            expect(named(rebuilt, on)[field]).toEqual(value);
            expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
                live
            );
        }
    );

    it("a spent exhaust ability stays spent on the rebuild (CR 702.177a)", () => {
        const { state, botId } = combatBoard();
        named(state, MERFOLK).exhaustedAbilities = [
            "mindspring-merfolk-ability",
        ];
        const live = describedMoves(state, botId);
        expect(live.some((m) => m.startsWith(`activate ${MERFOLK}`))).toBe(
            false
        );
        const { spec } = specFromState(state, { mySeatId: botId });
        const rebuilt = buildStateFromScenario(state, spec);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(live);
    });

    it("an exhaust ability on the stack lowers: its item, cloned before the exhaust was recorded, is not drift from its source (CR 702.177a)", () => {
        const { state, botId } = combatBoard();
        const activate = enumerateMoves(state, botId).find(
            (move) => describeMove(move, state) === `activate ${MERFOLK} (X=0)`
        );
        if (!activate) throw new Error("no exhaust activation on offer");
        applyMoveInSearch(state, botId, activate);
        expect(state.stack).toHaveLength(1);
        expect(named(state, MERFOLK).exhaustedAbilities).toEqual([
            "mindspring-merfolk-ability",
        ]);
        expect(state.stack[0].exhaustedAbilities).toBeUndefined();

        const { spec, stackBlockers } = specFromState(state, {
            mySeatId: botId,
        });
        expect(stackBlockers).toEqual([]);
        expect(spec.stack).toHaveLength(1);
        const rebuilt = buildStateFromScenario(state, spec);
        expect(named(rebuilt, MERFOLK).exhaustedAbilities).toEqual([
            "mindspring-merfolk-ability",
        ]);
        expect(rebuilt.stack).toHaveLength(1);
    });

    it.each(SCENARIO_CARD_HISTORY_REF_KEYS)(
        "`%s` survives specFromState → buildStateFromScenario as the same objects, in order, candidates unchanged",
        (field) => {
            const { state, botId } = combatBoard();
            const sengir = named(state, SENGIR);
            // Two objects, the second in a graveyard: a source that has since
            // left the battlefield is still named where it now is.
            const bolt = state.players[0].hand.find(
                (c) => cardNameOf(c) === "Lightning Bolt"
            )!;
            state.players[0].hand.splice(
                state.players[0].hand.indexOf(bolt),
                1
            );
            state.players[0].graveyard.push(bolt);
            sengir[field] = [named(state, MERFOLK).id, bolt.id];
            const live = describedMoves(state, botId);

            const { spec, notCaptured } = specFromState(state, {
                mySeatId: botId,
            });
            expect(notCaptured.map((n) => n.field)).not.toContain(field);
            expect(
                spec.cards.find((c) => c.name === SENGIR)?.history?.[field]
            ).toEqual([
                { zone: "battlefield", name: MERFOLK, seat: "me" },
                { zone: "graveyard", name: "Lightning Bolt", seat: "me" },
            ]);

            const rebuilt = buildStateFromScenario(state, spec);
            expect(namesOf(rebuilt, named(rebuilt, SENGIR)[field])).toEqual([
                MERFOLK,
                "Lightning Bolt",
            ]);
            expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
                live
            );
        }
    );

    it("a reference to an object the spec cannot place is reported in dropped, and the rest of the list survives", () => {
        const { state, botId } = combatBoard();
        const sengir = named(state, SENGIR);
        const libraryCard = state.players[1].library[0];
        const bodyguard = named(state, BODYGUARD);
        bodyguard.damagedBySources = [libraryCard.id, sengir.id, "gone"];

        const { spec, dropped } = specFromState(state, { mySeatId: botId });
        expect(
            spec.cards.find((c) => c.name === BODYGUARD)?.history
                ?.damagedBySources
        ).toEqual([{ zone: "battlefield", name: SENGIR, seat: "me" }]);
        expect(dropped.filter((d) => d.includes("damagedBySources"))).toEqual([
            `${BODYGUARD} (opp): 2 of its damagedBySources entries name an object in no zone the scenario spec can place (a resolved trigger's own item, a token that ceased to exist, a library card, a face-down or hidden card, an object on the stack) — not lowered`,
        ]);
    });

    it("a token keeps its history through the token placement path", () => {
        const { state, botId } = combatBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        spec.cards.push({
            name: "Saproling",
            owner: "me",
            token: true,
            history: {
                dealtDamageToOpponentThisTurn: true,
                damagedPermanentsThisGame: [
                    { zone: "battlefield", name: BODYGUARD, seat: "opp" },
                ],
            },
        });
        const rebuilt = buildStateFromScenario(state, spec);
        const token = rebuilt.players[0].battlefield.find((c) => c.isToken)!;
        expect(token.dealtDamageToOpponentThisTurn).toBe(true);
        expect(namesOf(rebuilt, token.damagedPermanentsThisGame)).toEqual([
            BODYGUARD,
        ]);
        const again = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        }).spec;
        expect(again.cards.find((c) => c.token)?.history).toEqual({
            dealtDamageToOpponentThisTurn: true,
            damagedPermanentsThisGame: [
                { zone: "battlefield", name: BODYGUARD, seat: "opp" },
            ],
        });
    });

    it("a reference the rebuilt board does not hold throws rather than seeding a shorter history", () => {
        const { state, botId } = combatBoard();
        const { spec } = specFromState(state, { mySeatId: botId });
        spec.cards.find((c) => c.name === SENGIR)!.history = {
            damagedBySources: [
                { zone: "graveyard", name: BODYGUARD, seat: "opp" },
            ],
        };
        expect(() => buildStateFromScenario(state, spec)).toThrow(
            /damagedBySources names "Veteran Bodyguard"/
        );
    });

    it("a new turn clears the turn-scoped history and keeps what lasts as long as the object (CR 514.2 / 702.177a)", () => {
        const card: ScenarioCard = {
            name: SENGIR,
            owner: "me",
            history: {
                dealtDamageToOpponentThisTurn: true,
                dealtDeathtouchDamage: true,
                triggersThisTurn: { a: 1 },
                actionsTakenThisTurn: ["a"],
                damagedBySources: [
                    { zone: "battlefield", name: BODYGUARD, seat: "opp" },
                ],
                exhaustedAbilities: ["e"],
                damagedPermanentsThisGame: [
                    { zone: "battlefield", name: BODYGUARD, seat: "opp" },
                ],
            },
        };
        clearTurnScopedHistory(card);
        expect(card.history).toEqual({
            exhaustedAbilities: ["e"],
            damagedPermanentsThisGame: [
                { zone: "battlefield", name: BODYGUARD, seat: "opp" },
            ],
        });
        const turnOnly: ScenarioCard = {
            name: SENGIR,
            owner: "me",
            history: { dealtDeathtouchDamage: true },
        };
        clearTurnScopedHistory(turnOnly);
        expect(turnOnly.history).toBeUndefined();
    });

    it("a stored row keeps every well-formed field and drops a malformed one (ADR 0044 tolerant load)", () => {
        const stored = {
            cards: [
                {
                    name: SENGIR,
                    owner: "me",
                    history: {
                        dealtDamageToOpponentThisTurn: "yes",
                        dealtDeathtouchDamage: true,
                        exhaustedAbilities: ["x", 7],
                        triggersThisTurn: { a: 2, b: "1", c: 0 },
                        damagedBySources: [
                            {
                                zone: "battlefield",
                                name: BODYGUARD,
                                seat: "opp",
                            },
                            { zone: "stack", index: 0 },
                            { zone: "library", name: BODYGUARD, seat: "opp" },
                        ],
                    },
                },
                {
                    name: BODYGUARD,
                    owner: "opp",
                    history: { actionsTakenThisTurn: [] },
                },
            ],
        };
        const [kept, emptied] = normalizeScenarioSpec(stored).cards;
        expect(kept.history).toEqual({
            dealtDeathtouchDamage: true,
            exhaustedAbilities: ["x"],
            triggersThisTurn: { a: 2 },
            damagedBySources: [
                { zone: "battlefield", name: BODYGUARD, seat: "opp" },
            ],
        });
        expect(emptied.history).toBeUndefined();
    });
});
