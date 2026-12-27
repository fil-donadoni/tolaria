// The `case` layout (CR 720.3 / 702.169, issue #14349): "To solve" and
// "Solved" are SECTIONS, not lines.
//
//  1. GOLDEN — Case of the Uneaten Feast's real Oracle row, whole.
//  2. SECTIONS — each kind of "Solved" ability keeps its own slot.
//  3. REFUSALS — a card is refused whole, never truncated; the neighbours of
//     the mass graveyard cast grant stay unread.
//  4. THE ENGINE — the compiled Case, solved at the real end step and
//     sacrificed through the real activation path.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { activateAbilityOnState } from "../../game";
import { projectPublicState } from "../../gameProjections";
import { refreshExpectedInput } from "../../gre/expectedInput";
import { advancePhase, finalizeCleanup } from "../../gre/phases";
import {
    addCounterToCard,
    becomeSolvedOnCard,
    resolveTopOfStack,
    type GameState,
} from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { oracleCard } from "./oracle.fixture";

const ENTERS_LINE = "Whenever a creature you control enters, you gain 1 life.";
const REMINDER = "(If unsolved, solve at the beginning of your end step.)";
const TO_SOLVE = "To solve — You've gained 5 or more life this turn.";
const GRANT =
    'Sacrifice this Case: Creature cards in your graveyard gain "You may cast this card from your graveyard" until end of turn.';

function caseCard(lines: readonly string[], name = "Test Case") {
    return oracleCard({
        name,
        manaCost: "{W}",
        typeLine: "Enchantment — Case",
        oracleText: lines.join("\n"),
        power: undefined,
        toughness: undefined,
        layout: "case",
    });
}

const FEAST = caseCard(
    [ENTERS_LINE, `${TO_SOLVE} ${REMINDER}`, `Solved — ${GRANT}`],
    "Case of the Uneaten Feast"
);

function ready(card: ReturnType<typeof caseCard>) {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`not ready: ${JSON.stringify(outcome)}`);
    return outcome;
}

function refusals(lines: readonly string[]): string[] {
    const outcome = compileCard(caseCard(lines));
    if (outcome.state !== "unparsed")
        throw new Error(`expected a refusal, got ${outcome.state}`);
    return outcome.gaps.map((g) => g.reason);
}

const solvedOf = (ability: string) =>
    ready(caseCard([ENTERS_LINE, TO_SOLVE, `Solved — ${ability}`])).definition
        .caseSections!.solved;

const FEAST_CONDITION = {
    kind: "life-changed-this-turn",
    player: "you",
    directions: ["gained"],
    combine: "any",
    atLeast: 5,
};

describe("Case layout — golden (CR 720.3)", () => {
    it("Case of the Uneaten Feast: the top line, the condition, the solved ability", () => {
        const outcome = ready(FEAST);
        const fixture = GOLDEN_FIXTURES.find(
            (f) => f.card.name === "Case of the Uneaten Feast"
        )!;
        expect(fixture.card.oracleText).toBe(FEAST.oracleText);
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(fixture.expected)
        );
        expect(outcome.opsUsed).toEqual(
            expect.arrayContaining([
                "becomeSolved",
                "gainLife",
                "grantCastFromGraveyard",
            ])
        );
        expect(outcome.slots).toContain("solved");
    });
});

describe("Case layout — what a Solved line holds (CR 702.169a)", () => {
    it("a static, a trigger and an activated ability each keep their slot", () => {
        expect(
            solvedOf("Creatures you control get +1/+1.").compiledStaticEffects
        ).toHaveLength(1);
        const [trigger] = solvedOf(
            "Whenever you gain life, draw a card."
        ).triggerDescriptors!;
        expect(trigger!.id).toMatch(/-solved$/);
        const [ability] = solvedOf("{T}: Draw a card.").activatedAbilities!;
        expect(ability!.id).toMatch(/-solved$/);
    });

    it("no reminder text after the condition reads the same", () => {
        const { definition } = ready(
            caseCard([ENTERS_LINE, TO_SOLVE, `Solved — ${GRANT}`])
        );
        expect(definition.caseSections!.toSolve.condition).toEqual(
            FEAST_CONDITION
        );
    });
});

