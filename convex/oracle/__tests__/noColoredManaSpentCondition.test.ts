// "if no colored mana was spent to cast it" — the coloured half of the
// no-mana-spent intervening-if (CR 105.1, CR 601.2h, CR 603.4).
//
//  1. GRAMMAR — `conditionRule` reads the clause; its neighbours are refused.
//  2. GOLDEN — Void Mirror compiled whole; the clause behind a head that
//     introduced no spell cast is refused.
//  3. ENGINE — the gate reads `SpellCastEvent.manaSpentToCastByColor` and
//     fails closed on an event that does not carry it.
//  4. FULL PATH — the Cast Commit stamps the record off the pool it drained:
//     colourless mana and a free cast are "no coloured mana", a generic cost
//     paid with coloured mana is not.

import { describe, expect, it } from "vitest";
import { getCardByName, getDefinition } from "../../cards";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import type {
    PermanentView,
    SpellCastEvent,
    TriggerDescriptor,
    TriggerStateView,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { commitCast } from "../../gre/castCommit";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { conditionRule } from "../grammar/shared/condition";
import type { OracleCard } from "../types";
import { parseContext } from "./oracle.fixture";

const read = (span: string) => conditionRule.run(span, parseContext());

const TRIGGER_LINE =
    "Whenever a player casts a spell, if no colored mana was spent to cast it, counter that spell.";

const VOID_MIRROR: OracleCard = {
    oracleId: "08aaafc7-5fc0-4c28-a361-2a22536ec080",
    name: "Void Mirror",
    manaCost: "{2}",
    typeLine: "Artifact",
    oracleText: TRIGGER_LINE,
    layout: "normal",
};

describe("no-colored-mana-spent condition (CR 105.1, CR 603.4)", () => {
    it("reads 'if no colored mana was spent to cast it'", () => {
        const parsed = read("if no colored mana was spent to cast it");
        expect(parsed.ok && parsed.value).toEqual({
            kind: "no-mana-spent-to-cast",
            colored: true,
        });
    });

    it("refuses the neighbours: a positive, another quality, another referent", () => {
        for (const span of [
            "if colored mana was spent to cast it",
            "if no colorless mana was spent to cast it",
            "if no red mana was spent to cast it",
            "if no colored mana was spent to cast this spell",
            "if no colored mana was spent to cast them",
        ])
            expect(read(span).ok, span).toBe(false);
    });
});

describe("golden fixture (CR 601.2h, CR 603.4)", () => {
    it("Void Mirror — a cast trigger gated on no coloured mana spent", () => {
        const outcome = compileCard(VOID_MIRROR);
        expect(outcome.state).toBe("ready");
        expect(outcome.state !== "unparsed" && outcome.definition).toEqual({
            name: "Void Mirror",
            types: ["Artifact"],
            manaCost: { X: 2 },
            oracleText: TRIGGER_LINE,
            triggerDescriptors: [
                {
                    id: "void-mirror-trigger",
                    oracleText: TRIGGER_LINE,
                    head: { kind: "spell-cast", scope: "any" },
                    condition: { kind: "no-mana-spent-to-cast", colored: true },
                    effects: [
                        { op: "counter", target: { ref: "$event.spell" } },
                    ],
                },
            ],
        });
    });

    it("refuses the clause behind a head that introduced no spell", () => {
        const outcome = compileCard({
            ...VOID_MIRROR,
            name: "Probe Mirror",
            oracleText:
                "At the beginning of your upkeep, if no colored mana was spent to cast it, draw a card.",
        });
        expect(outcome.state).toBe("unparsed");
    });
});

describe("the compiled gate reads the cast's per-colour record (CR 601.2h)", () => {
    function gateWith(
        spent: Pick<
            SpellCastEvent,
            "manaSpentToCast" | "manaSpentToCastByColor"
        >
    ): boolean {
        const source = makeInstance(getCardByName("Grizzly Bears").id, {
            id: "src",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [source] }),
                makePlayer("p2"),
            ],
        });
        const descriptor: TriggerDescriptor = {
            id: "probe-no-colored-mana-spent",
            oracleText: "probe",
            head: { kind: "spell-cast", scope: "any" },
            condition: { kind: "no-mana-spent-to-cast", colored: true },
            effects: [],
        } as never;
        const event: SpellCastEvent = {
            type: "SPELL_CAST",
            casterId: "p2",
            spellInstanceId: "spell",
            spellCardId: "x",
            spellTypes: ["Creature"],
            spellSubtypes: [],
            spellColors: [],
            ...spent,
        };
        return resolveCompiledTrigger(descriptor).interveningIf!(
            event,
            source as unknown as PermanentView,
            state as unknown as TriggerStateView
        );
    }

    it("opens on nothing and on colourless, shuts on any one colour", () => {
        expect(gateWith({ manaSpentToCastByColor: {} })).toBe(true);
        expect(gateWith({ manaSpentToCastByColor: { C: 3 } })).toBe(true);
        for (const color of ["W", "U", "B", "R", "G"])
            expect(
                gateWith({ manaSpentToCastByColor: { C: 3, [color]: 1 } }),
                color
            ).toBe(false);
    });

    it("fails closed on an event without the record", () => {
        expect(gateWith({})).toBe(false);
        expect(gateWith({ manaSpentToCast: 2 })).toBe(false);
    });
});

