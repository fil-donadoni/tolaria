// Weatherlight (WTH) — green card behavior tests (ADR 0043 colour split).
// Each describe block cites the CR section it exercises.
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import {
    type CardInstanceState,
    type GameState,
    type StackItem,
    resolveTopOfStack,
} from "../../../../gre/state";
import { collectTriggers } from "../../../../gre/triggers";
import { registerTokenDefinition } from "../../../index";
import type { GameEvent } from "../../../types";
import { getDefinition } from "../../../index";

const gaeasBlessing = getDefinition("ee83d511-57e0-40fb-a4db-62f6c2c39888");

const FOREST = getDefinition("6f1c8cb0-38eb-408b-94e8-16db83999b3b").id;
const MILL_ABILITY = "gaeas-blessing-mill-shuffle";

/** A CARD_MILLED event for `instanceId`, owned by `owner` (issue #1055). */
const MILLED = (
    owner: string,
    instanceId: string,
    cardId?: string
): GameEvent =>
    ({
        type: "CARD_MILLED",
        ownerId: owner,
        cardInstanceId: instanceId,
        ...(cardId ? { cardId } : {}),
    }) as GameEvent;

/** Push a triggered ability onto the stack with its firing event, then resolve. */
function resolveTrigger(
    state: GameState,
    source: CardInstanceState,
    triggeredAbilityId: string,
    triggerEvent: StackItem["triggerEvent"]
): void {
    state.stack.push({
        ...source,
        zone: "stack",
        castById: source.controllerId,
        triggeredAbilityId,
        triggerSourceId: source.id,
        triggerEvent,
        targets: [],
    });
    resolveTopOfStack(state);
}

