import { describe, it, expect, vi } from "vitest";
import type { CardInstance, Player } from "~/types/game";
import type { PendingChoiceBuffer } from "~/hooks/usePendingChoiceBuffer";
import {
    makeTestPlayer,
    noopPendingChoiceBuffer,
    renderWithBoardContext,
    type GameContextValue,
} from "~/lib/testing/board-context";
import PlayerGraveyard from "../player-graveyard";

// Capture the props CardsPile receives so we can assert the eligibility
// allow-list reaches it (issue #933 parity — graveyard picks previously
// forwarded the ring to EVERY card because `eligibleIds` was computed but
// never passed to CardsPile).
const cardsPileSpy = vi.fn();
vi.mock("../cards-pile", () => ({
    default: (props: {
        cards: CardInstance[];
        layout?: "fan" | "grid";
        choice?: {
            collapsed: boolean;
            onCollapse: () => void;
            answer: {
                mode: string;
                min?: number;
                max?: number;
                required?: number;
            };
        };
        selectedIds?: string[];
        eligibleIds?: ReadonlySet<string>;
        onCardClick?: (card: { id: string }) => void;
    }) => {
        cardsPileSpy(props);
        return <div data-testid="cards-pile" data-count={props.cards.length} />;
    },
}));

const selectTargetSpy = vi.fn();
vi.mock("convex/react", () => ({
    useMutation: () => selectTargetSpy,
}));

function makeCard(id: string): CardInstance {
    return {
        id,
        card: { id: "def-" + id },
        controllerId: "me",
        ownerId: "me",
        zone: "graveyard",
        isTapped: false,
    };
}

function makePlayer(graveyard: CardInstance[]): Player {
    return makeTestPlayer({ library: { count: 0 }, graveyard });
}

function renderWithContext(
    ui: React.ReactElement,
    playerId = "me",
    extra: {
        pendingChoices?: GameContextValue["pendingChoices"];
        pendingTarget?: GameContextValue["pendingTarget"];
        buffer?: PendingChoiceBuffer;
    } = {}
) {
    return renderWithBoardContext(ui, {
        ctx: {
            playerId,
            allPlayers: [],
            onSwitchGame: () => {},
            pendingChoices: extra.pendingChoices,
            pendingTarget: extra.pendingTarget,
        },
        buffer: extra.buffer,
    });
}

