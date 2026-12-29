// CR 121.3 / 121.3a / 121.2b — "you may draw" under an effect that says the
// player can't draw: the draw can't be chosen, so it is not offered and counts
// as a no. An empty library does not stop the choice (issue #15194).

import { describe, it, expect } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { EffectOp, EffectPlayerRef, EffectValue } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { applyMayPaySubmit } from "../pendingChoiceSubmit";
import { canDrawCards } from "../replacements";
import { resolveTopOfStack, type GameState } from "../state";

const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const NARSET = "8c39f9b4-02b9-4d44-b8d6-4fd02ebbb0c5";
const HULLBREACHER = "4df8aabc-7fcb-4b7b-980b-18f499e6c170";

type Seat = {
    /** Cards already drawn this turn. */
    drawn?: number;
    library?: number;
    hand?: number;
    battlefield?: string[];
};

function seat(id: string, s: Seat) {
    const cards = (zone: "library" | "hand" | "battlefield", ids: string[]) =>
        ids.map((cardId, i) =>
            makeInstance(cardId, {
                id: `${id}-${zone}${i}`,
                controllerId: id,
                ownerId: id,
                zone,
            })
        );
    return makePlayer(id, {
        drawnThisTurn: Array.from(
            { length: s.drawn ?? 0 },
            (_, i) => `${id}-drawn${i}`
        ),
        library: cards("library", Array<string>(s.library ?? 3).fill(BEARS)),
        hand: cards("hand", Array<string>(s.hand ?? 0).fill(BEARS)),
        battlefield: cards("battlefield", s.battlefield ?? []),
    });
}

function board(p1: Seat, p2: Seat): GameState {
    return makeState({ players: [seat("p1", p1), seat("p2", p2)] });
}

/** Resolves "<chooser> may [have <drawer>] draw N. If they do, <chooser>
 *  discards a card. If they don't, p1 loses 1 life." for p1. */
function resolveOffer(
    state: GameState,
    opts: {
        chooser?: EffectPlayerRef;
        drawer?: EffectPlayerRef;
        count?: EffectValue;
    } = {}
) {
    const chooser = opts.chooser ?? "controller";
    const effects: EffectOp[] = [
        { op: "mayPay", player: chooser, prompt: "Draw?", bind: "$may" },
        {
            op: "if",
            predicate: { binding: "$may" },
            then: [
                {
                    op: "draw",
                    player: opts.drawer ?? "controller",
                    count: opts.count ?? 1,
                },
                {
                    op: "choice",
                    kind: "discard-hand",
                    player: chooser,
                    zone: "hand",
                    count: 1,
                    prompt: "Discard a card.",
                    bind: "$discard",
                },
                {
                    op: "discard",
                    player: chooser,
                    cards: { ref: "$discard" },
                },
            ],
            else: [{ op: "loseLife", player: "controller", amount: 1 }],
        },
    ];
    const id = `test-optional-draw-${JSON.stringify(opts)}`;
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Sorcery"],
        effects,
    });
    pushSpell(state, id, "p1");
    resolveTopOfStack(state);
}

/** The offer counted as a no: nothing asked, drawn or discarded. */
function expectNotOffered(state: GameState) {
    expect(state.pendingChoices ?? []).toHaveLength(0);
    expect(projectPublicState(state, 1, "p1").pendingChoices ?? []).toEqual([]);
    expect(state.stack).toHaveLength(0);
    expect(state.players[0].life).toBe(19);
}

function expectOffered(state: GameState, playerId = "p1") {
    expect(state.pendingChoices).toHaveLength(1);
    expect(state.pendingChoices![0]).toMatchObject({
        kind: "may-pay",
        playerId,
    });
}

describe("optional draw under a draw limit (CR 121.3)", () => {
    it("a player who can't draw is not offered the draw, and nothing follows", () => {
        const state = board({ drawn: 1, hand: 1 }, { battlefield: [NARSET] });
        resolveOffer(state);
        expectNotOffered(state);
        expect(state.players[0].library).toHaveLength(3);
        expect(state.players[0].hand).toHaveLength(1);
    });

    it("the first draw of the turn is offered, drawn, and the discard asked for", () => {
        const state = board({ hand: 1 }, { battlefield: [NARSET] });
        resolveOffer(state);
        expectOffered(state);
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        // The limit is reached by the offer's own draw: the answer stands.
        expect(state.players[0].hand).toHaveLength(2);
        expect(state.pendingChoices![0].kind).toBe("discard-hand");
    });

    it("the limit's own controller is offered the draw", () => {
        const state = board({ drawn: 1, battlefield: [NARSET] }, {});
        resolveOffer(state);
        expectOffered(state);
    });
});

describe("optional draw of several cards (CR 121.2b)", () => {
    it("can't be chosen under a one-card limit with no card drawn yet", () => {
        const state = board({}, { battlefield: [NARSET] });
        resolveOffer(state, { count: 2 });
        expectNotOffered(state);
        expect(state.players[0].library).toHaveLength(3);
    });

    it("is offered with no limit", () => {
        const state = board({ drawn: 1 }, {});
        resolveOffer(state, { count: 2 });
        expectOffered(state);
    });
});

describe("what does not stop the choice (CR 121.3)", () => {
    it("an empty library", () => {
        const state = board({ library: 0 }, {});
        resolveOffer(state);
        expectOffered(state);
    });

    it("an empty library beside a limit not yet reached", () => {
        const state = board({ library: 0 }, { battlefield: [NARSET] });
        resolveOffer(state);
        expectOffered(state);
    });

    it("an effect that replaces the draw", () => {
        const state = board({ drawn: 1 }, { battlefield: [HULLBREACHER] });
        resolveOffer(state);
        expectOffered(state);
    });
});

describe("a choice about another player's draw (CR 121.3a)", () => {
    it("reads the drawing player's limit, not the chooser's", () => {
        const state = board({ drawn: 1 }, { battlefield: [NARSET] });
        resolveOffer(state, { chooser: "opponent" });
        expectNotOffered(state);
    });

    it("the chooser's own limit does not stop it", () => {
        const state = board({ battlefield: [NARSET] }, { drawn: 1 });
        resolveOffer(state, { chooser: "opponent" });
        expectOffered(state, "p2");
    });
});

describe("canDrawCards", () => {
    it("reads each individual draw against the limit", () => {
        const state = board({}, { battlefield: [NARSET] });
        expect(canDrawCards(state, "p1", 0)).toBe(true);
        expect(canDrawCards(state, "p1", 1)).toBe(true);
        expect(canDrawCards(state, "p1", 2)).toBe(false);
        expect(canDrawCards(state, "p2", 2)).toBe(true);
    });
});
