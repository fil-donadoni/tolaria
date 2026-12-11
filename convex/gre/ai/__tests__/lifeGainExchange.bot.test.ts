// Issue #11093 — `abilityIsLifeGainExchange` reads a sacrifice-for-life script
// and fails closed on everything else (CR 701.21a, CR 119.3); the search keeps
// the bot's own such activation out of the tree below the root, so a creature
// that can sacrifice itself for life is cast like the same body without it.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../../cards";
import { withTemporaryDefinition } from "../../../cards/registry";
import type {
    ActivatedAbility,
    CardDefinition,
    EffectOp,
} from "../../../cards/types";
import { enumerateMoves } from "../../moves";
import { buildStateFromScenario } from "../../scenarioBuilder";
import { isLifeGainExchangeSacrifice } from "../../search";
import { buildBladeBaseState } from "../blade/baseState";
import { playBotReachSeats } from "../botReach";
import { abilityIsLifeGainExchange } from "../lifeGainExchange";

const ability = (effects: EffectOp[]): ActivatedAbility => ({
    id: "test-ability",
    oracleText: "",
    cost: { sacrifice: true },
    useStack: true,
    effects,
});

const gain: EffectOp = { op: "gainLife", player: "controller", amount: 4 };

describe("abilityIsLifeGainExchange", () => {
    it("accepts the shipped sacrifice-for-life outlets", () => {
        for (const name of ["Diamond Valley", "Icatian Moneychanger"]) {
            const outlet = getCardByName(name).activatedAbilities?.[0];
            expect(outlet, name).toBeDefined();
            expect(abilityIsLifeGainExchange(outlet!), name).toBe(true);
        }
    });

    it("rejects a gain aimed at an announced player", () => {
        expect(
            abilityIsLifeGainExchange(
                ability([
                    { op: "gainLife", player: { target: 0 }, amount: 4 },
                ] as EffectOp[])
            )
        ).toBe(false);
    });

    it("rejects a drain — the loss leg is the drain exchange's shape", () => {
        expect(
            abilityIsLifeGainExchange(
                ability([
                    { op: "loseLife", player: { target: 0 }, amount: 1 },
                    gain,
                ] as EffectOp[])
            )
        ).toBe(false);
    });

    it("rejects an empty script, a modal ability and an imperative resolve()", () => {
        expect(abilityIsLifeGainExchange(ability([]))).toBe(false);
        expect(
            abilityIsLifeGainExchange({
                ...ability([gain]),
                modes: [{ label: "gain", effects: [gain] }],
            } as ActivatedAbility)
        ).toBe(false);
        expect(
            abilityIsLifeGainExchange({
                ...ability([gain]),
                resolve: () => undefined,
            } as ActivatedAbility)
        ).toBe(false);
    });
});

describe("isLifeGainExchangeSacrifice — where the prune applies (issue #11093)", () => {
    const position = () => {
        const base = buildBladeBaseState();
        const meId = base.players[0]!.id;
        const state = buildStateFromScenario(
            base,
            {
                cards: [
                    {
                        name: "Diamond Valley",
                        owner: "me",
                        zone: "battlefield",
                    },
                    { name: "Grizzly Bears", owner: "me", zone: "battlefield" },
                ],
                phase: "PRECOMBAT_MAIN",
                turn: 5,
                libraryCount: 20,
            },
            meId
        );
        const oppId = state.players.find((p) => p.id !== meId)!.id;
        const move = enumerateMoves(state, meId).find(
            (m) =>
                m.kind === "activate-ability" &&
                m.abilityId === "diamond-valley-gain-life"
        )!;
        expect(move).toBeDefined();
        return { state, meId, oppId, move };
    };

    it("prunes the bot's own exchange in a main phase", () => {
        const { state, meId, move } = position();
        expect(isLifeGainExchangeSacrifice(state, meId, meId, move)).toBe(true);
    });

    it("keeps the OPPONENT's exchange in the tree", () => {
        const { state, meId, oppId, move } = position();
        expect(isLifeGainExchangeSacrifice(state, meId, oppId, move)).toBe(
            false
        );
    });
});

// The Bot Gap `never-chosen › Creature › gainLife`: a 4/4 whose ability
// sacrifices a Beast (itself included) for 4 life. Before the prune the
// cast edge's subtree opened the self-sacrifice at every window and its mean
// reward sat under `pass` on every seed, while the same body without the
// ability was cast.
const sacrificeForLifeCreature: CardDefinition = {
    id: "test-sacrifice-for-life-beast",
    name: "Test Sacrifice-for-Life Beast",
    types: ["Creature"],
    subtypes: ["Beast"],
    manaCost: { X: 2, G: 2 },
    power: 4,
    toughness: 4,
    oracleText: "Sacrifice a Beast: You gain 4 life.",
    activatedAbilities: [
        {
            id: "test-sacrifice-for-life-beast-ability",
            oracleText: "Sacrifice a Beast: You gain 4 life.",
            cost: { sacrificeFilter: { subtypes: ["Beast"] } },
            useStack: true,
            effects: [gain],
        },
    ],
};

describe("Bot-play sweep — a creature that sacrifices a Beast for life (issue #11093)", () => {
    it("played on both seats", () => {
        const seats = withTemporaryDefinition(sacrificeForLifeCreature, () =>
            playBotReachSeats(sacrificeForLifeCreature)
        );
        expect(seats).toEqual([
            { holderId: "p1", verdict: { outcome: "played" } },
            { holderId: "p2", verdict: { outcome: "played" } },
        ]);
    }, 600_000);
});
