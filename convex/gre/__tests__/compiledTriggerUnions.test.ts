// Compiled event unions reach the engine as ONE real trigger (issue #9787):
// "when this creature enters or dies" (CR 603.6a + CR 700.4) and "when this
// artifact enters or is put into a graveyard from the battlefield" (CR 603.6a
// + CR 603.6c), each ONE Oracle line whose trigger event is either (CR 603.2).
//
// `oracle/__tests__/eventUnionHeads.test.ts` proves the Oracle text lowers to
// one union head. It cannot prove the expanded ability FIRES on both events
// and on nothing else, so each test compiles a real Oracle row, expands it at
// the definition seam, and drives it through the real emitters and the
// trigger scan — the dies half through the look-back (CR 603.10a).

import { describe, expect, it } from "vitest";
import { getDefinition } from "../../cards";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import {
    emitPermanentEntered,
    removePermanentTo,
    type CardInstanceState,
    type GameState,
} from "../state";
import { collectTriggers } from "../triggers";

function compiled(
    name: string,
    typeLine: string,
    oracleText: string
): CardDefinition {
    const outcome = compileCard(
        oracleCard({
            name,
            typeLine,
            oracleText,
            ...(typeLine.startsWith("Creature")
                ? {}
                : { power: undefined, toughness: undefined }),
        })
    );
    if (outcome.state === "unparsed")
        throw new Error(`${name} unparsed: ${JSON.stringify(outcome.gaps)}`);
    return {
        ...outcome.definition,
        id: `test-9787-${name}`,
        rarity: "common",
    } as CardDefinition;
}

const MARSHAL = compiled(
    "Union Marshal",
    "Creature — Goblin Warrior",
    "When this creature enters or dies, you gain 1 life."
);
const WELLSPRING = compiled(
    "Union Wellspring",
    "Artifact",
    "When this artifact enters or is put into a graveyard from the battlefield, you gain 1 life."
);
const BYSTANDER = compiled("Union Bystander", "Creature — Bear", "");

function board(battlefield: CardInstanceState[]): GameState {
    return makeState({
        players: [makePlayer("p1", { battlefield }), makePlayer("p2")],
    });
}

/** The ability ids the trigger scan puts on the stack for the state's
 *  pending events. */
function fired(state: GameState): string[] {
    return collectTriggers(state, state.pendingEvents ?? []).map(
        (item) => item.triggeredAbilityId ?? ""
    );
}

/** Runs `fn` with the three test definitions registered. */
function withUnionCards<T>(fn: () => T): T {
    return withTemporaryDefinition(MARSHAL, () =>
        withTemporaryDefinition(WELLSPRING, () =>
            withTemporaryDefinition(BYSTANDER, fn)
        )
    );
}

describe("compiled event unions — one ability, both events (CR 603.2)", () => {
    it("expands the union line to ONE triggered ability listening to both events", () => {
        withUnionCards(() => {
            const line = (
                getDefinition(MARSHAL.id).triggeredAbilities ?? []
            ).filter((a) => a.oracleText.includes("enters or dies"));
            expect(line).toHaveLength(1);
            expect(line[0]!.event).toEqual([
                "PERMANENT_ENTERED",
                "CREATURE_DIED",
            ]);
        });
    });

    it("fires once on the source's own entry, never on another's (CR 603.6a)", () => {
        withUnionCards(() => {
            const marshal = makeInstance(MARSHAL.id, {
                id: "marshal",
                controllerId: "p1",
            });
            const bear = makeInstance(BYSTANDER.id, {
                id: "bear",
                controllerId: "p1",
            });
            const own = board([marshal]);
            emitPermanentEntered(own, marshal);
            expect(fired(own)).toEqual(["union-marshal-trigger"]);

            const other = board([marshal, bear]);
            emitPermanentEntered(other, bear);
            expect(fired(other)).toEqual([]);
        });
    });

    it("fires once on the source's own death, looking back from the graveyard (CR 700.4 + CR 603.10a)", () => {
        withUnionCards(() => {
            const marshal = makeInstance(MARSHAL.id, {
                id: "marshal",
                controllerId: "p1",
            });
            const bear = makeInstance(BYSTANDER.id, {
                id: "bear",
                controllerId: "p1",
            });
            const own = board([marshal, bear]);
            removePermanentTo(own, "marshal", "graveyard");
            expect(fired(own)).toEqual(["union-marshal-trigger"]);

            const other = board([marshal, bear]);
            removePermanentTo(other, "bear", "graveyard");
            expect(fired(other)).toEqual([]);
        });
    });

    it("fires on an artifact's trip to the graveyard from the battlefield, never on its exile (CR 603.6c)", () => {
        withUnionCards(() => {
            const wellspring = makeInstance(WELLSPRING.id, {
                id: "wellspring",
                controllerId: "p1",
            });
            const destroyed = board([wellspring]);
            removePermanentTo(destroyed, "wellspring", "graveyard");
            expect(fired(destroyed)).toEqual(["union-wellspring-trigger"]);

            const exiled = board([wellspring]);
            removePermanentTo(exiled, "wellspring", "exile");
            expect(fired(exiled)).toEqual([]);

            const entered = board([wellspring]);
            emitPermanentEntered(entered, wellspring);
            expect(fired(entered)).toEqual(["union-wellspring-trigger"]);
        });
    });
});
