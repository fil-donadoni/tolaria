// A compiled "when[ever] enchanted / equipped creature dies" head reaches the
// engine as a REAL trigger (CR 700.4 + CR 603.10a, issue #9785).
//
// The grammar tests prove the Oracle text lowers to `{ kind: "died", scope:
// "host" }`. They cannot prove the rebuilt ability FIRES: the state-based
// action that follows the death (CR 704.5m for an Aura, CR 704.5n for an
// Equipment) detaches the source BEFORE the trigger is collected, so a test of
// the live attachment sees nothing. Every test below compiles a real Oracle
// row, registers it, and drives the real order: the zone move, the SBA sweep
// that detaches and only then drains the events onto the stack, the
// resolution.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { checkStateBasedActions } from "../sba";
import { removePermanentTo, resolveTopOfStack, type GameState } from "../state";

/** Compile a real Oracle row and register it as a playable definition. */
function register(
    id: string,
    card: ReturnType<typeof oracleCard>
): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    const definition = {
        ...outcome.definition,
        id,
        rarity: "common" as const,
    } as CardDefinition;
    registerTokenDefinition(definition);
    return definition;
}

const SYLVOK_LIFESTAFF = register(
    "test-9785-sylvok-lifestaff",
    oracleCard({
        name: "Sylvok Lifestaff",
        manaCost: "{1}",
        typeLine: "Artifact — Equipment",
        oracleText:
            "Equipped creature gets +1/+0.\nWhenever equipped creature dies, you gain 3 life.\nEquip {1}",
        power: undefined,
        toughness: undefined,
    })
);

const ELEPHANT_GUIDE = register(
    "test-9785-elephant-guide",
    oracleCard({
        name: "Elephant Guide",
        manaCost: "{2}{G}",
        typeLine: "Enchantment — Aura",
        oracleText:
            "Enchant creature\nEnchanted creature gets +3/+3.\nWhen enchanted creature dies, create a 3/3 green Elephant creature token.",
        power: undefined,
        toughness: undefined,
    })
);

const CREATURE_BOND = register(
    "test-12789-creature-bond",
    oracleCard({
        name: "Creature Bond",
        manaCost: "{X}{U}",
        typeLine: "Enchantment — Aura",
        oracleText:
            "Enchant creature\nWhen enchanted creature dies, this Aura deals damage equal to that creature's toughness to the creature's controller.",
        power: undefined,
        toughness: undefined,
    })
);

/** A 1/5, so "that creature's toughness" (5) is told from its power (1) and
 *  from the 2/2 default. */
const WALL = register(
    "test-12789-wall",
    oracleCard({
        name: "Test Wall",
        typeLine: "Creature — Wall",
        oracleText: "",
        power: "1",
        toughness: "5",
    })
);

const BEAR = register(
    "test-9785-bear",
    oracleCard({ name: "Test Bear", oracleText: "" })
);

/** p1 holds `source` attached to `hostId`; each player has one bear. */
function board(source: CardDefinition): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                life: 20,
                battlefield: [
                    makeInstance(source.id, {
                        id: "src",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                    makeInstance(BEAR.id, {
                        id: "bear1",
                        controllerId: "p1",
                        ownerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(BEAR.id, {
                        id: "bear2",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

function attach(state: GameState, hostId: string): void {
    state.players[0]!.battlefield.find((c) => c.id === "src")!.attachedTo =
        hostId;
}

/** The real order: the death, then the SBA sweep that detaches the source
 *  and only then drains the pending events onto the stack. */
function kill(state: GameState, id: string): void {
    state.pendingEvents = [];
    removePermanentTo(state, id, "graveyard");
    checkStateBasedActions(state);
}

describe("compiled host-dies head — an Equipment (CR 301.5a, CR 700.4, CR 704.5n)", () => {
    it("fires when the equipped creature dies, though the SBA detached it", () => {
        const state = board(SYLVOK_LIFESTAFF);
        attach(state, "bear1");
        kill(state, "bear1");
        expect(
            state.players[0]!.battlefield.find((c) => c.id === "src")!
                .attachedTo
        ).toBeUndefined();
        expect(state.stack).toHaveLength(1);
        while (state.stack.length > 0) resolveTopOfStack(state);
        expect(state.players[0]!.life).toBe(23);
    });

    it("does not fire when a creature it is not attached to dies", () => {
        const state = board(SYLVOK_LIFESTAFF);
        attach(state, "bear1");
        kill(state, "bear2");
        expect(state.stack).toHaveLength(0);
    });
});

describe("compiled host-dies head — an Aura (CR 303.4b, CR 700.4, CR 704.5m)", () => {
    it("fires when the enchanted creature dies, the Aura already in the graveyard", () => {
        const state = board(ELEPHANT_GUIDE);
        attach(state, "bear2");
        kill(state, "bear2");
        expect(state.players[0]!.graveyard.some((c) => c.id === "src")).toBe(
            true
        );
        expect(state.stack).toHaveLength(1);
        while (state.stack.length > 0) resolveTopOfStack(state);
        // The Elephant is p1's one token: the Aura's controller creates it.
        expect(
            state.players[0]!.battlefield.filter((c) => c.isToken === true)
        ).toHaveLength(1);
    });

    it("does not fire when a creature it does not enchant dies", () => {
        const state = board(ELEPHANT_GUIDE);
        attach(state, "bear2");
        kill(state, "bear1");
        expect(state.stack).toHaveLength(0);
    });
});

describe("compiled host-dies head — the dead creature's last-known P/T (CR 603.10a, issue #12789)", () => {
    function bondBoard(): GameState {
        const state = board(CREATURE_BOND);
        state.players[1]!.battlefield.push(
            makeInstance(WALL.id, {
                id: "wall",
                controllerId: "p2",
                ownerId: "p2",
            })
        );
        attach(state, "wall");
        return state;
    }

    it("deals the dead host's toughness to the host's controller, the Aura already in the graveyard", () => {
        const state = bondBoard();
        kill(state, "wall");
        expect(state.players[0]!.graveyard.some((c) => c.id === "src")).toBe(
            true
        );
        expect(state.stack).toHaveLength(1);
        while (state.stack.length > 0) resolveTopOfStack(state);
        expect(state.players[1]!.life).toBe(15);
        expect(state.players[0]!.life).toBe(20);
    });

    it("does not fire when a creature it does not enchant dies", () => {
        const state = bondBoard();
        kill(state, "bear2");
        expect(state.stack).toHaveLength(0);
    });
});
