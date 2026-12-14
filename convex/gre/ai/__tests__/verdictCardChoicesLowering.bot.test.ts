// Issue #12469 — a Bot decision on a board holding a permanent that keeps a
// choice lowers with that choice instead of refusing `state-not-captured`.
// CR 614.12a: a replacement effect that modifies how a permanent enters makes
// its choice before the permanent enters — a card name (Pithing Needle), a
// creature type (Brass Herald), a mode — and the rebuild, which places the
// permanent rather than letting it enter, never makes it again. CR 509.1b: a
// divider's combat pile restricts blocks. CR 608.2h / 607.2a: an ability can
// capture a row for a later ability of the same card to read (Skyclave
// Apparition's exiled card), and that row names players and objects whose ids
// the rebuild reassigns.

import { describe, expect, it } from "vitest";
import { withoutUncapturedState } from "../../__tests__/withoutUncapturedState.helper";
import { buildBladeState } from "../blade/runner";
import { buildVerdictPosition, candidateMoves } from "../verdicts/candidates";
import { lowerDecision } from "../verdicts/lowering";
import { deriveRightHalfPosition } from "../verdicts/pairDerivation";
import { pairPositionDefect } from "../verdicts/pairDiff";
import { describeMove } from "../../describeMove";
import { cardNameOf } from "../../replacementOrder";
import { buildStateFromScenario, specFromState } from "../../scenarioBuilder";
import { getEffectivePower } from "../../layers";
import type { CardInstanceState, GameState } from "../../state";
import {
    SCENARIO_CARD_CHOICE_VALUE_KEYS,
    normalizeScenarioSpec,
    type ScenarioCard,
    type ScenarioCardChoices,
} from "../../../debugScenarioSpec";

const NEEDLE = "Pithing Needle";
const SORCERER = "Prodigal Sorcerer";
const HERALD = "Brass Herald";
const SKYCLAVE = "Skyclave Apparition";
const BEARS = "Grizzly Bears";
const GIANT = "Hill Giant";

/** `me`'s precombat main, with a Bolt and a Mountain beside whatever the
 *  caller adds, so the decision has more than one candidate. */
function board(cards: ScenarioCard[]): { state: GameState; botId: string } {
    const state = buildBladeState({
        label: "card-choices lowering fixture",
        spec: {
            cards: [
                { name: "Mountain", owner: "me" },
                { name: "Lightning Bolt", owner: "me", zone: "hand" },
                { name: GIANT, owner: "opp" },
                ...cards,
            ],
            phase: "PRECOMBAT_MAIN",
            activePlayer: "me",
            priority: "me",
            turn: 5,
            landCount: 0,
            libraryCount: 20,
        },
        setup: [],
        bot: "me",
        budget: { iterations: 1 },
        tier: "must",
        expect: { moves: [] },
    });
    return { state, botId: state.players[0].id };
}

function named(state: GameState, name: string): CardInstanceState {
    for (const player of state.players) {
        const found = [...player.battlefield, ...player.exile].find(
            (c) => cardNameOf(c) === name
        );
        if (found) return found;
    }
    throw new Error(`no ${name} on the board`);
}

function describedMoves(state: GameState, playerId: string): string[] {
    return candidateMoves(state, playerId)
        .map((move) => describeMove(move, state))
        .sort();
}

function lowered(state: GameState, botId: string) {
    const outcome = lowerDecision(
        withoutUncapturedState(structuredClone(state)),
        botId,
        describeMove(candidateMoves(state, botId)[0], state)
    );
    if (!outcome.ok) {
        throw new Error(`refused ${outcome.kind}: ${outcome.error}`);
    }
    return outcome.lowered.spec;
}

/** One value per verbatim field, in the engine's own shape. */
const SAMPLE: Required<
    Pick<ScenarioCardChoices, (typeof SCENARIO_CARD_CHOICE_VALUE_KEYS)[number]>
> = {
    chosenName: "Lightning Bolt",
    chosenSubtypes: ["Elf", "Goblin"],
    chosenModeId: "mode-two",
    pileLabel: "left",
};

/** CR 608.2h — the row `bindSnapshot` writes for the opponent's Grizzly
 *  Bears as Skyclave Apparition exiled it: power, toughness, controller, id,
 *  mana value, owner, permanent-card flag, types, subtypes, name. */
function bearsSnapshot(state: GameState, bears: CardInstanceState): string[] {
    const oppId = state.players[1].id;
    return [
        "2",
        "2",
        oppId,
        bears.id,
        "2",
        oppId,
        "1",
        "Creature",
        "Bear",
        BEARS,
    ];
}

function skyclaveBoard(): {
    state: GameState;
    botId: string;
    skyclave: CardInstanceState;
} {
    const { state, botId } = board([
        { name: SKYCLAVE, owner: "me" },
        { name: BEARS, owner: "opp", zone: "exile" },
    ]);
    const skyclave = named(state, SKYCLAVE);
    skyclave.capturedBindings = {
        $exiled: bearsSnapshot(state, named(state, BEARS)),
    };
    return { state, botId, skyclave };
}

