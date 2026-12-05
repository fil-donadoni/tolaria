// Catalogue guard — every shipped `"graveyard-bound"` and
// `"enters-battlefield"` replacement only REWRITES its event: it returns a
// modified event and acts through no `ReplacementApplyContext` mutator.
//
// CR 616.1e — the choice predicate for those two families
// (`isDestinationRewriteChoiceOwed`, `gre/replacements.ts`) asks each
// applicable replacement what it would rewrite the event into, by calling its
// `replace` speculatively, before the affected player has chosen. That is
// sound only while `replace` has no side effect: one that drew a card or
// moved life through the context would act once per prompt check. This sweep
// calls every such `replace` with a context whose mutators throw.
import { describe, expect, it } from "vitest";
import { getAllCards } from "../index";
import type {
    PermanentView,
    ReplacementApplyContext,
    ReplacementEvent,
} from "../types";

const SELF: PermanentView = {
    id: "self",
    controllerId: "p1",
    ownerId: "p1",
    types: ["Creature"],
    subtypes: [],
    isTapped: false,
    card: {},
} as PermanentView;

const EVENTS: Record<
    "graveyard-bound" | "enters-battlefield",
    ReplacementEvent
> = {
    "graveyard-bound": {
        kind: "graveyard-bound",
        cardInstanceId: "x",
        ownerId: "p2",
        controllerId: "p2",
        fromZone: "battlefield",
        colors: ["B"],
        destination: "graveyard",
    },
    "enters-battlefield": {
        kind: "enters-battlefield",
        cardInstanceId: "x",
        ownerId: "p2",
        controllerId: "p2",
        isToken: false,
        wasCast: false,
        types: ["Creature"],
        destination: "battlefield",
    },
};

/** A context whose every function member throws; `self` and `state` are
 *  readable. */
function readOnlyContext(): ReplacementApplyContext {
    const base = {
        self: SELF,
        state: { players: [] },
    } as unknown as ReplacementApplyContext;
    return new Proxy(base, {
        get(target, key) {
            if (key in target)
                return (target as unknown as Record<PropertyKey, unknown>)[key];
            return () => {
                throw new Error(`replace called ctx.${String(key)}`);
            };
        },
    });
}

describe("graveyard-bound and enters-battlefield replacements only rewrite their event (CR 616.1e)", () => {
    it("every shipped one returns a modified event through a context it never acts on", () => {
        const offenders: string[] = [];
        let checked = 0;
        for (const card of getAllCards()) {
            for (const effect of card.replacementEffects ?? []) {
                if (
                    effect.eventKind !== "graveyard-bound" &&
                    effect.eventKind !== "enters-battlefield"
                )
                    continue;
                checked++;
                try {
                    const result = effect.replace(
                        EVENTS[effect.eventKind],
                        readOnlyContext()
                    );
                    if (result.kind !== "modified")
                        offenders.push(`${card.name} — ${effect.id}: consumed`);
                } catch (e) {
                    offenders.push(
                        `${card.name} — ${effect.id}: ${(e as Error).message}`
                    );
                }
            }
        }
        expect(checked).toBeGreaterThan(0);
        expect(offenders).toEqual([]);
    });
});
