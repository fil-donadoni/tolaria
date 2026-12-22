// The `legend-rule-exemption` static (CR 704.5j, CR 604.1 — "The 'legend rule'
// doesn't apply to creatures you control", Council of Reeds), read live by the
// legend-rule state-based action through the real `checkStateBasedActions`.

import { describe, expect, it } from "vitest";
import { getCardByName, withTemporaryDefinition } from "../../cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import type { CardDefinition } from "../../cards/types";
import { checkStateBasedActions } from "../sba";
import { beginApplyingStaticEffects, removePermanentTo } from "../state";
import type { CardInstanceState } from "../state";

const EXEMPTER_ID = "test-legend-rule-exempter";
const EXEMPTER: CardDefinition = {
    id: EXEMPTER_ID,
    rarity: "rare",
    name: "Test Exempter",
    types: ["Enchantment"],
    staticEffects: [
        {
            kind: "legend-rule-exemption",
            id: "test-exemption",
            filter: { types: "Creature", controllerRelation: "you" },
            oracleText:
                'The "legend rule" doesn\'t apply to creatures you control.',
        },
    ],
};

const LEGENDARY_CREATURE = getCardByName("Rasputin Dreamweaver").id;
const LEGENDARY_LAND = getCardByName("Karakas").id;

const on = (
    cardId: string,
    id: string,
    controllerId: string,
    extra: Partial<CardInstanceState> = {}
) =>
    makeInstance(cardId, { id, controllerId, ownerId: controllerId, ...extra });

const board = (p1: CardInstanceState[], p2: CardInstanceState[] = []) =>
    makeState({
        players: [
            makePlayer("p1", { battlefield: p1 }),
            makePlayer("p2", { battlefield: p2 }),
        ],
    });

/** The legend-rule prompt the sweep raises on `state`, if any. */
function promptAfterSweep(state: ReturnType<typeof board>) {
    checkStateBasedActions(state);
    const head = state.pendingChoices?.[0];
    return head?.kind === "legend-keep"
        ? { playerId: head.playerId, candidateIds: head.candidateIds }
        : null;
}

const pair = (cardId: string, controllerId: string) => [
    on(cardId, "first", controllerId),
    on(cardId, "second", controllerId),
];

describe("legend-rule-exemption (CR 704.5j)", () => {
    it("same-name legendary creatures its controller controls all stay", () => {
        withTemporaryDefinition(EXEMPTER, () => {
            const state = board([
                on(EXEMPTER_ID, "exempter", "p1"),
                ...pair(LEGENDARY_CREATURE, "p1"),
            ]);
            expect(promptAfterSweep(state)).toBeNull();
            expect(state.players[0].battlefield).toHaveLength(3);
        });
    });

    it("an opponent's creatures are not exempt (CR 109.5)", () => {
        withTemporaryDefinition(EXEMPTER, () => {
            const state = board(
                [on(EXEMPTER_ID, "exempter", "p1")],
                pair(LEGENDARY_CREATURE, "p2")
            );
            expect(promptAfterSweep(state)).toEqual({
                playerId: "p2",
                candidateIds: ["first", "second"],
            });
        });
    });

    it("its controller's legendary noncreatures are not exempt", () => {
        withTemporaryDefinition(EXEMPTER, () => {
            const state = board([
                on(EXEMPTER_ID, "exempter", "p1"),
                ...pair(LEGENDARY_LAND, "p1"),
            ]);
            expect(promptAfterSweep(state)?.candidateIds).toEqual([
                "first",
                "second",
            ]);
        });
    });

    it("an exempt permanent is no candidate of the group the rule still binds", () => {
        withTemporaryDefinition(EXEMPTER, () => {
            const animated = on(LEGENDARY_LAND, "animated", "p1", {
                types: ["Land", "Creature"],
            });
            const exempter = on(EXEMPTER_ID, "exempter", "p1");
            // One bound land beside an exempt one: no group of two.
            expect(
                promptAfterSweep(
                    board([
                        exempter,
                        animated,
                        on(LEGENDARY_LAND, "first", "p1"),
                    ])
                )
            ).toBeNull();
            expect(
                promptAfterSweep(
                    board([exempter, animated, ...pair(LEGENDARY_LAND, "p1")])
                )?.candidateIds
            ).toEqual(["first", "second"]);
        });
    });

    it("ends as its source leaves the battlefield (CR 611.3b)", () => {
        withTemporaryDefinition(EXEMPTER, () => {
            const state = board([
                on(EXEMPTER_ID, "exempter", "p1"),
                ...pair(LEGENDARY_CREATURE, "p1"),
            ]);
            expect(promptAfterSweep(state)).toBeNull();
            removePermanentTo(state, "exempter", "graveyard");
            expect(promptAfterSweep(state)?.candidateIds).toEqual([
                "first",
                "second",
            ]);
        });
    });

    it("a source that lost its abilities exempts nothing (CR 613.1f)", () => {
        const creature: CardDefinition = {
            ...EXEMPTER,
            types: ["Creature"],
            power: 2,
            toughness: 2,
        };
        withTemporaryDefinition(creature, () => {
            const humility = on(getCardByName("Humility").id, "humility", "p2");
            const state = board(
                [
                    on(EXEMPTER_ID, "exempter", "p1"),
                    ...pair(LEGENDARY_CREATURE, "p1"),
                ],
                [humility]
            );
            expect(promptAfterSweep(state)).toBeNull();
            beginApplyingStaticEffects(state, humility);
            expect(promptAfterSweep(state)?.candidateIds).toEqual([
                "first",
                "second",
            ]);
        });
    });
});
