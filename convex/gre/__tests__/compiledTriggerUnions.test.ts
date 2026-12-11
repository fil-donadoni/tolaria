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
import type { CardDefinition, EffectOp } from "../../cards/types";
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
import { cycledTrigger } from "../../cards/abilities/cycling";
import { discardTrigger } from "../../cards/abilities/triggers/discardTrigger";
import { unionTrigger } from "../../cards/abilities/triggers/unionTrigger";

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
// Two full trigger conditions on one line (CR 603.1b, issue #12380).
const SOJOURNER = compiled(
    "Union Sojourner",
    "Creature — Vedalken",
    "When you cycle this card and when this creature dies, you gain 1 life.\nCycling {2} ({2}, Discard this card: Draw a card.)"
);
const ENTANGLEMENT = compiled(
    "Union Entanglement",
    "Enchantment",
    "When this enchantment enters and at the beginning of your end step, you gain 1 life."
);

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

/** Runs `fn` with the test definitions registered. */
function withUnionCards<T>(fn: () => T): T {
    return withTemporaryDefinition(MARSHAL, () =>
        withTemporaryDefinition(WELLSPRING, () =>
            withTemporaryDefinition(BYSTANDER, () =>
                withTemporaryDefinition(SOJOURNER, () =>
                    withTemporaryDefinition(ENTANGLEMENT, fn)
                )
            )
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

describe("compiled unions of two full trigger conditions (CR 603.1b + CR 603.2)", () => {
    it("fires on its own cycling from the graveyard it landed in, never on a plain discard (CR 702.29c)", () => {
        withUnionCards(() => {
            const cycled = makeInstance(SOJOURNER.id, {
                id: "sojourner",
                ownerId: "p1",
                controllerId: "p1",
            });
            const state = makeState({
                players: [
                    makePlayer("p1", { graveyard: [cycled] }),
                    makePlayer("p2"),
                ],
            });
            state.pendingEvents = [
                {
                    type: "CARD_DISCARDED",
                    playerId: "p1",
                    cardInstanceId: "sojourner",
                    cause: "cycling",
                },
            ];
            expect(fired(state)).toEqual(["union-sojourner-trigger"]);

            state.pendingEvents = [
                {
                    type: "CARD_DISCARDED",
                    playerId: "p1",
                    cardInstanceId: "sojourner",
                },
            ];
            expect(fired(state)).toEqual([]);
        });
    });

    it("fires on the same source's death through the other condition (CR 700.4 + CR 603.10a)", () => {
        withUnionCards(() => {
            const sojourner = makeInstance(SOJOURNER.id, {
                id: "sojourner",
                controllerId: "p1",
            });
            const state = board([sojourner]);
            removePermanentTo(state, "sojourner", "graveyard");
            expect(fired(state)).toEqual(["union-sojourner-trigger"]);
        });
    });

    it("fires on its own entry and at its controller's end step, never the opponent's (CR 603.6a + CR 603.2b)", () => {
        withUnionCards(() => {
            const entanglement = makeInstance(ENTANGLEMENT.id, {
                id: "entanglement",
                controllerId: "p1",
            });
            const entered = board([entanglement]);
            emitPermanentEntered(entered, entanglement);
            expect(fired(entered)).toEqual(["union-entanglement-trigger"]);

            const own = board([entanglement]);
            own.pendingEvents = [
                {
                    type: "PHASE_BEGIN",
                    phase: "END_STEP",
                    activePlayerId: "p1",
                },
            ];
            expect(fired(own)).toEqual(["union-entanglement-trigger"]);

            const theirs = board([entanglement]);
            theirs.pendingEvents = [
                {
                    type: "PHASE_BEGIN",
                    phase: "END_STEP",
                    activePlayerId: "p2",
                },
            ];
            expect(fired(theirs)).toEqual([]);
        });
    });

    it("a phase half's per-step restatements stay off the union (it fires on entry too)", () => {
        withUnionCards(() => {
            const line =
                getDefinition(ENTANGLEMENT.id).triggeredAbilities ?? [];
            expect(line).toHaveLength(1);
            expect(line[0]!.event).toEqual([
                "PERMANENT_ENTERED",
                "PHASE_BEGIN",
            ]);
            expect(line[0]!.phaseScope).toBeUndefined();
            expect(line[0]!.phaseStep).toBeUndefined();
        });
    });

    it("refuses a union whose other half also listens to the discard (CR 702.29c + CR 113.6)", () => {
        // A battlefield "whenever you discard a card" half would otherwise be
        // collected from the graveyard with the cycled half.
        const effects: EffectOp[] = [];
        expect(() =>
            unionTrigger({
                parts: [
                    cycledTrigger({ id: "u", oracleText: "u", effects }),
                    discardTrigger({
                        id: "u",
                        oracleText: "u",
                        scope: "your",
                        effects,
                    }),
                ],
            })
        ).toThrow("both union halves listen to the discard");
    });
});
