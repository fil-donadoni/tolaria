// Trigger heads over combat damage, a main phase, tokens, sacrifice and cast
// mana value, plus the intervening "if" a power bound narrows: "at the
// beginning of your second main phase", "whenever another creature you
// control with power N or less enters", "whenever this creature attacks while
// you control a token", "whenever a creature you control deals combat damage
// to a player", "if you control a creature with power N or greater",
// "whenever one or more tokens you control enter", "whenever you sacrifice a
// permanent", "whenever you cast a creature spell with mana value N or
// greater" (CR 505.1, 505.1b, 603.2, 603.2c, 603.4, 603.6a, 603.10a, 208.1,
// 202.3, 111.1, 120.3, 508.3a, 510.2, 613.4, 701.21a).
//
//  1. GOLDENS — a real corpus card compiled whole and compared with `sortKeys`
//     equality, one per form whose corpus body already compiles.
//  2. HEADS — "your second main phase" has no corpus card whose body compiles
//     yet (each body is its own Grammar Gap), so the head is pinned at the
//     table and, end to end, behind a body that does.
//  3. REFUSALS — the printed neighbours the rows must NOT read.
//  4. ENGINE — the rebuilt ability fires on the events the words name and on
//     no neighbour, through `resolveCompiledTrigger`, the real trigger scan
//     and the real resolution.

import { describe, expect, it } from "vitest";
import { getCardByName, registerTokenDefinition } from "../../cards";
import { resolveCompiledTrigger } from "../../cards/compiledTriggers";
import type {
    CardDefinition,
    GameEvent,
    PermanentView,
} from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../gre/state";
import type { GameState } from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { OTHER_HEADS } from "../grammar/shared/triggerHead";
import type { OracleCard } from "../types";
import { oracleCard } from "./oracle.fixture";

const NONCARD = { power: undefined, toughness: undefined } as const;

function compiled(card: OracleCard) {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    return outcome.definition;
}

const probe = (oracleText: string) =>
    compileCard(
        oracleCard({
            name: "Probe",
            manaCost: "{2}",
            typeLine: "Enchantment",
            oracleText,
            ...NONCARD,
        })
    );

const refused = (oracleText: string) => probe(oracleText).state === "unparsed";

/** The one compiled trigger of a probe card whose body compiles. */
function probeTrigger(oracleText: string) {
    const outcome = probe(oracleText);
    if (outcome.state === "unparsed")
        throw new Error(JSON.stringify(outcome.gaps));
    const [ability] = outcome.definition.triggerDescriptors ?? [];
    return ability!;
}

const VICIOUS_CLOWN = oracleCard({
    oracleId: "e02abbc0-687b-4aef-95b8-bf18e199725a",
    name: "Vicious Clown",
    manaCost: "{2}{R}",
    typeLine: "Creature — Human Clown",
    oracleText:
        "Whenever another creature you control with power 2 or less enters, this creature gets +2/+0 until end of turn.",
    power: "2",
    toughness: "3",
});

const SEASONED_WARRENGUARD = oracleCard({
    oracleId: "5bf1dbb6-ed65-4968-8edd-b98e9bd19d4d",
    name: "Seasoned Warrenguard",
    manaCost: "{W}",
    typeLine: "Creature — Rabbit Warrior",
    oracleText:
        "Whenever this creature attacks while you control a token, this creature gets +2/+0 until end of turn.",
    power: "1",
    toughness: "2",
});

const SERRA_REDEEMER = oracleCard({
    oracleId: "39bb051f-1ca7-4d9b-b33b-7f559f816e3e",
    name: "Serra Redeemer",
    manaCost: "{3}{W}{W}",
    typeLine: "Creature — Angel Soldier",
    oracleText:
        "Flying\nWhenever another creature you control with power 2 or less enters, put two +1/+1 counters on that creature.",
    power: "2",
    toughness: "4",
});

