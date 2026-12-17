// CR 107.3b / 601.2b (issue #2398 review round 1, findings 1 + 3) — the two
// announcement choices that are ILLEGAL on a cast off the top of the library
// whose mana cost the permission REPLACED (Bolas's Citadel) must not be
// OFFERED, not merely rejected by the mutation.
//
// Both were reachable from a legal click before this fix: with Gush on top the
// alternative-cost picker rendered "Return two Islands" and selecting it threw
// out of `announceCast` (CR 601.2b — a player can't apply two alternative
// methods of casting to one spell); with Fireball on top the cost dialog
// offered an X stepper and announcing X = 5 SUCCEEDED for zero mana and one
// life (CR 107.3b — the only legal choice for X is 0).
//
// This drives the REAL `LibraryCastButton` → `useHandCardCommit` path with the
// REAL card registry and the REAL `affordableAltCostsForCard`, so the board
// (two untapped Islands, Gush's cast condition satisfied) is what makes the
// picker offerable — the same construction the reviewer used to reach the
// throw. Only the Convex mutation binding is stubbed.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { CardInstance, Player } from "~/types/game";
import { GameContext } from "~/hooks/useGameContext";
import {
    PendingChoiceBufferContext,
    type PendingChoiceBuffer,
} from "~/hooks/usePendingChoiceBuffer";
import { getDefinition } from "@convex/cards";
import { fireball } from "@convex/cards/sets/lea/red.cards";
import { getCardByName } from "@convex/cards";
import { withTemporaryDefinition } from "@convex/cards/registry";
import {
    BLUE_ARTIFACT,
    BRAZEN_BORROWER,
    FORGE,
    INSTANTS_AND_SORCERIES,
    withDefs,
} from "@convex/gre/__tests__/libraryTopCastFilter.fixture";
import { adventureCastAltCostId } from "@convex/gre/adventure";
import { modalBackCastAltCostId } from "@convex/gre/modalBackCast";
import {
    MODAL_CREATURE_BACK_PROBE_ID,
    modalCreatureBackProbe,
} from "@convex/gre/__tests__/fixtures/modalBackProbe.fixture";
import type { CardDefinition } from "@convex/cards/types";

const noopBuffer: PendingChoiceBuffer = {
    buffer: [],
    toggle: () => {},
    clear: () => {},
    submit: () => Promise.resolve(),
    isPending: false,
    lastError: null,
    reportError: () => {},
    dismissError: () => {},
};

const playCard = vi.fn();
const announceCast = vi.fn();
vi.mock("convex/react", () => ({
    useMutation: (ref: { _name: string }) =>
        ref._name === "playCard" ? playCard : announceCast,
}));
vi.mock("@convex/_generated/api", () => ({
    api: {
        game: {
            playCard: { _name: "playCard" },
            announceCast: { _name: "announceCast" },
        },
    },
}));

import LibraryCastButton from "../library-cast-button";

// Registry seam (ADR 0114): the hand-written module is retired.
const island = () => getDefinition("90a57c0e-fa61-45ef-955d-d296403967d5");

// Retired hand-written twin (ADR 0114): resolved through the registry seam.
const gush = () => getDefinition("e755bbef-bf34-49c0-ae72-d70e3599de52");

/** The viewer's own library top, as `projectPublicState` hands it to
 *  `renderCardAction`. `castManaCostReplaced` is the server-authoritative flag
 *  under test; `undefined` models the pre-fix wire (and a permission with no
 *  `manaCostReplacement`, Vizier of the Menagerie's shape). */
function topCard(cardId: string, replaced: boolean): CardInstance {
    return {
        id: "top",
        card: { id: cardId },
        controllerId: "me",
        ownerId: "me",
        zone: "library",
        isTapped: false,
        legalActions: ["cast"],
        ...(replaced ? { castManaCostReplaced: true as const } : {}),
    } as CardInstance;
}

/** Two untapped Islands under the viewer — enough for Gush's "return two
 *  Islands" alternative cost to be genuinely affordable, so the picker is
 *  suppressed by the CR 601.2b gate and by nothing else. */
/** Vizier of the Menagerie's shape (CR 601.3): a cast-from-top permission
 *  with NO mana-cost replacement, so each announcement pays its own cost and
 *  the alternative-cost rows stay legal. The real projection never shows a
 *  castable top card without the permanent that grants it, and the picker
 *  asks that grant per row (CR 601.3e, issue #7526). */
const PRINTED_COST_PERMISSION: CardDefinition = {
    ...getCardByName("Bolas's Citadel"),
    id: "test-printed-cost-library-permission",
    name: "Test Printed-Cost Permission",
    castsSpellsFromTopOfLibrary: {},
};

