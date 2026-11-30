// "<self> can't be blocked" and "<self> can't be blocked by creatures with
// power N or greater" — CR 509.1b, the source's own printed evasion.
//
// GOLDEN (real corpus cards compiled whole), the `{self}` form at clause
// level, REFUSALS (the printed neighbours stay unparsed) and BEHAVIOUR (the
// compiled definition, registered as-is, at the real combat seam, engine and
// projected board agreeing).

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { validateBlockerEligibility } from "../../gre/combat";
import type { CardInstanceState, GameState } from "../../gre/state";
import { projectPublicState } from "../../gameProjections";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const UNBLOCKABLE = "This creature can't be blocked.";

const PHANTOM_WARRIOR = oracleCard({
    oracleId: "23745133-e5e2-4ce3-b94a-73d0d3d8a013",
    name: "Phantom Warrior",
    manaCost: "{1}{U}{U}",
    typeLine: "Creature — Illusion Warrior",
    oracleText: UNBLOCKABLE,
    power: "2",
    toughness: "2",
});

const HIGH_POWER =
    "This creature can't be blocked by creatures with power 2 or greater.";

const FLEET_FOOTED_MONK = oracleCard({
    oracleId: "a6a26261-1915-4699-a2e9-cca43b39a3eb",
    name: "Fleet-Footed Monk",
    manaCost: "{1}{W}",
    typeLine: "Creature — Human Monk",
    oracleText: HIGH_POWER,
    power: "1",
    toughness: "1",
});

