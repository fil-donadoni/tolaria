// Statics and effects that read a NAMED counter kind (CR 122.1, issue #14063).
//
// Three layers:
//
//  1. GOLDEN — real Oracle rows compiled whole: a P/T bonus per counter of a
//     kind on the SOURCE (CR 613.4c) on an anthem, on the permanent itself
//     and on an Equipment's or Aura's host; an untap lock over the
//     permanents carrying a kind (CR 502.3); "remove all <kind> counters
//     from" a player's permanents, a swept set, or the source.
//  2. REFUSALS — the neighbours the rules must not read: a count of the
//     counters on each AFFECTED creature ("on it" beside a set, "on them"),
//     a kindless untap lock, a removal from an announced target.
//  3. BEHAVIOUR — the compiled statics and the removal in the real engine:
//     the bonus follows the source's tally through the wire projection, the
//     lock holds only a permanent with the kind, the upkeep removal strips
//     only the active player's permanents.

import { describe, expect, it } from "vitest";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { GOLDEN_FIXTURES } from "../grammar/fixtures";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { getEffectivePower, getEffectiveToughness } from "../../gre/layers";
import { untapStep } from "../../gre/phases";
import { resolveTopOfStack } from "../../gre/state";
import type { GameState, StackItem } from "../../gre/state";
import { oracleCard } from "./oracle.fixture";

type Row = ReturnType<typeof oracleCard>;

const KANGEE = oracleCard({
    name: "Kangee, Aerie Keeper",
    manaCost: "{2}{W}{U}",
    typeLine: "Legendary Creature — Bird Wizard",
    oracleText:
        "Kicker {X}{2} (You may pay an additional {X}{2} as you cast this spell.)\nFlying\nWhen Kangee enters, if it was kicked, put X feather counters on it.\nOther Bird creatures get +1/+1 for each feather counter on Kangee.",
    power: "2",
    toughness: "2",
});

const TEMPORAL_DISTORTION = oracleCard({
    name: "Temporal Distortion",
    manaCost: "{3}{U}{U}",
    typeLine: "Enchantment",
    oracleText:
        "Whenever a creature or land becomes tapped, put an hourglass counter on it.\nEach permanent with an hourglass counter on it doesn't untap during its controller's untap step.\nAt the beginning of each player's upkeep, remove all hourglass counters from permanents that player controls.",
    power: undefined,
    toughness: undefined,
});

/** A real card's one line, on a row of its own type line. */
function line(
    name: string,
    typeLine: string,
    oracleText: string,
    creature = false
): Row {
    return oracleCard({
        name,
        manaCost: "{3}",
        typeLine,
        oracleText,
        ...(creature
            ? { power: "1", toughness: "1" }
            : { power: undefined, toughness: undefined }),
    });
}

function compiled(card: Row) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `${card.name} unparsed: ${JSON.stringify(outcome.gaps)}`
        );
    return outcome;
}

/** Why `card` was refused — every reason its gaps carry, joined. */
function refusal(card: Row): string {
    const outcome = compileCard(card);
    if (outcome.state !== "unparsed")
        throw new Error(`${card.name} compiled (${outcome.state})`);
    return outcome.gaps.map((g) => `${g.reason} | ${g.fragment}`).join("\n");
}

