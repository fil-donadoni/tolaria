// "When the chosen player controls no nontoken permanents of the chosen color,
// sacrifice Jihad" — a `state` head whose `controls` count reads the player and
// the colour the source chose as it entered (ADR 0182 §3).
//
// CR 603.8 — a state trigger: it triggers whenever the state holds, and
// nothing re-checks that state as it resolves. The count reads the chosen player's battlefield
// (`chosenPlayerId`, CR 614.12a) and a filter matching the chosen colour
// (`chosenModeId`, CR 105.4); "nontoken" is the filter's `isToken: false`
// (CR 111.1). Each case drives the printed card: `collectStateTriggers` probes
// the expanded descriptor, `resolveTopOfStack` resolves it.

import { describe, expect, it } from "vitest";
import { collectStateTriggers } from "../../gre/triggers";
import { resolveTopOfStack, type CardInstanceState } from "../../gre/state";
import { getCardByName } from "../index";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const JIHAD_ID = getCardByName("Jihad")!.id;
const RED_ID = getCardByName("Mijae Djinn")!.id;
const BLUE_ID = getCardByName("Flying Men")!.id;

/** Jihad on p1's side, red chosen, p2 the chosen player unless `chosen`
 *  says otherwise; `theirs` / `mine` seed the two battlefields. */
function board(
    theirs: CardInstanceState[],
    opts: { mine?: CardInstanceState[]; chosen?: string | null } = {}
) {
    const chosen = opts.chosen === undefined ? "p2" : opts.chosen;
    const jihad = makeInstance(JIHAD_ID, {
        id: "jihad",
        controllerId: "p1",
        chosenModeId: "R",
        ...(chosen !== null ? { chosenPlayerId: chosen } : {}),
    });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [jihad, ...(opts.mine ?? [])] }),
            makePlayer("p2", { battlefield: theirs }),
        ],
    });
}

const red = (id: string, extra: Partial<CardInstanceState> = {}) =>
    makeInstance(RED_ID, { id, controllerId: "p2", ownerId: "p2", ...extra });

const fires = (state: ReturnType<typeof board>) =>
    collectStateTriggers(state).filter(
        (item) => item.triggerSourceId === "jihad"
    ).length;

const jihadSurvives = (state: ReturnType<typeof board>) =>
    state.players[0].battlefield.some((c) => c.id === "jihad");

describe("chosen player controls no nontoken permanents of the chosen color (CR 603.8)", () => {
    it("does not trigger while the chosen player controls a nontoken permanent of the chosen color", () => {
        expect(fires(board([red("red")]))).toBe(0);
    });

    it("triggers when the chosen player controls none, and the sacrifice resolves", () => {
        const state = board([
            makeInstance(BLUE_ID, { id: "blue", controllerId: "p2" }),
        ]);
        state.stack.push(...collectStateTriggers(state));
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        expect(jihadSurvives(state)).toBe(false);
    });

    it("a token of the chosen color does not count (CR 111.1)", () => {
        expect(fires(board([red("red-token", { isToken: true })]))).toBe(1);
    });

    it("reads the CHOSEN player's side: the controller's own permanent of the color does not count", () => {
        expect(
            fires(
                board([], {
                    mine: [red("mine", { controllerId: "p1", ownerId: "p1" })],
                })
            )
        ).toBe(1);
    });

    it("reads the chosen player, not every opponent: with p1 chosen, p2's red permanent does not count", () => {
        expect(fires(board([red("red")], { chosen: "p1" }))).toBe(1);
    });

    it("fails closed with no chosen player recorded", () => {
        expect(fires(board([], { chosen: null }))).toBe(0);
    });

    it("resolves even when the state stopped holding on the stack (CR 603.8)", () => {
        const state = board([]);
        state.stack.push(...collectStateTriggers(state));
        expect(state.stack).toHaveLength(1);
        state.players[1].battlefield.push(red("late-red"));
        resolveTopOfStack(state);
        expect(jihadSurvives(state)).toBe(false);
    });
});