describe("full path: Cast Commit → SPELL_CAST → Void Mirror (CR 601.2h, CR 603.4)", () => {
    /** Void Mirror on p1's battlefield; p2 holds Sol Ring with `pool`
     *  floating. */
    function position(
        pool: Record<string, number>,
        p1Pool: Record<string, number> = {}
    ): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(getCardByName("Void Mirror").id, {
                            id: "mirror",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ],
                    manaPool: p1Pool,
                }),
                makePlayer("p2", {
                    hand: [
                        makeInstance(getCardByName("Sol Ring").id, {
                            id: "spell",
                            controllerId: "p2",
                            ownerId: "p2",
                            zone: "hand",
                        }),
                    ],
                    manaPool: pool,
                }),
            ],
            activePlayerId: "p2",
            priorityPlayerId: "p2",
            phase: "PRECOMBAT_MAIN",
        });
    }

    function cast(
        state: GameState,
        manaCost: Record<string, number>,
        assistPayment?: { playerId: string; amount: number }
    ) {
        const item = commitCast(state, {
            casterId: "p2",
            cardInstanceId: "spell",
            cardDef: getDefinition(getCardByName("Sol Ring").id),
            manaCost,
            source: { zone: "hand" },
            legs: assistPayment ? { assistPayment } : {},
            record: {},
            mode: {},
            placement: { kind: "announce" },
        });
        expect(item).not.toBeNull();
        return item!;
    }

    function expectCountered(state: GameState) {
        expect(state.stack).toHaveLength(2);
        expect(state.stack[0]!.id).toBe("spell");
        resolveTopOfStack(state);
        expect(state.stack).toHaveLength(0);
        expect(state.players[1]!.graveyard.map((c) => c.id)).toContain("spell");
    }

    it("a spell paid with colourless mana alone is countered", () => {
        const state = position({ C: 1 });
        cast(state, { X: 1 });
        expectCountered(state);
    });

    it("a spell cast without paying its mana cost is countered", () => {
        const state = position({});
        cast(state, {});
        expectCountered(state);
    });

    it("a generic cost paid with coloured mana does not trigger it", () => {
        const state = position({ G: 1 });
        const item = cast(state, { X: 1 });
        expect(state.stack.map((s) => s.id)).toEqual(["spell"]);
        // The stack item's own record stays the opt-in of a card that reads it.
        expect(item.notedManaSpent).toBeUndefined();
    });

    it("the assisting player's coloured mana counts as spent on the spell (CR 702.132a)", () => {
        const state = position({ C: 1 }, { U: 1 });
        cast(state, { X: 1 }, { playerId: "p1", amount: 1 });
        expect(state.stack.map((s) => s.id)).toEqual(["spell"]);
    });
});