describe("a P/T bonus per counter of a kind on the source (CR 613.4c, CR 122.1)", () => {
    it("anthem: Kangee, Aerie Keeper compiles whole", () => {
        const outcome = compiled(KANGEE);
        expect(outcome.state).toBe("ready");
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys({
                name: "Kangee, Aerie Keeper",
                types: ["Creature"],
                supertypes: ["Legendary"],
                subtypes: ["Bird", "Wizard"],
                manaCost: { X: 2, W: 1, U: 1 },
                power: 2,
                toughness: 2,
                oracleText: KANGEE.oracleText,
                staticAbilities: ["flying"],
                kickers: [
                    {
                        id: "kicker",
                        description: "Kicker {X}{2}",
                        mana: { X: "X", generic: 2 },
                    },
                ],
                triggerDescriptors: [
                    {
                        id: "kangee-aerie-keeper-trigger",
                        oracleText:
                            "When Kangee enters, if it was kicked, put X feather counters on it.",
                        head: { kind: "entered", scope: "self" },
                        condition: { kind: "kicker-paid", kickerId: "kicker" },
                        effects: [
                            {
                                op: "if",
                                predicate: {
                                    left: { additionalCostPaid: "kicker" },
                                    op: "ge",
                                    right: 1,
                                },
                                // CR 107.3m — the X the spell chose for its
                                // Kicker cost, read off the permanent.
                                then: [
                                    {
                                        op: "counters",
                                        action: "add",
                                        counter: "feather",
                                        target: { ref: "$source" },
                                        count: {
                                            ref: "$source.chosenXOnCast",
                                        },
                                    },
                                ],
                            },
                        ],
                    },
                ],
                compiledStaticEffects: [
                    {
                        kind: "pt-buff",
                        filter: {
                            types: ["Creature"],
                            subtypes: ["Bird"],
                            excludeSource: true,
                        },
                        power: 1,
                        toughness: 1,
                        count: {
                            kind: "source-counters",
                            counterType: "feather",
                        },
                    },
                ],
            })
        );
    });

    it("self: Necrosquito's bonus per oil counter on it", () => {
        const outcome = compiled(
            line(
                "Necrosquito",
                "Artifact Creature — Phyrexian Insect",
                "This creature gets +1/+1 for each oil counter on it.",
                true
            )
        );
        expect(outcome.definition.compiledStaticEffects).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "self",
                power: 1,
                toughness: 1,
                count: { kind: "source-counters", counterType: "oil" },
            },
        ]);
    });

    it("host: Banshee's Blade's Equipment and Withering Hex's Aura", () => {
        expect(
            compiled(
                line(
                    "Banshee's Blade",
                    "Artifact — Equipment",
                    "Equipped creature gets +1/+1 for each charge counter on this Equipment."
                )
            ).definition.compiledStaticEffects
        ).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "host",
                power: 1,
                toughness: 1,
                count: { kind: "source-counters", counterType: "charge" },
            },
        ]);
        expect(
            compiled(
                line(
                    "Withering Hex",
                    "Enchantment — Aura",
                    "Enchant creature\nEnchanted creature gets -1/-1 for each plague counter on this Aura."
                )
            ).definition.compiledStaticEffects
        ).toEqual([
            {
                kind: "pt-buff",
                appliesTo: "host",
                power: -1,
                toughness: -1,
                count: { kind: "source-counters", counterType: "plague" },
            },
        ]);
    });

    it("anthem per +1/+1 counter: Joraga Warcaller's other Elves (CR 122.1a)", () => {
        expect(
            compiled(
                line(
                    "Joraga Warcaller",
                    "Creature — Elf Warrior",
                    "Other Elf creatures you control get +1/+1 for each +1/+1 counter on this creature.",
                    true
                )
            ).definition.compiledStaticEffects
        ).toEqual([
            {
                kind: "pt-buff",
                filter: {
                    types: ["Creature"],
                    subtypes: ["Elf"],
                    controllerRelation: "you",
                    excludeSource: true,
                },
                power: 1,
                toughness: 1,
                count: { kind: "source-counters", counterType: "+1/+1" },
            },
        ]);
    });
});

describe("named counters — Temporal Distortion compiles whole (CR 502.3, CR 122.1)", () => {
    it("reaches ready through its GOLDEN_FIXTURES row", () => {
        const outcome = compiled(TEMPORAL_DISTORTION);
        expect(outcome.state).toBe("ready");
        const fixture = GOLDEN_FIXTURES.find(
            (f) => f.card.name === "Temporal Distortion"
        )!;
        expect(fixture.card.oracleText).toBe(TEMPORAL_DISTORTION.oracleText);
        expect(sortKeys(outcome.definition)).toEqual(
            sortKeys(fixture.expected)
        );
    });
});

