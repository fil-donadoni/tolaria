// CR 707.12 — a copy of a card that a player casts "follows the rules for
// casting spells": it was cast, unlike a copy of a spell put on the stack,
// which "isn't cast" (CR 707.10). Both are copies, and both cease to exist off
// the stack (CR 707.10a); only the first answers "if it was cast" when the
// permanent it becomes enters (CR 400.7d). Every case casts and resolves
// through the engine's own path, so what is read is what the entry recorded.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { registerTokenDefinition } from "../../cards";
import { onPreparedCopyCast } from "../prepare";
import { compactState, expandState } from "../serialize";
import {
    getPlayer,
    processPendingActionTriggers,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";

/** Doomsday Excruciator: "When this creature enters, if it was cast, each
 *  player exiles all but the bottom six cards of their library face down." */
const DOOMSDAY = "542c89b6-48c6-4fcb-8a4c-b5ed2fa1d384";

/** Has p1 cast the exiled "dd" itself, free, during its own resolution. */
const CAST_CARD = "test:14999-cast-card";
registerTokenDefinition({
    id: CAST_CARD,
    rarity: "common",
    name: "Test Cast Card",
    manaCost: {},
    types: ["Sorcery"],
    resolve: (ctx) => {
        ctx.castChosenSpell("p1", "dd", "p1", {
            free: true,
            sourceZone: "exile",
        });
    },
});

/** Has p1 copy the exiled "dd" and cast the copy (CR 707.12). */
const CAST_COPY = "test:14999-cast-copy";
registerTokenDefinition({
    id: CAST_COPY,
    rarity: "common",
    name: "Test Cast Copy",
    manaCost: {},
    types: ["Sorcery"],
    resolve: (ctx) => {
        const copyId = ctx.createCardCopyInExile("p1", "dd");
        if (copyId === undefined) throw new Error("no copy was created");
        ctx.castChosenSpell("p1", copyId, "p1", {
            free: true,
            sourceZone: "exile",
        });
    },
});

/** Copies target spell: a copy put on the stack, never cast (CR 707.10). */
const COPY_SPELL = "test:14999-copy-spell";
registerTokenDefinition({
    id: COPY_SPELL,
    rarity: "common",
    name: "Test Copy Spell",
    manaCost: {},
    types: ["Instant"],
    targetRequirement: { type: "spell", count: 1 },
    resolve: (ctx) => {
        const target = ctx.targets?.[0];
        if (target?.type === "spell") ctx.copyStackItem(target.id);
    },
});

const COUNTER = "test:14999-counter";
registerTokenDefinition({
    id: COUNTER,
    rarity: "common",
    name: "Test Counter",
    manaCost: {},
    types: ["Instant"],
    targetRequirement: { type: "spell", count: 1 },
    resolve: (ctx) => {
        const target = ctx.targets?.[0];
        if (target) ctx.counter(target);
    },
});

/** "If a creature would enter and it wasn't cast, exile it instead": the
 *  entry replacement's own question (CR 614.1c), with no token clause. */
const EXILE_UNCAST = "test:14999-exile-uncast";
registerTokenDefinition({
    id: EXILE_UNCAST,
    rarity: "common",
    name: "Test Exile Uncast",
    manaCost: {},
    types: ["Enchantment"],
    replacementEffects: [
        {
            id: "test-14999-exile-uncast",
            oracleText:
                "If a creature would enter and it wasn't cast, exile it instead.",
            eventKind: "enters-battlefield",
            appliesTo: (event) =>
                event.kind === "enters-battlefield" &&
                !event.wasCast &&
                event.types.includes("Creature"),
            replace: (event) => {
                if (event.kind !== "enters-battlefield") {
                    throw new Error("unexpected event kind");
                }
                return {
                    kind: "modified",
                    event: { ...event, destination: "exile" },
                };
            },
        },
    ],
});

function library(owner: string): CardInstanceState[] {
    return Array.from({ length: 10 }, (_, i) =>
        makeInstance(DOOMSDAY, {
            id: `${owner}-lib-${i}`,
            controllerId: owner,
            ownerId: owner,
            zone: "library",
        })
    );
}

/** p1 holds Doomsday Excruciator "dd" in exile; both libraries hold ten. */
function board(): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", { library: library("p1") }),
            makePlayer("p2", { library: library("p2") }),
        ],
    });
    getPlayer(state, "p1").exile.push(
        makeInstance(DOOMSDAY, {
            id: "dd",
            controllerId: "p1",
            ownerId: "p1",
            zone: "exile",
        })
    );
    return state;
}

