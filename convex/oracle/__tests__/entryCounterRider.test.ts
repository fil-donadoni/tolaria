// The entry-counter rider, "… to the battlefield with a <kind> counter on it"
// (CR 122.6), and the subtype-narrowed attack head, "Whenever a <subtype> you
// control attacks" (CR 508.3a).
//
//  1. GOLDENS — real corpus rows, one per accepted form. The rider forms are
//     `GOLDEN_FIXTURES` rows (each counter kind is its own smoke form), so the
//     whole definition is compared against the registry row:
//     - Rite of the Moth / Persist / Unbreakable Bond: a reanimation with a
//       finality, a -1/-1 and a keyword (lifelink) counter;
//     - Lilysplash Mentor: the flicker with a +1/+1 counter;
//     - Salvation Swan: the delayed return with a flying counter;
//     - Zoraline, Cosmos Caller: the rider inside a reflexive trigger, beside
//       the "Whenever a Bat you control attacks" head.
//     The attack head: Sanctum Seeker (per attacker) and General Kreat (one
//     or more).
//  2. REFUSALS — neighbours the rider must not read.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { sortKeys } from "../gates";
import { oracleCard } from "./oracle.fixture";

function fixture(name: string) {
    const row = GOLDEN_FIXTURES.find((f) => f.card.name === name);
    if (row === undefined) throw new Error(`no golden fixture for ${name}`);
    return row;
}

function compiled(card: Parameters<typeof compileCard>[0]) {
    const out = compileCard(card);
    if (out.state === "unparsed")
        throw new Error(`did not compile: ${JSON.stringify(out.failures)}`);
    return out.definition;
}

describe("entry-counter rider — goldens (CR 122.6)", () => {
    it.each([
        ["Rite of the Moth", { finality: 1 }],
        ["Persist", { "-1/-1": 1 }],
        ["Unbreakable Bond", { lifelink: 1 }],
    ])("%s: the reanimated card enters with the counter", (name, counters) => {
        const { card, expected } = fixture(name);
        const definition = compiled(card);
        expect(sortKeys(definition)).toEqual(sortKeys(expected));
        expect(definition.effects).toEqual([
            {
                op: "moveZone",
                target: { target: 0 },
                to: "battlefield",
                entersWithCounters: counters,
            },
        ]);
    });

    it("Lilysplash Mentor: the flicker returns the exiled card with a +1/+1 counter (CR 400.7)", () => {
        const { card, expected } = fixture("Lilysplash Mentor");
        const definition = compiled(card);
        expect(sortKeys(definition)).toEqual(sortKeys(expected));
        expect(definition.activatedAbilities![0]!.effects).toEqual([
            { op: "exile", target: { target: 0 }, bind: "$that1" },
            {
                op: "moveZone",
                target: { ref: "$that1" },
                from: "exile",
                to: "battlefield",
                entersWithCounters: { "+1/+1": 1 },
            },
        ]);
    });

    it("Salvation Swan: the delayed return carries a flying counter (CR 603.7a, CR 122.1b)", () => {
        const { card, expected } = fixture("Salvation Swan");
        const definition = compiled(card);
        expect(sortKeys(definition)).toEqual(sortKeys(expected));
        const delayed = definition.triggerDescriptors![0]!.effects![1]!;
        expect(delayed).toMatchObject({
            op: "delayedTrigger",
            timing: "next-end-step",
            effects: [
                {
                    op: "moveZone",
                    from: "exile",
                    to: "battlefield",
                    entersWithCounters: { flying: 1 },
                },
            ],
        });
    });

    it("Zoraline, Cosmos Caller: the rider inside a reflexive trigger, and the Bat attack head", () => {
        const { card, expected } = fixture("Zoraline, Cosmos Caller");
        const definition = compiled(card);
        expect(sortKeys(definition)).toEqual(sortKeys(expected));
        expect(definition.triggerDescriptors![0]!.head).toEqual({
            kind: "attacks",
            scope: "yours",
            filter: { subtypes: ["Bat"] },
        });
    });
});

describe("subtype attack head — goldens (CR 508.3a)", () => {
    it('Sanctum Seeker: "Whenever a Vampire you control attacks" narrows the attacker', () => {
        const definition = compiled(
            oracleCard({
                oracleId: "afb71560-0fc9-4ea5-9d52-d93c17d72519",
                name: "Sanctum Seeker",
                manaCost: "{2}{B}{B}",
                typeLine: "Creature — Vampire Knight",
                oracleText:
                    "Whenever a Vampire you control attacks, each opponent loses 1 life and you gain 1 life.",
                power: "3",
                toughness: "4",
            })
        );
        expect(definition.triggerDescriptors![0]!.head).toEqual({
            kind: "attacks",
            scope: "yours",
            filter: { subtypes: ["Vampire"] },
        });
    });

    it('General Kreat: "Whenever one or more Goblins you control attack" fires once for the declaration (CR 508.1m)', () => {
        const definition = compiled(
            oracleCard({
                oracleId: "da1c1c70-c2fa-4ba7-89fe-d9af3fb353b9",
                name: "General Kreat, the Boltbringer",
                manaCost: "{2}{R}",
                typeLine: "Legendary Creature — Goblin Soldier",
                oracleText:
                    "Whenever one or more Goblins you control attack, create a 1/1 red Goblin creature token that's tapped and attacking.\nWhenever another creature you control enters, General Kreat deals 1 damage to each opponent.",
                power: "2",
                toughness: "2",
            })
        );
        expect(definition.triggerDescriptors![0]!.head).toEqual({
            kind: "attacks",
            scope: "yours",
            filter: { subtypes: ["Goblin"] },
            oncePerEventBatch: true,
        });
    });
});

describe("entry-counter rider — refusals (fail-closed)", () => {
    const sorcery = (oracleText: string) =>
        oracleCard({
            name: "Refusal Probe",
            manaCost: "{2}{B}",
            typeLine: "Sorcery",
            oracleText,
            power: undefined,
            toughness: undefined,
        });

    it("a counter kind outside the closed set (a shield counter) stays unparsed", () => {
        expect(
            compileCard(
                sorcery(
                    "Return target creature card from your graveyard to the battlefield with a shield counter on it."
                )
            ).state
        ).toBe("unparsed");
    });

    it("two counters on one entry stay unparsed", () => {
        expect(
            compileCard(
                sorcery(
                    "Return target creature card from your graveyard to the battlefield with a hexproof counter and an indestructible counter on it."
                )
            ).state
        ).toBe("unparsed");
    });

    it('"an additional +1/+1 counter" stays unparsed', () => {
        expect(
            compileCard(
                sorcery(
                    "Return target creature card from your graveyard to the battlefield with an additional +1/+1 counter on it."
                )
            ).state
        ).toBe("unparsed");
    });

    it("a counter rider on a hand destination stays unparsed (CR 122.6)", () => {
        expect(
            compileCard(
                sorcery(
                    "Return target creature card from your graveyard to your hand with a finality counter on it."
                )
            ).state
        ).toBe("unparsed");
    });
});