const LARCENY = oracleCard({
    oracleId: "f356087e-e1d2-4c25-aa1d-215d09535e7c",
    name: "Larceny",
    manaCost: "{3}{B}{B}",
    typeLine: "Enchantment",
    oracleText:
        "Whenever a creature you control deals combat damage to a player, that player discards a card.",
    ...NONCARD,
});

const COLOSSAL_MAJESTY = oracleCard({
    oracleId: "cac95494-0db0-4bec-8665-998431a6f76b",
    name: "Colossal Majesty",
    manaCost: "{2}{G}",
    typeLine: "Enchantment",
    oracleText:
        "At the beginning of your upkeep, if you control a creature with power 4 or greater, draw a card.",
    ...NONCARD,
});

const CLOAKWOOD_SWARMKEEPER = oracleCard({
    oracleId: "61f09fcc-11cd-4999-a43a-54488b19861d",
    name: "Cloakwood Swarmkeeper",
    manaCost: "{G}",
    typeLine: "Creature — Elf Ranger",
    oracleText:
        "Gathered Swarm — Whenever one or more tokens you control enter, put a +1/+1 counter on this creature.",
    power: "1",
    toughness: "1",
});

const HAVOC_JESTER = oracleCard({
    oracleId: "58f5bbd2-b876-4eb9-aa79-f4d3511961e0",
    name: "Havoc Jester",
    manaCost: "{4}{R}",
    typeLine: "Creature — Devil",
    oracleText:
        "Whenever you sacrifice a permanent, this creature deals 1 damage to any target.",
    power: "5",
    toughness: "5",
});

const KURGADON = oracleCard({
    oracleId: "6ce6aed2-b959-4572-96fd-fee340d5a5ee",
    name: "Kurgadon",
    manaCost: "{4}{G}",
    typeLine: "Creature — Beast",
    oracleText:
        "Whenever you cast a creature spell with mana value 6 or greater, put three +1/+1 counters on this creature.",
    power: "3",
    toughness: "3",
});

const PUMP_SELF_UNTIL_EOT = {
    op: "pump",
    target: { ref: "$source" },
    power: 2,
    toughness: 0,
    duration: { phase: "end-of-turn" },
} as const;

