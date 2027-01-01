/**
 * Issue #14754 — a `name-card` whose resolving Effect Script digs the chooser's
 * own library for the name (`nameCard` then `digMatchingToHand`, CR 201.4) is an
 * in-tree decision: a name the library holds is put into hand, any other name
 * puts every dug card into the graveyard.
 *
 * The positions are the blade entries' own; this file names the mechanism.
 */

import { describe, expect, it } from "vitest";
import { buildBladeState, runBladeScenario } from "../blade";
import { seatPlayerId } from "../blade/matcher";
import { choiceCandidates, isSearchableChoiceNode } from "../choiceCandidates";
import { nameDugFromOwnLibrary, nameSoughtInHandOf } from "../handSoughtName";
import { tryGetDefinition } from "../../../cards";
import { getCardByName } from "../../../cards/catalogue";
import type { GameState, PendingChoice } from "../../state";
import { positionNamed } from "../blade/__tests__/mechanismBoards.helper";

const TO_HAND =
    "Library-dug name: names a card its library holds, to put it into hand";
const TO_GRAVEYARD =
    "Library-dug name: names a card its library does not hold, to fill the graveyard";

function nameWindow(label: string): { state: GameState; head: PendingChoice } {
    const entry = positionNamed(label);
    if (!entry) throw new Error(`No blade entry "${label}"`);
    const state = buildBladeState(entry);
    const head = state.pendingChoices?.[0];
    if (!head || head.kind !== "name-card") throw new Error("no name window");
    return { state, head };
}

function namesOf(state: GameState, head: PendingChoice): string[] {
    return choiceCandidates(state, head).flatMap((c) =>
        c.move.kind === "name-card" ? [c.move.cardName] : []
    );
}

function myLibrary(state: GameState) {
    const id = seatPlayerId(state, "me");
    return state.players.find((p) => p.id === id)!.library;
}

/** Turn library slot `index` into `name`. */
function setSlot(state: GameState, index: number, name: string): void {
    const slot = myLibrary(state)[index];
    slot.card = { ...slot.card, id: getCardByName(name).id };
}

describe("library-dug name window (CR 201.4, issue #14754)", () => {
    it("reads the dig off the resolving script, never as a hand-sought name", () => {
        const { state, head } = nameWindow(TO_HAND);
        expect(head.nameSoughtIn).toBeUndefined();
        expect(nameDugFromOwnLibrary(head, state)).toEqual({ look: 4 });
        expect(nameSoughtInHandOf(head, state)).toBeUndefined();
        expect(isSearchableChoiceNode(head, state)).toBe(true);
        // The library dug must be the chooser's own.
        const opp = seatPlayerId(state, "opp");
        expect(
            nameDugFromOwnLibrary({ ...head, playerId: opp }, state)
        ).toBeUndefined();
    });

    it("offers the library's legal names and ONE name it does not hold (CR 201.4a)", () => {
        const { state, head } = nameWindow(TO_HAND);
        setSlot(state, 9, "Hill Giant");
        const library = new Set(
            myLibrary(state).map(
                (c) => tryGetDefinition(String(c.card.id ?? ""))?.name
            )
        );
        const names = namesOf(state, head);
        expect(names.filter((n) => library.has(n)).sort()).toEqual([
            "Griselbrand",
            "Hill Giant",
        ]);
        expect(names.filter((n) => !library.has(n))).toHaveLength(1);
    });

    it("keeps a card known to be among the dug ones, however little it is worth", () => {
        const { state, head } = nameWindow(TO_HAND);
        const better = [
            "Serra Angel",
            "Shivan Dragon",
            "Hill Giant",
            "Grizzly Bears",
            "Air Elemental",
            "Mahamoti Djinn",
            "Sengir Vampire",
        ];
        const library = myLibrary(state);
        for (let i = 1; i < library.length; i++)
            setSlot(state, i, better[i % better.length]);
        setSlot(state, 0, "Merfolk of the Pearl Trident");
        expect(namesOf(state, head)).not.toContain(
            "Merfolk of the Pearl Trident"
        );
        const { state: seen, head: seenHead } = nameWindow(TO_HAND);
        const seenLibrary = myLibrary(seen);
        for (let i = 1; i < seenLibrary.length; i++)
            setSlot(seen, i, better[i % better.length]);
        setSlot(seen, 0, "Merfolk of the Pearl Trident");
        seenLibrary[0].knownTo = [seenHead.playerId];
        expect(namesOf(seen, seenHead)[0]).toBe("Merfolk of the Pearl Trident");
    });

    it.each([TO_HAND, TO_GRAVEYARD])("the search answers: %s", (label) => {
        const entry = positionNamed(label);
        if (!entry) throw new Error(`No blade entry "${label}"`);
        const result = runBladeScenario(entry);
        expect(result.failureMessage).toBe("");
    });
});