function drain(state: GameState): void {
    for (let i = 0; i < 20; i++) {
        processPendingActionTriggers(state);
        if (state.stack.length === 0) return;
        resolveTopOfStack(state);
    }
}

const libraries = (state: GameState) =>
    state.players.map((p) => p.library.length);

describe("a copy of a card that was cast (CR 707.12)", () => {
    it("the card itself, cast from exile, enters as cast", () => {
        const state = board();
        pushSpell(state, CAST_CARD, "p1");
        drain(state);
        expect(libraries(state)).toEqual([6, 6]);
    });

    it("its copy, cast from exile, enters as cast too", () => {
        const state = board();
        pushSpell(state, CAST_COPY, "p1");
        drain(state);
        const p1 = getPlayer(state, "p1");
        expect(p1.battlefield.map((c) => c.card.id)).toEqual([DOOMSDAY]);
        expect(libraries(state)).toEqual([6, 6]);
    });

    it("an entry replacement reads the cast copy as cast (CR 614.1c)", () => {
        const state = board();
        getPlayer(state, "p2").battlefield.push(
            makeInstance(EXILE_UNCAST, {
                id: "lock",
                controllerId: "p2",
                ownerId: "p2",
                zone: "battlefield",
            })
        );
        pushSpell(state, CAST_COPY, "p1");
        drain(state);
        expect(
            getPlayer(state, "p1").battlefield.map((c) => c.card.id)
        ).toEqual([DOOMSDAY]);
    });

    it("its copy enters as cast after a save with the copy on the stack", () => {
        const state = board();
        pushSpell(state, CAST_COPY, "p1");
        resolveTopOfStack(state);
        const reloaded = expandState(compactState(state));
        drain(reloaded);
        expect(libraries(reloaded)).toEqual([6, 6]);
        const entered = getPlayer(reloaded, "p1").battlefield[0]!;
        expect(entered.isCopy).toBeUndefined();
        expect(entered.castCopyOfCard).toBeUndefined();
    });

    it("a prepared copy cast is marked as a cast copy of a card (CR 723.3c)", () => {
        // A prepare spell's twin carries only the inset's types, cost, effects
        // and target (`insetSpellTwinDefinition`): no prepared copy asks "if it
        // was cast" of itself. Its spell is marked the same way all the same.
        const state = board();
        const spell = pushSpell(state, DOOMSDAY, "p1");
        spell.preparedCopyOf = "gone";
        onPreparedCopyCast(state, spell);
        expect(spell.isCopy).toBe(true);
        expect(spell.castCopyOfCard).toBe(true);
        drain(state);
        expect(libraries(state)).toEqual([6, 6]);
    });

    it("a copy of the spell put on the stack still enters as not cast (CR 707.10)", () => {
        const state = board();
        pushSpell(state, CAST_CARD, "p1");
        resolveTopOfStack(state);
        const spell = state.stack[state.stack.length - 1]!;
        expect(spell.card.id).toBe(DOOMSDAY);
        pushSpell(state, COPY_SPELL, "p2", [{ type: "spell", id: spell.id }]);
        resolveTopOfStack(state);
        // The copy resolves first: its entry must not trigger.
        processPendingActionTriggers(state);
        resolveTopOfStack(state);
        processPendingActionTriggers(state);
        expect(state.stack.map((s) => s.card.id)).toEqual([DOOMSDAY]);
        expect(libraries(state)).toEqual([10, 10]);
    });

    it("the cast copy still ceases to exist when it is countered (CR 707.10a)", () => {
        const state = board();
        pushSpell(state, CAST_COPY, "p1");
        resolveTopOfStack(state);
        const copy = state.stack[state.stack.length - 1]!;
        expect(copy.card.id).toBe(DOOMSDAY);
        pushSpell(state, COUNTER, "p2", [{ type: "spell", id: copy.id }]);
        drain(state);
        const p1 = getPlayer(state, "p1");
        expect(p1.exile.map((c) => c.id)).toEqual(["dd"]);
        expect(p1.graveyard.some((c) => c.id === copy.id)).toBe(false);
        expect(p1.hand.some((c) => c.id === copy.id)).toBe(false);
        expect(p1.battlefield).toEqual([]);
    });
});