describe("remove all <kind> counters from … (CR 122.1)", () => {
    it("a swept set: Corrosion's leave trigger", () => {
        const def = compiled(
            line(
                "Corrosion",
                "Enchantment",
                "When this enchantment leaves the battlefield, remove all rust counters from all permanents."
            )
        ).definition;
        expect(def.triggerDescriptors?.[0]?.effects).toEqual([
            {
                op: "forEach",
                select: { set: "permanents", zone: "battlefield" },
                effects: [
                    {
                        op: "counters",
                        action: "remove",
                        counter: "rust",
                        target: { ref: "$each" },
                        count: {
                            counters: { of: { ref: "$each" }, type: "rust" },
                        },
                    },
                ],
            },
        ]);
    });

    it("the source: Energy Vortex's upkeep", () => {
        const def = compiled(
            line(
                "Energy Vortex",
                "Enchantment",
                "At the beginning of your upkeep, remove all vortex counters from this enchantment."
            )
        ).definition;
        expect(def.triggerDescriptors?.[0]?.effects).toEqual([
            {
                op: "counters",
                action: "remove",
                counter: "vortex",
                target: { ref: "$source" },
                count: {
                    counters: { of: { ref: "$source" }, type: "vortex" },
                },
            },
        ]);
    });
});

describe("named counters — refusals (fail-closed)", () => {
    it("a bonus per counter on each AFFECTED creature is another form", () => {
        expect(
            refusal(
                line(
                    "Thelon of Havenwood",
                    "Legendary Creature — Elf Druid",
                    "Each Fungus creature gets +1/+1 for each spore counter on it.",
                    true
                )
            )
        ).toContain("spore counter on it");
        expect(
            refusal(
                line(
                    "Toxrill, the Corrosive",
                    "Legendary Creature — Slug Horror",
                    "Creatures you don't control get -1/-1 for each slime counter on them.",
                    true
                )
            )
        ).toContain("slime counter on them");
    });

    it("an Equipment's bonus per counter on the host is another form", () => {
        expect(
            refusal(
                line(
                    "Probe Blade",
                    "Artifact — Equipment",
                    "Equipped creature gets +1/+1 for each charge counter on it."
                )
            )
        ).toContain("charge counter on it");
    });

    it("a lock over permanents with counters of no printed kind", () => {
        expect(
            refusal(
                line(
                    "Probe Lock",
                    "Enchantment",
                    "Each permanent with a counter on it doesn't untap during its controller's untap step."
                )
            )
        ).toContain("with a counter on it");
    });

    it("a removal of every counter of a kind from an announced target", () => {
        expect(
            refusal(
                line(
                    "Probe Strip",
                    "Instant",
                    "Remove all charge counters from target artifact."
                )
            )
        ).toContain("target artifact");
    });
});

// ── Behaviour ─────────────────────────────────────────────────────────────

function registered(card: Row, id: string): CardDefinition {
    return {
        ...compiled(card).definition,
        id,
        rarity: "common",
    } as CardDefinition;
}

