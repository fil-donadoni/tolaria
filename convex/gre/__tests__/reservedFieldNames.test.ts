// Convex refuses a document or a query value holding an object field name that
// starts with `$` ("Field name $warriors starts with a '$', which is
// reserved."), and an Effect Script's `capture` record is keyed by binding
// names. An Op body that rides in the game state — a delayed trigger's inline
// body (CR 603.7a), a fired trigger's `delayedEffects` — carries those keys to
// both boundaries: the persisted document (`gre/serialize.ts`) and the wire
// projection (`gameProjections.ts`). `gre/reservedFieldNames.ts` escapes them
// there and reads them back.
import { describe, expect, it } from "vitest";
import { convexToJson, jsonToConvex, type Value } from "convex/values";
import { getAllCards, getCardByName } from "../../cards";
import type { EffectOp } from "../../cards/types";
import { makeInstance, makeState } from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { projectedToGameState } from "../ai/stateAdapter";
import { INLINE_DELAYED_TRIGGER_ID } from "../effects/interpreter";
import {
    escapeReservedFieldNames,
    unescapeReservedFieldNames,
} from "../reservedFieldNames";
import { expandState, splitCompactState } from "../serialize";
import type { GameState } from "../state";

/** Every Effect Script body in the catalogue: each `effects` Op list, at any
 *  depth of a definition (abilities, back faces, grant templates), once —
 *  a nested list rides inside the outer one it belongs to. */
function catalogueBodies(): { card: string; body: EffectOp[] }[] {
    const out: { card: string; body: EffectOp[] }[] = [];
    const walk = (value: unknown, card: string): void => {
        if (Array.isArray(value)) {
            for (let i = 0; i < value.length; i++) walk(value[i], card);
            return;
        }
        if (value === null || typeof value !== "object") return;
        const entries = Object.entries(value as Record<string, unknown>);
        for (let i = 0; i < entries.length; i++) {
            const [key, item] = entries[i];
            const isBody =
                key === "effects" &&
                Array.isArray(item) &&
                item.length > 0 &&
                typeof (item[0] as { op?: unknown })?.op === "string";
            if (isBody) out.push({ card, body: item as EffectOp[] });
            else walk(item, card);
        }
    };
    for (const card of getAllCards()) walk(card, card.name);
    return out;
}

/** A state holding each body where the engine stores an inline one: a
 *  scheduled delayed trigger and the fired item on the stack (CR 603.7a). */
function stateHolding(bodies: readonly EffectOp[][]): GameState {
    const bear = getCardByName("Grizzly Bears");
    return makeState({
        delayedTriggers: bodies.map((effects, i) => ({
            id: `delayed-${i}`,
            sourceCardId: bear.id,
            triggerId: INLINE_DELAYED_TRIGGER_ID,
            controller: "p1",
            timing: "next-end-step",
            payload: {},
            effects,
        })),
        stack: bodies.map((effects, i) => ({
            ...makeInstance(bear.id, {
                id: `fired-${i}`,
                controllerId: "p1",
                ownerId: "p1",
                zone: "stack",
            }),
            castById: "p1",
            delayedTriggerId: INLINE_DELAYED_TRIGGER_ID,
            delayedEffects: effects,
        })),
        nextDelayedSeq: bodies.length,
    });
}

/** The state through `saveGameState`'s documents, Convex's own value check
 *  (`convexToJson`, what `ctx.db.patch` runs) and the loader. */
function persisted(state: GameState): GameState {
    const { hot, libraries, outsideGame, cardIds } = splitCompactState(state);
    const stored = jsonToConvex(
        convexToJson({ hot, libraries, outsideGame } as unknown as Value)
    ) as unknown as {
        hot: Record<string, unknown>;
        libraries: Parameters<typeof expandState>[1];
        outsideGame: NonNullable<
            Parameters<typeof expandState>[2]
        >["outsideGame"];
    };
    return expandState(stored.hot, stored.libraries, {
        cardIds,
        outsideGame: stored.outsideGame,
    });
}

/** The state through the projection, Convex's value check (a query value)
 *  and the Brain's read-back. */
function sentToBrain(state: GameState): GameState {
    const view = projectPublicState(state, 1, "p1");
    return projectedToGameState(
        jsonToConvex(
            convexToJson(view as unknown as Value)
        ) as unknown as typeof view
    );
}

/** The cards whose body a boundary refuses or does not give back verbatim. */
function offenders(
    bodies: readonly { card: string; body: EffectOp[] }[],
    boundary: (state: GameState) => GameState
): string[] {
    const bad: string[] = [];
    for (let i = 0; i < bodies.length; i++) {
        const { card, body } = bodies[i];
        try {
            const back = boundary(stateHolding([body]));
            expect(back.delayedTriggers![0].effects).toEqual(body);
            expect(back.stack[0].delayedEffects).toEqual(body);
        } catch {
            bad.push(card);
        }
    }
    return bad;
}

describe("reserved field names at the persistence and wire boundaries", () => {
    it("escapes every `$`-led key and reads it back, `~`-led look-alikes included", () => {
        const raw = {
            capture: { $warriors: { select: { set: "bound", ref: "$x" } } },
            nested: [{ "~$a": 1, "~~$b": 2, "~plain": 3, plain: "$v" }],
        };
        const escaped = escapeReservedFieldNames(raw);
        expect(escaped).toEqual({
            capture: { "~$warriors": { select: { set: "bound", ref: "$x" } } },
            nested: [{ "~~$a": 1, "~~~$b": 2, "~plain": 3, plain: "$v" }],
        });
        expect(() => convexToJson(escaped as unknown as Value)).not.toThrow();
        expect(unescapeReservedFieldNames(escaped)).toEqual(raw);
    });

    it("hands back the same object when no key needs escaping", () => {
        const raw = { a: [{ b: "$c" }], d: { e: 1 } };
        expect(escapeReservedFieldNames(raw)).toBe(raw);
        expect(unescapeReservedFieldNames(raw)).toBe(raw);
    });

    describe("every Effect Script body in the catalogue, stored inline (CR 603.7a)", () => {
        const bodies = catalogueBodies();

        it("is a real corpus, holding `$`-keyed capture records", () => {
            expect(bodies.length).toBeGreaterThan(1000);
            const keyed = bodies.filter(({ body }) =>
                /"\$[^"]*":/.test(JSON.stringify(body))
            );
            expect(keyed.length).toBeGreaterThan(0);
        });

        it("names no card whose body the persisted document refuses", () => {
            expect(offenders(bodies, persisted)).toEqual([]);
        });

        it("crosses the wire and reads back for the Brain verbatim", () => {
            expect(offenders(bodies, sentToBrain)).toEqual([]);
        });
    });
});
