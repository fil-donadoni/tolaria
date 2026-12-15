// "Whenever one or more cards are put into exile [from graveyards and/or the
// battlefield] during your turn" — the cards-exiled trigger head
// (issue #12793).
//
//  1. ACCEPTED — the two printed forms: the zones the cards left (every zone
//     when none is named, CR 406.2), any owner, and "during your turn" as part
//     of the trigger event (CR 603.2).
//  2. GOLDEN — Stonebinder's Familiar, compiled whole. Ketramose, the New Dawn
//     prints the other form beside a static line the grammar refuses, so its
//     head is pinned on the line alone.
//  3. REFUSED — the neighbours no reading spells.
//  4. ENGINE — the compiled ability fires on the controller's turn alone and
//     carries its per-turn cap.

import { describe, expect, it } from "vitest";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import type {
    GameEvent,
    PermanentView,
    TriggerStateView,
} from "../../cards/types";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const ANY_ZONE = ["library", "graveyard", "battlefield", "hand", "stack"];

function compile(oracleText: string) {
    return compileCard(
        oracleCard({
            name: "Exile Watcher",
            manaCost: "{1}{W}",
            typeLine: "Enchantment",
            oracleText,
        })
    );
}

function headOf(oracleText: string): unknown {
    const outcome = compile(oracleText);
    if (outcome.state === "unparsed") return outcome.gaps[0]?.reason;
    return outcome.definition.triggerDescriptors?.[0]?.head;
}

const FAMILIAR_TEXT =
    "Whenever one or more cards are put into exile during your turn, put a +1/+1 counter on this creature. This ability triggers only once each turn.";

const STONEBINDERS_FAMILIAR: OracleCard = {
    oracleId: "87266dec-ac03-4f21-b235-67c14c3024db",
    name: "Stonebinder's Familiar",
    manaCost: "{W}",
    typeLine: "Creature — Spirit Dog",
    oracleText: FAMILIAR_TEXT,
    power: "1",
    toughness: "1",
    layout: "normal",
};

function familiar() {
    const outcome = compileCard(STONEBINDERS_FAMILIAR);
    if (outcome.state === "unparsed")
        throw new Error(outcome.gaps.map((gap) => gap.reason).join("; "));
    return outcome.definition;
}

describe("cards-exiled head, during your turn (CR 603.2, CR 406.2)", () => {
    it.each([
        [
            "Whenever one or more cards are put into exile from graveyards and/or the battlefield during your turn",
            {
                kind: "cards-exiled",
                scope: "any",
                fromZones: ["graveyard", "battlefield"],
                duringYourTurn: true,
            },
        ],
        [
            "Whenever one or more cards are put into exile during your turn",
            {
                kind: "cards-exiled",
                scope: "any",
                fromZones: ANY_ZONE,
                duringYourTurn: true,
            },
        ],
    ] as const)("%s", (words, head) => {
        expect(headOf(`${words}, you draw a card and lose 1 life.`)).toEqual(
            head
        );
    });

    it("Stonebinder's Familiar compiles whole", () => {
        expect(sortKeys(familiar())).toEqual(
            sortKeys({
                name: "Stonebinder's Familiar",
                types: ["Creature"],
                subtypes: ["Spirit", "Dog"],
                manaCost: { W: 1 },
                power: 1,
                toughness: 1,
                oracleText: FAMILIAR_TEXT,
                triggerDescriptors: [
                    {
                        id: "stonebinder-s-familiar-trigger",
                        oracleText: FAMILIAR_TEXT,
                        head: {
                            kind: "cards-exiled",
                            scope: "any",
                            fromZones: ANY_ZONE,
                            duringYourTurn: true,
                        },
                        maxTriggersPerTurn: 1,
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$source" },
                                count: 1,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it.each([
        // The turn is the controller's or nobody's: another player's is
        // another field.
        "Whenever one or more cards are put into exile during an opponent's turn, you gain 1 life.",
        "Whenever one or more cards are put into exile during each player's turn, you gain 1 life.",
        // CR 109.5 — an owner narrowing is another scope.
        "Whenever one or more cards an opponent owns are put into exile during your turn, you gain 1 life.",
        // CR 603.2c — "a card" counts each card, not each occurrence.
        "Whenever a card is put into exile during your turn, you gain 1 life.",
        // "other" excludes the source, which the head cannot say.
        "Whenever one or more other cards are put into exile during your turn, you gain 1 life.",
        // A card characteristic the event is not read for.
        "Whenever one or more creature cards are put into exile during your turn, you gain 1 life.",
        // "it" names no one object behind a set of cards (CR 608.2h).
        "Whenever one or more cards are put into exile during your turn, it gets +1/+1 until end of turn.",
    ])("refuses %s", (text) => {
        expect(compile(text).state).toBe("unparsed");
    });

    it("the compiled ability fires on the controller's turn alone, capped once each turn", () => {
        const ability = resolveCompiledTrigger(
            familiar().triggerDescriptors![0]!
        );
        expect(ability.event).toBe("CARDS_EXILED");
        expect(ability.maxTriggersPerTurn).toBe(1);
        const self = { id: "src", controllerId: "p1" } as PermanentView;
        const exiled: GameEvent = {
            type: "CARDS_EXILED",
            cards: [
                { cardInstanceId: "gone", fromZone: "hand", ownerId: "p2" },
            ],
        };
        const turnOf = (activePlayerId: string) =>
            ({ activePlayerId, players: [] }) as unknown as TriggerStateView;
        expect(ability.matches(exiled, self, turnOf("p1"))).toBe(true);
        expect(ability.matches(exiled, self, turnOf("p2"))).toBe(false);
        // An absent view knows no active player: it fails closed.
        expect(ability.matches(exiled, self)).toBe(false);
    });
});
