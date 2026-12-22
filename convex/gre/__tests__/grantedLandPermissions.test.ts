// CR 305.2 + CR 113.1 / 611.2a — the two land-play statics a resolving effect
// can GRANT to one permanent ("… and gains \"You may play lands from your
// graveyard\" and \"You may play an additional land on each of your
// turns.\""). Each is a layer-6 grant of an ability string onto the
// recipient; the land-drop limit and the graveyard play permission read the
// recipient's live ability multiset, so the grant ends with the permanent
// (CR 400.7) or when it loses its abilities (CR 613.1f).

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import {
    ADDITIONAL_LAND_DROP_ABILITY,
    GRAVEYARD_LAND_PLAY_ABILITY,
} from "../constants";
import {
    canPlayLandsFromGraveyard,
    getGraveyardPlayPermissions,
    getLandDropLimit,
    getLegalActions,
} from "../rules";
import {
    getPlayer,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";
import { getDefinition } from "../../cards/index";

const mountain = () => getDefinition("eace2c85-976c-425e-9800-5a6ccbd91b56");

const vanilla: CardDefinition = {
    id: "test-only-land-grant-vanilla",
    rarity: "common",
    name: "Test Land Grant Vanilla",
    manaCost: { C: 2 },
    types: ["Creature"],
    subtypes: ["Bear"],
    power: 2,
    toughness: 2,
};

function grantSpell(ability: string): CardDefinition {
    return {
        id: `test-only-land-grant-${ability}`,
        rarity: "common",
        name: `Test Land Grant ${ability}`,
        manaCost: { G: 1 },
        types: ["Sorcery"],
        targetRequirement: { type: "Creature", count: 1 },
        // CR 611.2a — no duration: the grant is indefinite.
        effects: [{ op: "grantAbility", target: { target: 0 }, ability }],
    };
}

const DEFS = [
    vanilla,
    grantSpell(GRAVEYARD_LAND_PLAY_ABILITY),
    grantSpell(ADDITIONAL_LAND_DROP_ABILITY),
];

function withDefs(run: () => void, defs = DEFS): void {
    const [head, ...rest] = defs;
    if (!head) return run();
    withTemporaryDefinition(head, () => withDefs(run, rest));
}

function bear(): CardInstanceState {
    return makeInstance(vanilla.id, {
        id: "bear",
        controllerId: "p1",
        ownerId: "p1",
        isSummoningSick: false,
    });
}

function board(): GameState {
    const gyMountain = makeInstance(mountain().id, {
        id: "gy-mountain",
        zone: "graveyard",
        controllerId: "p1",
        ownerId: "p1",
    });
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [bear()],
                graveyard: [gyMountain],
            }),
            makePlayer("p2"),
        ],
        priorityPlayerId: "p1",
    });
}

function grant(state: GameState, ability: string): void {
    pushSpell(state, `test-only-land-grant-${ability}`, "p1", [
        { type: "permanent", id: "bear" },
    ]);
    resolveTopOfStack(state);
}

describe("granted additional land drop (CR 305.2, CR 611.2a)", () => {
    it("raises the controller's land-drop limit while the recipient stays", () => {
        withDefs(() => {
            const state = board();
            const p1 = () => getPlayer(state, "p1");
            expect(getLandDropLimit(state, p1())).toBe(1);
            grant(state, ADDITIONAL_LAND_DROP_ABILITY);
            expect(getLandDropLimit(state, p1())).toBe(2);
            expect(getLandDropLimit(state, getPlayer(state, "p2"))).toBe(1);
            // CR 400.7 — the permanent leaves: the grant goes with it.
            removePermanentTo(state, "bear", "graveyard", "destroy");
            expect(getLandDropLimit(state, p1())).toBe(1);
        });
    });

    it("the client's land-drop header reads the same limit off the projection (wire format)", () => {
        withDefs(() => {
            const state = board();
            grant(state, ADDITIONAL_LAND_DROP_ABILITY);
            const projected = projectPublicState(state, 1, "p1");
            // `src/lib/land-drops.ts` reads exactly this off the projection.
            expect(
                getLandDropLimit(projected, projected.players[0] as never)
            ).toBe(2);
        });
    });
});

describe("granted graveyard land play (CR 305.1, CR 611.2a)", () => {
    it("licenses the controller to play a land from their graveyard, tagged with the recipient", () => {
        withDefs(() => {
            const state = board();
            const p1 = () => getPlayer(state, "p1");
            expect(canPlayLandsFromGraveyard(state, p1())).toBe(false);
            grant(state, GRAVEYARD_LAND_PLAY_ABILITY);
            expect(getGraveyardPlayPermissions(state, p1())).toEqual([
                { actions: ["play-land"], sourceId: "bear" },
            ]);
            expect(canPlayLandsFromGraveyard(state, p1())).toBe(true);
            expect(
                canPlayLandsFromGraveyard(state, getPlayer(state, "p2"))
            ).toBe(false);
            const gyMountain = p1().graveyard[0]!;
            expect(getLegalActions(state, p1(), gyMountain)).toContain("play");
            removePermanentTo(state, "bear", "graveyard", "destroy");
            expect(canPlayLandsFromGraveyard(state, p1())).toBe(false);
        });
    });

    it("the projection offers the graveyard land to its owner (frontend wiring)", () => {
        withDefs(() => {
            const state = board();
            const before = projectPublicState(state, 1, "p1");
            expect(
                before.players[0].graveyard.find((c) => c.id === "gy-mountain")!
                    .legalActions
            ).toBeUndefined();
            grant(state, GRAVEYARD_LAND_PLAY_ABILITY);
            const projected = projectPublicState(state, 1, "p1");
            const slim = projected.players[0].graveyard.find(
                (c) => c.id === "gy-mountain"
            )!;
            expect(slim.legalActions).toContain("play");
        });
    });
});
