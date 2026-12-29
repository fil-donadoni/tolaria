// "Spells and abilities your opponents control can't cause you to [discard
// cards or] sacrifice permanents." as a static clause (CR 101.2, CR 611.3a).
//
//  1. GOLDEN — Sigarda and Tajuru Preserver compiled whole; Tamiyo's two-action
//     line read by the static slot.
//  2. REFUSALS — other sources, holders and actions stay unparsed.
//  3. BEHAVIOUR — a compiled Sigarda on the battlefield: an opponent's
//     sacrifice does nothing, its controller's own sacrifice and an opponent's
//     discard still happen.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
    submitChoice,
} from "../../cards/__tests__/setup.helper";
import { getDefinition, withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import { activateAbilityOnState } from "../../gre/activation";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { compileCard } from "../compile";
import { sortKeys } from "../gates";
import { staticSlot } from "../grammar/slots/staticSlot";
import { oracleCard, parseContext } from "./oracle.fixture";

const SIGARDA = oracleCard({
    oracleId: "e55104e2-4900-48de-b288-d3e6abd5e09e",
    name: "Sigarda, Host of Herons",
    manaCost: "{2}{G}{W}{W}",
    typeLine: "Legendary Creature — Angel",
    oracleText:
        "Flying, hexproof\nSpells and abilities your opponents control can't cause you to sacrifice permanents.",
    power: "5",
    toughness: "5",
});

const TAJURU_PRESERVER = oracleCard({
    oracleId: "d12d4b54-a13a-46ba-b176-3aaa453ce3e2",
    name: "Tajuru Preserver",
    manaCost: "{1}{G}",
    typeLine: "Creature — Elf Shaman",
    oracleText:
        "Spells and abilities your opponents control can't cause you to sacrifice permanents.",
    power: "2",
    toughness: "1",
});

function compiled(card: ReturnType<typeof oracleCard>) {
    const outcome = compileCard(card);
    if (outcome.state !== "ready")
        throw new Error(`${card.name} ${JSON.stringify(outcome)}`);
    return outcome.definition;
}

describe("opponents can't cause you to — goldens (CR 101.2)", () => {
    it("Sigarda, Host of Herons: flying and hexproof beside the guard", () => {
        expect(sortKeys(compiled(SIGARDA))).toEqual(
            sortKeys({
                name: "Sigarda, Host of Herons",
                types: ["Creature"],
                subtypes: ["Angel"],
                supertypes: ["Legendary"],
                manaCost: { X: 2, G: 1, W: 2 },
                power: 5,
                toughness: 5,
                oracleText: SIGARDA.oracleText,
                staticAbilities: ["flying", "hexproof"],
                compiledStaticEffects: [
                    {
                        kind: "player-guard",
                        id: "sigarda-host-of-herons-opponents-cant-cause",
                        opponentsCantCause: ["sacrifice"],
                    },
                ],
            })
        );
    });

    it("Tajuru Preserver: the guard alone", () => {
        expect(
            sortKeys(compiled(TAJURU_PRESERVER).compiledStaticEffects)
        ).toEqual(
            sortKeys([
                {
                    kind: "player-guard",
                    id: "tajuru-preserver-opponents-cant-cause",
                    opponentsCantCause: ["sacrifice"],
                },
            ])
        );
    });

    it("Tamiyo, Collector of Tales' line: discard and sacrifice", () => {
        const parsed = staticSlot.run(
            "Spells and abilities your opponents control can't cause you to discard cards or sacrifice permanents.",
            parseContext()
        );
        expect(parsed.ok).toBe(true);
        if (!parsed.ok || parsed.value.kind !== "static")
            throw new Error("not a static clause");
        expect(parsed.value.clause).toEqual({
            kind: "opponents-cant-cause",
            actions: ["discard", "sacrifice"],
        });
    });
});

describe("opponents can't cause you to — refusals (fail-closed neighbours)", () => {
    for (const line of [
        // The Master, Multiplied: the controller's own triggers, other actions.
        "Triggered abilities you control can't cause you to sacrifice or exile creature tokens you control.",
        // Ashiok, Dream Render: the barred player is the searcher.
        "Spells and abilities your opponents control can't cause their controller to search their library.",
        "Spells and abilities your opponents control can't cause you to discard cards.",
        "Spells and abilities your opponents control can't cause you to exile cards or sacrifice permanents.",
        "Spells and abilities your opponents control can't cause you to sacrifice creatures.",
        "Spells and abilities your opponents control can't cause you to sacrifice permanents this turn.",
        "Spells and abilities can't cause you to sacrifice permanents.",
        "Spells your opponents control can't cause you to sacrifice permanents.",
    ])
        it(`refuses "${line}"`, () => {
            expect(staticSlot.run(line, parseContext()).ok).toBe(false);
        });
});

describe("a compiled Sigarda on the battlefield (CR 101.2, CR 611.3a)", () => {
    const SIGARDA_ID = "compiled-sigarda-host-of-herons";
    const BEARS = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870").id;

    const SACRIFICE_TARGET: CardDefinition = {
        id: "test-sacrifice-target",
        name: "Test Sacrifice Target",
        rarity: "common",
        manaCost: { B: 1 },
        types: ["Sorcery"],
        oracleText: "Target creature's controller sacrifices it.",
        targetRequirement: { type: "Creature", count: 1 },
        effects: [{ op: "sacrifice", target: { target: 0 } }],
    };
    /** "Sacrifice this artifact: You gain 1 life." */
    const SACRIFICE_COST: CardDefinition = {
        id: "test-sacrifice-cost",
        name: "Test Sacrifice Cost",
        rarity: "common",
        manaCost: { X: 1 },
        types: ["Artifact"],
        oracleText: "Sacrifice this artifact: You gain 1 life.",
        activatedAbilities: [
            {
                id: "test-sacrifice-cost-gain",
                cost: { sacrifice: true },
                useStack: true,
                oracleText: "Sacrifice this artifact: You gain 1 life.",
                effects: [{ op: "gainLife", player: "controller", amount: 1 }],
            },
        ],
    };
    /** "Target player discards two cards." */
    const MIND_ROT = getDefinition("b91d355d-8409-4f0b-87ce-7590a8b9ebc0").id;

    /** p1 controls the compiled Sigarda, a creature and one card in hand. */
    function board(withSigarda: boolean): GameState {
        const own = (id: string, card = BEARS) =>
            makeInstance(card, { id, controllerId: "p1", ownerId: "p1" });
        return makeState({
            players: [
                makePlayer("p1", {
                    hand: [
                        makeInstance(BEARS, {
                            id: "p1-card",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "hand",
                        }),
                    ],
                    battlefield: [
                        ...(withSigarda ? [own("sigarda", SIGARDA_ID)] : []),
                        own("p1-bear"),
                    ],
                }),
                makePlayer("p2", {}),
            ],
        });
    }

    function sacrificedBy(casterId: string, withSigarda: boolean): boolean {
        const state = board(withSigarda);
        pushSpell(state, SACRIFICE_TARGET.id, casterId, [
            { type: "permanent", id: "p1-bear" },
        ]);
        resolveTopOfStack(state);
        return !state.players[0].battlefield.some((c) => c.id === "p1-bear");
    }

    function itWithSigarda(name: string, fn: () => void): void {
        it(name, () =>
            withTemporaryDefinition(
                { ...compiled(SIGARDA), id: SIGARDA_ID, rarity: "mythic" },
                () =>
                    withTemporaryDefinition(SACRIFICE_TARGET, () =>
                        withTemporaryDefinition(SACRIFICE_COST, fn)
                    )
            )
        );
    }

    itWithSigarda("an opponent's spell can't make you sacrifice", () => {
        expect(sacrificedBy("p2", false)).toBe(true);
        expect(sacrificedBy("p2", true)).toBe(false);
    });

    itWithSigarda("your own spell still makes you sacrifice", () => {
        expect(sacrificedBy("p1", true)).toBe(true);
    });

    itWithSigarda("you can still sacrifice to pay your own cost", () => {
        const state = board(true);
        state.players[0].battlefield.push(
            makeInstance(SACRIFICE_COST.id, {
                id: "p1-relic",
                controllerId: "p1",
                ownerId: "p1",
            })
        );
        const life = state.players[0].life;
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "p1-relic",
            abilityId: "test-sacrifice-cost-gain",
        });
        expect(state.players[0].graveyard.map((c) => c.id)).toEqual([
            "p1-relic",
        ]);
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(life + 1);
    });

    itWithSigarda("an opponent's discard is not barred", () => {
        const state = board(true);
        pushSpell(state, MIND_ROT, "p2", [{ type: "player", id: "p1" }]);
        resolveTopOfStack(state);
        // A barred discard is answered empty, so no pick would open.
        expect(state.pendingChoices).toHaveLength(1);
        submitChoice(state, ["p1-card"]);
        expect(state.players[0].hand).toHaveLength(0);
    });
});
