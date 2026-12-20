// Blacksmith's Talent (CR 716.2a): level 3 grants double strike and haste to
// equipped creatures its controller controls, during that controller's turn
// only (CR 301.5a "equipped creature", CR 613.1f layer 6, CR 611.2c). The
// level-1 Sword token's "Equipped creature gets +1/+1" is a layer-7c buff on
// the host (CR 613.4c).
import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName } from "../../cards";
import { getDefinition, withTemporaryDefinition } from "../../cards/registry";
import { blacksmithsTalent } from "../../cards/sets/blb/red.cards";
import { TOKEN_STATIC_EFFECT_FACTORIES } from "../../cards/tokenStaticEffects";
import type { CardDefinition } from "../../cards/types";
import { syncLayer6 } from "../layer6";
import { checkStateBasedActions } from "../sba";
import {
    attachOnBattlefield,
    type CardInstanceState,
    type GameState,
} from "../state";

const SWORD: CardDefinition = {
    id: "blacksmiths-talent-test-sword",
    name: "Sword",
    rarity: "common",
    types: ["Artifact"],
    subtypes: ["Equipment"],
    oracleText: "",
} as CardDefinition;

const withDefs = <T>(fn: () => T): T =>
    withTemporaryDefinition(SWORD, () =>
        withTemporaryDefinition(blacksmithsTalent(), fn)
    );

const bears = getCardByName("Grizzly Bears");

function board(level: number, activePlayerId: "p1" | "p2"): GameState {
    const talent = makeInstance(blacksmithsTalent().id, {
        id: "talent",
        controllerId: "p1",
        classLevel: level,
        staticSeq: 1,
    });
    const mk = (id: string, def: string, seq: number): CardInstanceState =>
        makeInstance(def, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            isSummoningSick: false,
            staticSeq: seq,
        });
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    talent,
                    mk("bear-a", bears.id, 2),
                    mk("bear-b", bears.id, 3),
                    mk("sword", SWORD.id, 4),
                ],
            }),
            makePlayer("p2"),
        ],
        activePlayerId,
        priorityPlayerId: activePlayerId,
    });
    syncLayer6(state);
    return state;
}

const abilities = (state: GameState, id: string): string[] =>
    state.players[0].battlefield.find((c) => c.id === id)!.staticAbilities;

describe("Blacksmith's Talent level 3 (CR 716.2a, CR 301.5a, CR 613.1f)", () => {
    it("grants double strike and haste to the equipped creature on its controller's turn", () => {
        withDefs(() => {
            const state = board(3, "p1");
            attachOnBattlefield(
                state,
                state.players[0].battlefield.find((c) => c.id === "sword")!,
                "bear-a"
            );
            checkStateBasedActions(state);
            expect(abilities(state, "bear-a")).toEqual(
                expect.arrayContaining(["double strike", "haste"])
            );
            expect(abilities(state, "bear-b")).not.toContain("double strike");
        });
    });

    it("grants nothing below level 3 or on the opponent's turn", () => {
        withDefs(() => {
            for (const [level, active] of [
                [2, "p1"],
                [3, "p2"],
            ] as const) {
                const state = board(level, active);
                attachOnBattlefield(
                    state,
                    state.players[0].battlefield.find((c) => c.id === "sword")!,
                    "bear-a"
                );
                checkStateBasedActions(state);
                expect(abilities(state, "bear-a")).not.toContain(
                    "double strike"
                );
                expect(abilities(state, "bear-a")).not.toContain("haste");
            }
        });
    });
});

describe("Sword token static (CR 613.4c)", () => {
    it("is a +1/+1 buff on the attached host only", () => {
        const buff =
            TOKEN_STATIC_EFFECT_FACTORIES[
                "equipped-creature-plus-one-plus-one"
            ]();
        expect(buff.kind).toBe("pt-buff");
        const sword = { id: "s", attachedTo: "h" } as never;
        const host = { id: "h" } as never;
        const other = { id: "o" } as never;
        const applies = (buff as { applies: (...a: never[]) => boolean })
            .applies;
        expect(applies(host, sword)).toBe(true);
        expect(applies(other, sword)).toBe(false);
    });
});

describe("Blacksmith's Talent level 2 trigger (CR 603.3d, CR 716.2a)", () => {
    it("carries both target groups, the creature one optional, on a beginning-of-combat phase trigger", () => {
        withDefs(() => {
            const def = getDefinition(blacksmithsTalent().id);
            const ability = def.triggeredAbilities!.find(
                (t) => t.id === "blacksmiths-talent-attach"
            )!;
            expect(ability.targetRequirement?.subtypeFilter).toBe("Equipment");
            expect(ability.additionalTargetRequirements).toEqual([
                {
                    type: "Creature",
                    count: { min: 0, max: 1 },
                    controller: "you",
                },
            ]);
        });
    });
});
