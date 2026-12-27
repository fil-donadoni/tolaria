// Bot reachability for Case cards (CR 720.3 / 702.169, issue #14349), on the
// synthetic Case and on the compiled Case of the Uneaten Feast:
//
//   1. REACHABLE?  `enumerateMoves` offers the "Solved" ability only while the
//      Case is solved, and the graveyard casts it then permits.
//   2. ANSWERABLE?  "To solve" and the sacrifice raise no choice.
//   3. WANTED?  Neither script is worth zero to the valuer.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../cards";
import {
    CASE_DRAW_ID,
    CASE_ID,
} from "../../cards/__tests__/caseSections.helper";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { GOLDEN_FIXTURES } from "../../oracle/grammar/fixtures";
import { dslAbilityScriptValue } from "../ai/cardScriptValue";
import { refreshExpectedInput } from "../expectedInput";
import { enumerateMoves } from "../moves";
import { applyMoveInSearch } from "../search";
import {
    becomeSolvedOnCard,
    resolveTopOfStack,
    type GameState,
} from "../state";

const FEAST = {
    ...GOLDEN_FIXTURES.find((f) => f.card.name === "Case of the Uneaten Feast")!
        .expected,
    id: "test-bot-uneaten-feast",
    rarity: "uncommon",
} as CardDefinition;
const BEARS = getCardByName("Grizzly Bears").id;
const FOREST = getCardByName("Forest").id;

function board(caseId: string, solved: boolean): GameState {
    const own = (cardId: string, id: string, extra = {}) =>
        makeInstance(cardId, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            ...extra,
        });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    own(caseId, "case", { staticSeq: 1 }),
                    own(FOREST, "f1"),
                    own(FOREST, "f2"),
                ],
                graveyard: [own(BEARS, "bears", { zone: "graveyard" })],
            }),
            makePlayer("p2"),
        ],
    });
    if (solved) becomeSolvedOnCard(state, state.players[0].battlefield[0]!);
    refreshExpectedInput(state);
    return state;
}

const activations = (state: GameState) =>
    enumerateMoves(state, "p1").flatMap((m) =>
        m.kind === "activate-ability" && m.cardInstanceId === "case" ? [m] : []
    );

describe("Case — Bot reachability (CR 702.169d)", () => {
    it("enumerates the Solved ability only while the Case is solved", () => {
        expect(activations(board(CASE_ID, false))).toEqual([]);
        expect(
            activations(board(CASE_ID, true)).map((m) => m.abilityId)
        ).toContain(CASE_DRAW_ID);
    });

    it("plays the Uneaten Feast's line: sacrifice, then cast the creature card", () => {
        withTemporaryDefinition(FEAST, () => {
            expect(activations(board(FEAST.id, false))).toEqual([]);
            const state = board(FEAST.id, true);
            const [sacrifice] = activations(state);
            expect(sacrifice!.targets).toEqual([]);
            applyMoveInSearch(state, "p1", sacrifice!);
            resolveTopOfStack(state);
            state.priorityPlayerId = "p1";
            refreshExpectedInput(state);
            const casts = enumerateMoves(state, "p1").filter(
                (m) => m.kind === "cast-spell" && m.cardInstanceId === "bears"
            );
            expect(casts.length).toBeGreaterThan(0);
        });
    });

    it("values the scripts above zero", () => {
        withTemporaryDefinition(FEAST, () => {
            expect(
                dslAbilityScriptValue(getDefinition(FEAST.id))
            ).toBeGreaterThan(0);
        });
    });
});