describe("Case layout — refusals", () => {
    it("a missing, repeated or misplaced section", () => {
        const solved = `Solved — ${GRANT}`;
        for (const lines of [
            [ENTERS_LINE],
            [ENTERS_LINE, TO_SOLVE],
            [ENTERS_LINE, solved],
            [ENTERS_LINE, solved, TO_SOLVE],
            [TO_SOLVE, TO_SOLVE, solved],
            [TO_SOLVE, solved, solved],
            [TO_SOLVE, solved, ENTERS_LINE],
        ]) {
            const [reason] = refusals(lines);
            expect(reason).toContain("(CR 720.3)");
        }
    });

    it("an unread condition refuses the card and names the condition", () => {
        const outcome = compileCard(
            caseCard([
                ENTERS_LINE,
                `To solve — The moon is full. ${REMINDER}`,
                `Solved — ${GRANT}`,
            ])
        );
        if (outcome.state !== "unparsed") throw new Error(outcome.state);
        expect(outcome.gaps).toHaveLength(1);
        const [gap] = outcome.gaps;
        expect(gap!.line).toBe("To solve — The moon is full.");
        expect(gap!.fragment).toBe("the moon is full");
        expect(gap!.attribution?.slot).toBe("triggered");
    });

    it("every unread section is reported together", () => {
        expect(
            refusals([
                "Flibber the gibbet.",
                "To solve — The moon is full.",
                "Solved — Flibber the gibbet.",
            ])
        ).toHaveLength(3);
    });

    it("a Solved line with no solved gate (a keyword, a draw replacement)", () => {
        for (const ability of [
            "Flash",
            "If you would draw a card, draw two cards instead.",
        ])
            expect(
                refusals([ENTERS_LINE, TO_SOLVE, `Solved — ${ability}`])[0]
            ).toMatch(/no solved gate/);
    });

    it("the neighbours of the mass graveyard cast grant", () => {
        for (const effect of [
            'Creature cards in your graveyard gain "You may play this card from your graveyard" until end of turn.',
            'Land cards in your graveyard gain "You may cast this card from your graveyard" until end of turn.',
            'Creature cards in your graveyard gain "You may cast this card from your graveyard."',
            'Creature cards in all graveyards gain "You may cast this card from your graveyard" until end of turn.',
            'Creature cards in your graveyard gain "You may cast this card from your graveyard" until your next turn.',
        ])
            expect(
                refusals([
                    ENTERS_LINE,
                    TO_SOLVE,
                    `Solved — Sacrifice this Case: ${effect}`,
                ])
            ).not.toEqual([]);
    });
});

