// Stronghold Gambit (nem/red.cards.ts) — CR 101.4 / 101.4a hidden simultaneous
// choice, CR 701.20a reveal, CR 202.3 lowest mana value among creature cards.
import { describe, it, expect } from "vitest";
import { resolveTopOfStack, type GameState } from "../../../../gre/state";
import { applyPendingChoiceSubmit } from "../../../../gre/pendingChoiceSubmit";
import { projectPublicState } from "../../../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import { getDefinition, preloadDefinitions } from "../../../index";
import { strongholdGambit } from "../red.cards";

const GAMBIT = "0d18050e-9aad-471e-a6ae-66e5fa2bbb6f";
preloadDefinitions([strongholdGambit()]);

const SEAL = "37eaf1f6-4bdc-4669-9a15-50b65e016ccf"; // Enchantment, MV 1
const ARC_MAGE = "62982dab-4c27-45b3-9740-38fec3df7226"; // Creature, MV 3
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870"; // Creature, MV 2

function submit(state: GameState, playerId: string, cardId: string): void {
    const head = state.pendingChoices![0];
    expect(head.playerId).toBe(playerId);
    applyPendingChoiceSubmit(state, {
        playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: [cardId],
    });
}

/** p1 casts the Gambit holding `mine`; p2 holds `theirs`; both pick it. */
function play(mine: string, theirs: string) {
    const a = makeInstance(mine, {
        id: "a",
        ownerId: "p1",
        controllerId: "p1",
    });
    const b = makeInstance(theirs, {
        id: "b",
        ownerId: "p2",
        controllerId: "p2",
    });
    const state = makeState({
        players: [
            makePlayer("p1", { hand: [{ ...a, zone: "hand" }] }),
            makePlayer("p2", { hand: [{ ...b, zone: "hand" }] }),
        ],
    });
    pushSpell(state, GAMBIT, "p1");
    resolveTopOfStack(state);
    submit(state, "p1", "a");
    submit(state, "p2", "b");
    return state;
}

const onField = (s: GameState, i: number) =>
    s.players[i].battlefield.map((c) => c.id);
const inHand = (s: GameState, i: number) => s.players[i].hand.map((c) => c.id);

const WARDEN = getDefinition("d96266b3-a7cb-40ce-a328-ac13719fe5f0").id; // Creature, MV 1, "another creature enters"

describe("Stronghold Gambit (CR 101.4, 701.20a, 202.3)", () => {
    it("puts only the lower-mana-value creature onto the battlefield", () => {
        const s = play(BEARS, ARC_MAGE);
        expect(onField(s, 0)).toEqual(["a"]);
        expect(inHand(s, 1)).toEqual(["b"]);
    });

    it("works when the opponent holds the lower one", () => {
        const s = play(ARC_MAGE, BEARS);
        expect(onField(s, 1)).toEqual(["b"]);
        expect(inHand(s, 0)).toEqual(["a"]);
    });

    it("a tie puts both creature cards onto the battlefield", () => {
        const s = play(BEARS, BEARS);
        expect(onField(s, 0)).toEqual(["a"]);
        expect(onField(s, 1)).toEqual(["b"]);
    });

    it("a noncreature pick never competes: the lone creature enters", () => {
        const s = play(SEAL, ARC_MAGE);
        expect(onField(s, 1)).toEqual(["b"]);
        expect(onField(s, 0)).toEqual([]);
        expect(inHand(s, 0)).toEqual(["a"]);
        const t = play(ARC_MAGE, SEAL);
        expect(onField(t, 0)).toEqual(["a"]);
    });

    it("no creature card revealed: nothing enters", () => {
        const s = play(SEAL, SEAL);
        expect(onField(s, 0)).toEqual([]);
        expect(onField(s, 1)).toEqual([]);
    });

    it("a tie enters at once: each newcomer sees the other (CR 603.6a)", () => {
        const s = play(WARDEN, WARDEN);
        for (let i = 0; i < 4 && s.stack.length > 0; i++) resolveTopOfStack(s);
        expect(s.stack).toEqual([]);
        expect(s.players.map((p) => p.life)).toEqual([21, 21]);
    });

    it("a player with an empty hand reveals nothing; the other's creature enters (CR 609.3)", () => {
        for (const holder of [0, 1]) {
            const id = `p${holder + 1}`;
            const card = makeInstance(BEARS, {
                id: "only",
                ownerId: id,
                controllerId: id,
                zone: "hand",
            });
            const state = makeState({
                players: [
                    makePlayer("p1", { hand: holder === 0 ? [card] : [] }),
                    makePlayer("p2", { hand: holder === 1 ? [card] : [] }),
                ],
            });
            pushSpell(state, GAMBIT, "p1");
            resolveTopOfStack(state);
            submit(state, id, "only");
            expect(state.pendingChoices ?? []).toEqual([]);
            expect(onField(state, holder)).toEqual(["only"]);
            expect(onField(state, 1 - holder)).toEqual([]);
        }
    });

    it("keeps p1's pick hidden until both have chosen, then shows both", () => {
        const a = makeInstance(BEARS, { id: "a", ownerId: "p1" });
        const b = makeInstance(SEAL, { id: "b", ownerId: "p2" });
        const state = makeState({
            players: [
                makePlayer("p1", { hand: [{ ...a, zone: "hand" }] }),
                makePlayer("p2", { hand: [{ ...b, zone: "hand" }] }),
            ],
        });
        pushSpell(state, GAMBIT, "p1");
        resolveTopOfStack(state);
        submit(state, "p1", "a");
        // p2 is now choosing: p1's pick is not revealed to them.
        const before = projectPublicState(state, 1, "p2");
        expect(before.players[0].hand).toEqual([null]);
        expect(JSON.stringify(before.stack)).not.toContain('["a"]');
        submit(state, "p2", "b");
        // The Bears entered; the Seal, no creature, stays in hand and was
        // revealed to the opponent.
        const after = projectPublicState(state, 1, "p1");
        expect(after.players[1].hand[0]).not.toBeNull();
    });
});