function players(permission?: CardDefinition): Player[] {
    return [
        {
            id: "me",
            name: "me",
            life: 20,
            battlefield: [
                ...(permission
                    ? [
                          {
                              id: "permission",
                              card: { id: permission.id },
                              controllerId: "me",
                              ownerId: "me",
                              zone: "battlefield",
                              isTapped: false,
                              types: [...permission.types],
                              subtypes: [],
                          },
                      ]
                    : []),
                {
                    id: "isl-1",
                    card: { id: island().id },
                    controllerId: "me",
                    ownerId: "me",
                    zone: "battlefield",
                    isTapped: false,
                    types: ["Land"],
                    subtypes: ["Island"],
                },
                {
                    id: "isl-2",
                    card: { id: island().id },
                    controllerId: "me",
                    ownerId: "me",
                    zone: "battlefield",
                    isTapped: false,
                    types: ["Land"],
                    subtypes: ["Island"],
                },
            ],
            hand: [],
            graveyard: [],
            exile: [],
            library: { count: 1, known: [] },
            manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
        },
    ] as unknown as Player[];
}

function renderButton(card: CardInstance, allPlayers: Player[] = players()) {
    const value = {
        gameId: "game-id" as never,
        playerId: "me",
        activePlayerId: "me",
        priorityPlayerId: "me",
        phase: "PRECOMBAT_MAIN",
        turn: 1,
        engineTurn: 1,
        stackCount: 0,
        stackItems: [],
        allPlayers,
        showAllCards: false,
        debugAllActions: false,
        onSwitchGame: () => {},
    } as unknown as React.ContextType<typeof GameContext>;
    return render(
        <GameContext value={value}>
            <PendingChoiceBufferContext value={noopBuffer}>
                <LibraryCastButton card={card} />
            </PendingChoiceBufferContext>
        </GameContext>
    );
}

