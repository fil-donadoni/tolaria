// The `cap` family of the Generated Vector (ADR 0192): derived Capabilities
// counted per admitted row and side, per zone and per seat, on a position
// written as a Scenario Spec. The committed admission list is empty, so every
// test here admits the row it reads itself.

import { describe, expect, it } from "vitest";
import type { ScenarioSpec } from "../../../../debugScenarioSpec";
import { buildPositionFromSpec } from "../../blade/build";
import type { GameState } from "../../../state";
import { getCardByName, getDefinition } from "../../../../cards";
import { strengthInPlay } from "../../capabilities/rules/strength";
import { generatedColumns, withAdmittedCapabilities } from "../columns";
import { generatedVector } from "../generate";
import { namedEntries, sortedNamedEntries } from "../vector";

/** A card's strength in play in whole reference bodies, the reference body at
 *  least: a stored vector counts in safe integers (ADR 0192, Amendment V). */
const strengthOf = (name: string) =>
    Math.max(
        1,
        Math.round(strengthInPlay(getDefinition(getCardByName(name).id)).points)
    );

const LAND_ENTERS = [
    { goal: "land-enters", relation: "enabler" },
    { goal: "land-enters", relation: "payoff" },
] as const;

/** Each seat holds a landfall payoff and sources of extra lands across its
 *  zones. */
function position(): GameState {
    const spec: ScenarioSpec = {
        phase: "PRECOMBAT_MAIN",
        turn: 3,
        landCount: 0,
        libraryCount: 0,
        cards: [
            { name: "Lotus Cobra", owner: "me", zone: "battlefield" },
            { name: "Exploration", owner: "me", zone: "battlefield" },
            { name: "Rampant Growth", owner: "me", zone: "hand" },
            { name: "Exploration", owner: "me", zone: "library", count: 2 },
            { name: "Tireless Tracker", owner: "me", zone: "graveyard" },
            { name: "Knight of the Reliquary", owner: "me", zone: "exile" },
            { name: "Lotus Cobra", owner: "opp", zone: "battlefield" },
            { name: "Exploration", owner: "opp", zone: "graveyard" },
            { name: "Exploration", owner: "opp", zone: "exile" },
            { name: "Tireless Tracker", owner: "opp", zone: "hand" },
            { name: "Exploration", owner: "opp", zone: "library", count: 3 },
        ],
    };
    return buildPositionFromSpec(spec, undefined, "capabilities: land-enters");
}

const capEntries = (state: GameState, seat: string): [string, number][] =>
    namedEntries(generatedVector(state, seat)).filter(([name]) =>
        name.startsWith("cap.")
    );

