// The Bot's EXILE scan (CR 113.6b / 602.2): an activated ability GRANTED to a
// card in exile and opting in with `activateFromExile` (Q, Stacking the Deck)
// is a move the Bot can see. `enumerateMoves` scans the battlefield, the
// graveyard and the hand; without the exile loop the Bot is structurally blind
// to the ability — no bad evaluation, no move.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { preloadDefinitions } from "../../cards";
import { qStackingTheDeck } from "../../cards/sets/trk/red.cards";
import { enumerateMoves, onlyPassIsLegal } from "../moves";
import type { GameState } from "../state";

const q = qStackingTheDeck();
preloadDefinitions([q]);
const ABILITY = "q-stacking-the-deck-copy";
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const FOREST = "6f1c8cb0-38eb-408b-94e8-16db83999b3b";

function board(opts: {
    activePlayerId?: string;
    hand?: boolean;
    granted?: boolean;
}): GameState {
    return makeState({
        phase: "PRECOMBAT_MAIN",
        activePlayerId: opts.activePlayerId ?? "p1",
        priorityPlayerId: "p1",
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(FOREST, { id: "f1", controllerId: "p1" }),
                    makeInstance(FOREST, { id: "f2", controllerId: "p1" }),
                ],
                hand:
                    opts.hand === false
                        ? []
                        : [
                              makeInstance(BEARS, {
                                  id: "hand-card",
                                  zone: "hand",
                              }),
                          ],
                exile: [
                    makeInstance(BEARS, {
                        id: "exiled",
                        zone: "exile",
                        controllerId: "p1",
                        ownerId: "p1",
                        ...(opts.granted === false
                            ? {}
                            : {
                                  grantedActivatedAbilities: [
                                      {
                                          sourceCardId: q.id,
                                          abilityId: ABILITY,
                                          seq: 1,
                                      },
                                  ],
                              }),
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

const exileActivations = (state: GameState) =>
    enumerateMoves(state, "p1").filter(
        (m) => m.kind === "activate-ability" && m.cardInstanceId === "exiled"
    );

describe("enumerateMoves — an ability granted to an exiled card (CR 113.6b, CR 602.2)", () => {
    it("offers the activation on the owner's turn with a card to exile", () => {
        expect(exileActivations(board({}))).toHaveLength(1);
    });

    it('offers nothing on the opponent\'s turn ("only during your turn")', () => {
        expect(exileActivations(board({ activePlayerId: "p2" }))).toHaveLength(
            0
        );
    });

    it("offers nothing when the hand cannot pay the exile cost", () => {
        expect(exileActivations(board({ hand: false }))).toHaveLength(0);
    });

    it("offers nothing for an exiled card that was never granted the ability", () => {
        expect(exileActivations(board({ granted: false }))).toHaveLength(0);
    });

    it("`onlyPassIsLegal` never proves a forced pass past an exile-source ability", () => {
        // An empty hand: nothing else the player could do, so the grant alone
        // decides the answer (the probe is conservative — it need not prove
        // the cost payable).
        expect(onlyPassIsLegal(board({ hand: false }), "p1")).toBe(false);
        expect(
            onlyPassIsLegal(board({ hand: false, granted: false }), "p1")
        ).toBe(true);
    });
});
