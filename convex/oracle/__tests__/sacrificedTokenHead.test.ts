// "Whenever you sacrifice a token" (CR 701.21a, 111.1, 603.10a) and the
// "<draw> and <effect>" sentence (CR 608.2c): The Sackville-Bagginses.

import { describe, expect, it } from "vitest";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import type { GameEvent, PermanentView } from "../../cards/types";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const sackville = oracleCard({
    name: "The Sackville-Bagginses",
    manaCost: "{1}{B}",
    typeLine: "Legendary Creature — Halfling Citizen",
    power: "2",
    toughness: "2",
    oracleText:
        "When {self} enter, you may sacrifice another creature or artifact. If you do, draw a card and create a Treasure token.\nWhenever you sacrifice a token, target opponent loses 1 life.",
});

function compiled(card = sackville) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome;
}

function probe(text: string) {
    return compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{2}",
            typeLine: "Creature — Halfling",
            power: "1",
            toughness: "1",
            oracleText: text,
        })
    );
}

describe("sacrificed head — a token (CR 701.21a, 111.1)", () => {
    it("fires on a token you sacrifice, on no neighbour", () => {
        const spec = compiled().definition.triggerDescriptors![1]!;
        expect(spec.head).toEqual({
            kind: "sacrificed",
            scope: "yours",
            filter: { isToken: true },
        });
        const built = resolveCompiledTrigger(spec);
        const self = {
            instanceId: "src",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Creature"],
        } as unknown as PermanentView;
        const left = (over: Record<string, unknown>): GameEvent =>
            ({
                type: "PERMANENT_LEFT",
                instanceId: "other",
                controllerId: "p1",
                ownerId: "p1",
                types: ["Artifact"],
                isToken: true,
                toZone: "graveyard",
                cause: "sacrifice",
                ...over,
            }) as unknown as GameEvent;
        expect(built.matches(left({}), self)).toBe(true);
        expect(built.matches(left({ isToken: undefined }), self)).toBe(false);
        expect(built.matches(left({ cause: "destroy" }), self)).toBe(false);
        expect(
            built.matches(left({ controllerId: "p2", ownerId: "p2" }), self)
        ).toBe(false);
    });
});

describe("draw and another effect (CR 608.2c)", () => {
    it("reads the whole Sackville-Bagginses behind an 'If you do'", () => {
        const spec = compiled().definition.triggerDescriptors![0]!;
        const json = JSON.stringify(spec.effects);
        expect(json).toContain('"op":"draw"');
        expect(json).toContain('"op":"createToken"');
        expect(json.indexOf('"op":"draw"')).toBeLessThan(
            json.indexOf('"op":"createToken"')
        );
    });

    it("keeps a tail naming the cards drawn refused", () => {
        expect(
            probe("When {self} enter, draw a card and discard it.").state
        ).toBe("unparsed");
    });
});
