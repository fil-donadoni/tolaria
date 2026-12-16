// "When the chosen color isn't the most common color among nontoken permanents
// the chosen player controls or is tied for most common, sacrifice this
// enchantment" — a `state` head whose state compares the chosen colour's tally
// with the other four (ADR 0182 §3).
//
// CR 603.8 — a state trigger: it triggers whenever the state holds. The tally
// reads the chosen player's battlefield (`chosenPlayerId`, CR 614.12a), each
// permanent counting for every colour it is (CR 105.2); "nontoken" is the
// filter's `isToken: false` (CR 111.1). Each case drives the printed card:
// `collectStateTriggers` probes the expanded descriptor, `resolveTopOfStack`
// runs its body.

import { describe, expect, it } from "vitest";
import { collectStateTriggers } from "../../gre/triggers";
import { resolveTopOfStack, type CardInstanceState } from "../../gre/state";
import { getCardByName } from "../index";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const CALL_ID = getCardByName("Call to Arms")!.id;
const RED_ID = getCardByName("Mijae Djinn")!.id;
const BLUE_ID = getCardByName("Flying Men")!.id;
/** Blue, black and red (CR 105.2b). */
const GOLD_ID = getCardByName("Nicol Bolas")!.id;
const LAND_ID = getCardByName("Island")!.id;

/** Call to Arms on p1's side, red chosen, p2 the chosen player unless the
 *  options say otherwise; `theirs` / `mine` seed the two battlefields. */
function board(
    theirs: CardInstanceState[],
    opts: {
        mine?: CardInstanceState[];
        player?: string | null;
        color?: string | null;
    } = {}
) {
    const player = opts.player === undefined ? "p2" : opts.player;
    const color = opts.color === undefined ? "R" : opts.color;
    const call = makeInstance(CALL_ID, {
        id: "call",
        controllerId: "p1",
        ...(color !== null ? { chosenModeId: color } : {}),
        ...(player !== null ? { chosenPlayerId: player } : {}),
    });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [call, ...(opts.mine ?? [])] }),
            makePlayer("p2", { battlefield: theirs }),
        ],
    });
}

const perm = (
    cardId: string,
    id: string,
    extra: Partial<CardInstanceState> = {}
) => makeInstance(cardId, { id, controllerId: "p2", ownerId: "p2", ...extra });

const red = (id: string, extra?: Partial<CardInstanceState>) =>
    perm(RED_ID, id, extra);
const blue = (id: string, extra?: Partial<CardInstanceState>) =>
    perm(BLUE_ID, id, extra);

const fires = (state: ReturnType<typeof board>) =>
    collectStateTriggers(state).filter(
        (item) => item.triggerSourceId === "call"
    ).length;

const callSurvives = (state: ReturnType<typeof board>) =>
    state.players[0].battlefield.some((c) => c.id === "call");

describe("chosen color isn't the most common color, or is tied (CR 603.8)", () => {
    it("does not trigger while the chosen color is strictly the most common", () => {
        expect(fires(board([red("r1"), red("r2"), blue("u1")]))).toBe(0);
    });

    it("triggers when the chosen color is tied for most common, and the sacrifice resolves", () => {
        const state = board([red("r1"), blue("u1")]);
        state.stack.push(...collectStateTriggers(state));
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        expect(callSurvives(state)).toBe(false);
    });

    it("triggers when another color outnumbers the chosen one", () => {
        expect(fires(board([red("r1"), blue("u1"), blue("u2")]))).toBe(1);
    });

    it("triggers when the chosen player controls no colored permanent: every color is tied at none", () => {
        expect(fires(board([]))).toBe(1);
        expect(fires(board([perm(LAND_ID, "land")]))).toBe(1);
    });

    it("a multicolored permanent counts for each of its colors (CR 105.2)", () => {
        // Blue, black and red one each: red is tied; one more red breaks it.
        expect(fires(board([perm(GOLD_ID, "gold")]))).toBe(1);
        expect(fires(board([perm(GOLD_ID, "gold"), red("r1")]))).toBe(0);
    });

    it("tokens count for no color (CR 111.1)", () => {
        expect(fires(board([red("r1"), blue("u1", { isToken: true })]))).toBe(
            0
        );
        expect(fires(board([red("r1", { isToken: true })]))).toBe(1);
    });

    it("reads each permanent's current color, not its mana cost (CR 613.1e)", () => {
        expect(
            fires(board([red("r1"), red("r2", { colorOverride: ["U"] })]))
        ).toBe(1);
    });

    it("reads the CHOSEN player's side only, whoever that is", () => {
        const mine = [red("m1", { controllerId: "p1", ownerId: "p1" })];
        // p1's red permanent neither helps nor hurts p2's tally…
        expect(fires(board([], { mine }))).toBe(1);
        // …and with p1 chosen, p2's blue ones do not outnumber it. Call to
        // Arms itself is white: one white, two red.
        expect(
            fires(
                board([blue("u1"), blue("u2"), blue("u3")], {
                    mine: [
                        ...mine,
                        red("m2", { controllerId: "p1", ownerId: "p1" }),
                    ],
                    player: "p1",
                })
            )
        ).toBe(0);
    });

    it("fails closed with no chosen player or no chosen color recorded", () => {
        expect(fires(board([], { player: null }))).toBe(0);
        expect(fires(board([], { color: null }))).toBe(0);
    });
});