describe("choices kept on a card lower (issue #12469)", () => {
    it("a Pithing Needle naming a card lowers instead of refusing, and the named card's ability stays locked on the rebuild (CR 614.12a)", () => {
        const { state, botId } = board([
            { name: SORCERER, owner: "me" },
            { name: NEEDLE, owner: "opp" },
        ]);
        named(state, NEEDLE).chosenName = SORCERER;
        const liveMoves = describedMoves(state, botId);

        const spec = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === NEEDLE);
        expect(entry?.cardChoices).toEqual({ chosenName: SORCERER });

        const rebuilt = buildVerdictPosition(spec);
        expect(named(rebuilt, NEEDLE).chosenName).toBe(SORCERER);
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );

        // The lock is what the choice decides: without it, the rebuild
        // offers the Sorcerer's ping the live position refuses.
        delete entry!.cardChoices;
        const unlocked = buildVerdictPosition(spec);
        expect(describedMoves(unlocked, unlocked.players[0].id)).not.toEqual(
            liveMoves
        );
    });

    it("a Brass Herald that chose its own type lowers instead of refusing, and its anthem pumps the same on the rebuild (CR 614.12a)", () => {
        const { state, botId } = board([{ name: HERALD, owner: "me" }]);
        named(state, HERALD).chosenSubtypes = ["Golem"];
        const livePower = getEffectivePower(state, named(state, HERALD));
        expect(livePower).toBe(3);
        const liveMoves = describedMoves(state, botId);

        const spec = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === HERALD);
        expect(entry?.cardChoices).toEqual({ chosenSubtypes: ["Golem"] });

        const rebuilt = buildVerdictPosition(spec);
        expect(named(rebuilt, HERALD).chosenSubtypes).toEqual(["Golem"]);
        expect(getEffectivePower(rebuilt, named(rebuilt, HERALD))).toBe(
            livePower
        );
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
            liveMoves
        );
    });

    it.each(SCENARIO_CARD_CHOICE_VALUE_KEYS)(
        "`%s` survives specFromState → buildStateFromScenario, candidates unchanged",
        (field) => {
            const { state, botId } = board([]);
            (named(state, GIANT) as Record<string, unknown>)[field] =
                structuredClone(SAMPLE[field]);
            const live = describedMoves(state, botId);

            const { spec, notCaptured } = specFromState(state, {
                mySeatId: botId,
            });
            expect(notCaptured.map((n) => n.field)).not.toContain(field);
            const entry = spec.cards.find((c) => c.name === GIANT);
            expect(entry?.cardChoices?.[field]).toEqual(SAMPLE[field]);

            const rebuilt = buildStateFromScenario(state, spec);
            expect(named(rebuilt, GIANT)[field]).toEqual(SAMPLE[field]);
            expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(
                live
            );
        }
    );

    it("a captured row lowers slot by slot by its binding's family and rebuilds onto the reassigned ids (CR 608.2h / 607.2a)", () => {
        const { state, botId, skyclave } = skyclaveBoard();
        const live = describedMoves(state, botId);

        const spec = lowered(state, botId);
        const entry = spec.cards.find((c) => c.name === SKYCLAVE);
        const bears = { zone: "exile", name: BEARS, seat: "opp" } as const;
        expect(entry?.cardChoices).toEqual({
            capturedBindings: [
                {
                    name: "$exiled",
                    values: [
                        { kind: "scalar", value: "2" },
                        { kind: "scalar", value: "2" },
                        { kind: "player", seat: "opp" },
                        { kind: "object", ref: bears },
                        { kind: "scalar", value: "2" },
                        { kind: "player", seat: "opp" },
                        { kind: "scalar", value: "1" },
                        { kind: "scalar", value: "Creature" },
                        { kind: "scalar", value: "Bear" },
                        { kind: "scalar", value: BEARS },
                    ],
                },
            ],
        });
        expect(skyclave.capturedBindings).toBeDefined();

        const rebuilt = buildVerdictPosition(spec);
        expect(named(rebuilt, SKYCLAVE).capturedBindings).toEqual({
            $exiled: bearsSnapshot(rebuilt, named(rebuilt, BEARS)),
        });
        expect(describedMoves(rebuilt, rebuilt.players[0].id)).toEqual(live);
    });

    it("a captured row the card's scripts do not declare, or one naming an object the spec cannot place, still refuses by name (CR 608.2h)", () => {
        const undeclared = skyclaveBoard();
        undeclared.skyclave.capturedBindings = {
            $unknown: bearsSnapshot(
                undeclared.state,
                named(undeclared.state, BEARS)
            ),
        };
        const first = specFromState(undeclared.state, {
            mySeatId: undeclared.botId,
        });
        expect(first.notCaptured.map((n) => n.field)).toContain(
            "capturedBindings"
        );
        expect(
            first.spec.cards.find((c) => c.name === SKYCLAVE)?.cardChoices
        ).toBeUndefined();

        const hidden = skyclaveBoard();
        named(hidden.state, BEARS).faceDown = true;
        const second = specFromState(hidden.state, {
            mySeatId: hidden.botId,
        });
        expect(second.notCaptured.map((n) => n.field)).toContain(
            "capturedBindings"
        );
    });

    it("a token keeps its choices through the token placement path (CR 614.12a)", () => {
        const { state, botId } = board([]);
        const { spec } = specFromState(state, { mySeatId: botId });
        spec.cards.push({
            name: "Wasp",
            owner: "me",
            token: true,
            cardChoices: { chosenName: SORCERER },
        });
        const rebuilt = buildStateFromScenario(state, spec);
        const wasp = rebuilt.players[0].battlefield.find((c) => c.isToken);
        expect(wasp?.chosenName).toBe(SORCERER);
        const again = specFromState(rebuilt, {
            mySeatId: rebuilt.players[0].id,
        }).spec;
        expect(again.cards.find((c) => c.token)?.cardChoices).toEqual({
            chosenName: SORCERER,
        });
    });

    it("a card that keeps no choice lowers no block, and a spec without one rebuilds none", () => {
        const { state, botId } = board([]);
        const { spec } = specFromState(state, { mySeatId: botId });
        expect(spec.cards.some((c) => c.cardChoices !== undefined)).toBe(false);
        const rebuilt = buildStateFromScenario(state, spec);
        for (const key of SCENARIO_CARD_CHOICE_VALUE_KEYS) {
            expect(named(rebuilt, GIANT)[key]).toBeUndefined();
        }
        expect(named(rebuilt, GIANT).capturedBindings).toBeUndefined();
    });

    it("a derived half's step past combat drops the combat pile and keeps every other choice; a step inside combat keeps it (CR 509.1b)", () => {
        const spec = {
            cards: [
                {
                    name: GIANT,
                    owner: "opp" as const,
                    cardChoices: { pileLabel: "left", chosenName: SORCERER },
                },
                {
                    name: BEARS,
                    owner: "opp" as const,
                    cardChoices: { pileLabel: "right" },
                },
            ],
            phase: "DECLARE_BLOCKERS" as const,
        };
        const anchor = { spec, seat: "me" as const };
        const half = (phase: "POSTCOMBAT_MAIN" | "COMBAT_DAMAGE") =>
            deriveRightHalfPosition(
                anchor,
                { kind: "step", detail: phase },
                { kind: "step", phase, activePlayer: "me" }
            );
        const step = (phase: "POSTCOMBAT_MAIN" | "COMBAT_DAMAGE") =>
            half(phase).spec.cards;
        // The pair check reads the dropped piles as the step's own doing,
        // not as a second difference.
        expect(
            pairPositionDefect(anchor, half("POSTCOMBAT_MAIN"), {
                kind: "step",
                detail: "past combat",
            })
        ).toBeNull();
        const [giant, bears] = step("POSTCOMBAT_MAIN");
        expect(giant.cardChoices).toEqual({ chosenName: SORCERER });
        expect(bears.cardChoices).toBeUndefined();
        expect(step("COMBAT_DAMAGE").map((c) => c.cardChoices)).toEqual(
            spec.cards.map((c) => c.cardChoices)
        );
        // Inside combat the piles still stand, so a half that lost one is a
        // second difference beside the step.
        const lost = half("COMBAT_DAMAGE");
        delete lost.spec.cards[1].cardChoices;
        expect(
            pairPositionDefect(anchor, lost, {
                kind: "step",
                detail: "inside combat",
            })
        ).not.toBeNull();
    });

    it("a stored row keeps every well-formed field and drops a malformed one (ADR 0044 tolerant load)", () => {
        const row = {
            name: "$exiled",
            values: [
                { kind: "scalar", value: "2" },
                { kind: "player", seat: "opp" },
                {
                    kind: "object",
                    ref: { zone: "exile", name: BEARS, seat: "opp" },
                },
            ],
        };
        const stored = {
            cards: [
                {
                    name: NEEDLE,
                    owner: "opp",
                    cardChoices: { ...SAMPLE, capturedBindings: [row] },
                },
                {
                    name: GIANT,
                    owner: "opp",
                    cardChoices: {
                        chosenName: 7,
                        chosenSubtypes: ["Elf"],
                        capturedBindings: [
                            { name: "$a", values: [{ kind: "scalar" }] },
                            {
                                name: "$b",
                                values: [
                                    {
                                        kind: "object",
                                        ref: { zone: "stack", index: 0 },
                                    },
                                ],
                            },
                        ],
                    },
                },
                { name: "Island", owner: "me", cardChoices: { pileLabel: 1 } },
            ],
        };
        const [kept, partial, emptied] = normalizeScenarioSpec(stored).cards;
        expect(kept.cardChoices).toEqual({
            ...SAMPLE,
            capturedBindings: [row],
        });
        // A non-string name and a row with a malformed slot (a scalar with no
        // value, a stack reference) are dropped; the type list is kept.
        expect(partial.cardChoices).toEqual({ chosenSubtypes: ["Elf"] });
        expect(emptied.cardChoices).toBeUndefined();
    });
});
