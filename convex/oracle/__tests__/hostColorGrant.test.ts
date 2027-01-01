// Static slot: a quoted triggered ability granted to an Aura's host only while
// the host is a colour — "As long as enchanted permanent is red or green, it
// has "<ability>"" (CR 611.3a, CR 613.1f) — and the granted upkeep punisher
// "sacrifice this <noun> unless you pay its mana cost" (CR 118.6, CR 202.1b).
//
// Three layers, as in `auraStatics.test.ts`:
//
//  1. GOLDEN fixtures — real corpus Auras compiled whole.
//  2. REFUSALS — the neighbour forms the frames do not read.
//  3. BEHAVIOUR — the compiled Aura resolved onto a permanent through the REAL
//     stack, the granted trigger collected at upkeep, the may-pay cost read
//     off the host and asserted through `projectPublicState`.

import { describe, expect, it } from "vitest";
import { withTemporaryDefinition } from "../../cards/registry";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import { projectPublicState } from "../../gameProjections";
import { effectiveTriggeredAbilities } from "../../gre/copy";
import { applyMayPaySubmit } from "../../gre/pendingChoiceSubmit";
import { checkStateBasedActions } from "../../gre/sba";
import { resolveTopOfStack, type GameState } from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { compileCard } from "../compile";
import type { CompiledDefinition, OracleCard } from "../types";

const AURA = "Enchantment — Aura";
const UPKEEP_P1 = {
    type: "PHASE_BEGIN" as const,
    phase: "UPKEEP" as const,
    activePlayerId: "p1",
};

function aura(name: string, manaCost: string, oracleText: string): OracleCard {
    return {
        oracleId: `test-${name}`,
        name,
        manaCost,
        typeLine: AURA,
        oracleText,
        layout: "normal",
    };
}

function compiledOf(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    if (outcome.state === "unparsed")
        throw new Error(
            `unparsed: ${outcome.gaps.map((g) => `${g.fragment} (${g.reason})`).join("; ")}`
        );
    return outcome.definition;
}

function refusedOf(card: OracleCard): string {
    const outcome = compileCard(card);
    expect(outcome.state, `expected ${card.name} to be refused`).toBe(
        "unparsed"
    );
    return outcome.state === "unparsed"
        ? outcome.gaps.map((g) => g.reason).join("; ")
        : "";
}

const ESSENCE_LEAK_TEXT =
    'Enchant permanent\nAs long as enchanted permanent is red or green, it has "At the beginning of your upkeep, sacrifice this permanent unless you pay its mana cost."';
const PENDRELL_FLUX_TEXT =
    'Enchant creature\nEnchanted creature has "At the beginning of your upkeep, sacrifice this creature unless you pay its mana cost."';

/** The granted upkeep punisher, "sacrifice this <noun> unless you pay its
 *  mana cost": the host's own printed cost, unreduced. */
function upkeepPunisher(id: string, noun: string) {
    return {
        id,
        oracleText: `At the beginning of your upkeep, sacrifice this ${noun} unless you pay its mana cost.`,
        head: { kind: "phase", phase: "UPKEEP", scope: "your" },
        effects: [
            {
                op: "mayPay",
                player: "controller",
                cost: { manaCostOf: { ref: "$source" }, reducedBy: 0 },
                prompt: "Pay its mana cost, or sacrifice it?",
                bind: "$may1",
            },
            {
                op: "if",
                predicate: { not: { binding: "$may1" } },
                then: [{ op: "sacrifice", target: { ref: "$source" } }],
            },
        ],
    };
}

// ── 1. Golden fixtures ─────────────────────────────────────────────────────

