// CR 702.44a — Sunburst from the bare `staticAbilities` string. A compiled
// Sunburst card carries only `"sunburst"`; `expandSunburst` (the
// `getDefinition` keyword expansion) declares the entry-counter clause and the
// mana-spent capture it counts. Without it every compiled Sunburst card entered
// with zero counters — the user report: Engineered Explosives cast for X=2,
// sacrificed, and the opponent's mana-value-2 permanents survived.
//
// Driven through the real cast kernel (`commitCast`, the mana leg captures the
// per-colour record), `resolveTopOfStack` (the entry counters) and the
// activation path (`activateAbilityOnState`) — no hand-placed counter.

import { describe, expect, it } from "vitest";
import {
    getAllCatalogueCards,
    getCardByName,
    getDefinition,
} from "../../cards";
import { countSunburst } from "../../cards/abilities/sunburst";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { activateAbilityOnState } from "../activation";
import { commitCast } from "../castCommit";
import {
    createTokenPermanents,
    getPlayer,
    normalizeManaCost,
    resolveTopOfStack,
    type GameState,
} from "../state";

const ENGINEERED_EXPLOSIVES = "8492a272-e595-4f94-a6eb-08d29f211fd6";
const ETCHED_ORACLE = "1b4e70c6-8f74-4b0b-9ad7-33fce05c401b";
const PENTAD_PRISM = "672b9b16-daef-44e6-9a3a-cfd9f3c78bc7";

type Pool = Partial<Record<"W" | "U" | "B" | "R" | "G" | "C", number>>;

/** `cardId` in p1's hand, `pool` floating, p1 with priority in its main
 *  phase; `opp` / `own` are extra battlefield permanents by card name. */
function position(
    cardId: string,
    pool: Pool,
    opp: string[] = [],
    own: string[] = []
): GameState {
    const spell = makeInstance(cardId, {
        id: "spell",
        controllerId: "p1",
        ownerId: "p1",
        zone: "hand",
    });
    const onBoard = (names: string[], who: string) =>
        names.map((name, i) =>
            makeInstance(getCardByName(name)!.id, {
                id: `${who}-${i}-${name}`,
                controllerId: who,
                ownerId: who,
            })
        );
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [spell],
                battlefield: onBoard(own, "p1"),
            }),
            makePlayer("p2", { battlefield: onBoard(opp, "p2") }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
        phase: "PRECOMBAT_MAIN",
    });
    Object.assign(state.players[0].manaPool, pool);
    return state;
}

/** Cast `spell` through the Cast Commit kernel paying `manaCost` from the
 *  floating pool, then resolve it. */
function castAndResolve(
    state: GameState,
    cardId: string,
    manaCost: CardDefinition["manaCost"],
    chosenX?: number
) {
    const item = commitCast(state, {
        casterId: "p1",
        cardInstanceId: "spell",
        cardDef: getDefinition(cardId),
        manaCost: manaCost!,
        source: { zone: "hand" },
        legs: {},
        record: {},
        mode: {},
        placement: { kind: "announce" },
        ...(chosenX !== undefined ? { chosenX } : {}),
    });
    expect(item).not.toBeNull();
    resolveTopOfStack(state);
    const permanent = getPlayer(state, "p1").battlefield.find(
        (c) => c.id === "spell"
    );
    expect(permanent).toBeDefined();
    return permanent!;
}

describe("Engineered Explosives — compiled Sunburst (CR 702.44a)", () => {
    it("X=2 paid with {G}{W}: two charge counters, and the sweep destroys exactly the mana-value-2 nonland permanents", () => {
        const state = position(
            ENGINEERED_EXPLOSIVES,
            { G: 1, W: 1 },
            ["Llanowar Elves", "Grizzly Bears", "Centaur Courser", "Forest"],
            ["Grizzly Bears"]
        );
        // A mana-value-0 token: what a zero-counter Explosives would destroy.
        createTokenPermanents(
            state,
            {
                name: "Soldier",
                types: ["Creature"],
                subtypes: ["Soldier"],
                power: 1,
                toughness: 1,
                colors: ["W"],
            },
            "p2"
        );
        const ee = castAndResolve(state, ENGINEERED_EXPLOSIVES, { X: 2 }, 2);
        expect(ee.counters?.charge).toBe(2);

        // "{2}, Sacrifice this artifact: Destroy each nonland permanent with
        // mana value equal to the number of charge counters on this artifact."
        Object.assign(state.players[0].manaPool, { C: 2 });
        state.priorityPlayerId = "p1";
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "spell",
            abilityId: getDefinition(ENGINEERED_EXPLOSIVES)
                .activatedAbilities![0].id,
        });
        resolveTopOfStack(state);

        const names = (who: string) =>
            getPlayer(state, who)
                .battlefield.map((c) => getDefinition(c.card.id).name)
                .sort();
        // Both sides' Grizzly Bears (mana value 2) are gone; mana value 1, 3,
        // 0 (the token) and the land stay.
        expect(names("p2")).toEqual([
            "Centaur Courser",
            "Forest",
            "Llanowar Elves",
            "Soldier",
        ]);
        expect(names("p1")).toEqual([]);
    });

    it("X=2 paid with {G}{G}: one charge counter — colours, not pips", () => {
        const state = position(ENGINEERED_EXPLOSIVES, { G: 2 });
        const ee = castAndResolve(state, ENGINEERED_EXPLOSIVES, { X: 2 }, 2);
        expect(ee.counters?.charge).toBe(1);
    });
});

describe("a compiled Sunburst creature enters with +1/+1 counters (CR 702.44a)", () => {
    it("Etched Oracle paid with three colours: three +1/+1 counters, no charge counter", () => {
        const state = position(ETCHED_ORACLE, { W: 1, U: 1, B: 1, C: 1 });
        const oracle = castAndResolve(state, ETCHED_ORACLE, { X: 4 });
        expect(oracle.counters?.["+1/+1"]).toBe(3);
        expect(oracle.counters?.charge ?? 0).toBe(0);
    });
});

describe("a hand-written Sunburst card is not doubled (CR 702.44d)", () => {
    it("Pentad Prism paid with {W}{U}: two charge counters, not four", () => {
        const state = position(PENTAD_PRISM, { W: 1, U: 1 });
        const prism = castAndResolve(
            state,
            PENTAD_PRISM,
            normalizeManaCost(getDefinition(PENTAD_PRISM).manaCost!)
        );
        expect(prism.counters?.charge).toBe(2);
    });
});

describe("catalogue guard: every Sunburst definition resolves enforced (CR 702.44a)", () => {
    it("each resolved definition carrying sunburst has one sunburst entry per instance and noteManaSpent", () => {
        const sunburst = getAllCatalogueCards().filter(
            (d) => countSunburst(d.staticAbilities) > 0
        );
        // The compiled ones are the population the bug hid in.
        expect(sunburst.length).toBeGreaterThanOrEqual(9);
        const offenders = sunburst
            .filter((d) => {
                const entries = (d.entersWith?.counters ?? []).filter(
                    (c) => c.count === "sunburst"
                ).length;
                return (
                    entries !== countSunburst(d.staticAbilities) ||
                    d.noteManaSpent !== true
                );
            })
            .map((d) => d.name);
        expect(offenders).toEqual([]);
    });
});