describe("Gaea's Blessing — mill self-trigger (CR 701.17 / 113.6k, issue #1055)", () => {
    it("collectTriggers fires the trigger when THIS card is milled (self-scope)", () => {
        const gaea = makeInstance(gaeasBlessing.id, {
            id: "gaea",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { graveyard: [gaea] }),
                makePlayer("p2"),
            ],
        });
        const fired = collectTriggers(state, [
            MILLED("p1", "gaea", gaeasBlessing.id),
        ]);
        expect(fired.some((t) => t.triggeredAbilityId === MILL_ABILITY)).toBe(
            true
        );
    });

    it("does NOT fire when a DIFFERENT card is milled (CR 603.2b self-scope)", () => {
        const gaea = makeInstance(gaeasBlessing.id, {
            id: "gaea",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { graveyard: [gaea] }),
                makePlayer("p2"),
            ],
        });
        const fired = collectTriggers(state, [MILLED("p1", "some-other-card")]);
        expect(fired.some((t) => t.triggeredAbilityId === MILL_ABILITY)).toBe(
            false
        );
    });

    it("resolving the trigger shuffles the owner's whole graveyard into their library", () => {
        const gaea = makeInstance(gaeasBlessing.id, {
            id: "gaea",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const junkA = makeInstance(FOREST, {
            id: "a",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const junkB = makeInstance(FOREST, {
            id: "b",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const libCard = makeInstance(FOREST, {
            id: "lib",
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    graveyard: [gaea, junkA, junkB],
                    library: [libCard],
                }),
                makePlayer("p2"),
            ],
        });
        resolveTrigger(
            state,
            gaea,
            MILL_ABILITY,
            MILLED("p1", "gaea", gaeasBlessing.id)
        );
        // Whole graveyard moved into the library (CR 701.24 "shuffle your
        // graveyard into your library"); order is randomized, so assert as a set.
        expect(state.players[0].graveyard).toHaveLength(0);
        expect(state.players[0].library.map((c) => c.id).sort()).toEqual([
            "a",
            "b",
            "gaea",
            "lib",
        ]);
    });

    it("end-to-end: a mill emits CARD_MILLED, the engine queues the trigger, and it shuffles back (millCards choke point)", () => {
        // Ad-hoc self-mill sorcery exercising the real mill Op → millCards path.
        registerTokenDefinition({
            id: "test-gaea-self-mill",
            name: "test-gaea-self-mill",
            rarity: "common",
            manaCost: { X: 1 },
            types: ["Sorcery"],
            targetRequirement: { type: "player", count: 1 },
            effects: [{ op: "mill", player: { target: 0 }, count: 1 }],
        });
        const gaea = makeInstance(gaeasBlessing.id, {
            id: "gaea",
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        });
        const junk = makeInstance(FOREST, {
            id: "junk",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { library: [gaea], graveyard: [junk] }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, "test-gaea-self-mill", "p1", [
            { type: "player", id: "p1" },
        ]);
        // Mill resolves: Gaea moves library→graveyard, millCards emits
        // CARD_MILLED, and the post-resolution scan queues Gaea's trigger.
        resolveTopOfStack(state);
        expect(
            state.stack.some((s) => s.triggeredAbilityId === MILL_ABILITY)
        ).toBe(true);
        // Resolve the trigger: the whole graveyard shuffles into the library.
        resolveTopOfStack(state);
        expect(state.players[0].graveyard).toHaveLength(0);
        const libIds = state.players[0].library.map((c) => c.id);
        expect(libIds).toContain("gaea");
        expect(libIds).toContain("junk");
    });
});

describe("Gaea's Blessing — the mill trigger shuffles the milled card's OWNER's graveyard (CR 701.17a / 108.4a, issue #3011)", () => {
    it("a stale non-owner controllerId on the source does not redirect the shuffle", () => {
        // Cast by p2 under a cross-player permission, the card reached p1's
        // graveyard still carrying p2 as `controllerId`; the trigger inherits
        // it. The shuffle must still act on the owner's zones.
        const gaea = makeInstance(gaeasBlessing.id, {
            id: "gaea",
            controllerId: "p2",
            ownerId: "p1",
            zone: "graveyard",
        });
        const ownersJunk = makeInstance(FOREST, {
            id: "p1-junk",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const castersJunk = makeInstance(FOREST, {
            id: "p2-junk",
            controllerId: "p2",
            ownerId: "p2",
            zone: "graveyard",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { graveyard: [gaea, ownersJunk] }),
                makePlayer("p2", { graveyard: [castersJunk] }),
            ],
        });
        resolveTrigger(
            state,
            gaea,
            MILL_ABILITY,
            MILLED("p1", "gaea", gaeasBlessing.id)
        );
        expect(state.players[0].graveyard).toHaveLength(0);
        expect(state.players[0].library.map((c) => c.id).sort()).toEqual([
            "gaea",
            "p1-junk",
        ]);
        expect(state.players[1].graveyard.map((c) => c.id)).toEqual([
            "p2-junk",
        ]);
    });
});

describe("Gaea's Blessing — a library → graveyard move that is not a mill (CR 113.6k / 109.5, issue #12816)", () => {
    it("fires on the general zone move and shuffles its OWNER's graveyard, whoever controlled the source last", () => {
        // "Put into your graveyard from your library" names the zone change,
        // not the mill keyword action (CR 701.17a): a spell that puts library
        // cards into the graveyard emits CARD_PUT_INTO_GRAVEYARD.
        registerTokenDefinition({
            id: "test-gaea-library-dump",
            name: "test-gaea-library-dump",
            rarity: "common",
            manaCost: { X: 1 },
            types: ["Sorcery"],
            effects: [
                {
                    op: "moveZone",
                    player: "controller",
                    from: "library",
                    to: "graveyard",
                },
            ],
        });
        // CR 109.5 — a card in a graveyard has no controller, so "your" is its
        // owner: the stale `controllerId` a cross-player cast left must not
        // aim the shuffle.
        const gaea = makeInstance(gaeasBlessing.id, {
            id: "gaea",
            controllerId: "p2",
            ownerId: "p1",
            zone: "library",
        });
        const junk = (owner: string) =>
            makeInstance(FOREST, {
                id: `${owner}-junk`,
                controllerId: owner,
                ownerId: owner,
                zone: "graveyard",
            });
        const state = makeState({
            players: [
                makePlayer("p1", { library: [gaea], graveyard: [junk("p1")] }),
                makePlayer("p2", { graveyard: [junk("p2")] }),
            ],
        });
        pushSpell(state, "test-gaea-library-dump", "p1", []);
        resolveTopOfStack(state);
        expect(state.players[0].graveyard.map((c) => c.id)).toContain("gaea");
        expect(
            state.stack.filter((s) => s.triggeredAbilityId === MILL_ABILITY)
        ).toHaveLength(1);

        resolveTopOfStack(state);
        const libraryIds = state.players[0].library.map((c) => c.id);
        expect(libraryIds).toContain("gaea");
        expect(libraryIds).toContain("p1-junk");
        expect(state.players[1].graveyard.map((c) => c.id)).toEqual([
            "p2-junk",
        ]);
        expect(state.players[1].library).toHaveLength(0);
    });
});