function compiled(card: ReturnType<typeof oracleCard>): CardDefinition {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name} ${outcome.state}`);
    return outcome.definition as CardDefinition;
}

function clauseOf(line: string) {
    const parsed = staticSlot.run(line, parseContext());
    if (!parsed.ok || parsed.value.kind !== "static")
        throw new Error(`"${line}" is not a static line`);
    return parsed.value.clause;
}

describe("can't be blocked (CR 509.1b)", () => {
    it("Phantom Warrior: the whole compiled definition", () => {
        expect(sortKeys(compiled(PHANTOM_WARRIOR))).toEqual(
            sortKeys({
                name: "Phantom Warrior",
                types: ["Creature"],
                subtypes: ["Illusion", "Warrior"],
                manaCost: { X: 1, U: 2 },
                power: 2,
                toughness: 2,
                oracleText: UNBLOCKABLE,
                staticAbilities: ["unblockable"],
            })
        );
    });

    it("reads the {self} and This Vehicle forms (Trelane, a Vehicle)", () => {
        for (const line of [
            "{self} can't be blocked.",
            "This Vehicle can't be blocked.",
        ])
            expect(clauseOf(line)).toEqual({ kind: "self-unblockable" });
    });

    for (const line of [
        "This creature can't be blocked except by creatures with flying.",
        "This creature can't be blocked as long as defending player controls an artifact.",
        "This creature can't be blocked this turn.",
        "This creature can't be blocked by Walls.",
        "Enchanted creature can't be blocked.",
        "Creatures you control can't be blocked.",
        "Target creature can't be blocked.",
        "This creature can't block and can't be blocked.",
    ])
        it(`REFUSES "${line}"`, () => {
            expect(staticSlot.run(line, parseContext()).ok).toBe(false);
        });
});

describe("can't be blocked by creatures with power N or greater (CR 509.1b)", () => {
    it("Fleet-Footed Monk: the whole compiled definition", () => {
        expect(sortKeys(compiled(FLEET_FOOTED_MONK))).toEqual(
            sortKeys({
                name: "Fleet-Footed Monk",
                types: ["Creature"],
                subtypes: ["Human", "Monk"],
                manaCost: { X: 1, W: 1 },
                power: 1,
                toughness: 1,
                oracleText: HIGH_POWER,
                compiledStaticEffects: [
                    {
                        kind: "block-restriction",
                        id: "fleet-footed-monk-cant-be-blocked-by",
                        oracleText: HIGH_POWER,
                        neverAgainst: { power: { min: 2 } },
                    },
                ],
            })
        );
    });

    it("reads the {self} form and the printed bound (April O'Neil, Goldmeadow Dodger)", () => {
        for (const [line, min] of [
            [
                "{self} can't be blocked by creatures with power 3 or greater.",
                3,
            ],
            [
                "This creature can't be blocked by creatures with power 4 or greater.",
                4,
            ],
        ] as const) {
            expect(clauseOf(line)).toEqual({
                kind: "self-evasion-restriction",
                neverAgainst: { power: { min } },
                sentence: line,
            });
        }
    });

    for (const line of [
        "This creature can't be blocked by creatures with power 2 or greater as long as defending player controls a snow land.",
        "This creature can't be blocked by creatures with power or toughness 2 or greater.",
        "This creature can't be blocked by creatures with power 2 or greater this turn.",
        "Enchanted creature can't be blocked by creatures with power 2 or greater.",
        "Target creature can't be blocked by creatures with power 2 or greater.",
    ])
        it(`REFUSES "${line}"`, () => {
            expect(staticSlot.run(line, parseContext()).ok).toBe(false);
        });
});

describe("the compiled evasion at the combat seam (CR 509.1b)", () => {
    const WARRIOR = "compiled-phantom-warrior";
    const MONK = "compiled-fleet-footed-monk";
    const BEAR = "compiled-bear";
    const MOUSE = "compiled-mouse";

    function vanilla(name: string, power: string) {
        return {
            ...compiled(
                oracleCard({
                    name,
                    manaCost: "{1}",
                    power,
                    toughness: "1",
                })
            ),
            rarity: "common",
        };
    }

    const withCreatures = <T>(fn: () => T): T =>
        withTemporaryDefinition(
            {
                ...compiled(PHANTOM_WARRIOR),
                id: WARRIOR,
                rarity: "common",
            } as CardDefinition,
            () =>
                withTemporaryDefinition(
                    {
                        ...compiled(FLEET_FOOTED_MONK),
                        id: MONK,
                        rarity: "common",
                    } as CardDefinition,
                    () =>
                        withTemporaryDefinition(
                            { ...vanilla("Bear", "2"), id: BEAR } as never,
                            () =>
                                withTemporaryDefinition(
                                    {
                                        ...vanilla("Mouse", "1"),
                                        id: MOUSE,
                                    } as never,
                                    fn
                                )
                        )
                )
        );

    function board(
        mine: CardInstanceState[],
        theirs: CardInstanceState[]
    ): GameState {
        return makeState({
            turn: 3,
            phase: "DECLARE_ATTACKERS",
            players: [
                makePlayer("p1", { battlefield: mine }),
                makePlayer("p2", { battlefield: theirs }),
            ],
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            combat: {
                attackerIds: [],
                confirmed: false,
                blockerAssignments: {},
                blockersConfirmed: false,
            },
        });
    }

    /** Can `blockerDef` block `attackerDef`? Asked of the engine's board and
     *  of the projected one, which must agree. */
    function canBlock(
        attackerDef: string,
        blockerDef: string,
        blockerExtra: Partial<CardInstanceState> = {}
    ): boolean {
        const attacker = makeInstance(attackerDef, {
            id: "attacker",
            controllerId: "p1",
            ownerId: "p1",
        });
        const blocker = makeInstance(blockerDef, {
            id: "blocker",
            controllerId: "p2",
            ownerId: "p2",
            ...blockerExtra,
        });
        const state = board([attacker], [blocker]);
        const engine = validateBlockerEligibility(
            attacker,
            blocker,
            [blocker],
            state
        ).eligible;
        const projected = projectPublicState(state, 1, "p2");
        const slim = (id: string) =>
            projected.players
                .flatMap((p) => p.battlefield)
                .find((c) => c.id === id) as never;
        const wire = validateBlockerEligibility(
            slim("attacker"),
            slim("blocker"),
            [slim("blocker")],
            projected as never
        ).eligible;
        expect(wire).toBe(engine);
        return engine;
    }

    it("nothing blocks the unblockable attacker; it may still block", () => {
        withCreatures(() => {
            expect(canBlock(WARRIOR, BEAR)).toBe(false);
            expect(canBlock(WARRIOR, MOUSE)).toBe(false);
            expect(canBlock(BEAR, WARRIOR)).toBe(true);
        });
    });

    it("refuses a power-2 blocker, allows a power-1 one; attacker side only", () => {
        withCreatures(() => {
            expect(canBlock(MONK, BEAR)).toBe(false);
            expect(canBlock(MONK, MOUSE)).toBe(true);
            // It may still block a large attacker.
            expect(canBlock(BEAR, MONK)).toBe(true);
        });
    });

    it("reads the blocker's EFFECTIVE power (CR 613.4)", () => {
        withCreatures(() => {
            // A +1/+1 counter lifts the Mouse to power 2: it may not block.
            expect(canBlock(MONK, MOUSE, { counters: { "+1/+1": 1 } })).toBe(
                false
            );
        });
    });
});
