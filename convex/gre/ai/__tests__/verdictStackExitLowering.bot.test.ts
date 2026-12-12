// CR 608.2n / 701.6a — a Bot decision taken after a spell left the stack lowers
// instead of refusing `state-not-captured`. Two halves of one leak:
//
//  - the cast spell's graveyard record (`castSpellInGraveyard`), stamped as an
//    instant or sorcery reaches its graveyard and read by the evaluator's
//    mana-development term, is a `ScenarioCard` fact the rebuild restores;
//  - the spell's announcement (`castById`, `targets`, `chosenX`,
//    `notedManaSpent` — `StackItem` keys) no longer rides the object off the
//    stack (CR 400.7), so no public-zone card names it as live-only state.
//
// The live position is a blade-built main phase whose spells were cast and
// resolved through the real engine, so every field is in exactly the shape
// the engine leaves it.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { describeMove } from "../../describeMove";
import { evaluateBreakdown } from "../../evaluate";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import type { CardInstanceState, GameState } from "../../state";

const ANNOUNCEMENT_KEYS = [
    "castById",
    "targets",
    "chosenX",
    "notedManaSpent",
] as const;

/** A main phase where `me` bolted the opponent and cast a Walking Ballista
 *  for X = 1, both resolved, with an empty hand. The Ballista's mana value on
 *  the battlefield is 0 (CR 107.3m), so the Bolt in the graveyard is the top
 *  of the curve the three-land base is developing toward. */
function resolvedSpellsBoard(): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "stack-exit lowering fixture",
        spec: {
            cards: [
                { name: "Mountain", owner: "me" },
                { name: "Mountain", owner: "me" },
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: "Walking Ballista", owner: "me", zone: "hand" },
                { name: "Hill Giant", owner: "opp" },
            ],
            phase: "PRECOMBAT_MAIN",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [
            { kind: "cast", card: "Lightning Bolt", by: "me", target: "opp" },
            { kind: "pass", seat: "opp" },
            { kind: "cast", card: "Walking Ballista", by: "me", x: 1 },
            { kind: "pass", seat: "opp" },
        ],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, botId: state.players[0].id };
}

function publicCards(state: GameState): CardInstanceState[] {
    return state.players.flatMap((p) => [
        ...p.battlefield,
        ...p.graveyard,
        ...p.exile,
        ...p.hand,
    ]);
}

function named(cards: CardInstanceState[], name: string): CardInstanceState {
    const found = cards.find((c) => cardNameOf(c) === name);
    if (!found) throw new Error(`no ${name}`);
    return found;
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

describe("a spell that left the stack lowers (CR 608.2n / 701.6a / 400.7)", () => {
    it("no public-zone card keeps the spell's announcement once it resolved (CR 400.7)", () => {
        const { state, botId } = resolvedSpellsBoard();
        const ballista = named(
            state.players[0].battlefield,
            "Walking Ballista"
        );
        // CR 107.3m — the X an enter ability reads lives on in its typed twin.
        expect(ballista.chosenXOnCast).toBe(1);
        for (const card of publicCards(state)) {
            for (const key of ANNOUNCEMENT_KEYS) {
                expect(
                    card as Record<string, unknown>,
                    `${cardNameOf(card)}.${key}`
                ).not.toHaveProperty(key);
            }
        }
        const { notCaptured } = specFromState(state, { mySeatId: botId });
        const fields = notCaptured.map((entry) => entry.field);
        for (const key of ANNOUNCEMENT_KEYS) expect(fields).not.toContain(key);
        expect(fields).not.toContain("castSpellInGraveyard");
    });

    it("a resolved instant in the graveyard lowers: same candidates, same mana-development term (CR 608.2n)", () => {
        const { state, botId } = resolvedSpellsBoard();
        const bolt = named(state.players[0].graveyard, "Lightning Bolt");
        expect(bolt.castSpellInGraveyard).toBe(true);

        // The record is load-bearing on this board: without it the curve term
        // reads the Bolt as a card that never reached the battlefield's curve.
        const live = evaluateBreakdown(state, botId).self.manaDevelopment;
        const unstamped = structuredClone(state);
        delete named(unstamped.players[0].graveyard, "Lightning Bolt")
            .castSpellInGraveyard;
        expect(
            evaluateBreakdown(unstamped, botId).self.manaDevelopment
        ).not.toBe(live);

        const liveMoves = describedMoves(state, botId);
        const outcome = lowerDecision(
            withoutUncapturedState(state),
            botId,
            describeMove(candidateMoves(state, botId)[0], state)
        );
        if (!outcome.ok) {
            throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
        }
        const entry = outcome.lowered.spec.cards.find(
            (c) => c.name === "Lightning Bolt"
        );
        expect(entry).toMatchObject({
            zone: "graveyard",
            castSpellInGraveyard: true,
        });

        const rebuilt = buildVerdictPosition(outcome.lowered.spec);
        const rebuiltId = rebuilt.players[0].id;
        expect(
            named(rebuilt.players[0].graveyard, "Lightning Bolt")
                .castSpellInGraveyard
        ).toBe(true);
        expect(evaluateBreakdown(rebuilt, rebuiltId).self.manaDevelopment).toBe(
            live
        );
        expect(describedMoves(rebuilt, rebuiltId)).toEqual(liveMoves);
    });

    it("the record survives specFromState → buildStateFromScenario in exile, and is never invented", () => {
        // It rides the card into later zones until the card next leaves the
        // stack, so it is lowered wherever the card carries it.
        const { state, botId } = resolvedSpellsBoard();
        const me = state.players[0];
        const bolt = named(me.graveyard, "Lightning Bolt");
        me.graveyard = me.graveyard.filter((c) => c !== bolt);
        bolt.zone = "exile";
        me.exile.push(bolt);

        const { spec } = specFromState(state, { mySeatId: botId });
        expect(
            spec.cards.find((c) => c.name === "Lightning Bolt")
        ).toMatchObject({ zone: "exile", castSpellInGraveyard: true });
        expect(
            spec.cards.filter((c) => c.castSpellInGraveyard).map((c) => c.name)
        ).toEqual(["Lightning Bolt"]);

        const rebuilt = buildStateFromScenario(state, spec);
        const rebuiltMe = rebuilt.players[0];
        expect(
            named(rebuiltMe.exile, "Lightning Bolt").castSpellInGraveyard
        ).toBe(true);
        expect(
            publicCards(rebuilt)
                .filter((c) => c.castSpellInGraveyard)
                .map(cardNameOf)
        ).toEqual(["Lightning Bolt"]);
    });
});
