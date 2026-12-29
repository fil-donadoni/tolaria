// The `cast-mana-value-lock` static (CR 601.3): "<casters> can't cast <class>
// spells with mana value <bound>" as data, read by the one shared cast gate
// (`castProhibitionReason`, `convex/cards/castRestrictions.ts`). The bound is a
// number or the caster's own live land count; the mana value of an `{X}` spell
// is judged at the announced X (CR 202.3e).

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "../../cards";
import { castProhibitionReason } from "../../cards/castRestrictions";
import type { ManaCost, StaticCastManaValueLock } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import { getLegalActions } from "../rules";
import { getPlayer, resolveTopOfStack, type GameState } from "../state";

const LOCK_TEXT = "Test lock: can't cast that spell.";

function registerLock(
    id: string,
    lock: Pick<StaticCastManaValueLock, "players" | "spells" | "bound">
): string {
    registerTokenDefinition({
        id,
        rarity: "rare",
        name: `Test Lock ${id}`,
        manaCost: {},
        types: ["Enchantment"],
        staticEffects: [
            {
                kind: "cast-mana-value-lock",
                id: `${id}-lock`,
                oracleText: LOCK_TEXT,
                ...lock,
            },
        ],
    });
    return id;
}

const LANDS_LOCK = registerLock("test:mv-lock-lands", {
    players: { relation: "opponent" },
    spells: { excludeTypes: "Creature" },
    bound: { greaterThan: "lands-caster-controls" },
});
const FOUR_LOCK = registerLock("test:mv-lock-four", {
    players: { relation: "any" },
    spells: { excludeTypes: "Creature" },
    bound: { atLeast: 4 },
});

function registerSpell(
    id: string,
    type: "Instant" | "Creature",
    manaCost: ManaCost
): string {
    registerTokenDefinition({
        id,
        rarity: "common",
        name: `Test Spell ${id}`,
        manaCost,
        types: [type],
        ...(type === "Creature"
            ? { power: 1, toughness: 1 }
            : { resolve: () => {} }),
    });
    return id;
}

const FREE = registerSpell("test:mv-lock-mv0", "Instant", {});
const THREE = registerSpell("test:mv-lock-mv3", "Instant", { X: 3 });
const FOUR = registerSpell("test:mv-lock-mv4", "Instant", { X: 4 });
const BIG_CREATURE = registerSpell("test:mv-lock-creature", "Creature", {
    X: 6,
});
/** {X}{X}{1}: each point of X is worth two (CR 202.3e). */
const DOUBLE_X = registerSpell("test:mv-lock-xx", "Instant", {
    X: "X",
    xFactor: 2,
    generic: 1,
});

/** Casts p2's hand card "probe" at `chosenX` as it resolves (CR 608.2g). */
const RESOLUTION_CASTER = "test:mv-lock-resolution-caster";
registerTokenDefinition({
    id: RESOLUTION_CASTER,
    rarity: "common",
    name: "Test Lock Resolution Caster",
    manaCost: {},
    types: ["Sorcery"],
    resolve: (ctx) => {
        ctx.castChosenSpell("p2", "probe", "p2", { chosenX: 1 });
    },
});

/** Reads the largest X the resolution-time cast of "probe" is offered. */
const X_READER = "test:mv-lock-x-reader";
let offeredMaxX: number | undefined;
registerTokenDefinition({
    id: X_READER,
    rarity: "common",
    name: "Test Lock X Reader",
    manaCost: {},
    types: ["Sorcery"],
    resolve: (ctx) => {
        offeredMaxX = ctx.getMaxAffordableX("p2", "probe");
    },
});

/** The lock's controller is p1; p2 holds `spellId` and controls `lands`
 *  Islands. p1 controls seven, so a count read off the wrong seat shows. */
function board(lockId: string | undefined, spellId: string, lands: number) {
    const island = getCardByName("Island")!.id;
    const landsOf = (playerId: string, count: number) =>
        Array.from({ length: count }, (_, i) =>
            makeInstance(island, {
                id: `${playerId}-land-${i}`,
                controllerId: playerId,
                ownerId: playerId,
                isSummoningSick: false,
            })
        );
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: landsOf("p1", 7).concat(
                    lockId
                        ? [
                              makeInstance(lockId, {
                                  id: "lock",
                                  controllerId: "p1",
                                  ownerId: "p1",
                              }),
                          ]
                        : []
                ),
            }),
            makePlayer("p2", {
                battlefield: landsOf("p2", lands),
                hand: [
                    makeInstance(spellId, {
                        id: "probe",
                        controllerId: "p2",
                        ownerId: "p2",
                        zone: "hand",
                    }),
                ],
                manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 9 },
            }),
        ],
        activePlayerId: "p2",
        priorityPlayerId: "p2",
        phase: "PRECOMBAT_MAIN",
    });
}

function reason(
    state: GameState,
    casterId = "p2",
    chosenX?: number
): string | undefined {
    const probe = getPlayer(state, "p2").hand[0];
    return castProhibitionReason(casterId, probe, state, chosenX);
}

