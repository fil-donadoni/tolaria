// Strixhaven (STX) — multicolor behavior tests (ADR 0043 colour split).

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../../__tests__/setup.helper";
import { resolveTopOfStack } from "../../../../gre/state";
import { projectPublicState } from "../../../../gameProjections";
import { getDefinition } from "../../../index";

const expressiveIteration = getDefinition(
    "31b770cc-09e7-4c0b-b2a4-462ab4f7200d"
);

const lib = (ids: string[]) =>
    ids.map((id) =>
        makeInstance(expressiveIteration.id, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        })
    );

describe("Expressive Iteration (look 3: hand / bottom / exile-playable; CR 401.4 / 601.3)", () => {
    it("puts one card to hand, one to bottom, exiles one (playable this turn)", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: lib(["a", "b", "c", "d", "e"]),
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, expressiveIteration.id, "p1");

        // Top three are a, b, c. Suspends on the hand choice.
        expect(resolveTopOfStack(state)).toBeNull();
        submitChoice(state, ["a"]); // a → hand
        // Suspends again on the bottom choice (b, c remain).
        submitChoice(state, ["b"]); // b → bottom, c → exile

        const p1 = state.players[0];
        expect(p1.hand.map((c) => c.id)).toEqual(["a"]);
        // c exiled and granted cast-from-exile.
        expect(p1.exile.map((c) => c.id)).toEqual(["c"]);
        // CR 305.9 (issue #1689) — oracle says "you may PLAY the exiled
        // card": a land drawn this way must be a legal land play, not merely
        // castable (a land is never cast).
        const exiledC = p1.exile.find((c) => c.id === "c")!;
        expect(exiledC.castableFromExileBy).toBe("p1");
        expect(exiledC.castableFromExileIncludesLand).toBe(true);
        // b sits at the very bottom; d, e (untouched) remain above it.
        const libIds = p1.library.map((c) => c.id);
        expect(libIds[libIds.length - 1]).toBe("b");
        expect(libIds).toEqual(["d", "e", "b"]);
    });

    it("with a single card in library, puts it into hand only", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { library: lib(["only"]) }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, expressiveIteration.id, "p1");
        expect(resolveTopOfStack(state)).toBeNull();
        submitChoice(state, ["only"]);
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["only"]);
        expect(state.players[0].library).toHaveLength(0);
        expect(state.players[0].exile).toHaveLength(0);
    });

    it("wire format: hand gain and exile survive projection", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { library: lib(["a", "b", "c"]) }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, expressiveIteration.id, "p1");
        resolveTopOfStack(state);
        submitChoice(state, ["a"]);
        submitChoice(state, ["b"]);
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.players[0].hand.length).toBe(1);
        expect(projected.players[0].exile.length).toBe(1);
        // a to hand, b bottomed, c exiled → library has just b left.
        expect(projected.players[0].library.count).toBe(1);
    });
});

// Culling Ritual's `optionChoice` per destroyed permanent is one the canned
// smoke generator cannot answer, so the card owes its own test (issue #11593).
import { preloadDefinitions } from "../../../registry";
import { cullingRitual as cullingRitualCard } from "../multicolor.cards";

const cullingRitual = cullingRitualCard();
preloadDefinitions([cullingRitual]);
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

function pool(state: ReturnType<typeof makeState>): Record<string, number> {
    return Object.fromEntries(
        Object.entries(state.players[0].manaPool).filter(([, n]) => n > 0)
    );
}

describe("Culling Ritual — destroy each nonland permanent with mana value 2 or less, add {B} or {G} for each destroyed (CR 701.8 / 106.1a)", () => {
    it("adds one chosen mana per permanent that actually died, and none for an indestructible survivor", () => {
        const mine = makeInstance(grizzlyBears.id, {
            id: "mine",
            controllerId: "p1",
            ownerId: "p1",
        });
        const theirs = makeInstance(grizzlyBears.id, {
            id: "theirs",
            controllerId: "p2",
            ownerId: "p2",
        });
        const survivor = makeInstance(grizzlyBears.id, {
            id: "survivor",
            controllerId: "p2",
            ownerId: "p2",
            staticAbilities: ["indestructible"],
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [mine] }),
                makePlayer("p2", { battlefield: [theirs, survivor] }),
            ],
        });
        pushSpell(state, cullingRitual.id, "p1");
        expect(resolveTopOfStack(state)).toBeNull();
        submitChoice(state, ["B"]);
        submitChoice(state, ["G"]);
        expect(state.pendingChoices).toBeUndefined();
        expect(pool(state)).toEqual({ B: 1, G: 1 });
        expect(state.players[0].battlefield).toHaveLength(0);
        expect(state.players[1].battlefield.map((c) => c.id)).toEqual([
            "survivor",
        ]);
    });
});