describe("PlayerGraveyard", () => {
    it("gates the ring/click to candidateIds on a filtered graveyard pick (Exhume — creatures only)", () => {
        // A filtered `choose-graveyard-card` (Exhume: "a creature card") carries
        // `candidateIds`; only those cards are pickable. Clicking an ineligible
        // card is a no-op, AND the allow-list must reach CardsPile so it can dim
        // the non-matching cards and ring only the eligible ones.
        cardsPileSpy.mockClear();
        const graveyard = [makeCard("creature-1"), makeCard("land-2")];
        const player = makePlayer(graveyard);
        const toggle = vi.fn();
        renderWithContext(<PlayerGraveyard player={player} />, "me", {
            pendingChoices: [
                {
                    stackItemId: "stk",
                    step: 0,
                    choiceId: "exhume",
                    playerId: "me",
                    kind: "choose-graveyard-card",
                    zone: "graveyard",
                    count: 1,
                    candidateIds: ["creature-1"],
                    prompt: "Return a creature card from your graveyard.",
                },
            ],
            buffer: { ...noopPendingChoiceBuffer, toggle },
        });
        const pileProps = cardsPileSpy.mock.calls.at(-1)?.[0];
        // Click handler gates to the allow-list.
        pileProps.onCardClick({ id: "land-2" }); // ineligible — no-op
        expect(toggle).not.toHaveBeenCalled();
        pileProps.onCardClick({ id: "creature-1" }); // eligible
        expect(toggle).toHaveBeenCalledWith("creature-1");
        // The allow-list itself must reach CardsPile so it can gate the per-card
        // ring/opacity, not just the click handler.
        expect(pileProps.eligibleIds).toBeInstanceOf(Set);
        expect(pileProps.eligibleIds.has("creature-1")).toBe(true);
        expect(pileProps.eligibleIds.has("land-2")).toBe(false);
        // Graveyard order is rules-relevant (issue #9874): even a pick
        // renders the ordered fan, top on the right.
        expect(pileProps.layout).toBe("fan");
        expect(pileProps.ordered).toBe(true);
        expect(pileProps.choice?.collapsed).toBe(false);
        // The modal title must reflect the choice's own prompt — Exhume
        // reanimates to the battlefield, so a hardcoded "return to your hand"
        // default would mislabel it.
        expect(pileProps.title).toBe(
            "Return a creature card from your graveyard."
        );
    });

    it("titles the picker from the choice prompt (Exhume reanimates — not 'to your hand')", () => {
        cardsPileSpy.mockClear();
        const player = makePlayer([makeCard("creature-1")]);
        renderWithContext(<PlayerGraveyard player={player} />, "me", {
            pendingChoices: [
                {
                    stackItemId: "stk",
                    step: 0,
                    choiceId: "exhume",
                    playerId: "me",
                    kind: "choose-graveyard-card",
                    zone: "graveyard",
                    count: 1,
                    prompt: "Exhume: put a creature card from your graveyard onto the battlefield.",
                },
            ],
        });
        const pileProps = cardsPileSpy.mock.calls.at(-1)?.[0];
        expect(pileProps.title).toBe(
            "Exhume: put a creature card from your graveyard onto the battlefield."
        );
    });

    it("forwards no allow-list on an unfiltered graveyard pick (every card selectable)", () => {
        // Recall ("return a card from your graveyard") carries no `candidateIds`;
        // every card stays selectable, so no allow-list is forwarded.
        cardsPileSpy.mockClear();
        const player = makePlayer([makeCard("g1"), makeCard("g2")]);
        renderWithContext(<PlayerGraveyard player={player} />, "me", {
            pendingChoices: [
                {
                    stackItemId: "stk",
                    step: 0,
                    choiceId: "recall",
                    playerId: "me",
                    kind: "choose-graveyard-card",
                    zone: "graveyard",
                    count: 1,
                    prompt: "Return a card from your graveyard.",
                },
            ],
        });
        const pileProps = cardsPileSpy.mock.calls.at(-1)?.[0];
        expect(pileProps.eligibleIds).toBeUndefined();
        expect(pileProps.title).toBe("Return a card from your graveyard.");
    });
});

// CR 118.3 / 118.12a — a `may-pay` whose GRAVEYARD leg is being paid (Harvest
// Wurm, "sacrifice it unless you return a basic land card from your graveyard
// to your hand") opens the same picker, sized by the LEG's count, with a
// footer that answers the may-pay (Return / Decline) instead of the zone-pick
// Done, which would submit through the wrong mutation.
describe("PlayerGraveyard — may-pay graveyard leg", () => {
    const mayPayChoice = {
        stackItemId: "stk",
        step: 0,
        choiceId: "$may1",
        playerId: "me",
        kind: "may-pay",
        count: 1,
        zone: "graveyard",
        candidateIds: ["forest-1"],
        cost: {
            graveyard: {
                action: "return",
                filter: { type: "Land", supertype: "Basic" },
                count: 1,
            },
        },
        prompt: "Return a basic land card from your graveyard to your hand, or sacrifice Harvest Wurm?",
    } as unknown as NonNullable<GameContextValue["pendingChoices"]>[number];

    it("opens the picker over the candidates with the may-pay footer", () => {
        cardsPileSpy.mockClear();
        const toggle = vi.fn();
        const player = makePlayer([makeCard("forest-1"), makeCard("other-2")]);
        renderWithContext(<PlayerGraveyard player={player} />, "me", {
            pendingChoices: [mayPayChoice],
            buffer: { ...noopPendingChoiceBuffer, toggle },
        });
        const pileProps = cardsPileSpy.mock.calls.at(-1)?.[0];
        expect(pileProps.choice?.collapsed).toBe(false);
        expect(pileProps.title).toBe(mayPayChoice.prompt);
        expect(pileProps.choice?.answer).toEqual({
            mode: "may-pay-return",
            required: 1,
        });
        pileProps.onCardClick({ id: "other-2" }); // not a candidate — no-op
        expect(toggle).not.toHaveBeenCalled();
        pileProps.onCardClick({ id: "forest-1" });
        expect(toggle).toHaveBeenCalledWith("forest-1");
    });

    it("leaves the zone-pick footer on a mid-resolution graveyard pick", () => {
        cardsPileSpy.mockClear();
        const player = makePlayer([makeCard("g1")]);
        renderWithContext(<PlayerGraveyard player={player} />, "me", {
            pendingChoices: [
                {
                    stackItemId: "stk",
                    step: 0,
                    choiceId: "recall",
                    playerId: "me",
                    kind: "choose-graveyard-card",
                    zone: "graveyard",
                    count: 1,
                    prompt: "Return a card from your graveyard.",
                },
            ],
        });
        const pileProps = cardsPileSpy.mock.calls.at(-1)?.[0];
        expect(pileProps.choice?.answer).toEqual({
            mode: "pick",
            min: 1,
            max: 1,
        });
    });

    it("stays a plain pile for a viewer who is not the payer", () => {
        cardsPileSpy.mockClear();
        const player = makePlayer([makeCard("forest-1")]);
        renderWithContext(<PlayerGraveyard player={player} />, "opp", {
            pendingChoices: [mayPayChoice],
        });
        const pileProps = cardsPileSpy.mock.calls.at(-1)?.[0];
        expect(pileProps.choice).toBeUndefined();
        expect(pileProps.choice).toBeUndefined();
    });
});