describe("host-colour triggered grant — golden fixtures (CR 611.3a / 613.1f)", () => {
    it("Essence Leak: the grant gated on the host's live colours", () => {
        expect(
            compiledOf(aura("Essence Leak", "{U}", ESSENCE_LEAK_TEXT))
        ).toEqual({
            name: "Essence Leak",
            types: ["Enchantment"],
            subtypes: ["Aura"],
            manaCost: { U: 1 },
            oracleText: ESSENCE_LEAK_TEXT,
            targetRequirement: {
                type: [
                    "Artifact",
                    "Battle",
                    "Creature",
                    "Enchantment",
                    "Land",
                    "Planeswalker",
                ],
                count: 1,
            },
            compiledStaticEffects: [
                {
                    kind: "triggered-grant",
                    appliesTo: "host",
                    abilityId: "essence-leak-granted",
                    condition: {
                        kind: "host-matches",
                        filter: { colors: ["R", "G"] },
                    },
                },
            ],
            triggerGrantDescriptors: [
                upkeepPunisher("essence-leak-granted", "permanent"),
            ],
        });
    });

    it("Pendrell Flux: an unconditional grant paying the host's mana cost", () => {
        const compiled = compiledOf(
            aura("Pendrell Flux", "{1}{U}", PENDRELL_FLUX_TEXT)
        );
        expect(compiled.compiledStaticEffects).toEqual([
            {
                kind: "triggered-grant",
                appliesTo: "host",
                abilityId: "pendrell-flux-granted",
            },
        ]);
        expect(compiled.triggerGrantDescriptors).toEqual([
            upkeepPunisher("pendrell-flux-granted", "creature"),
        ]);
    });
});

// ── 2. Refusals ────────────────────────────────────────────────────────────

describe("host-colour triggered grant — refusals", () => {
    it.each([
        [
            "an activated ability behind a colour",
            'Enchant creature\nAs long as enchanted creature is red, it has "{T}: This creature deals 1 damage to any target."',
        ],
        [
            "a type, not a colour",
            'Enchant creature\nAs long as enchanted creature is a Wizard, it has "At the beginning of your upkeep, you lose 1 life."',
        ],
        [
            "a noun the enchant line does not name",
            'Enchant creature\nAs long as enchanted artifact is red, it has "At the beginning of your upkeep, you lose 1 life."',
        ],
        [
            "a reduced mana cost",
            'Enchant creature\nEnchanted creature has "At the beginning of your upkeep, sacrifice this creature unless you pay its mana cost reduced by {2}."',
        ],
    ])("refuses %s", (_label, text) => {
        expect(refusedOf(aura("Refused Aura", "{U}", text))).not.toBe("");
    });

    it("refuses a pronoun's mana cost: only the source's own is read (CR 202.1a)", () => {
        expect(
            refusedOf({
                oracleId: "test-pronoun-mana-cost",
                name: "Refused Bear",
                manaCost: "{1}{G}",
                typeLine: "Creature — Bear",
                oracleText:
                    "When this creature enters, sacrifice it unless you pay its mana cost.",
                power: "2",
                toughness: "2",
                layout: "normal",
            })
        ).not.toBe("");
    });
});

// ── 3. Behaviour in the real engine ────────────────────────────────────────

const RED_HOST_ID = "host-colour-grant-red-ogre";
const BLUE_HOST_ID = "host-colour-grant-blue-drake";
const COSTLESS_HOST_ID = "host-colour-grant-costless-green";

const redOgre: CardDefinition = {
    id: RED_HOST_ID,
    name: "Test Red Ogre",
    rarity: "common",
    manaCost: { X: 2, R: 1 },
    types: ["Creature"],
    subtypes: ["Ogre"],
    power: 2,
    toughness: 2,
};
const blueDrake: CardDefinition = {
    id: BLUE_HOST_ID,
    name: "Test Blue Drake",
    rarity: "common",
    manaCost: { X: 1, U: 1 },
    types: ["Creature"],
    subtypes: ["Drake"],
    power: 2,
    toughness: 2,
};
/** CR 202.1b — green by its colour indicator, with no mana cost at all. */
const costlessGreen: CardDefinition = {
    id: COSTLESS_HOST_ID,
    name: "Test Costless Green",
    rarity: "common",
    colorIndicator: ["G"],
    types: ["Creature"],
    subtypes: ["Elf"],
    power: 1,
    toughness: 1,
};

const essenceLeak: CardDefinition = {
    ...compiledOrEmpty(aura("Essence Leak", "{U}", ESSENCE_LEAK_TEXT)),
    id: "essence-leak-15487",
    rarity: "uncommon",
};

/** The compiled definition, or a blank body the behaviour tests fail on
 *  (the golden above names the refusal). */
function compiledOrEmpty(card: OracleCard): CompiledDefinition {
    const outcome = compileCard(card);
    return outcome.state === "unparsed"
        ? ({ name: card.name, types: ["Enchantment"] } as CompiledDefinition)
        : outcome.definition;
}

