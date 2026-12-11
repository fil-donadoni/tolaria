// "attacks alone" on every subject the shared trigger grammar reads (CR 506.5,
// ADR 0182 §3): the attack head narrowed by a count of the declaration, with
// the shared scope and filter, the source's host included.
//
//  1. GOLDENS — every accepted form on a real corpus card, compiled whole and
//     compared with `sortKeys` equality. Each compiles `ready` through the
//     canned smoke scenario (its `$event.soleAttacker` row), so no form needs
//     a `GOLDEN_FIXTURES` row.
//  2. HEADS — the subjects no corpus body behind them compiles yet: the host,
//     another creature of yours, any creature, an opponent's.
//  3. REFUSALS — the neighbours the rule must NOT read, each behind a body the
//     accepted head compiles, so the refusal is the head's own.
//
// The engine half (does the expanded ability fire on the right declarations?)
// is `gre/__tests__/compiledAttacksAloneHead.test.ts`.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { matchSubjectHead } from "../grammar/shared/triggerSubjectHeads";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const GOLDENS: readonly (readonly [string, OracleCard, object])[] = [
    [
        "CR 506.5 + CR 608.2h — 'a creature you control attacks alone', 'that creature' is the lone attacker (Exalted's own wording)",
        {
            name: "Agents of S.H.I.E.L.D.",
            manaCost: "{2}{W}",
            typeLine: "Creature — Human Spy Hero",
            oracleText:
                "Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.",
            power: "2",
            toughness: "4",
            oracleId: "203b72d2-a273-49cc-bd10-2fbc07ed2fc8",
            layout: "normal",
        },
        {
            name: "Agents of S.H.I.E.L.D.",
            types: ["Creature"],
            subtypes: ["Human", "Spy", "Hero"],
            manaCost: { X: 2, W: 1 },
            power: 2,
            toughness: 4,
            oracleText:
                "Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.",
            triggerDescriptors: [
                {
                    id: "agents-of-s-h-i-e-l-d-trigger",
                    oracleText:
                        "Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn.",
                    head: { kind: "attacks", scope: "yours", alone: true },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$event.soleAttacker" },
                            power: 1,
                            toughness: 1,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 506.5 + CR 608.2h — 'it' behind 'a creature you control attacks alone' is the lone attacker",
        {
            name: "Peggy Carter, Secret Agent",
            manaCost: "{1}{W}",
            typeLine: "Legendary Creature — Human Spy Hero",
            oracleText:
                'Whenever a creature you control attacks alone, it gains indestructible until end of turn. (Damage and effects that say "destroy" don\'t destroy it.)',
            power: "2",
            toughness: "1",
            oracleId: "2f3c6b8e-df89-4f0c-97bb-fbfcda5232b4",
            layout: "normal",
        },
        {
            name: "Peggy Carter, Secret Agent",
            types: ["Creature"],
            supertypes: ["Legendary"],
            subtypes: ["Human", "Spy", "Hero"],
            manaCost: { X: 1, W: 1 },
            power: 2,
            toughness: 1,
            oracleText:
                'Whenever a creature you control attacks alone, it gains indestructible until end of turn. (Damage and effects that say "destroy" don\'t destroy it.)',
            triggerDescriptors: [
                {
                    id: "peggy-carter-secret-agent-trigger",
                    oracleText:
                        "Whenever a creature you control attacks alone, it gains indestructible until end of turn.",
                    head: { kind: "attacks", scope: "yours", alone: true },
                    effects: [
                        {
                            op: "grantAbility",
                            target: { ref: "$event.soleAttacker" },
                            ability: "indestructible",
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 506.5 + CR 508.3a — 'a Samurai or Warrior you control attacks alone': the subject's subtypes are the head's filter",
        {
            name: "Eiganjo Exemplar",
            manaCost: "{1}{W}",
            typeLine: "Enchantment Creature — Human Samurai",
            oracleText:
                "Whenever a Samurai or Warrior you control attacks alone, it gets +1/+1 until end of turn.",
            power: "2",
            toughness: "1",
            oracleId: "8e0f4e22-0677-4246-a4c5-6fcc74cb54a3",
            layout: "normal",
        },
        {
            name: "Eiganjo Exemplar",
            types: ["Enchantment", "Creature"],
            subtypes: ["Human", "Samurai"],
            manaCost: { X: 1, W: 1 },
            power: 2,
            toughness: 1,
            oracleText:
                "Whenever a Samurai or Warrior you control attacks alone, it gets +1/+1 until end of turn.",
            triggerDescriptors: [
                {
                    id: "eiganjo-exemplar-trigger",
                    oracleText:
                        "Whenever a Samurai or Warrior you control attacks alone, it gets +1/+1 until end of turn.",
                    head: {
                        kind: "attacks",
                        scope: "yours",
                        filter: { subtypes: ["Samurai", "Warrior"] },
                        alone: true,
                    },
                    effects: [
                        {
                            op: "pump",
                            target: { ref: "$event.soleAttacker" },
                            power: 1,
                            toughness: 1,
                            duration: { phase: "end-of-turn" },
                        },
                    ],
                },
            ],
        },
    ],
    [
        "CR 506.5 + CR 603.3d — a targeted body behind the filtered head",
        {
            name: "Imperial Subduer",
            manaCost: "{2}{W}",
            typeLine: "Creature — Human Samurai",
            oracleText:
                "Whenever a Samurai or Warrior you control attacks alone, tap target creature you don't control.",
            power: "3",
            toughness: "2",
            oracleId: "bedf1dd5-b133-455b-bc3d-c7b1f469d91f",
            layout: "normal",
        },
        {
            name: "Imperial Subduer",
            types: ["Creature"],
            subtypes: ["Human", "Samurai"],
            manaCost: { X: 2, W: 1 },
            power: 3,
            toughness: 2,
            oracleText:
                "Whenever a Samurai or Warrior you control attacks alone, tap target creature you don't control.",
            triggerDescriptors: [
                {
                    id: "imperial-subduer-trigger",
                    oracleText:
                        "Whenever a Samurai or Warrior you control attacks alone, tap target creature you don't control.",
                    head: {
                        kind: "attacks",
                        scope: "yours",
                        filter: { subtypes: ["Samurai", "Warrior"] },
                        alone: true,
                    },
                    targetRequirement: {
                        type: "Creature",
                        count: 1,
                        controller: "opponent",
                    },
                    effects: [
                        {
                            op: "tapUntap",
                            action: "tap",
                            target: { target: 0 },
                        },
                    ],
                },
            ],
        },
    ],
];

describe("attacks alone — goldens", () => {
    it.each(GOLDENS)("%s", (_form, card, expected) => {
        const outcome = compileCard(card);
        expect(outcome.state).toBe("ready");
        if (outcome.state === "unparsed") return;
        expect(sortKeys(outcome.definition)).toEqual(sortKeys(expected));
    });
});

describe("attacks alone — heads", () => {
    it.each([
        [
            "CR 506.5 + CR 301.5a — the equipped creature",
            "whenever equipped creature attacks alone",
            { kind: "attacks", scope: "host", alone: true },
        ],
        [
            "CR 506.5 + CR 303.4b — the enchanted creature",
            "whenever enchanted creature attacks alone",
            { kind: "attacks", scope: "host", alone: true },
        ],
        [
            "CR 506.5 + CR 109.2 — another creature of yours",
            "whenever another creature you control attacks alone",
            { kind: "attacks", scope: "another-yours", alone: true },
        ],
        [
            "CR 506.5 — any creature",
            "whenever a creature attacks alone",
            { kind: "attacks", scope: "any", alone: true },
        ],
        [
            "CR 506.5 + CR 109.2 — an opponent's creature",
            "whenever a creature an opponent controls attacks alone",
            { kind: "attacks", scope: "opponents", alone: true },
        ],
    ])("%s", (_form, span, head) => {
        expect(matchSubjectHead(span)).toEqual(head);
    });

    it("CR 506.5 + CR 608.2h — 'it' behind the equipped creature attacking alone is that creature", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Test Blade",
                manaCost: "{1}",
                typeLine: "Artifact — Equipment",
                oracleText:
                    "Whenever equipped creature attacks alone, it gets +1/+1 until end of turn.\nEquip {1}",
            })
        );
        expect(outcome.state).not.toBe("unparsed");
        if (outcome.state === "unparsed") return;
        const trigger = outcome.definition.triggerDescriptors![0]!;
        expect(trigger.head).toEqual({
            kind: "attacks",
            scope: "host",
            alone: true,
        });
        expect(trigger.effects).toEqual([
            {
                op: "pump",
                target: { ref: "$event.soleAttacker" },
                power: 1,
                toughness: 1,
                duration: { phase: "end-of-turn" },
            },
        ]);
    });
});

function creature(oracleText: string): OracleCard {
    return oracleCard({
        name: "Test Beast",
        manaCost: "{2}{G}",
        typeLine: "Creature — Beast",
        oracleText,
        power: "2",
        toughness: "2",
    });
}

describe("attacks alone — refused neighbours", () => {
    it.each([
        // CR 603.7 — a delayed trigger created by a resolving ability (a Saga
        // chapter), not a printed head.
        [
            "attacks alone this turn",
            "Whenever a creature you control attacks alone this turn, you gain 1 life.",
        ],
        // Two subjects joined, one of them a commander: no shared subject.
        [
            "this creature or a commander you control",
            "Whenever this creature or a commander you control attacks alone, you gain 1 life.",
        ],
        // CR 506.5 — one creature attacks alone; "one or more" is no subject.
        [
            "one or more creatures attack alone",
            "Whenever one or more creatures you control attack alone, you gain 1 life.",
        ],
        // CR 111.1 — token status is not read off the declaration.
        [
            "a token attacks alone",
            "Whenever a token you control attacks alone, you gain 1 life.",
        ],
        // CR 105.2 — colour is not read off the declaration either.
        [
            "a red creature attacks alone",
            "Whenever a red creature you control attacks alone, you gain 1 life.",
        ],
    ])("head: %s", (_form, text) => {
        expect(compileCard(creature(text)).state).toBe("unparsed");
    });

    // CR 506.2 — only the source's own attack names a defending player here.
    it("'defending player' behind a creature of yours attacking alone", () => {
        expect(
            compileCard(
                creature(
                    "Whenever a creature you control attacks alone, defending player loses 1 life."
                )
            ).state
        ).toBe("unparsed");
    });
});
