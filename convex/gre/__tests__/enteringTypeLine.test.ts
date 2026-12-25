// CR 303.4g / 613.1d — the battlefield-entry gates ask what an object ENTERS
// as, not what it prints. A pending `entersAsTypeLine` stamp ("return it to the
// battlefield. It's an enchantment.") decides whether the object is an Aura
// entering the battlefield at all: an object entering as a non-Aura
// enchantment is not one, so CR 303.4g never holds it back, and the CR 704.5m
// sweep that follows reads its live line and leaves it alone.
import { describe, expect, it } from "vitest";
import {
    buildSpellContext,
    enteringCharacteristicsOf,
    putReanimatedSetOnBattlefield,
} from "../state";
import { checkStateBasedActions } from "../sba";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import type { EntryTypeLine } from "../../cards/types";
import { getDefinition } from "../../cards/index";

// Registry seam (ADR 0114): the hand-written modules are retired.
const unholyStrength = () =>
    getDefinition("90563f90-0127-4164-b43b-f0321dc63a1d");

const AS_ENCHANTMENT: EntryTypeLine = { types: ["Enchantment"], subtypes: [] };

/** p1's graveyard holds a printed Aura (enchant creature); no creature is on
 *  the battlefield, so it has zero legal hosts. */
function hostlessBoard() {
    const aura = makeInstance(unholyStrength().id, {
        id: "aura-1",
        controllerId: "p1",
        ownerId: "p1",
        zone: "graveyard",
    });
    return makeState({
        players: [makePlayer("p1", { graveyard: [aura] }), makePlayer("p2")],
    });
}

function returnAura(entersAs?: EntryTypeLine) {
    const state = hostlessBoard();
    const item = pushSpell(state, unholyStrength().id, "p1");
    const entered = buildSpellContext(state, item).returnToBattlefield(
        "p1",
        "aura-1",
        "graveyard",
        undefined,
        entersAs ? { entersAs } : undefined
    );
    return { state, entered };
}

describe("entry gates read the ENTERING type line (CR 303.4g / 613.1d)", () => {
    it("a printed Aura returned as a non-Aura enchantment enters with zero legal hosts and survives the SBA sweep (CR 303.4g, CR 704.5m)", () => {
        const { state, entered } = returnAura(AS_ENCHANTMENT);
        expect(entered).toBe(true);
        const onField = state.players[0].battlefield.find(
            (c) => c.id === "aura-1"
        );
        expect(onField).toBeDefined();
        expect(onField!.attachedTo).toBeUndefined();
        expect(onField!.types).toEqual(["Enchantment"]);
        expect(onField!.subtypes).toEqual([]);
        expect(state.players[0].graveyard).toHaveLength(0);

        checkStateBasedActions(state);
        expect(
            state.players[0].battlefield.some((c) => c.id === "aura-1")
        ).toBe(true);
        expect(state.players[0].graveyard).toHaveLength(0);
    });

    it("routes an ex-Aura through the non-Aura entry, so the effect's entry counters come with it", () => {
        const state = hostlessBoard();
        const item = pushSpell(state, unholyStrength().id, "p1");
        const entered = buildSpellContext(state, item).returnToBattlefield(
            "p1",
            "aura-1",
            "graveyard",
            undefined,
            { entersAs: AS_ENCHANTMENT, entryCounters: { "+1/+1": 1 } }
        );
        expect(entered).toBe(true);
        const onField = state.players[0].battlefield.find(
            (c) => c.id === "aura-1"
        );
        expect(onField?.counters?.["+1/+1"]).toBe(1);
    });

    it("without the stamp the same return still meets CR 303.4g: the Aura stays in the graveyard", () => {
        const { state, entered } = returnAura();
        expect(entered).toBe(false);
        expect(state.players[0].graveyard.map((c) => c.id)).toEqual(["aura-1"]);
        expect(state.players[0].battlefield).toHaveLength(0);
    });

    it("a stamp that keeps the Aura subtype is still an Aura entering: CR 303.4g holds it back and the stamp is discarded", () => {
        const { state, entered } = returnAura({
            types: ["Enchantment"],
            subtypes: ["Aura"],
        });
        expect(entered).toBe(false);
        const card = state.players[0].graveyard.find((c) => c.id === "aura-1");
        expect(card).toBeDefined();
        expect(card!.entersAsTypeLine).toBeUndefined();
    });

    it("the batch funnel partitions by the entering line: a stamped ex-Aura enters as a non-Aura member (CR 303.4g)", () => {
        const state = hostlessBoard();
        const [card] = state.players[0].graveyard.splice(0, 1);
        card.entersAsTypeLine = {
            types: AS_ENCHANTMENT.types.slice(),
            subtypes: [],
        };
        const entered = putReanimatedSetOnBattlefield(
            state,
            [{ card, controllerId: "p1" }],
            true
        );
        expect(entered).toEqual(["aura-1"]);
        expect(
            state.players[0].battlefield.some((c) => c.id === "aura-1")
        ).toBe(true);
    });

    it("enteringCharacteristicsOf composes the printed line with a pending stamp, without consuming it", () => {
        const state = hostlessBoard();
        const card = state.players[0].graveyard[0];
        expect(enteringCharacteristicsOf(card)).toEqual({
            types: ["Enchantment"],
            subtypes: ["Aura"],
        });
        card.entersAsTypeLine = {
            types: ["Enchantment"],
            subtypes: [],
        };
        expect(enteringCharacteristicsOf(card)).toEqual({
            types: ["Enchantment"],
            subtypes: [],
        });
        expect(card.entersAsTypeLine).toBeDefined();
        expect(card.types).toEqual(["Enchantment"]);
        expect(card.subtypes).toEqual(["Aura"]);
    });
});