describe("cast-mana-value-lock: the caster's land count (CR 601.3)", () => {
    it("forbids a spell whose mana value exceeds the caster's lands, not one equal to them", () => {
        expect(reason(board(LANDS_LOCK, THREE, 2))).toBe(LOCK_TEXT);
        expect(reason(board(LANDS_LOCK, THREE, 3))).toBeUndefined();
        expect(reason(board(LANDS_LOCK, FREE, 0))).toBeUndefined();
    });
    it("counts lands live: one more land lifts it, a lost one restores it", () => {
        const state = board(LANDS_LOCK, THREE, 3);
        const lost = getPlayer(state, "p2").battlefield.pop()!;
        expect(reason(state)).toBe(LOCK_TEXT);
        getPlayer(state, "p2").battlefield.push(lost);
        expect(reason(state)).toBeUndefined();
    });
    it("counts by control and by live type, on either battlefield", () => {
        const state = board(LANDS_LOCK, THREE, 2);
        // CR 109.4 — control decides, whichever array holds the permanent.
        getPlayer(state, "p1").battlefield[0].controllerId = "p2";
        expect(reason(state)).toBeUndefined();
        getPlayer(state, "p2").battlefield[0].types = ["Artifact"];
        expect(reason(state)).toBe(LOCK_TEXT);
    });
    it("leaves creature spells and the lock's controller alone", () => {
        expect(reason(board(LANDS_LOCK, BIG_CREATURE, 0))).toBeUndefined();
        // p1 as the caster has seven lands; strip them so only the relation
        // can answer (CR 109.5).
        const state = board(LANDS_LOCK, FOUR, 0);
        getPlayer(state, "p1").battlefield = getPlayer(
            state,
            "p1"
        ).battlefield.filter((c) => c.id === "lock");
        expect(reason(state, "p1")).toBeUndefined();
        expect(reason(state, "p2")).toBe(LOCK_TEXT);
    });
    it("ends with its source (CR 611.3b)", () => {
        expect(reason(board(undefined, FOUR, 0))).toBeUndefined();
    });
});

describe("cast-mana-value-lock: a printed number (CR 601.3)", () => {
    it("forbids the bound itself and above, for every player", () => {
        expect(reason(board(FOUR_LOCK, THREE, 0))).toBeUndefined();
        expect(reason(board(FOUR_LOCK, FOUR, 9))).toBe(LOCK_TEXT);
        expect(reason(board(FOUR_LOCK, FOUR, 9), "p1")).toBe(LOCK_TEXT);
        expect(reason(board(FOUR_LOCK, BIG_CREATURE, 0))).toBeUndefined();
    });
});

describe("cast-mana-value-lock: {X} is the announced value (CR 202.3e, 601.3a)", () => {
    it("lets an {X} spell begin while X = 0 is legal, then judges the X chosen", () => {
        const state = board(LANDS_LOCK, DOUBLE_X, 3);
        expect(reason(state)).toBeUndefined();
        expect(reason(state, "p2", 1)).toBeUndefined();
        expect(reason(state, "p2", 2)).toBe(LOCK_TEXT);
    });
    it("a cast during resolution is judged at its X too (CR 608.2g)", () => {
        const run = (lands: number) => {
            const state = board(LANDS_LOCK, DOUBLE_X, lands);
            pushSpell(state, RESOLUTION_CASTER, "p2");
            resolveTopOfStack(state);
            return state.stack.some((item) => item.id === "probe");
        };
        expect(run(3)).toBe(true);
        expect(run(2)).toBe(false);
    });
    it("a cast during resolution is not offered an X the lock forbids", () => {
        const maxX = (lockId: string | undefined) => {
            const state = board(lockId, DOUBLE_X, 3);
            pushSpell(state, X_READER, "p2");
            resolveTopOfStack(state);
            return offeredMaxX;
        };
        expect(maxX(undefined)).toBeGreaterThan(1);
        expect(maxX(LANDS_LOCK)).toBe(1);
    });
});

describe("cast-mana-value-lock: the legal action, server and wire (CR 601.3)", () => {
    it("removes the cast from the caster's legal actions", () => {
        const actions = (lands: number) => {
            const state = board(LANDS_LOCK, THREE, lands);
            const p2 = getPlayer(state, "p2");
            return getLegalActions(state, p2, p2.hand[0]);
        };
        expect(actions(3)).toContain("cast");
        expect(actions(2)).not.toContain("cast");
    });
    it("the caster's projected hand carries the same answer", () => {
        const wire = (lands: number) => {
            const view = projectPublicState(
                board(LANDS_LOCK, THREE, lands),
                1,
                "p2"
            );
            const probe = view.players.find((p) => p.id === "p2")!.hand[0];
            return (probe as { legalActions?: string[] }).legalActions ?? [];
        };
        expect(wire(3)).toContain("cast");
        expect(wire(2)).not.toContain("cast");
    });
});
