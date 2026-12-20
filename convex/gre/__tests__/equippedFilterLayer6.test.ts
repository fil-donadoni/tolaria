// "Equipped creatures you control have double strike" — a layer-6 grant whose
// AFFECTED SET is read off the board (CR 301.5a: the equipped creature is the
// one an Equipment is attached to; CR 613.1f: ability-adding effects apply in
// layer 6). The target's own view carries no attachments — only the
// Equipment's `attachedTo` names the host — so `PermanentFilter.equipped` is
// answered against the live board the layer-6 derivation walks.
//
// Exercised through the compiled-static seam (`compiledStaticEffects`, the
// JSON descriptor a hand-written card declares), the real attach choke point
// (`attachOnBattlefield`) followed by the SBA pass that re-derives layer 6 at
// every stable transition, and the wire projection.
import { describe, expect, it } from "vitest";
import { projectPublicState } from "../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import { matchesPermanentFilter } from "../../cards/filters";
import type { CardDefinition } from "../../cards/types";
import { syncLayer6 } from "../layer6";
import { checkStateBasedActions } from "../sba";
import {
    attachOnBattlefield,
    type CardInstanceState,
    type GameState,
} from "../state";

const SOURCE: CardDefinition = {
    id: "equipped-filter-test-source",
    name: "Equipped Filter Test Source",
    rarity: "common",
    types: ["Enchantment"],
    oracleText: "Equipped creatures you control have double strike.",
    compiledStaticEffects: [
        {
            kind: "keyword-grant",
            keyword: "double strike",
            filter: {
                types: "Creature",
                controllerRelation: "you",
                equipped: true,
            },
        },
    ],
} as CardDefinition;

const EQUIPMENT: CardDefinition = {
    id: "equipped-filter-test-equipment",
    name: "Equipped Filter Test Equipment",
    rarity: "common",
    types: ["Artifact"],
    subtypes: ["Equipment"],
    oracleText: "",
} as CardDefinition;

const bears = getCardByName("Grizzly Bears");
/** A real Aura ("Enchant creature"), so the SBA pass keeps it attached. */
const holyStrength = getCardByName("Holy Strength");

function perm(
    defId: string,
    id: string,
    controllerId: "p1" | "p2",
    seq: number
): CardInstanceState {
    return makeInstance(defId, {
        id,
        controllerId,
        ownerId: controllerId,
        isSummoningSick: false,
        staticSeq: seq,
    });
}

function withDefs<T>(fn: () => T): T {
    return withTemporaryDefinition(SOURCE, () =>
        withTemporaryDefinition(EQUIPMENT, fn)
    );
}

function board(): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    perm(SOURCE.id, "source", "p1", 1),
                    perm(bears.id, "bear-a", "p1", 2),
                    perm(bears.id, "bear-b", "p1", 3),
                    perm(EQUIPMENT.id, "sword", "p1", 4),
                    perm(holyStrength.id, "aura", "p1", 5),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    perm(bears.id, "their-bear", "p2", 6),
                    perm(EQUIPMENT.id, "their-sword", "p2", 7),
                ],
            }),
        ],
        activePlayerId: "p1",
        priorityPlayerId: "p1",
    });
    syncLayer6(state);
    return state;
}

/** CR 701.3a — attach, then the SBA pass every resolution ends on. */
function attach(state: GameState, attachmentId: string, hostId: string): void {
    attachOnBattlefield(state, find(state, attachmentId), hostId);
    checkStateBasedActions(state);
}

const find = (state: GameState, id: string): CardInstanceState =>
    state.players.flatMap((p) => p.battlefield).find((c) => c.id === id)!;

const hasDoubleStrike = (state: GameState, id: string): boolean =>
    find(state, id).staticAbilities.includes("double strike");

describe("equipped creatures you control have <keyword> (CR 301.5a, CR 613.1f)", () => {
    it("grants the keyword only to a creature you control with an Equipment attached", () => {
        withDefs(() => {
            const state = board();
            expect(hasDoubleStrike(state, "bear-a")).toBe(false);

            attach(state, "sword", "bear-a");
            expect(hasDoubleStrike(state, "bear-a")).toBe(true);
            expect(hasDoubleStrike(state, "bear-b")).toBe(false);
        });
    });

    it("follows the Equipment when it moves to another creature", () => {
        withDefs(() => {
            const state = board();
            attach(state, "sword", "bear-a");
            attach(state, "sword", "bear-b");
            expect(hasDoubleStrike(state, "bear-a")).toBe(false);
            expect(hasDoubleStrike(state, "bear-b")).toBe(true);
        });
    });

    it("an Aura is not an Equipment: an enchanted creature is not equipped", () => {
        withDefs(() => {
            const state = board();
            attach(state, "aura", "bear-a");
            expect(find(state, "aura")?.attachedTo).toBe("bear-a");
            expect(hasDoubleStrike(state, "bear-a")).toBe(false);
        });
    });

    it("an opponent's equipped creature is outside 'you control'", () => {
        withDefs(() => {
            const state = board();
            attach(state, "their-sword", "their-bear");
            expect(find(state, "their-sword").attachedTo).toBe("their-bear");
            expect(hasDoubleStrike(state, "their-bear")).toBe(false);
        });
    });

    it("the granted keyword survives the wire projection", () => {
        withDefs(() => {
            const state = board();
            attach(state, "sword", "bear-a");
            const projected = projectPublicState(state, 1, "p1");
            const slim = projected.players[0].battlefield.find(
                (c) => c.id === "bear-a"
            )!;
            expect(slim.staticAbilities).toContain("double strike");
            const other = projected.players[0].battlefield.find(
                (c) => c.id === "bear-b"
            )!;
            expect(other.staticAbilities).not.toContain("double strike");
        });
    });
});

describe("PermanentFilter.equipped without a board fails closed", () => {
    it("a caller that does not populate `equipped` matches neither value", () => {
        const card = {
            id: "x",
            types: ["Creature"],
            subtypes: [],
            staticAbilities: [],
        };
        expect(matchesPermanentFilter(card, { equipped: true })).toBe(false);
        expect(matchesPermanentFilter(card, { equipped: false })).toBe(false);
        expect(
            matchesPermanentFilter(
                { ...card, equipped: false },
                {
                    equipped: false,
                }
            )
        ).toBe(true);
    });
});

describe("a STORED layer-6 template entry re-checks the equipped predicate against the board (CR 613.1f)", () => {
    it("an unstamped source's stored entry grants only to the equipped creature", () => {
        withDefs(() => {
            const state = board();
            // Unstamped: the board walk skips it, so only the stored entry's
            // own re-check in `resolveLayer6Action` can grant anything.
            delete find(state, "source").staticSeq;
            state.continuousEffects = [
                {
                    id: "stored-equipped-grant",
                    layer: 6,
                    timestamp: 1,
                    expiry: { kind: "source", sourceId: "source" },
                    affected: { kind: "predicate" },
                    payload: {
                        kind: "template",
                        sourceCardId: SOURCE.id,
                        effectIndex: 0,
                    },
                    characteristicDefining: false,
                },
            ];
            attach(state, "sword", "bear-a");
            expect(hasDoubleStrike(state, "bear-a")).toBe(true);
            expect(hasDoubleStrike(state, "bear-b")).toBe(false);
        });
    });
});
