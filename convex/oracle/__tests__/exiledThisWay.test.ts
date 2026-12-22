// "If a creature card was exiled this way, …" / "For each creature card exiled
// this way, …" and the keyword lines Daybound / Nightbound (CR 608.2c, 608.2h,
// 702.145).
//
//  1. GRAMMAR — both forms, beside the golden fixture of Graveyard Trespasser.
//  2. REFUSALS — neighbours the rule must NOT read.
//  3. ENGINE — the compiled script, resolved: what was exiled decides.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../gre/state";
import { compileCard } from "../compile";
import { oracleCard } from "./oracle.fixture";

const sorcery = (oracleText: string) =>
    compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{B}",
            typeLine: "Sorcery",
            oracleText,
        })
    );

const IF_ONE =
    "Exile up to one target card from a graveyard. If a creature card was exiled this way, each opponent loses 1 life and you gain 1 life.";
const FOR_EACH =
    "Exile up to two target cards from graveyards. For each creature card exiled this way, each opponent loses 1 life and you gain 1 life.";

const testId = (id: string) => `test-exiled-this-way-${id}`;

function register(id: string, oracleText: string): string {
    const outcome = sorcery(oracleText);
    if (outcome.state === "unparsed") throw new Error("unparsed");
    const defId = testId(id);
    registerTokenDefinition({
        ...outcome.definition,
        id: defId,
        rarity: "common",
    } as unknown as CardDefinition);
    return defId;
}

for (const [id, types] of [
    ["body", ["Creature"]],
    ["land", ["Land"]],
] as const)
    registerTokenDefinition({
        id: testId(id),
        name: `Test ${id}`,
        rarity: "common",
        manaCost: {},
        types,
        ...(id === "body" ? { power: 1, toughness: 1 } : {}),
    } as unknown as CardDefinition);

describe("the keyword lines (CR 702.145)", () => {
    it.each(["Daybound", "Nightbound"])("%s is one static ability", (word) => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe",
                manaCost: "{G}",
                typeLine: "Creature — Werewolf",
                oracleText: word,
                power: "2",
                toughness: "2",
            })
        );
        expect(
            outcome.state !== "unparsed" && outcome.definition.staticAbilities
        ).toEqual([word.toLowerCase()]);
    });
});

describe("refusals (fail-closed)", () => {
    it.each([
        // No exile before it.
        "If a creature card was exiled this way, you gain 1 life.",
        "You gain 1 life. If a creature card was exiled this way, you gain 1 life.",
        // Exiled from the battlefield, so not a card in a graveyard.
        "Exile target creature. If a creature card was exiled this way, you gain 1 life.",
        // "If" over two cards would run the effect twice.
        "Exile up to two target cards from graveyards. If a creature card was exiled this way, you gain 1 life.",
        // A second announced target behind the gate.
        "Exile up to one target card from a graveyard. If a creature card was exiled this way, destroy target land.",
        // Another quality than "creature card".
        "Exile up to one target card from a graveyard. If a land card was exiled this way, you gain 1 life.",
    ])("%s", (text) => {
        expect(sorcery(text).state).toBe("unparsed");
    });
});

describe("what was exiled decides (CR 608.2c, 608.2h)", () => {
    const IF = register("if", IF_ONE);
    const EACH = register("each", FOR_EACH);

    const cast = (
        defId: string,
        mine: string[],
        theirs: string[],
        targets: string[]
    ) => {
        const pile = (owner: string, kinds: string[]) =>
            kinds.map((kind, i) => ({
                ...makeInstance(testId(kind), {
                    id: `${owner}-${kind}${i}`,
                    controllerId: owner,
                    ownerId: owner,
                }),
                zone: "graveyard" as const,
            }));
        const state = makeState({
            players: [
                makePlayer("p1", { graveyard: pile("p1", mine) }),
                makePlayer("p2", { graveyard: pile("p2", theirs) }),
            ],
        });
        pushSpell(
            state,
            defId,
            "p1",
            targets.map((id) => ({
                type: "graveyard-card" as const,
                id,
                playerId: id.slice(0, 2),
            }))
        );
        resolveTopOfStack(state);
        const [p1, p2] = state.players;
        return {
            life: [p1.life, p2.life],
            exiled: [...p1.exile, ...p2.exile].map((c) => c.id),
        };
    };

    it.each([
        ["a creature card", ["body"], ["p2-body0"], [21, 19], ["p2-body0"]],
        ["a land card", ["land"], ["p2-land0"], [20, 20], ["p2-land0"]],
        ["no target", ["body"], [], [20, 20], []],
        ["a target already gone", [], ["p2-body0"], [20, 20], []],
    ] as const)("if — %s", (_, pile, targets, life, exiled) => {
        expect(cast(IF, [], [...pile], [...targets])).toEqual({ life, exiled });
    });

    it("for each — two creature cards from two graveyards count twice", () => {
        expect(
            cast(EACH, ["body"], ["body"], ["p1-body0", "p2-body0"])
        ).toEqual({ life: [22, 18], exiled: ["p1-body0", "p2-body0"] });
    });

    it("for each — only the creature card counts, whichever slot it is in", () => {
        for (const targets of [
            ["p2-body0", "p2-land1"],
            ["p2-land1", "p2-body0"],
        ])
            expect(cast(EACH, [], ["body", "land"], targets).life).toEqual([
                21, 19,
            ]);
    });
});
