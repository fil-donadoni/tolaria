// Convex refuses a document or a query value holding an object field name that
// starts with `$` ("Field name $warriors starts with a '$', which is
// reserved."), and an Effect Script's `capture` record is keyed by binding
// names. An Op body that rides in the game state — a delayed trigger's inline
// body, a fired trigger's `delayedEffects` — carries those keys to
// both boundaries: the persisted document (`gre/serialize.ts`) and the wire
// projection (`gameProjections.ts`). `gre/reservedFieldNames.ts` escapes them
// there and reads them back.
import { describe, expect, it } from "vitest";
import { convexToJson, type Value } from "convex/values";
import {
    escapeReservedFieldNames,
    unescapeReservedFieldNames,
} from "../reservedFieldNames";
import {
    catalogueBodies,
    offenders,
    persisted,
} from "./reservedFieldNames.helper";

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

    describe("every Effect Script body in the catalogue, stored inline", () => {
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
    });
});