describe("the compiled Case in the engine", () => {
    const bears = getCardByName("Grizzly Bears");
    const forest = getCardByName("Forest");

    function withFeast<T>(run: (def: CardDefinition) => T): T {
        const def = {
            ...ready(FEAST).definition,
            id: "test-uneaten-feast",
            rarity: "uncommon",
        } as CardDefinition;
        return withTemporaryDefinition(def, () => run(def));
    }

    function board(def: CardDefinition): GameState {
        const inGraveyard = (id: string, cardId: string, owner: string) =>
            makeInstance(cardId, {
                id,
                controllerId: owner,
                ownerId: owner,
                zone: "graveyard",
            });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(def.id, {
                            id: "case",
                            controllerId: "p1",
                            ownerId: "p1",
                            staticSeq: 1,
                        }),
                        ...["f1", "f2"].map((id) =>
                            makeInstance(forest.id, {
                                id,
                                controllerId: "p1",
                                ownerId: "p1",
                            })
                        ),
                    ],
                    graveyard: [
                        inGraveyard("mine", bears.id, "p1"),
                        inGraveyard("land", forest.id, "p1"),
                    ],
                }),
                makePlayer("p2", {
                    graveyard: [inGraveyard("theirs", bears.id, "p2")],
                }),
            ],
        });
        refreshExpectedInput(state);
        return state;
    }

    /** What the owner's client may do with a graveyard card, off the wire. */
    const actions = (state: GameState, id: string) =>
        projectPublicState(state, 1, "p1").players[0].graveyard.find(
            (c) => c.id === id
        )!.legalActions ?? [];

    it("solves at the end step once 5 life was gained, and not before", () => {
        withFeast((def) => {
            for (const [gained, solved] of [
                [4, undefined],
                [5, true],
            ] as const) {
                const state = board(def);
                state.phase = "POSTCOMBAT_MAIN";
                state.lifeGainedThisTurn = { p1: gained };
                advancePhase(state);
                expect(state.phase).toBe("END_STEP");
                if (state.stack.length > 0) resolveTopOfStack(state);
                expect(state.players[0].battlefield[0]!.solved).toBe(solved);
            }
        });
    });

    it("solved: the sacrifice lets creature cards of your graveyard be cast, this turn only", () => {
        withFeast((def) => {
            const state = board(def);
            const [ability] = def.caseSections!.solved.activatedAbilities!;
            const activate = () =>
                activateAbilityOnState(state, {
                    playerId: "p1",
                    cardInstanceId: "case",
                    abilityId: ability!.id,
                });
            expect(activate).toThrow(/cannot be activated/);
            becomeSolvedOnCard(state, state.players[0].battlefield[0]!);
            activate();
            expect(state.players[0].battlefield.map((c) => c.id)).toEqual([
                "f1",
                "f2",
            ]);
            expect(actions(state, "mine")).not.toContain("cast");
            resolveTopOfStack(state);
            state.priorityPlayerId = "p1";
            refreshExpectedInput(state);

            expect(actions(state, "mine")).toContain("cast");
            // CR 305.1 — a cast permission is no permission to play a land.
            expect(actions(state, "land")).toEqual([]);
            const theirs = state.players[1].graveyard[0]!;
            expect(theirs.castableFromGraveyardBy).toBeUndefined();
            // CR 611.2c — a creature card that arrives later has no permission.
            state.players[0].graveyard.push(
                makeInstance(bears.id, {
                    id: "late",
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "graveyard",
                })
            );
            expect(actions(state, "late")).not.toContain("cast");

            // CR 514.2 — "until end of turn".
            state.phase = "CLEANUP";
            finalizeCleanup(state);
            state.phase = "PRECOMBAT_MAIN";
            expect(actions(state, "mine")).not.toContain("cast");
        });
    });

    function withSolved(ability: string, run: (state: GameState) => void) {
        const def = {
            ...ready(caseCard([ENTERS_LINE, TO_SOLVE, `Solved — ${ability}`]))
                .definition,
            id: "test-solved-section",
            rarity: "uncommon",
        } as CardDefinition;
        withTemporaryDefinition(def, () => run(board(def)));
    }
    const solve = (state: GameState) =>
        becomeSolvedOnCard(state, state.players[0].battlefield[0]!);

    it("CR 614.1a — a Solved replacement applies only while the Case is solved", () => {
        withSolved(
            "If one or more +1/+1 counters would be put on a creature you control, that many plus one +1/+1 counters are put on it instead.",
            (state) => {
                const creature = makeInstance(bears.id, {
                    id: "bears",
                    controllerId: "p1",
                    ownerId: "p1",
                });
                state.players[0].battlefield.push(creature);
                addCounterToCard(state, creature, "+1/+1", 1, "p1");
                expect(creature.counters?.["+1/+1"]).toBe(1);
                solve(state);
                addCounterToCard(state, creature, "+1/+1", 1, "p1");
                expect(creature.counters?.["+1/+1"]).toBe(3);
            }
        );
    });

    it("CR 401.5 — a Solved look reaches only its controller, only while solved (wire)", () => {
        withSolved(
            "You may look at the top card of your library any time.",
            (state) => {
                state.players[0].library = [
                    makeInstance(forest.id, { id: "top" }),
                ];
                const known = (viewer: string) =>
                    projectPublicState(state, 1, viewer).players[0].library
                        .known.length;
                expect(known("p1")).toBe(0);
                solve(state);
                expect(known("p1")).toBe(1);
                expect(known("p2")).toBe(0);
            }
        );
    });
});
