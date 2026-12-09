// CR 702.51a — the Convoke picker on an ORDINARY convoke spell (no
// can't-spend-mana): each tapped creature pays a distinct pip it can pay and
// the coloured pips no creature paid fall to mana, so any selection of
// creatures that each have a pip to pay is legal — including none at all.
//
// SURFACE test per `.claude/rules/gre-development.md` § Frontend wiring: a real
// `GameState` with the picker built by `buildConvokeCreatureChoice`, pushed
// through `projectPublicState` — the wire shape the board hands the dialog.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { Player } from "~/types/game";
import { getCardByName } from "@convex/cards";
import { projectPublicState } from "@convex/gameProjections";
import { buildConvokeCreatureChoice } from "@convex/gre/payWith";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";

const submitted: unknown[] = [];
vi.mock("convex/react", () => ({
    useMutation: () => (args: unknown) => {
        submitted.push(args);
        return Promise.resolve();
    },
}));
vi.mock("@convex/_generated/api", () => ({
    api: { game: { selectConvokeCreatures: {}, cancelCast: {} } },
}));
vi.mock("../../cards/card-image", () => ({
    default: () => <div data-testid="card-image" />,
}));

import ConvokeCreatureDialog from "../convoke-creature-dialog";
import { getByLabelText } from "@testing-library/react";

/** Chord of Calling parked at X=4 (`{4}{G}{G}{G}`) with Young Wolf (green),
 *  Viscera Seer and Cauldron Familiar (black) untapped, projected. */
function projectedChordCast() {
    const chord = makeInstance(getCardByName("Chord of Calling").id, {
        id: "chord",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const creatures = ["Young Wolf", "Viscera Seer", "Cauldron Familiar"].map(
        (name, i) =>
            makeInstance(getCardByName(name).id, {
                id: `cr${i}`,
                controllerId: "p1",
                ownerId: "p1",
            })
    );
    const p1 = makePlayer("p1", { hand: [chord], battlefield: creatures });
    const state = makeState({
        players: [p1, makePlayer("p2")],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    const manaCost = { X: 4, G: 3 };
    const choice = buildConvokeCreatureChoice(
        state.players[0],
        chord,
        manaCost
    );
    state.pendingCast = {
        playerId: "p1",
        cardInstanceId: "chord",
        manaCost,
        chosenX: 4,
        tappedLandIds: [],
        ...(choice ? { convokeCreatureChoice: choice } : {}),
    };
    const projected = projectPublicState(state, 1, "p1");
    return {
        choice: projected.pendingCast!.convokeCreatureChoice!,
        me: projected.players.find((p) => p.id === "p1") as unknown as Player,
    };
}

function renderDialog() {
    const { choice, me } = projectedChordCast();
    render(
        <ConvokeCreatureDialog
            choice={choice}
            me={me}
            gameId={"g" as never}
            playerId="p1"
        />
    );
}

function confirmButton(): HTMLButtonElement {
    return screen.getByRole("button", { name: /^Tap \d\/3$/ });
}

describe("ConvokeCreatureDialog — optional convoke on {4}{G}{G}{G} (CR 702.51a)", () => {
    beforeEach(() => {
        cleanup();
        submitted.length = 0;
    });

    it("enables confirm with all three creatures selected", () => {
        renderDialog();
        for (const name of ["Viscera Seer", "Cauldron Familiar"]) {
            fireEvent.click(getByLabelText(document.body, name));
        }
        expect(confirmButton().textContent).toBe("Tap 3/3");
        expect(confirmButton().disabled).toBe(false);
        fireEvent.click(confirmButton());
        expect(submitted).toEqual([
            {
                gameId: "g",
                playerId: "p1",
                creatureInstanceIds: ["cr0", "cr1", "cr2"],
            },
        ]);
    });

    it("enables confirm with no creature selected", () => {
        renderDialog();
        // The pre-seed taps the green creature for a {G}; untap it.
        fireEvent.click(getByLabelText(document.body, "Young Wolf"));
        expect(confirmButton().textContent).toBe("Tap 0/3");
        expect(confirmButton().disabled).toBe(false);
        fireEvent.click(confirmButton());
        expect(submitted).toEqual([
            { gameId: "g", playerId: "p1", creatureInstanceIds: [] },
        ]);
    });
});
