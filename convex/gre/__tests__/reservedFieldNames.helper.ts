// Shared by the reserved-field-name guards (`reservedFieldNames.test.ts`, the
// Brain's read-back in `reservedFieldNamesWire.bot.test.ts`, the Dalkovan line
// in `thisTurnYouAttackWatch.test.ts`): the catalogue corpus of Effect Script
// bodies, a state holding them where the engine stores an inline body, and the
// persisted round-trip through Convex's own value check.
import { expect } from "vitest";
import { convexToJson, jsonToConvex, type Value } from "convex/values";
import { getAllCards, getCardByName } from "../../cards";
import type { EffectOp } from "../../cards/types";
import { makeInstance, makeState } from "../../cards/__tests__/setup.helper";
import { INLINE_DELAYED_TRIGGER_ID } from "../effects/interpreter";
import { expandState, splitCompactState } from "../serialize";
import type { GameState } from "../state";

/** Every Effect Script body in the catalogue: each `effects` Op list, at any
 *  depth of a definition (abilities, back faces, grant templates), once —
 *  a nested list rides inside the outer one it belongs to. */
export function catalogueBodies(): { card: string; body: EffectOp[] }[] {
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
 *  scheduled delayed trigger and the fired item on the stack. */
export function stateHolding(bodies: readonly EffectOp[][]): GameState {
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
export function persisted(state: GameState): GameState {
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

/** The cards whose body a boundary refuses or does not give back verbatim. */
export function offenders(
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