// Issue #1650 — Emry, Lurker of the Loch's "{T}: Choose target artifact card
// in your graveyard." is the first ACTIVATED ability whose target lives in a
// graveyard, so the pile's `selectTarget` routing (CR 601.2c) is now on a
// card's critical path. Asserted through the real component: a
// `zone: "graveyard"` + `controller: "you"` pending target makes the OWN
// pile's cards clickable and submits a `graveyard-card` selection, while the
// opponent's pile stays inert under the same pending target.
describe("PlayerGraveyard — graveyard-zone target routing (Emry, issue #1650)", () => {
    const emryPendingTarget = {
        playerId: "me",
        cardInstanceId: "emry",
        kind: "ability",
        abilityId: "emry-lurker-of-the-loch-graveyard-cast",
        targetType: "Artifact",
        zone: "graveyard",
        controller: "you",
        count: 1,
        selected: [],
    } as unknown as GameContextValue["pendingTarget"];

    it("clicking a card in YOUR graveyard submits a graveyard-card selection", () => {
        cardsPileSpy.mockClear();
        selectTargetSpy.mockClear();
        const player = makePlayer([makeCard("gy-artifact")]);
        renderWithContext(<PlayerGraveyard player={player} />, "me", {
            pendingTarget: emryPendingTarget,
        });
        const pileProps = cardsPileSpy.mock.calls.at(-1)?.[0];
        expect(pileProps.onCardClick).toBeTypeOf("function");
        pileProps.onCardClick({ id: "gy-artifact" });
        expect(selectTargetSpy).toHaveBeenCalledTimes(1);
        expect(selectTargetSpy.mock.calls[0][0]).toMatchObject({
            playerId: "me",
            targetType: "graveyard-card",
            targetId: "gy-artifact",
            targetPlayerId: "me",
        });
    });

    // QA (Restock, global ring bug): a multi-target graveyard pick's inline
    // pile never forwarded `selectedIds` for the target-routing branch (only
    // for the choice-buffer branch), so an already-picked card kept the
    // yellow candidate ring instead of switching to green.
    it("forwards pendingTarget.selected as selectedIds so a picked card gets the green ring", () => {
        cardsPileSpy.mockClear();
        const player = makePlayer([
            makeCard("gy-artifact"),
            makeCard("gy-artifact-2"),
        ]);
        renderWithContext(<PlayerGraveyard player={player} />, "me", {
            pendingTarget: {
                ...emryPendingTarget,
                count: 2,
                selected: [{ type: "graveyard-card", id: "gy-artifact" }],
            } as unknown as GameContextValue["pendingTarget"],
        });
        const pileProps = cardsPileSpy.mock.calls.at(-1)?.[0];
        expect(pileProps.selectedIds).toEqual(["gy-artifact"]);
    });

    it("leaves the OPPONENT's graveyard inert under a controller: 'you' requirement", () => {
        cardsPileSpy.mockClear();
        selectTargetSpy.mockClear();
        const theirs = {
            ...makePlayer([makeCard("their-artifact")]),
            id: "opp",
        };
        renderWithContext(<PlayerGraveyard player={theirs} />, "me", {
            pendingTarget: emryPendingTarget,
        });
        const pileProps = cardsPileSpy.mock.calls.at(-1)?.[0];
        expect(pileProps.onCardClick).toBeUndefined();
        expect(selectTargetSpy).not.toHaveBeenCalled();
    });
});