describe("generated vector — the cap family (ADR 0192)", () => {
    it("counts enabler and payoff per zone for both seats; the other seat's hand and library read zero", () => {
        const state = position();
        const me = state.players[0].id;
        const counted = withAdmittedCapabilities(LAND_ENTERS, () =>
            capEntries(state, me)
        );
        expect(Object.fromEntries(counted)).toEqual({
            "cap.land-enters.enabler.hand.self": 1,
            "cap.land-enters.enabler.library.self": 2,
            "cap.land-enters.enabler.battlefield.self": 1,
            "cap.land-enters.enabler.exile.self": 1,
            "cap.land-enters.enabler.graveyard.opp": 1,
            "cap.land-enters.enabler.exile.opp": 1,
            "cap.land-enters.payoff.battlefield.self": 1,
            "cap.land-enters.payoff.graveyard.self": 1,
            "cap.land-enters.payoff.battlefield.opp": 1,
        });
    });

    it("read for the other seat, its own hand and library count and the first seat's do not", () => {
        const state = position();
        const opp = state.players[1].id;
        const counted = withAdmittedCapabilities(LAND_ENTERS, () =>
            Object.fromEntries(capEntries(state, opp))
        );
        expect(counted["cap.land-enters.payoff.hand.self"]).toBe(1);
        expect(counted["cap.land-enters.enabler.library.self"]).toBe(3);
        expect(counted["cap.land-enters.enabler.hand.opp"]).toBeUndefined();
        expect(counted["cap.land-enters.enabler.library.opp"]).toBeUndefined();
    });

    it("a card exiled face down counts only for a seat allowed to look at it (CR 406.3)", () => {
        const state = position();
        const me = state.players[0].id;
        const exiled = state.players[1].exile[0];
        state.players[1].exile[0] = {
            ...exiled,
            faceDownBy: "face-down-exile",
        };
        const hidden = withAdmittedCapabilities(LAND_ENTERS, () =>
            Object.fromEntries(capEntries(state, me))
        );
        expect(hidden["cap.land-enters.enabler.exile.opp"]).toBeUndefined();
        state.players[1].exile[0] = {
            ...exiled,
            faceDownBy: "face-down-exile",
            knownTo: [me],
        };
        const shown = withAdmittedCapabilities(LAND_ENTERS, () =>
            Object.fromEntries(capEntries(state, me))
        );
        expect(shown["cap.land-enters.enabler.exile.opp"]).toBe(1);
    });

    it("admits a row per side: an admitted enabler side emits no payoff column", () => {
        const state = position();
        const me = state.players[0].id;
        const names = withAdmittedCapabilities([LAND_ENTERS[0]], () =>
            capEntries(state, me).map(([name]) => name)
        );
        expect(names.length).toBeGreaterThan(0);
        expect(names.filter((n) => n.includes(".payoff."))).toEqual([]);
    });

    it("with no row admitted no cap column exists, and admitting one moves no other column", () => {
        withAdmittedCapabilities([], () => {
            expect(
                generatedColumns().filter((n) => n.startsWith("cap."))
            ).toEqual([]);
            const state = position();
            const me = state.players[0].id;
            const before = generatedColumns().slice();
            const plain = sortedNamedEntries(generatedVector(state, me));
            const admitted = withAdmittedCapabilities(LAND_ENTERS, () => ({
                columns: generatedColumns().slice(),
                entries: sortedNamedEntries(generatedVector(state, me)),
            }));
            // The other families keep their indexes: the cap family is appended.
            expect(admitted.columns.slice(0, before.length)).toEqual(before);
            expect(
                admitted.entries.filter(([name]) => !name.startsWith("cap."))
            ).toEqual(plain);
            expect(generatedColumns()).toEqual(before);
        });
    });

    it("refuses to admit a goal no derivation rule reads (a retired row's id is none)", () => {
        expect(() =>
            withAdmittedCapabilities(
                [{ goal: "reanimatable-mv-2", relation: "enabler" }],
                () => generatedColumns()
            )
        ).toThrow(/reanimatable-mv-2\.enabler/);
    });

    it("an admitted meeting side with a magnitude sums it in a column of its own (ADR 0192, Decision 3)", () => {
        const spec: ScenarioSpec = {
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            landCount: 0,
            libraryCount: 0,
            cards: [
                { name: "Griselbrand", owner: "me", zone: "graveyard" },
                { name: "Serra Angel", owner: "me", zone: "graveyard" },
                { name: "Reanimate", owner: "me", zone: "hand" },
            ],
        };
        const state = buildPositionFromSpec(
            spec,
            undefined,
            "capabilities: magnitude"
        );
        const me = state.players[0].id;
        const counted = withAdmittedCapabilities(
            [{ goal: "cheat.creature-from-graveyard", relation: "payoff" }],
            () => Object.fromEntries(capEntries(state, me))
        );
        expect(counted).toEqual({
            "cap.cheat.creature-from-graveyard.payoff.graveyard.self": 2,
            // How strong each is in play, in reference bodies (ADR 0192,
            // Amendment III).
            "cap.cheat.creature-from-graveyard.payoff.strength.graveyard.self":
                strengthOf("Griselbrand") + strengthOf("Serra Angel"),
        });
        // A goal whose family declares no magnitude has no such column.
        expect(
            withAdmittedCapabilities(LAND_ENTERS, () =>
                generatedColumns().filter((n) => n.startsWith("cap."))
            ).filter((n) => n.split(".").length > 5)
        ).toEqual([]);
    });

    it("an admitted enabler side sums what its cards give in a column per quantity (ADR 0192 Amendment I, point 6)", () => {
        const spec: ScenarioSpec = {
            phase: "PRECOMBAT_MAIN",
            turn: 3,
            landCount: 0,
            libraryCount: 0,
            cards: [
                { name: "Thought Scour", owner: "me", zone: "hand" },
                { name: "Entomb", owner: "me", zone: "hand" },
                { name: "Bazaar of Baghdad", owner: "me", zone: "battlefield" },
                { name: "Wheel of Fortune", owner: "me", zone: "graveyard" },
            ],
        };
        const state = buildPositionFromSpec(
            spec,
            undefined,
            "capabilities: enabler quantities"
        );
        const me = state.players[0].id;
        const counted = withAdmittedCapabilities(
            [{ goal: "in-graveyard.land", relation: "enabler" }],
            () => Object.fromEntries(capEntries(state, me))
        );
        expect(counted).toEqual({
            "cap.in-graveyard.land.enabler.hand.self": 2,
            // Thought Scour mills two, Entomb finds one of its choice.
            "cap.in-graveyard.land.enabler.cards.hand.self": 3,
            "cap.in-graveyard.land.enabler.chosen.hand.self": 1,
            // Bazaar of Baghdad discards three of its choice, again each turn.
            "cap.in-graveyard.land.enabler.battlefield.self": 1,
            "cap.in-graveyard.land.enabler.cards.battlefield.self": 3,
            "cap.in-graveyard.land.enabler.chosen.battlefield.self": 1,
            "cap.in-graveyard.land.enabler.repeatable.battlefield.self": 1,
            // A whole hand is a count computed in play: it counts no card.
            "cap.in-graveyard.land.enabler.graveyard.self": 1,
        });
        // The payoff side reads no quantities.
        expect(
            withAdmittedCapabilities(
                [{ goal: "in-graveyard.land", relation: "payoff" }],
                () => generatedColumns().filter((n) => n.startsWith("cap."))
            ).filter((n) => /\.(cards|chosen|repeatable)\./.test(n))
        ).toEqual([]);
    });
});