function withHosts(run: () => void): void {
    withTemporaryDefinition(redOgre, () =>
        withTemporaryDefinition(blueDrake, () =>
            withTemporaryDefinition(costlessGreen, () =>
                withTemporaryDefinition(essenceLeak, run)
            )
        )
    );
}

/** Resolve Essence Leak onto a fresh `hostDefId` permanent p1 controls. */
function enchant(hostDefId: string): GameState {
    const host = makeInstance(hostDefId, {
        id: "host",
        controllerId: "p1",
        ownerId: "p1",
    });
    const state = makeState({
        players: [makePlayer("p1", { battlefield: [host] }), makePlayer("p2")],
    });
    pushSpell(state, essenceLeak.id, "p1", [{ type: "permanent", id: "host" }]);
    resolveTopOfStack(state);
    checkStateBasedActions(state);
    return state;
}

function host(state: GameState) {
    return state.players[0]!.battlefield.find((c) => c.id === "host");
}

function hasGrantedUpkeep(state: GameState): boolean {
    const permanent = host(state)!;
    return effectiveTriggeredAbilities(permanent).some(
        (a) => a.id === "essence-leak-granted"
    );
}

describe("Essence Leak in the real engine (CR 611.3a / 118.6)", () => {
    it("a red host has the upkeep trigger; its may-pay asks for the host's own mana cost", () => {
        withHosts(() => {
            const state = enchant(RED_HOST_ID);
            expect(hasGrantedUpkeep(state)).toBe(true);
            // The board reads the derived grant off the wire.
            expect(
                projectPublicState(state, 1, "p1")
                    .players[0]!.battlefield.find((c) => c.id === "host")!
                    .grantedTriggeredAbilities?.some(
                        (g) => g.abilityId === "essence-leak-granted"
                    )
            ).toBe(true);
            state.stack.push(...collectTriggers(state, [UPKEEP_P1]));
            expect(resolveTopOfStack(state)).toBeNull();
            const head = state.pendingChoices![0]!;
            expect(head.kind).toBe("may-pay");
            // {2}{R}: the HOST's cost, not the Aura's {U} (CR 202.1a).
            expect(head.cost).toEqual({ mana: { R: 1, generic: 2 } });
            const projected = projectPublicState(state, 1, "p1");
            expect(projected.pendingChoices?.[0]?.cost).toEqual({
                mana: { R: 1, generic: 2 },
            });
            applyMayPaySubmit(state, { playerId: "p1", accept: false });
            expect(host(state)).toBeUndefined();
        });
    });

    it("paying the host's mana cost keeps it", () => {
        withHosts(() => {
            const state = enchant(RED_HOST_ID);
            state.players[0]!.manaPool = { W: 0, U: 0, B: 0, R: 1, G: 0, C: 2 };
            state.stack.push(...collectTriggers(state, [UPKEEP_P1]));
            expect(resolveTopOfStack(state)).toBeNull();
            applyMayPaySubmit(state, { playerId: "p1", accept: true });
            expect(host(state)).toBeDefined();
            expect(state.players[0]!.manaPool.R).toBe(0);
        });
    });

    it("a host that is neither red nor green has no trigger (CR 611.3a)", () => {
        withHosts(() => {
            const state = enchant(BLUE_HOST_ID);
            expect(host(state)).toBeDefined();
            expect(hasGrantedUpkeep(state)).toBe(false);
            expect(
                collectTriggers(state, [UPKEEP_P1]).some(
                    (t) => t.triggeredAbilityId === "essence-leak-granted"
                )
            ).toBe(false);
        });
    });

    it("a green host with no mana cost cannot pay it and is sacrificed (CR 118.6)", () => {
        withHosts(() => {
            const state = enchant(COSTLESS_HOST_ID);
            expect(hasGrantedUpkeep(state)).toBe(true);
            state.stack.push(...collectTriggers(state, [UPKEEP_P1]));
            resolveTopOfStack(state);
            expect(
                (state.pendingChoices ?? []).some((c) => c.kind === "may-pay")
            ).toBe(false);
            expect(host(state)).toBeUndefined();
        });
    });
});
