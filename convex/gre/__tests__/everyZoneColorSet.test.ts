// CR 109.2a / 109.2b / 105.2c / 613.1e — an every-zone colour SET
// (`StaticColorSet.affectsEveryZone`, issue #14430): Mycosynth Lattice's "All
// cards that aren't on the battlefield, spells, and permanents are colorless."
//
// The replacing sibling of the every-zone colour grant
// (`everyZoneColorGrant.test.ts`): the set is DERIVED OUTPUT (`colorSet`)
// written by `syncLayers2to5` onto every object the text names, read through
// the one colour authority `getEffectiveColors`, and ordered against an
// every-zone grant by timestamp (CR 613.7).

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards";
import { getEffectiveColors } from "../../cards/effectiveColors";
import type {
    CardDefinition,
    PermanentView,
    StaticColorSet,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { lightningBolt } from "../../cards/sets/lea/red.cards";
import { projectPublicState } from "../../gameProjections";
import { syncLayers2to5 } from "../layers2to5";
import type { GameState } from "../state";
import type { CardInstanceState } from "../state/declarations";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written module is retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const LATTICE_ID = "test-14430-every-zone-colorless";
const PAINTER_ID = "test-14430-every-zone-painter";

function lattice(
    set: Partial<Pick<StaticColorSet, "affectsEveryZone">> = {}
): CardDefinition {
    return {
        ...grizzlyBears(),
        id: LATTICE_ID,
        name: "Every-Zone Decolorizer",
        staticEffects: [
            {
                kind: "color-set",
                applies: () => true,
                colors: [],
                affectsEveryZone: true,
                ...set,
            },
        ],
    };
}

function painter(): CardDefinition {
    return {
        ...grizzlyBears(),
        id: PAINTER_ID,
        name: "Every-Zone Painter",
        manaCost: { X: 2 },
        staticEffects: [
            {
                kind: "color-grant",
                applies: () => true,
                colors: ["U"],
                affectsEveryZone: true,
            },
        ],
    };
}

/** P1 controls the decolorizer; one red card sits in every zone, plus a red
 *  spell on the stack. `extra` lands on P1's battlefield after it. */
function board(extra: CardInstanceState[] = []) {
    const source = makeInstance(LATTICE_ID, {
        id: "lattice",
        controllerId: "p1",
        ownerId: "p1",
        staticSeq: 10,
    });
    const red = (id: string) =>
        makeInstance(lightningBolt().id, {
            id,
            controllerId: "p2",
            ownerId: "p2",
        });
    const permanent = makeInstance(grizzlyBears().id, {
        id: "bears",
        controllerId: "p2",
        ownerId: "p2",
    });
    const zones = {
        hand: red("in-hand"),
        library: red("in-library"),
        graveyard: red("in-graveyard"),
        exile: red("in-exile"),
    };
    const state: GameState = makeState({
        players: [
            makePlayer("p1", { battlefield: [source, ...extra] }),
            makePlayer("p2", {
                battlefield: [permanent],
                hand: [zones.hand],
                library: [zones.library],
                graveyard: [zones.graveyard],
                exile: [zones.exile],
            }),
        ],
    });
    const spell = pushSpell(state, lightningBolt().id, "p2");
    return { state, source, permanent, zones, spell };
}

const colorsOf = (card: unknown) =>
    [...getEffectiveColors(card as PermanentView)].sort();

/** Registers both definitions for the duration of `fn`. */
function withBoth(decolorizer: CardDefinition, fn: () => void): void {
    withTemporaryDefinition(decolorizer, () =>
        withTemporaryDefinition(painter(), fn)
    );
}

const painterAt = (staticSeq: number) =>
    makeInstance(PAINTER_ID, {
        id: "painter",
        controllerId: "p1",
        ownerId: "p1",
        staticSeq,
    });

describe("every-zone colour set (CR 109.2a / 109.2b / 105.2c / 613.1e)", () => {
    it("makes cards in every zone, spells and permanents colorless", () => {
        withBoth(lattice(), () => {
            const { state, permanent, zones, spell } = board();
            syncLayers2to5(state);
            for (const card of Object.values(zones)) {
                expect(colorsOf(card)).toEqual([]);
            }
            expect(colorsOf(spell)).toEqual([]);
            expect(colorsOf(permanent)).toEqual([]);
        });
    });

    it("without `affectsEveryZone` the same set reaches permanents only (CR 109.2, fail-closed)", () => {
        withBoth(lattice({ affectsEveryZone: undefined }), () => {
            const { state, permanent, zones, spell } = board();
            syncLayers2to5(state);
            for (const card of Object.values(zones)) {
                expect(colorsOf(card)).toEqual(["R"]);
            }
            expect(colorsOf(spell)).toEqual(["R"]);
            expect(colorsOf(permanent)).toEqual([]);
        });
    });

    it("the set ends everywhere when the source leaves the battlefield (CR 611.3b)", () => {
        withBoth(lattice(), () => {
            const { state, zones } = board();
            syncLayers2to5(state);
            expect(colorsOf(zones.library)).toEqual([]);

            state.players[0].battlefield = [];
            syncLayers2to5(state);
            for (const card of Object.values(zones)) {
                expect(colorsOf(card)).toEqual(["R"]);
                expect((card as CardInstanceState).colorSet).toBeUndefined();
            }
        });
    });

    it("a LATER every-zone grant adds on top of the set; an EARLIER one is replaced (CR 613.7)", () => {
        withBoth(lattice(), () => {
            const later = board([painterAt(20)]);
            syncLayers2to5(later.state);
            expect(colorsOf(later.zones.hand)).toEqual(["U"]);
            expect(colorsOf(later.spell)).toEqual(["U"]);

            const earlier = board([painterAt(5)]);
            syncLayers2to5(earlier.state);
            expect(colorsOf(earlier.zones.hand)).toEqual([]);
            expect(colorsOf(earlier.zones.graveyard)).toEqual([]);
            expect(colorsOf(earlier.spell)).toEqual([]);
        });
    });

    it("wire format: the client reads the set on hand, graveyard, exile, stack and battlefield", () => {
        withBoth(lattice(), () => {
            const { state } = board();
            syncLayers2to5(state);
            const owner = projectPublicState(state, 1, "p2");
            const p2 = owner.players[1];
            expect(colorsOf(p2.hand[0])).toEqual([]);
            expect(colorsOf(p2.graveyard[0])).toEqual([]);
            expect(colorsOf(p2.exile[0])).toEqual([]);
            expect(colorsOf(p2.battlefield[0])).toEqual([]);
            expect(colorsOf(owner.stack[0])).toEqual([]);
        });
    });
});