describe("combat / token / sacrifice trigger heads — goldens", () => {
    it("Vicious Clown: 'another creature you control with power 2 or less enters' — powerAtMost 2 (CR 603.6a, 208.1)", () => {
        expect(sortKeys(compiled(VICIOUS_CLOWN))).toEqual(
            sortKeys({
                name: "Vicious Clown",
                types: ["Creature"],
                subtypes: ["Human", "Clown"],
                manaCost: { X: 2, R: 1 },
                power: 2,
                toughness: 3,
                oracleText: VICIOUS_CLOWN.oracleText,
                triggerDescriptors: [
                    {
                        id: "vicious-clown-trigger",
                        oracleText: VICIOUS_CLOWN.oracleText,
                        head: {
                            kind: "entered",
                            scope: "another-yours",
                            filter: { types: ["Creature"], powerAtMost: 2 },
                        },
                        effects: [PUMP_SELF_UNTIL_EOT],
                    },
                ],
            })
        );
    });

    it("Serra Redeemer: 'that creature' is the creature that entered (CR 603.6a, 608.2h)", () => {
        expect(sortKeys(compiled(SERRA_REDEEMER))).toEqual(
            sortKeys({
                name: "Serra Redeemer",
                types: ["Creature"],
                subtypes: ["Angel", "Soldier"],
                manaCost: { X: 3, W: 2 },
                power: 2,
                toughness: 4,
                oracleText:
                    "Flying\nWhenever another creature you control with power 2 or less enters, put two +1/+1 counters on that creature.",
                staticAbilities: ["flying"],
                triggerDescriptors: [
                    {
                        id: "serra-redeemer-trigger",
                        oracleText:
                            "Whenever another creature you control with power 2 or less enters, put two +1/+1 counters on that creature.",
                        head: {
                            kind: "entered",
                            scope: "another-yours",
                            filter: { types: ["Creature"], powerAtMost: 2 },
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$event.instanceId" },
                                count: 2,
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Seasoned Warrenguard: 'attacks while you control a token' — a trigger condition on the attack (CR 508.3a, 603.2, 111.1)", () => {
        expect(sortKeys(compiled(SEASONED_WARRENGUARD))).toEqual(
            sortKeys({
                name: "Seasoned Warrenguard",
                types: ["Creature"],
                subtypes: ["Rabbit", "Warrior"],
                manaCost: { W: 1 },
                power: 1,
                toughness: 2,
                oracleText: SEASONED_WARRENGUARD.oracleText,
                triggerDescriptors: [
                    {
                        id: "seasoned-warrenguard-trigger",
                        oracleText: SEASONED_WARRENGUARD.oracleText,
                        head: {
                            kind: "attacks",
                            whileYouControl: { isToken: true },
                        },
                        effects: [PUMP_SELF_UNTIL_EOT],
                    },
                ],
            })
        );
    });

    it("Larceny: 'a creature you control deals combat damage to a player' — 'that player' is the damaged player (CR 510.2, 120.3)", () => {
        expect(sortKeys(compiled(LARCENY))).toEqual(
            sortKeys({
                name: "Larceny",
                types: ["Enchantment"],
                manaCost: { X: 3, B: 2 },
                oracleText: LARCENY.oracleText,
                triggerDescriptors: [
                    {
                        id: "larceny-trigger",
                        oracleText: LARCENY.oracleText,
                        head: {
                            kind: "damage-dealt",
                            source: "yours",
                            sourceFilter: { types: ["Creature"] },
                            recipient: "player",
                            combat: true,
                        },
                        effects: [
                            {
                                op: "choice",
                                kind: "discard-hand",
                                player: { ref: "$event.damagedPlayer" },
                                zone: "hand",
                                count: 1,
                                prompt: "Discard a card.",
                                bind: "$discard1",
                            },
                            {
                                op: "discard",
                                player: { ref: "$event.damagedPlayer" },
                                cards: { ref: "$discard1" },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Colossal Majesty: 'if you control a creature with power 4 or greater' — a power-bounded controls condition (CR 603.4, 208.1)", () => {
        expect(sortKeys(compiled(COLOSSAL_MAJESTY))).toEqual(
            sortKeys({
                name: "Colossal Majesty",
                types: ["Enchantment"],
                manaCost: { X: 2, G: 1 },
                oracleText: COLOSSAL_MAJESTY.oracleText,
                triggerDescriptors: [
                    {
                        id: "colossal-majesty-trigger",
                        oracleText: COLOSSAL_MAJESTY.oracleText,
                        head: { kind: "phase", phase: "UPKEEP", scope: "your" },
                        condition: {
                            kind: "controls",
                            filter: { types: ["Creature"], powerAtLeast: 4 },
                            atLeast: 1,
                        },
                        effects: [
                            { op: "draw", player: "controller", count: 1 },
                        ],
                    },
                ],
            })
        );
    });

    it("Cloakwood Swarmkeeper: 'one or more tokens you control enter' — once per batch (CR 603.6a, 603.2c, 111.1)", () => {
        expect(sortKeys(compiled(CLOAKWOOD_SWARMKEEPER))).toEqual(
            sortKeys({
                name: "Cloakwood Swarmkeeper",
                types: ["Creature"],
                subtypes: ["Elf", "Ranger"],
                manaCost: { G: 1 },
                power: 1,
                toughness: 1,
                oracleText: CLOAKWOOD_SWARMKEEPER.oracleText,
                triggerDescriptors: [
                    {
                        id: "cloakwood-swarmkeeper-trigger",
                        oracleText: CLOAKWOOD_SWARMKEEPER.oracleText,
                        head: {
                            kind: "entered",
                            scope: "yours",
                            filter: { isToken: true },
                            oncePerEventBatch: true,
                        },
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

    it("Havoc Jester: 'you sacrifice a permanent' — a sacrificed head with no type filter (CR 701.21a)", () => {
        expect(sortKeys(compiled(HAVOC_JESTER))).toEqual(
            sortKeys({
                name: "Havoc Jester",
                types: ["Creature"],
                subtypes: ["Devil"],
                manaCost: { X: 4, R: 1 },
                power: 5,
                toughness: 5,
                oracleText: HAVOC_JESTER.oracleText,
                triggerDescriptors: [
                    {
                        id: "havoc-jester-trigger",
                        oracleText: HAVOC_JESTER.oracleText,
                        head: { kind: "sacrificed", scope: "yours" },
                        targetRequirement: { type: "any", count: 1 },
                        effects: [
                            {
                                op: "dealDamage",
                                amount: 1,
                                to: { target: 0 },
                            },
                        ],
                    },
                ],
            })
        );
    });

    it("Kurgadon: 'you cast a creature spell with mana value 6 or greater' — manaValueAtLeast on the spell filter (CR 603.2, 202.3)", () => {
        expect(sortKeys(compiled(KURGADON))).toEqual(
            sortKeys({
                name: "Kurgadon",
                types: ["Creature"],
                subtypes: ["Beast"],
                manaCost: { X: 4, G: 1 },
                power: 3,
                toughness: 3,
                oracleText: KURGADON.oracleText,
                triggerDescriptors: [
                    {
                        id: "kurgadon-trigger",
                        oracleText: KURGADON.oracleText,
                        head: {
                            kind: "spell-cast",
                            scope: "you",
                            filter: {
                                types: ["Creature"],
                                manaValueAtLeast: 6,
                            },
                        },
                        effects: [
                            {
                                op: "counters",
                                action: "add",
                                counter: "+1/+1",
                                target: { ref: "$source" },
                                count: 3,
                            },
                        ],
                    },
                ],
            })
        );
    });
});

describe("combat / token / sacrifice trigger heads — heads behind a compiling body", () => {
    it("'at the beginning of your second main phase' — the postcombat main phase (CR 505.1, 505.1b)", () => {
        expect(
            OTHER_HEADS.get("at the beginning of your second main phase")
        ).toEqual({ kind: "phase", phase: "POSTCOMBAT_MAIN", scope: "your" });
        expect(
            probeTrigger(
                "At the beginning of your second main phase, draw a card."
            ).head
        ).toEqual({ kind: "phase", phase: "POSTCOMBAT_MAIN", scope: "your" });
    });

    it("'a creature you control deals combat damage': 'that creature' and 'it' are the creature that dealt it (CR 510.2, 608.2h)", () => {
        for (const text of [
            "Whenever a creature you control deals combat damage to a player, put a +1/+1 counter on that creature.",
            "Whenever a creature you control deals combat damage to a player, put a +1/+1 counter on it.",
        ])
            expect(probeTrigger(text).effects).toEqual([
                {
                    op: "counters",
                    action: "add",
                    counter: "+1/+1",
                    target: { ref: "$event.damageSource" },
                    count: 1,
                },
            ]);
    });
});

describe("combat / token / sacrifice trigger heads — refused neighbours", () => {
    it.each([
        // The second main phase of a player the row does not name.
        "At the beginning of each opponent's second main phase, draw a card.",
        // The power-ceiling neighbours ("a creature you control with power 2
        // or less", "another creature with power 2 or less") are read by the
        // shared trigger subject now (triggerSubjectHeads.test.ts).
        // A token kind the attack row does not read.
        "Whenever this creature attacks while you control a creature token, draw a card.",
        // A recipient the combat row does not read. The plural subjects
        // ("one or more creatures you control deal combat damage", "one or
        // more tokens enter") are read by the shared trigger subject now
        // (oneOrMoreHeads.test.ts).
        "Whenever a creature you control deals combat damage to a player or planeswalker, draw a card.",
        // "That many" names no amount behind a batch of entering tokens.
        "Whenever one or more tokens you control enter, put that many +1/+1 counters on this creature.",
        // A sacrificed permanent the row does not name.
        "Whenever you sacrifice another permanent, draw a card.",
        // A cast narrowing the mana-value row does not spell.
        "Whenever you cast a noncreature spell with mana value 4 or greater, draw a card.",
        "Whenever an opponent casts a creature spell with mana value 4 or greater, draw a card.",
    ])("%s", (text) => {
        expect(refused(text)).toBe(true);
    });

    it("a power bound stays refused where no reader sees effective power: a resolution-time 'if' (CR 608.2c)", () => {
        expect(
            refused(
                "Draw a card. If you control a creature with power 4 or greater, draw another card."
            )
        ).toBe(true);
    });
});

// ── Engine half ────────────────────────────────────────────────────────────

const self: PermanentView = {
    id: "src",
    controllerId: "p1",
    ownerId: "p1",
    types: ["Creature"],
} as unknown as PermanentView;

function ability(oracleText: string) {
    return resolveCompiledTrigger(probeTrigger(oracleText));
}

const entered = (
    overrides: Partial<Extract<GameEvent, { type: "PERMANENT_ENTERED" }>>
): GameEvent => ({
    type: "PERMANENT_ENTERED",
    instanceId: "other",
    controllerId: "p1",
    types: ["Creature"],
    ...overrides,
});

const damage = (
    overrides: Partial<Extract<GameEvent, { type: "DAMAGE_DEALT" }>>
): GameEvent => ({
    type: "DAMAGE_DEALT",
    sourceInstanceId: "attacker",
    sourceControllerId: "p1",
    target: { type: "player", id: "p2" },
    amount: 2,
    isCombat: true,
    sourceTypes: ["Creature"],
    ...overrides,
});

const cast = (
    overrides: Partial<Extract<GameEvent, { type: "SPELL_CAST" }>>
): GameEvent => ({
    type: "SPELL_CAST",
    casterId: "p1",
    spellInstanceId: "spell",
    spellCardId: "probe",
    spellTypes: ["Creature"],
    spellSubtypes: [],
    spellColors: [],
    spellManaValue: 6,
    ...overrides,
});

/** Registers `card`'s compiled definition and puts one instance of it on p1's
 *  battlefield beside `others`. */
function board(
    card: OracleCard,
    id: string,
    others: ReturnType<typeof makeInstance>[] = [],
    opponents: ReturnType<typeof makeInstance>[] = []
): GameState {
    const definition = {
        ...compiled(card),
        id: `test-10366-${id}`,
        rarity: "common" as const,
    } as CardDefinition;
    registerTokenDefinition(definition);
    const source = makeInstance(definition.id, {
        id,
        controllerId: "p1",
        ownerId: "p1",
    });
    return makeState({
        players: [
            makePlayer("p1", { battlefield: [source, ...others] }),
            makePlayer("p2", { battlefield: opponents }),
        ],
    });
}

function bear(id: string, controllerId = "p1", isToken = false) {
    return makeInstance(getCardByName("Grizzly Bears").id, {
        id,
        controllerId,
        ownerId: controllerId,
        ...(isToken ? { isToken: true } : {}),
    });
}

/** Collect the triggers `events` fire, put them on the stack, resolve them. */
function fireAndResolve(state: GameState, events: GameEvent[]): number {
    const items = collectTriggers(state, events);
    for (const item of items) {
        state.stack.push(item);
        resolveTopOfStack(state);
    }
    return items.length;
}

describe("combat / token / sacrifice trigger heads — the rebuilt ability fires on what the words name", () => {
    it("second main phase: the controller's postcombat main phase only (CR 505.1, 603.2b)", () => {
        const built = ability(
            "At the beginning of your second main phase, draw a card."
        );
        const phase = (
            p: "PRECOMBAT_MAIN" | "POSTCOMBAT_MAIN",
            activePlayerId: string
        ): GameEvent => ({ type: "PHASE_BEGIN", phase: p, activePlayerId });
        expect(built.matches(phase("POSTCOMBAT_MAIN", "p1"), self)).toBe(true);
        expect(built.matches(phase("PRECOMBAT_MAIN", "p1"), self)).toBe(false);
        expect(built.matches(phase("POSTCOMBAT_MAIN", "p2"), self)).toBe(false);
    });

    it("power ceiling: another creature of yours entering with power 2 or less, never 3, the source, or an opponent's (CR 603.6a, 208.1)", () => {
        const built = resolveCompiledTrigger(
            compiled(VICIOUS_CLOWN).triggerDescriptors![0]!
        );
        expect(built.matches(entered({ power: 2 }), self)).toBe(true);
        expect(built.matches(entered({ power: 3 }), self)).toBe(false);
        expect(built.matches(entered({}), self)).toBe(false);
        expect(
            built.matches(entered({ instanceId: "src", power: 1 }), self)
        ).toBe(false);
        expect(
            built.matches(entered({ controllerId: "p2", power: 1 }), self)
        ).toBe(false);
    });

    it("Serra Redeemer resolves: the two counters land on the creature that entered, not on the source (CR 608.2h, 122.1)", () => {
        const state = board(SERRA_REDEEMER, "redeemer", [bear("bear")]);
        const fired = fireAndResolve(state, [
            entered({ instanceId: "bear", power: 2 }),
        ]);
        expect(fired).toBe(1);
        const [redeemer, entering] = state.players[0].battlefield;
        expect(entering!.counters?.["+1/+1"]).toBe(2);
        expect(redeemer!.counters?.["+1/+1"]).toBeUndefined();
    });

    it("attacks while you control a token: fires with a token on your side, not with only nontokens or an opponent's token (CR 508.3a, 111.1)", () => {
        const built = resolveCompiledTrigger(
            compiled(SEASONED_WARRENGUARD).triggerDescriptors![0]!
        );
        const attack: GameEvent = {
            type: "ATTACKERS_DECLARED",
            attackingPlayerId: "p1",
            attackerIds: ["guard"],
        };
        const guard = { ...self, id: "guard" } as PermanentView;
        const withToken = board(SEASONED_WARRENGUARD, "guard", [
            bear("token", "p1", true),
        ]);
        const nontoken = board(SEASONED_WARRENGUARD, "guard", [bear("bear")]);
        const theirs = board(
            SEASONED_WARRENGUARD,
            "guard",
            [],
            [bear("token", "p2", true)]
        );
        expect(built.matches(attack, guard, withToken)).toBe(true);
        expect(built.matches(attack, guard, nontoken)).toBe(false);
        expect(built.matches(attack, guard, theirs)).toBe(false);
        expect(built.matches(attack, guard)).toBe(false);
    });

    it("combat damage: a creature of yours, in combat, to a player — never noncombat, an opponent's, a noncreature source or a creature recipient (CR 510.2, 120.3)", () => {
        const built = resolveCompiledTrigger(
            compiled(LARCENY).triggerDescriptors![0]!
        );
        expect(built.matches(damage({}), self)).toBe(true);
        expect(built.matches(damage({ isCombat: false }), self)).toBe(false);
        expect(built.matches(damage({ sourceControllerId: "p2" }), self)).toBe(
            false
        );
        expect(built.matches(damage({ sourceTypes: ["Artifact"] }), self)).toBe(
            false
        );
        expect(
            built.matches(
                damage({ target: { type: "permanent", id: "blocker" } }),
                self
            )
        ).toBe(false);
    });

    it("combat damage resolves: 'that creature' gets the counter — the attacker that dealt it, not the source (CR 510.2, 608.2h)", () => {
        const card = oracleCard({
            name: "Probe",
            manaCost: "{2}",
            typeLine: "Enchantment",
            oracleText:
                "Whenever a creature you control deals combat damage to a player, put a +1/+1 counter on that creature.",
            ...NONCARD,
        });
        const state = board(card, "probe", [bear("attacker")]);
        expect(fireAndResolve(state, [damage({})])).toBe(1);
        const attacker = state.players[0].battlefield.find(
            (c) => c.id === "attacker"
        )!;
        expect(attacker.counters?.["+1/+1"]).toBe(1);
    });

    it("power condition reads EFFECTIVE power: a 2/2 with two +1/+1 counters is a creature with power 4 (CR 603.4, 613.4)", () => {
        const built = resolveCompiledTrigger(
            compiled(COLOSSAL_MAJESTY).triggerDescriptors![0]!
        );
        const upkeep: GameEvent = {
            type: "PHASE_BEGIN",
            phase: "UPKEEP",
            activePlayerId: "p1",
        };
        const pumped = bear("bear");
        pumped.counters = { "+1/+1": 2 };
        const big = board(COLOSSAL_MAJESTY, "majesty", [pumped]);
        const small = board(COLOSSAL_MAJESTY, "majesty", [bear("bear")]);
        const theirs = board(COLOSSAL_MAJESTY, "majesty", [], [pumped]);
        const majesty = { ...self, id: "majesty" } as PermanentView;
        expect(built.matches(upkeep, majesty, big)).toBe(true);
        expect(built.interveningIf!(upkeep, majesty, big)).toBe(true);
        expect(built.matches(upkeep, majesty, small)).toBe(false);
        expect(built.matches(upkeep, majesty, theirs)).toBe(false);
    });

    it("tokens enter: two of your tokens in one batch fire ONCE; a nontoken or an opponent's token fires nothing (CR 603.2c, 111.1)", () => {
        const state = board(CLOAKWOOD_SWARMKEEPER, "keeper");
        const ids = (events: GameEvent[]) =>
            collectTriggers(state, events).map((t) => t.triggeredAbilityId);
        expect(
            ids([
                entered({ instanceId: "t1", isToken: true }),
                entered({ instanceId: "t2", isToken: true }),
            ])
        ).toEqual(["cloakwood-swarmkeeper-trigger"]);
        expect(ids([entered({ instanceId: "card" })])).toEqual([]);
        expect(
            ids([
                entered({
                    instanceId: "t3",
                    isToken: true,
                    controllerId: "p2",
                }),
            ])
        ).toEqual([]);
    });

    it("sacrifice a permanent: any of yours sacrificed — never destroyed, never an opponent's (CR 701.21a)", () => {
        const built = resolveCompiledTrigger(
            compiled(HAVOC_JESTER).triggerDescriptors![0]!
        );
        const left = (
            overrides: Partial<Extract<GameEvent, { type: "PERMANENT_LEFT" }>>
        ): GameEvent => ({
            type: "PERMANENT_LEFT",
            instanceId: "other",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Artifact"],
            wasAura: false,
            toZone: "graveyard",
            cause: "sacrifice",
            ...overrides,
        });
        expect(built.matches(left({}), self)).toBe(true);
        expect(built.matches(left({ types: ["Creature"] }), self)).toBe(true);
        expect(built.matches(left({ cause: "destroy" }), self)).toBe(false);
        expect(
            built.matches(left({ controllerId: "p2", ownerId: "p2" }), self)
        ).toBe(false);
    });

    it("creature spell with mana value 6 or greater: 6 fires, 5 does not, an unknown value fails closed (CR 202.3, 603.2)", () => {
        const built = resolveCompiledTrigger(
            compiled(KURGADON).triggerDescriptors![0]!
        );
        expect(built.matches(cast({}), self)).toBe(true);
        expect(built.matches(cast({ spellManaValue: 9 }), self)).toBe(true);
        expect(built.matches(cast({ spellManaValue: 5 }), self)).toBe(false);
        expect(built.matches(cast({ spellManaValue: undefined }), self)).toBe(
            false
        );
        expect(built.matches(cast({ spellTypes: ["Sorcery"] }), self)).toBe(
            false
        );
        expect(built.matches(cast({ casterId: "p2" }), self)).toBe(false);
    });
});