describe("named counters — behaviour in the real engine", () => {
    it("Kangee's bonus follows the feather counters on it, through the projection", () => {
        const def = registered(KANGEE, "compiled-kangee-14063");
        withTemporaryDefinition(def, () => {
            const kangee = makeInstance(def.id, {
                id: "kangee",
                controllerId: "p1",
                ownerId: "p1",
                counters: { feather: 2 },
            });
            const bird = makeInstance(def.id, {
                id: "bird",
                controllerId: "p1",
                ownerId: "p1",
            });
            const state = makeState({
                players: [
                    makePlayer("p1", { battlefield: [kangee, bird] }),
                    makePlayer("p2"),
                ],
            });
            // The other Bird: +2/+2 from two feathers; Kangee does not buff
            // itself ("Other"), and the bare Bird adds nothing to it.
            expect(getEffectivePower(state, bird)).toBe(4);
            expect(getEffectivePower(state, kangee)).toBe(2);
            const projected = projectPublicState(state, 1, "p1");
            const slim = (id: string) =>
                projected.players[0]!.battlefield.find((c) => c.id === id)!;
            expect(getEffectivePower(projected, slim("bird"))).toBe(4);
            expect(getEffectiveToughness(projected, slim("bird"))).toBe(4);
            kangee.counters = {};
            expect(getEffectivePower(state, bird)).toBe(2);
        });
    });

    it("Temporal Distortion holds only the hourglass-marked permanents, and its upkeep strips the active player's", () => {
        const def = registered(
            TEMPORAL_DISTORTION,
            "compiled-temporal-distortion-14063"
        );
        withTemporaryDefinition(def, () => {
            const distortion = makeInstance(def.id, {
                id: "distortion",
                controllerId: "p2",
                ownerId: "p2",
            });
            const marked = makeInstance(def.id, {
                id: "marked",
                controllerId: "p1",
                ownerId: "p1",
                isTapped: true,
                counters: { hourglass: 1 },
            });
            const plain = makeInstance(def.id, {
                id: "plain",
                controllerId: "p1",
                ownerId: "p1",
                isTapped: true,
            });
            const foreign = makeInstance(def.id, {
                id: "foreign",
                controllerId: "p2",
                ownerId: "p2",
                counters: { hourglass: 1 },
            });
            const state: GameState = makeState({
                activePlayerId: "p1",
                players: [
                    makePlayer("p1", { battlefield: [marked, plain] }),
                    makePlayer("p2", { battlefield: [distortion, foreign] }),
                ],
            });
            untapStep(state);
            const p1 = (id: string) =>
                state.players[0]!.battlefield.find((c) => c.id === id)!;
            expect(p1("marked").isTapped).toBe(true);
            expect(p1("plain").isTapped).toBe(false);

            const upkeep = def.triggerDescriptors!.find(
                (t) => t.head?.kind === "phase"
            )!;
            state.stack.push({
                ...distortion,
                id: "distortion-upkeep",
                zone: "stack",
                castById: "p2",
                triggeredAbilityId: upkeep.id,
                triggerSourceId: distortion.id,
                triggerEvent: {
                    type: "PHASE_BEGIN",
                    phase: "UPKEEP",
                    activePlayerId: "p1",
                },
                targets: undefined,
            } as unknown as StackItem);
            resolveTopOfStack(state);
            expect(p1("marked").counters?.hourglass ?? 0).toBe(0);

            // CR 701.26a — "put an hourglass counter on IT": the permanent
            // the tap event names, not the source.
            const tapped = def.triggerDescriptors!.find(
                (t) => t.head?.kind === "tapped"
            )!;
            state.stack.push({
                ...distortion,
                id: "distortion-tapped",
                zone: "stack",
                castById: "p2",
                triggeredAbilityId: tapped.id,
                triggerSourceId: distortion.id,
                triggerEvent: {
                    type: "PERMANENT_TAPPED",
                    permanentId: "plain",
                    controllerId: "p1",
                    permanentTypes: ["Enchantment"],
                    permanentSubtypes: [],
                    forMana: false,
                },
                targets: undefined,
            } as unknown as StackItem);
            resolveTopOfStack(state);
            expect(p1("plain").counters?.hourglass).toBe(1);
            expect(
                state.players[1]!.battlefield.find(
                    (c) => c.id === "distortion"
                )!.counters?.hourglass ?? 0
            ).toBe(0);
            expect(
                state.players[1]!.battlefield.find((c) => c.id === "foreign")!
                    .counters?.hourglass
            ).toBe(1);
        });
    });
});
