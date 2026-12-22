// Council of Reeds (issue #14009): the legend-rule exemption (CR 704.5j) and
// the intervening "if you've cast a noncreature spell this turn" (CR 603.4,
// CR 601.2i).
//
//  1. GRAMMAR — both clauses read, their neighbours refused.
//  2. BEHAVIOUR — the card compiled from its Oracle text, driven through the
//     real trigger scan, the real resolution and the real state-based actions.
//
// The whole Compiled Definition is pinned by the card's row of
// `grammar/fixtures.ts`.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition, GameEvent } from "../../cards/types";
import { checkStateBasedActions } from "../../gre/sba";
import { resolveTopOfStack } from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { projectPublicState } from "../../gameProjections";
import { compileCard } from "../compile";
import { conditionRule } from "../grammar/shared/condition";
import { staticSlot } from "../grammar/slots/staticSlot";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

const EXEMPTION = 'The "legend rule" doesn\'t apply to creatures you control.';
const CONDITION = "if you've cast a noncreature spell this turn";

const COUNCIL: OracleCard = {
    oracleId: "33fa949c-f29e-4a98-9381-ecfa9e5c3f6d",
    name: "Council of Reeds",
    manaCost: "{2}{U}",
    typeLine: "Legendary Creature — Human Scientist Hero",
    oracleText: `${EXEMPTION}\nAt the beginning of combat on your turn, ${CONDITION}, create a token that's a copy of Council of Reeds.`,
    power: "2",
    toughness: "2",
    layout: "normal",
};

describe("legend-rule exemption clause (CR 704.5j)", () => {
    it("reads the sentence to its subject", () => {
        const parsed = staticSlot.run(EXEMPTION, parseContext());
        expect(parsed.ok && parsed.value).toMatchObject({
            kind: "static",
            clause: {
                kind: "legend-rule-exemption",
                filter: { types: ["Creature"], controllerRelation: "you" },
            },
        });
    });

    it.each([
        'The "legend rule" doesn\'t apply.',
        'The "legend rule" doesn\'t apply to creatures.',
        'The "legend rule" doesn\'t apply to creatures your opponents control.',
        'The "legend rule" doesn\'t apply to creature tokens you control.',
        'The "legend rule" doesn\'t apply to commanders you control.',
        'The "legend rule" doesn\'t apply to creatures you control this turn.',
    ])("refuses the neighbour '%s'", (line) => {
        expect(staticSlot.run(line, parseContext()).ok).toBe(false);
    });
});

describe("noncreature-spell-cast condition (CR 603.4)", () => {
    const read = (span: string) => conditionRule.run(span, parseContext());

    it("reads the clause to a count over the controller's spells", () => {
        const parsed = read(CONDITION);
        expect(parsed.ok && parsed.value).toEqual({
            kind: "spells-cast-this-turn",
            atLeast: 1,
            excludeType: "Creature",
        });
    });

    it.each([
        "if you've cast a creature spell this turn",
        "if you've cast an instant or sorcery spell this turn",
        "if you've cast another spell this turn",
        "if you've cast two or more noncreature spells this turn",
        "if you haven't cast a noncreature spell this turn",
        "if an opponent has cast a noncreature spell this turn",
        "if you've cast a noncreature spell this game",
    ])("refuses the neighbour '%s'", (span) => {
        expect(read(span).ok).toBe(false);
    });
});

describe("Council of Reeds, compiled and played", () => {
    const outcome = compileCard(COUNCIL);
    if (outcome.state !== "ready") throw new Error(JSON.stringify(outcome));
    const definition = {
        ...outcome.definition,
        id: "test-council-of-reeds",
        rarity: "rare",
    } as CardDefinition;

    const BEGIN_COMBAT: GameEvent = {
        type: "PHASE_BEGIN",
        phase: "BEGINNING_OF_COMBAT",
        activePlayerId: "p1",
    };
    type Tally = Pick<
        ReturnType<typeof makePlayer>,
        "spellsCastThisTurn" | "spellTypesCastThisTurn"
    >;
    const board = (mine: Tally, theirs: Tally = {}) =>
        makeState({
            phase: "BEGINNING_OF_COMBAT",
            activePlayerId: "p1",
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(definition.id, {
                            id: "council",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ],
                    ...mine,
                }),
                makePlayer("p2", theirs),
            ],
        });
    const fires = (state: ReturnType<typeof board>) =>
        collectTriggers(state, [BEGIN_COMBAT]);

    it("triggers only for its controller's noncreature spell", () => {
        withTemporaryDefinition(definition, () => {
            const creature = {
                spellsCastThisTurn: 1,
                spellTypesCastThisTurn: { Creature: 1, Artifact: 1 },
            };
            const both = {
                spellsCastThisTurn: 2,
                spellTypesCastThisTurn: { Creature: 1, Instant: 1 },
            };
            expect(fires(board({}))).toHaveLength(0);
            // CR 205.2b — an artifact creature spell is a creature spell.
            expect(fires(board(creature))).toHaveLength(0);
            expect(fires(board({}, both))).toHaveLength(0);
            expect(fires(board(both))).toHaveLength(1);
        });
    });

    it("the copy and the original both stay, on the wire too", () => {
        withTemporaryDefinition(definition, () => {
            const state = board({
                spellsCastThisTurn: 1,
                spellTypesCastThisTurn: { Instant: 1 },
            });
            state.stack.push(fires(state)[0]!);
            resolveTopOfStack(state);
            checkStateBasedActions(state);
            expect(state.pendingChoices ?? []).toEqual([]);
            const mine = projectPublicState(state, 1, "p1").players[0]!;
            expect(mine.battlefield).toHaveLength(2);
            expect(
                mine.battlefield.filter((c) => c.isToken === true)
            ).toHaveLength(1);
        });
    });
});