describe("library-top cast with a REPLACED mana cost — illegal announcement choices are not offered", () => {
    beforeEach(() => {
        playCard.mockClear();
        announceCast.mockClear();
        cleanup();
    });

    it("CR 601.2b — Gush on top under a Citadel: no alternative-cost picker, the cast dispatches straight away", () => {
        renderButton(topCard(gush().id, true));
        fireEvent.click(screen.getByRole("button", { name: "Cast" }));

        expect(screen.queryByText("Pay mana cost")).toBeNull();
        expect(screen.queryByText(/Return two Islands/)).toBeNull();
        expect(announceCast).toHaveBeenCalledTimes(1);
        expect(announceCast.mock.calls[0][0]).toMatchObject({
            cardInstanceId: "top",
            alternativeCostId: undefined,
        });
    });

    it("the SAME board still offers the picker without the flag — the gate is the replacement, not the zone", () => {
        withTemporaryDefinition(PRINTED_COST_PERMISSION, () => {
            renderButton(
                topCard(gush().id, false),
                players(PRINTED_COST_PERMISSION)
            );
            fireEvent.click(screen.getByRole("button", { name: "Cast" }));

            expect(screen.getByText(/Return two Islands/)).toBeTruthy();
            expect(announceCast).not.toHaveBeenCalled();
        });
    });

    it("CR 601.2b (issue #7570) — Bolas's Citadel alone: the picker offers Petty Theft for life, and the printed row reads as life", () => {
        withDefs(() => {
            renderButton(
                topCard(BRAZEN_BORROWER.id, true),
                players(getCardByName("Bolas's Citadel"))
            );
            fireEvent.click(screen.getByRole("button", { name: "Cast" }));

            expect(screen.queryByText("Pay mana cost")).toBeNull();
            expect(
                screen.getAllByText("Pay life equal to its mana value")
            ).toHaveLength(2);
            fireEvent.click(screen.getByText(/Petty Theft/));
            expect(announceCast).toHaveBeenCalledTimes(1);
            expect(announceCast.mock.calls[0][0]).toMatchObject({
                cardInstanceId: "top",
                alternativeCostId: adventureCastAltCostId(BRAZEN_BORROWER),
            });
            expect(
                announceCast.mock.calls[0][0].declineManaCostReplacement
            ).toBeUndefined();
        });
    });

    it("CR 601.3e / 601.2b (issues #7526, #7570) — beside a NON-replacing grant Petty Theft is offered for life AND for mana", () => {
        withDefs(() => {
            // Brazen Borrower rides Bolas's Citadel (flag set); Petty Theft
            // rides the Citadel or the instant-and-sorcery grant, which keeps
            // the mana cost — both legal announcements the picker must offer.
            const citadel = getCardByName("Bolas's Citadel");
            const board = players(INSTANTS_AND_SORCERIES);
            board[0].battlefield.push({
                ...board[0].battlefield[0],
                id: "citadel",
                card: { id: citadel.id },
            });
            renderButton(topCard(BRAZEN_BORROWER.id, true), board);
            fireEvent.click(screen.getByRole("button", { name: "Cast" }));

            expect(screen.getAllByText(/Petty Theft/)).toHaveLength(2);
            fireEvent.click(screen.getByText("Pay its mana cost"));
            expect(announceCast).toHaveBeenCalledTimes(1);
            expect(announceCast.mock.calls[0][0]).toMatchObject({
                cardInstanceId: "top",
                alternativeCostId: adventureCastAltCostId(BRAZEN_BORROWER),
                declineManaCostReplacement: true,
            });
        });
    });

    it("CR 712.11b / 712.11c (issue #7398) — a modal card under a Citadel: the picker names the face, life for either", () => {
        // Choosing the back face is no second alternative method (CR 601.2b):
        // it is how the spell is named, like a split half, and the Citadel
        // names the card, not a face.
        renderButton(
            topCard(MODAL_CREATURE_BACK_PROBE_ID, true),
            players(getCardByName("Bolas's Citadel"))
        );
        fireEvent.click(screen.getByRole("button", { name: "Cast" }));

        expect(
            screen.getAllByText("Pay life equal to its mana value")
        ).toHaveLength(2);
        fireEvent.click(screen.getByText(/Cast Modal Probe Behemoth/));
        expect(announceCast).toHaveBeenCalledTimes(1);
        expect(announceCast.mock.calls[0][0]).toMatchObject({
            cardInstanceId: "top",
            alternativeCostId: modalBackCastAltCostId(modalCreatureBackProbe),
        });
    });

    it("CR 601.2b / 118.9 (issue #7525) — a second grant keeps the mana cost: the picker offers life AND mana", () => {
        withDefs(() => {
            const card = {
                ...topCard(BLUE_ARTIFACT.id, true),
                castManaCostReplacementDeclinable: true as const,
            };
            const board = players(FORGE);
            renderButton(card, board);
            fireEvent.click(screen.getByRole("button", { name: "Cast" }));
            expect(
                screen.getByText("Pay life equal to its mana value")
            ).toBeTruthy();
            fireEvent.click(screen.getByText("Pay mana cost"));
            expect(announceCast).toHaveBeenCalledTimes(1);
            expect(announceCast.mock.calls[0][0]).toMatchObject({
                cardInstanceId: "top",
                declineManaCostReplacement: true,
            });
        });
    });

    it("CR 601.2b / 118.9 (issue #7525) — the life row announces no decline", () => {
        withDefs(() => {
            renderButton(
                {
                    ...topCard(BLUE_ARTIFACT.id, true),
                    castManaCostReplacementDeclinable: true as const,
                },
                players(FORGE)
            );
            fireEvent.click(screen.getByRole("button", { name: "Cast" }));
            fireEvent.click(
                screen.getByText("Pay life equal to its mana value")
            );
            expect(announceCast).toHaveBeenCalledTimes(1);
            expect(
                announceCast.mock.calls[0][0].declineManaCostReplacement
            ).toBeUndefined();
        });
    });

    it("CR 107.3b — Fireball on top under a Citadel: no X stepper, the cast dispatches with no chosenX", () => {
        renderButton(topCard(fireball().id, true));
        fireEvent.click(screen.getByRole("button", { name: "Cast" }));

        expect(screen.queryByLabelText("Choose X")).toBeNull();
        expect(announceCast).toHaveBeenCalledTimes(1);
        expect(announceCast.mock.calls[0][0]).toMatchObject({
            cardInstanceId: "top",
            chosenX: undefined,
        });
    });

    it("the SAME card still opens the X dialog without the flag", () => {
        renderButton(topCard(fireball().id, false));
        fireEvent.click(screen.getByRole("button", { name: "Cast" }));

        expect(screen.getByLabelText("Choose X")).toBeTruthy();
        expect(announceCast).not.toHaveBeenCalled();
    });
});

// CR 601.2b (issue #11653) — an additional cost the caster chooses is asked
// before the cast is announced. The button dropped that picker, so a click on
// such a card opened nothing and cast nothing.
describe("library-top cast with an additional cost the caster chooses", () => {
    it("asks for the leg, then announces the cast with it", () => {
        announceCast.mockClear();
        cleanup();
        withTemporaryDefinition(PRINTED_COST_PERMISSION, () => {
            renderButton(
                topCard(getCardByName("Bitter Triumph").id, false),
                players(PRINTED_COST_PERMISSION)
            );
            fireEvent.click(screen.getByRole("button", { name: "Cast" }));
            expect(announceCast).not.toHaveBeenCalled();
            fireEvent.click(
                screen.getByRole("menuitem", { name: /Pay 3 life/ })
            );
            expect(announceCast).toHaveBeenCalledTimes(1);
            expect(announceCast.mock.calls[0][0]).toMatchObject({
                cardInstanceId: "top",
                additionalCostLegId: "pay-3-life",
            });
        });
    });
});
