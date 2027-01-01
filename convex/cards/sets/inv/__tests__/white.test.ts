// Invasion (INV) — white free-tranche behavior tests (issue #1069, parent
// PRD #1063). Per ADR 0045's per-Op regime, a DSL card that only reuses
// already-exercised Ops needs no hand-written test (the catalogue-wide
// `validateEffectScript` static sweep + the auto-generated canned-scenario
// smoke test cover it). This file covers the cards the "Card testing
// convention" table (.claude/rules/gre-development.md) still mandates a
// hand-written test for: `resolve()` cards (Liberate), the CR 615 vs CR 510.1c
// prevention/assignment split Restrain sits on (issue #2395), and
// `staticEffects[]` P/T CDAs (Crusading Knight, Ruham Djinn), plus a few
// closures (cost-modifier, replacement redirect/clamp, keyword-grant) that
// the catalogue smoke sweep can't meaningfully exercise on its own.
//
// First-printing audit (ADR 0041): some cards exercised below were first
// implemented as part of this INV tranche but are REPRINTS — their
// definitions now live in their earliest-paper-printing home sets, and INV
// keeps only a `CardPrint`. The behaviour suites stay with the tranche that
// authored them and import the definition from its home module.

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import { resolveTrigger } from "./set.helper";
import {
    applyCostModifiers,
    getCostModifiers,
    emitSpellCastEvent,
    normalizeManaCost,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../../../../gre/state";
import {
    dealDamageFromPermanentToPlayer,
    flushPendingEvents,
    runDamageReplacement,
    sourcePreventionShieldApplies,
} from "../../../../gre/state";
import {
    collectTriggers,
    placeTriggersOnStack,
} from "../../../../gre/triggers";
import { validateEffectScript } from "../../../../gre/effects/validate";
import { compactState, expandState } from "../../../../gre/serialize";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
} from "../../../../gre/pendingChoiceSubmit";
import {
    getLegalTargets,
    NO_TARGETING_SOURCE,
    raiseTriggerTargetSelection,
} from "../../../../gre/rules";
import {
    activateAbilityOnState,
    finalizeTargetSelection,
} from "../../../../game";
import { validateAttackerEligibility } from "../../../../gre/combat";
import {
    getEffectivePower,
    getEffectiveToughness,
} from "../../../../gre/layers";
import {
    applyAllCombatDamage,
    finalizeCleanup,
    fireDelayedTriggers,
} from "../../../../gre/phases";
import { projectPublicState } from "../../../../gameProjections";
import { getDefinition } from "../../../index";
import { getEffectiveColors } from "../../../effectiveColors";
import { preloadDefinitions } from "../../../registry";
import { resolveCardExport } from "../../../defineCard";
import {
    atalyaSamiteMaster as atalyaSamiteMasterExport,
    pureReflection as pureReflectionExport,
    samiteMinistration as samiteMinistrationExport,
    spiritOfResistance as spiritOfResistanceExport,
    teferisCare as teferisCareExport,
} from "../white.cards";

// The PR head carries no catalogue row for a newly shipped card (ADR 0157:
// derived state is regenerated post-merge), so register the module's own
// definition.
preloadDefinitions([
    resolveCardExport(spiritOfResistanceExport)!,
    resolveCardExport(atalyaSamiteMasterExport)!,
    resolveCardExport(pureReflectionExport)!,
    resolveCardExport(samiteMinistrationExport)!,
    resolveCardExport(teferisCareExport)!,
]);

const alabasterLeech = getDefinition("c86b45d9-aba6-4c09-8605-037754ba7fd4");
const benalishEmissary = getDefinition("6b82d56e-80d7-4be9-ac22-de3257efc458");
const benalishLancer = getDefinition("3a38d40a-e745-4fee-b179-f8c27e9b2fbd");
const crusadingKnight = getDefinition("a4ab4640-1871-41dd-bd21-64741e21ba37");
const deathOrGlory = getDefinition("81f967c9-b38d-489d-96cc-44a6b1804e10");
const divinePresence = getDefinition("28cb898d-d6ce-410a-83bf-37962cca2735");
const fightOrFlight = getDefinition("46bde162-3737-4b93-a27a-63b909a4183d");
const harshJudgment = getDefinition("34c78dee-ab45-4638-b89a-10686145b19a");
const liberate = getDefinition("96794470-31ea-478f-b11c-dc8342a508e2");
const prisonBarricade = getDefinition("449c4800-8718-4593-a61e-03ad7f348c6d");
const restrain = getDefinition("f6b5c765-619c-4db9-b509-91892fb65e8f");
const reyaDawnbringer = getDefinition("e1e0e72b-e65e-4578-b610-9f529daa32d7");
const ruhamDjinn = getDefinition("a46c7718-1ecc-418c-b213-13be9de5cb7f");
const strengthOfUnity = getDefinition("1a9d4ff8-af35-413f-9aa2-f4c6e34fade2");
const wayfaringGiant = getDefinition("57e45de5-0e8b-41d3-979b-ec5a29cac682");
const winnow = getDefinition("d61748dd-4010-47da-8717-ca0147877057");
const shackles = getDefinition("c5315668-b8ef-49ab-a8f5-144adc7bcd84");
const blackVise = getDefinition("76ac72f8-5b1e-4d67-a796-ef69cde27424");
const balduvianBears = getDefinition("ef5297cb-e763-4871-9cd3-0e2dbcc52095");
const psionicBlast = getDefinition("a6a86e6e-bfff-46af-9d36-c912901fea92");
const blackKnight = getDefinition("c1662949-0d69-49a3-8c69-daf10717ed4e");
const island = getDefinition("90a57c0e-fa61-45ef-955d-d296403967d5");
const plains = getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed");
const savannahLions = getDefinition("d05b92bd-797e-413f-a8b0-32e0937a1ee0");
const swamp = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8");
const questingBeast = getDefinition("e41cf82d-3213-47ce-a015-6e51a8b07e4f");
const spiritOfResistance = getDefinition(
    "5fb66439-df73-4a01-a8d4-6f2334297fdf"
);
const airElemental = getDefinition("69c3b2a3-0daa-4d42-832d-fcdfda6555ea");
const hillGiant = getDefinition("0ddb98e8-13fe-4786-83f7-b72c56db135a");
const dromar = getDefinition("cfcc3c72-fff5-454c-814c-eb952fd23ba9");
const samiteMinistration = getDefinition(
    "b1de62ed-79e6-4daf-a2ab-dc0726e1f7df"
);
const lightningBolt = getDefinition("d573ef03-4730-45aa-93dd-e45ac1dbaf4a");

// ---------------------------------------------------------------------------
// Alabaster Leech — cost-modifier (CR 601.2f), scoped to the controller's own
// white spells only (distinct from Gloom's symmetric tax).
// ---------------------------------------------------------------------------

describe("Alabaster Leech (CR 601.2f cost-modifier — your white spells only)", () => {
    it("your own white spell costs {W} more", () => {
        const leech = makeInstance(alabasterLeech.id, {
            id: "leech",
            controllerId: "p1",
            ownerId: "p1",
        });
        const ownWhiteSpell = makeInstance(savannahLions.id, {
            id: "lions-own",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [leech],
                    hand: [ownWhiteSpell],
                }),
                makePlayer("p2"),
            ],
        });
        const mods = getCostModifiers(state, ownWhiteSpell, "spell");
        expect(mods.increase).toEqual({ W: 1 });
        const baseCost = normalizeManaCost(savannahLions.manaCost!);
        applyCostModifiers(baseCost, mods);
        expect(baseCost).toEqual({ W: 2 });
    });

    it("an opponent's white spell is unaffected", () => {
        const leech = makeInstance(alabasterLeech.id, {
            id: "leech",
            controllerId: "p1",
            ownerId: "p1",
        });
        const opponentWhiteSpell = makeInstance(savannahLions.id, {
            id: "lions-opp",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [leech] }),
                makePlayer("p2", { hand: [opponentWhiteSpell] }),
            ],
        });
        const mods = getCostModifiers(state, opponentWhiteSpell, "spell");
        expect(mods.increase).toEqual({});
    });
});

// ---------------------------------------------------------------------------
// Crusading Knight — CDA P/T (CR 604.3, layer 7a): +1/+1 per opponents' Swamp
// ---------------------------------------------------------------------------

describe("Crusading Knight (CR 604.3 CDA — +1/+1 per opponents' Swamp)", () => {
    it("gets +1/+1 for each opponent's Swamp", () => {
        const knight = makeInstance(crusadingKnight.id, {
            id: "knight",
            controllerId: "p1",
            ownerId: "p1",
        });
        const swamps = Array.from({ length: 3 }, (_, i) =>
            makeInstance(swamp.id, {
                id: `swamp-${i}`,
                controllerId: "p2",
                ownerId: "p2",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [knight] }),
                makePlayer("p2", { battlefield: swamps }),
            ],
        });
        expect(getEffectivePower(state, knight)).toBe(5); // 2 + 3
        expect(getEffectiveToughness(state, knight)).toBe(5);
    });

    it("ignores the controller's own Swamps", () => {
        const knight = makeInstance(crusadingKnight.id, {
            id: "knight",
            controllerId: "p1",
            ownerId: "p1",
        });
        const ownSwamp = makeInstance(swamp.id, {
            id: "own-swamp",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [knight, ownSwamp] }),
                makePlayer("p2"),
            ],
        });
        expect(getEffectivePower(state, knight)).toBe(2);
    });

    it("CDA P/T survives the wire projection (mandatory)", () => {
        const knight = makeInstance(crusadingKnight.id, {
            id: "knight",
            controllerId: "p1",
            ownerId: "p1",
        });
        const swamps = Array.from({ length: 2 }, (_, i) =>
            makeInstance(swamp.id, {
                id: `swamp-${i}`,
                controllerId: "p2",
                ownerId: "p2",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [knight] }),
                makePlayer("p2", { battlefield: swamps }),
            ],
        });
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "knight"
        )!;
        expect(getEffectivePower(projected, slim)).toBe(4); // 2 + 2
        expect(getEffectiveToughness(projected, slim)).toBe(4);
    });
});

// ---------------------------------------------------------------------------
// Wayfaring Giant / Strength of Unity — Domain-scaled `pt-cda` (CR 604.3 /
// 702 preamble, issue #1066). Both share the `countDomain` helper; the wire
// format re-assertion after `projectPublicState` is mandatory per the Card
// testing convention for staticEffects[] (layer 7c).
// ---------------------------------------------------------------------------

describe("Wayfaring Giant (CR 604.3 CDA — +1/+1 per Domain, issue #1066)", () => {
    it("gets +1/+1 for each basic land type controlled (printed 1/3 base)", () => {
        const giant = makeInstance(wayfaringGiant.id, {
            id: "giant",
            controllerId: "p1",
            ownerId: "p1",
        });
        const lands = [plains, island, swamp].map((def, i) =>
            makeInstance(def.id, {
                id: `wg-land-${i}`,
                controllerId: "p1",
                ownerId: "p1",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [giant, ...lands] }),
                makePlayer("p2"),
            ],
        });
        expect(getEffectivePower(state, giant)).toBe(4); // 1 + 3
        expect(getEffectiveToughness(state, giant)).toBe(6); // 3 + 3
    });

    it("is the printed 1/3 with no basic lands (Domain 0)", () => {
        const giant = makeInstance(wayfaringGiant.id, {
            id: "giant",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [giant] }),
                makePlayer("p2"),
            ],
        });
        expect(getEffectivePower(state, giant)).toBe(1);
        expect(getEffectiveToughness(state, giant)).toBe(3);
    });

    it("CDA P/T survives the wire projection (mandatory)", () => {
        const giant = makeInstance(wayfaringGiant.id, {
            id: "giant",
            controllerId: "p1",
            ownerId: "p1",
        });
        const lands = [plains, island].map((def, i) =>
            makeInstance(def.id, {
                id: `wg-wire-land-${i}`,
                controllerId: "p1",
                ownerId: "p1",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [giant, ...lands] }),
                makePlayer("p2"),
            ],
        });
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "giant"
        )!;
        expect(getEffectivePower(projected, slim)).toBe(3); // 1 + 2
        expect(getEffectiveToughness(projected, slim)).toBe(5); // 3 + 2
    });
});

describe("Strength of Unity (CR 303.4 aura / 604.3 CDA — +1/+1 per Domain, issue #1066)", () => {
    it("gives the enchanted creature +1/+1 for each of the AURA CONTROLLER's basic land types", () => {
        const bear = makeInstance(savannahLions.id, {
            id: "bear",
            controllerId: "p2",
            ownerId: "p2",
        });
        const aura = makeInstance(strengthOfUnity.id, {
            id: "aura",
            controllerId: "p1",
            ownerId: "p1",
            attachedTo: "bear",
        });
        const lands = [plains, island, swamp].map((def, i) =>
            makeInstance(def.id, {
                id: `su-land-${i}`,
                controllerId: "p1",
                ownerId: "p1",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [aura, ...lands] }),
                makePlayer("p2", { battlefield: [bear] }),
            ],
        });
        // Savannah Lions is a 2/1; the AURA controller (p1) has Domain 3, not
        // the enchanted creature's controller (p2, who has none).
        expect(getEffectivePower(state, bear)).toBe(5); // 2 + 3
        expect(getEffectiveToughness(state, bear)).toBe(4); // 1 + 3
    });

    it("CDA P/T survives the wire projection (mandatory)", () => {
        const bear = makeInstance(savannahLions.id, {
            id: "bear",
            controllerId: "p1",
            ownerId: "p1",
        });
        const aura = makeInstance(strengthOfUnity.id, {
            id: "aura",
            controllerId: "p1",
            ownerId: "p1",
            attachedTo: "bear",
        });
        const lands = [plains, island].map((def, i) =>
            makeInstance(def.id, {
                id: `su-wire-land-${i}`,
                controllerId: "p1",
                ownerId: "p1",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [bear, aura, ...lands] }),
                makePlayer("p2"),
            ],
        });
        const projected = projectPublicState(state, 1, "p1");
        const slimBear = projected.players[0].battlefield.find(
            (c) => c.id === "bear"
        )!;
        expect(getEffectivePower(projected, slimBear)).toBe(4); // 2 + 2
        expect(getEffectiveToughness(projected, slimBear)).toBe(3); // 1 + 2
    });
});

// ---------------------------------------------------------------------------
// Ruham Djinn — CDA P/T (CR 604.3): -2/-2 while white is the (tied-)most
// common color among all permanents.
// ---------------------------------------------------------------------------

describe("Ruham Djinn (CR 604.3 CDA — -2/-2 while white is most common)", () => {
    it("is -2/-2 when white is the sole most common color", () => {
        const djinn = makeInstance(ruhamDjinn.id, {
            id: "djinn",
            controllerId: "p1",
            ownerId: "p1",
        });
        const whiteExtra = makeInstance(savannahLions.id, {
            id: "lions",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [djinn, whiteExtra] }),
                makePlayer("p2"),
            ],
        });
        // Ruham Djinn (W) + Savannah Lions (W) = 2 white vs 0 of everything
        // else — white is strictly most common.
        expect(getEffectivePower(state, djinn)).toBe(3); // 5 - 2
        expect(getEffectiveToughness(state, djinn)).toBe(3);
    });

    it("stays full-sized when white is not the (tied-)most common color", () => {
        const djinn = makeInstance(ruhamDjinn.id, {
            id: "djinn",
            controllerId: "p1",
            ownerId: "p1",
        });
        // Two black permanents (no colors field on the fixture creature id,
        // so use two copies of a black card) outnumber Ruham Djinn's lone
        // white pip.
        const blackOne = makeInstance(blackKnight.id, {
            id: "bk1",
            controllerId: "p2",
            ownerId: "p2",
        });
        const blackTwo = makeInstance("23614289-0d73-4747-a849-5cb67cc97d6a", {
            id: "bk2",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [djinn] }),
                makePlayer("p2", { battlefield: [blackOne, blackTwo] }),
            ],
        });
        expect(getEffectivePower(state, djinn)).toBe(5);
        expect(getEffectiveToughness(state, djinn)).toBe(5);
    });

    it("CDA P/T survives the wire projection (mandatory)", () => {
        const djinn = makeInstance(ruhamDjinn.id, {
            id: "djinn",
            controllerId: "p1",
            ownerId: "p1",
        });
        const whiteExtra = makeInstance(savannahLions.id, {
            id: "lions",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [djinn, whiteExtra] }),
                makePlayer("p2"),
            ],
        });
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "djinn"
        )!;
        expect(getEffectivePower(projected, slim)).toBe(3);
        expect(getEffectiveToughness(projected, slim)).toBe(3);
    });
});

// ---------------------------------------------------------------------------
// Divine Presence — damage replacement clamp (CR 614, ADR 0125)
// ---------------------------------------------------------------------------

describe("Divine Presence (CR 614 damage clamp — 4+ becomes 3)", () => {
    it("clamps 4 damage to a player down to 3", () => {
        const presence = makeInstance(divinePresence.id, {
            id: "presence",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [presence], life: 20 }),
                makePlayer("p2", { life: 20 }),
            ],
        });
        pushSpell(state, psionicBlast.id, "p2", [{ type: "player", id: "p1" }]);
        resolveTopOfStack(state);
        // Psionic Blast: 4 to any target (clamped to 3) + 2 to its own
        // caster (unaffected — not dealt "to a permanent or player" other
        // than the caster themself, but Divine Presence has no controller
        // restriction, so the self-damage clause is also 2 < 4, unclamped).
        expect(state.players[0].life).toBe(17); // 20 - 3
        expect(state.players[1].life).toBe(18); // 20 - 2 (self damage)
    });
});

// ---------------------------------------------------------------------------
// Spirit of Resistance — CR 615 prevention gated on controlling a permanent
// of each colour (CR 105.1), re-read on every damage event (CR 611.3a).
// ---------------------------------------------------------------------------

describe("Spirit of Resistance (CR 615.1a prevention while you control every CR 105.1 colour)", () => {
    function permanent(
        cardId: string,
        id: string,
        controllerId: string,
        overrides: Partial<CardInstanceState> = {}
    ): CardInstanceState {
        return makeInstance(cardId, {
            id,
            controllerId,
            ownerId: controllerId,
            ...overrides,
        });
    }

    // Spirit itself is the white permanent; the other four colours each come
    // from one mono-coloured creature.
    function fiveColourBoard(): CardInstanceState[] {
        return [
            permanent(spiritOfResistance.id, "spirit", "p1"),
            permanent(airElemental.id, "blue", "p1"),
            permanent(blackKnight.id, "black", "p1"),
            permanent(hillGiant.id, "red", "p1"),
            permanent(questingBeast.id, "green", "p1"),
        ];
    }

    function damageTo(
        state: GameState,
        target: { type: "player" | "permanent"; id: string },
        unpreventable = false,
        unredirectable = false
    ) {
        return runDamageReplacement(
            state,
            "opp-source",
            "p2",
            target,
            3,
            false,
            unpreventable,
            unredirectable
        );
    }

    it("prevents damage to its controller while they control all five colours (CR 105.2: Spirit itself is white)", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: fiveColourBoard() }),
                makePlayer("p2", {
                    battlefield: [permanent(hillGiant.id, "opp-source", "p2")],
                }),
            ],
        });
        expect(damageTo(state, { type: "player", id: "p1" })).toBeNull();
    });

    it("prevents a resolving spell's damage to its controller, not the damage to the opponent", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: fiveColourBoard(), life: 20 }),
                makePlayer("p2", { life: 20 }),
            ],
        });
        pushSpell(state, psionicBlast.id, "p2", [{ type: "player", id: "p1" }]);
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(20);
        expect(state.players[1].life).toBe(18);
    });

    it("does NOT prevent damage with only four colours controlled", () => {
        const board = fiveColourBoard().filter((c) => c.id !== "green");
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: board }),
                makePlayer("p2"),
            ],
        });
        expect(damageTo(state, { type: "player", id: "p1" })?.amount).toBe(3);
    });

    it("counts one multicoloured permanent toward every colour it has (CR 105.2b)", () => {
        // Dromar ({W}{U}{B}) alone supplies blue AND black.
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        permanent(spiritOfResistance.id, "spirit", "p1"),
                        permanent(dromar.id, "gold", "p1"),
                        permanent(hillGiant.id, "red", "p1"),
                        permanent(questingBeast.id, "green", "p1"),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        expect(damageTo(state, { type: "player", id: "p1" })).toBeNull();
    });

    it("does NOT prevent damage to a permanent its controller controls", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: fiveColourBoard() }),
                makePlayer("p2"),
            ],
        });
        expect(damageTo(state, { type: "permanent", id: "red" })?.amount).toBe(
            3
        );
    });

    it("does NOT count an opponent's permanents toward the colours", () => {
        const board = fiveColourBoard().filter((c) => c.id !== "green");
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: board }),
                makePlayer("p2", {
                    battlefield: [
                        permanent(questingBeast.id, "opp-green", "p2"),
                    ],
                }),
            ],
        });
        expect(damageTo(state, { type: "player", id: "p1" })?.amount).toBe(3);
    });

    it("reads EFFECTIVE colours at the damage event (layer 5 — CR 611.3a)", () => {
        const board = fiveColourBoard().map((c) =>
            c.id === "green" ? { ...c, colorOverride: ["U" as const] } : c
        );
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: board }),
                makePlayer("p2"),
            ],
        });
        expect(damageTo(state, { type: "player", id: "p1" })?.amount).toBe(3);
    });

    it("does not prevent damage that can't be prevented (CR 615.12)", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: fiveColourBoard() }),
                makePlayer("p2"),
            ],
        });
        expect(
            damageTo(state, { type: "player", id: "p1" }, true)?.amount
        ).toBe(3);
    });

    it("still prevents damage that can't be redirected — a CR 614.9 lock is not a prevention lock", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: fiveColourBoard() }),
                makePlayer("p2"),
            ],
        });
        expect(
            damageTo(state, { type: "player", id: "p1" }, false, true)
        ).toBeNull();
    });
});

// ---------------------------------------------------------------------------
// Harsh Judgment — chosen-color redirect (CR 614, modes/chosenModeId)
// ---------------------------------------------------------------------------

describe("Harsh Judgment (CR 614 redirect — chosen-color instant/sorcery damage)", () => {
    it("redirects damage from a chosen-color instant to its controller", () => {
        const judgment = makeInstance(harshJudgment.id, {
            id: "judgment",
            controllerId: "p1",
            ownerId: "p1",
            chosenModeId: "U",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [judgment], life: 20 }),
                makePlayer("p2", { life: 20 }),
            ],
        });
        pushSpell(state, psionicBlast.id, "p2", [{ type: "player", id: "p1" }]);
        resolveTopOfStack(state);
        // The 4-damage clause (blue instant, targets p1) redirects to its
        // controller (p2); the 2-damage self-clause targets p2 directly and
        // is unaffected (already p2, not p1).
        expect(state.players[0].life).toBe(20); // p1 untouched
        expect(state.players[1].life).toBe(14); // 20 - 4 (redirected) - 2 (self)
    });

    it("does not redirect an off-color spell", () => {
        const judgment = makeInstance(harshJudgment.id, {
            id: "judgment",
            controllerId: "p1",
            ownerId: "p1",
            chosenModeId: "R", // Psionic Blast is blue, not red
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [judgment], life: 20 }),
                makePlayer("p2", { life: 20 }),
            ],
        });
        pushSpell(state, psionicBlast.id, "p2", [{ type: "player", id: "p1" }]);
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(16); // 20 - 4, not redirected
        expect(state.players[1].life).toBe(18); // 20 - 2 self damage
    });
});

// ---------------------------------------------------------------------------
// Shackles — keyword-grant does-not-untap (CR 502.1) + return-to-hand ability
// ---------------------------------------------------------------------------

describe("Shackles (CR 502.1 does-not-untap Aura + return-to-hand ability)", () => {
    it("grants does-not-untap to the enchanted host on resolution", () => {
        const bears = makeInstance(balduvianBears.id, {
            id: "bears",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [bears] }),
            ],
        });
        pushSpell(state, shackles.id, "p1", [
            { type: "permanent", id: "bears" },
        ]);
        resolveTopOfStack(state);
        const host = state.players[1].battlefield.find(
            (c) => c.id === "bears"
        )!;
        expect(host.staticAbilities).toContain("does-not-untap");
    });
});

// ---------------------------------------------------------------------------
// Restrain — a CR 615 source-scoped combat-damage PREVENTION shield + cantrip
// (`preventDamage` mode "all-from-source"), NOT the CR 510.1c assigns-no-
// combat-damage restriction it used to ride. Per CR 615.1a a card that says
// "prevent" is a prevention effect, and prevention is what CR 615.12's
// source-side unpreventable statics override — so the two primitives, once
// interchangeable, now give opposite answers against Questing Beast. The
// second test below is the one that tells them apart: it is green only while
// Restrain is on the shield primitive.
// ---------------------------------------------------------------------------

describe("Restrain (CR 615 source-scoped prevention shield + draw)", () => {
    it("shields the attacker and draws a card", () => {
        // `isAttacking` (issue #1853 review) — `combatRoleFilter` is now
        // re-checked at resolution too (`isTargetStillLegal`, gre/state.ts),
        // reading the SAME per-card flag `combatRoleFilterDescriptor` always
        // has (never derived from `combat.attackerIds` alone); without it
        // the target is correctly found illegal and the shield never applies.
        const attacker = makeInstance(balduvianBears.id, {
            id: "atk",
            controllerId: "p2",
            ownerId: "p2",
            isAttacking: true,
        });
        const topOfLibrary = makeInstance(savannahLions.id, {
            id: "lib-top",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { library: [topOfLibrary] }),
                makePlayer("p2", { battlefield: [attacker] }),
            ],
            combat: {
                attackerIds: ["atk"],
                confirmed: true,
                blockerAssignments: {},
                blockersConfirmed: true,
            },
        });
        pushSpell(state, restrain.id, "p1", [{ type: "permanent", id: "atk" }]);
        resolveTopOfStack(state);
        expect(sourcePreventionShieldApplies(state, "atk", true)).toBe(true);
        expect(state.players[0].hand.map((c) => c.id)).toContain("lib-top");
    });

    it("is OVERRIDDEN by source-side unpreventable combat damage (CR 615.12)", () => {
        // A Questing Beast attacking: "combat damage that would be dealt by
        // creatures you control can't be prevented". Restrain resolves, its
        // shield is registered — and the Beast connects anyway, because a
        // shield is a CR 615 prevention effect. A CR 510.1c assigns-none mark
        // would NOT be overridden, so this assertion is the discriminator
        // between the two primitives: it goes red the moment Restrain is moved
        // back onto `markAssignsNoCombatDamage`.
        const beast = makeInstance(questingBeast.id, {
            id: "qb",
            controllerId: "p2",
            ownerId: "p2",
            isAttacking: true,
        });
        const state = makeState({
            activePlayerId: "p2",
            players: [
                makePlayer("p1", { library: [] }),
                makePlayer("p2", { battlefield: [beast] }),
            ],
            combat: {
                attackerIds: ["qb"],
                confirmed: true,
                blockerAssignments: {},
                blockersConfirmed: true,
            },
        });
        pushSpell(state, restrain.id, "p1", [{ type: "permanent", id: "qb" }]);
        resolveTopOfStack(state);
        // The shield IS on the list (it is registered like any other)...
        expect(sourcePreventionShieldApplies(state, "qb", true)).toBe(true);
        // ...and is bypassed by unpreventable damage rather than spent
        // (CR 615.12: "existing damage prevention shields won't be reduced").
        expect(sourcePreventionShieldApplies(state, "qb", true, true)).toBe(
            false
        );
        expect(state.sourcePreventionShields?.[0].assignsNone).toBeFalsy();
        // End-to-end through the real damage step: 4 damage lands on p1.
        applyAllCombatDamage(state, {});
        expect(state.players[0].life).toBe(16);
    });
});

// ---------------------------------------------------------------------------
// Liberate — resolve() protocol card (precedent: Flickerwisp, eve/white.cards.ts)
// ---------------------------------------------------------------------------

describe("Liberate (CR 603.7a exile + next-end-step return, flicker idiom)", () => {
    it("exiles the target creature you control and schedules a return", () => {
        const creature = makeInstance(balduvianBears.id, {
            id: "mine",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [creature] }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, liberate.id, "p1", [
            { type: "permanent", id: "mine" },
        ]);
        resolveTopOfStack(state);
        expect(
            state.players[0].battlefield.find((c) => c.id === "mine")
        ).toBeUndefined();
        expect(state.players[0].exile.map((c) => c.id)).toContain("mine");
        expect(state.delayedTriggers?.length).toBeGreaterThanOrEqual(1);
    });

    it("returns the exiled creature to the battlefield under its owner's control at the next end step", () => {
        const creature = makeInstance(balduvianBears.id, {
            id: "mine",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [creature] }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, liberate.id, "p1", [
            { type: "permanent", id: "mine" },
        ]);
        resolveTopOfStack(state);
        fireDelayedTriggers(state, "next-end-step");
        while (state.stack.length > 0) resolveTopOfStack(state);
        expect(
            state.players[0].battlefield.find((c) => c.id === "mine")
        ).toBeDefined();
        expect(
            state.players[0].exile.find((c) => c.id === "mine")
        ).toBeUndefined();
    });
});

// ---------------------------------------------------------------------------
// Reya Dawnbringer — CR 603.3d targeted upkeep trigger (issue #1193): "you may
// return target creature card from your graveyard to the battlefield". The
// target is announced when the trigger goes on the stack (real
// `targetRequirement` + `raiseTriggerTargetSelection`), not a resolution-time
// choice — up-to-one, `zone: "graveyard"`, `controller: "you"`.
// ---------------------------------------------------------------------------

/** Puts Reya's upkeep trigger on the stack (PHASE_BEGIN / UPKEEP, CR 603.6a).
 *  Leaves `targets` unset so `raiseTriggerTargetSelection` picks it up. */
function reyaUpkeepTriggerOnStack(
    state: GameState,
    source: CardInstanceState
): StackItem {
    const trig: StackItem = {
        ...source,
        id: "reya-upkeep-trig",
        zone: "stack",
        castById: source.controllerId,
        triggeredAbilityId: "reya-dawnbringer-upkeep",
        triggerSourceId: source.id,
        triggerEvent: {
            type: "PHASE_BEGIN",
            phase: "UPKEEP",
            activePlayerId: source.controllerId,
        } as StackItem["triggerEvent"],
        targets: undefined,
    };
    state.stack.push(trig);
    return trig;
}

/** Drives the CR 603.3d graveyard-target choice through the real machinery:
 *  `raiseTriggerTargetSelection` raises the `kind:"trigger"` PendingTarget
 *  (or announces a lone legal target itself), then `finalizeTargetSelection`
 *  writes the chosen graveyard-card onto the on-stack trigger. */
function chooseReyaTarget(
    state: GameState,
    target: { id: string; playerId: string }
) {
    const selected = [
        {
            type: "graveyard-card" as const,
            id: target.id,
            playerId: target.playerId,
        },
    ];
    // A lone legal target is announced with no choice to make (CR 603.3d).
    if (raiseTriggerTargetSelection(state)) {
        state.pendingTarget!.selected = selected;
        finalizeTargetSelection(
            state,
            state.pendingTarget!,
            state.pendingTarget!.playerId
        );
    }
    expect(state.stack[state.stack.length - 1].targets).toEqual(selected);
}

describe("Reya Dawnbringer (CR 603.3d targeted upkeep reanimation, issue #1193)", () => {
    it("returns the targeted graveyard creature to the battlefield", () => {
        const reya = makeInstance(reyaDawnbringer.id, {
            id: "reya",
            controllerId: "p1",
            ownerId: "p1",
        });
        const deadCreature = makeInstance(savannahLions.id, {
            id: "dead-lion",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [reya],
                    graveyard: [deadCreature],
                }),
                makePlayer("p2"),
            ],
        });
        reyaUpkeepTriggerOnStack(state, reya);
        chooseReyaTarget(state, { id: "dead-lion", playerId: "p1" });
        // CR 608.2d — the "you may" is answered as the ability resolves.
        expect(resolveTopOfStack(state)).toBeNull();
        applyMayPaySubmit(state, { playerId: "p1", accept: true });

        expect(
            state.players[0].battlefield.find((c) => c.id === "dead-lion")
        ).toBeDefined();
        expect(
            state.players[0].graveyard.find((c) => c.id === "dead-lion")
        ).toBeUndefined();
    });

    it("declines the may — the targeted creature stays in the graveyard", () => {
        const reya = makeInstance(reyaDawnbringer.id, {
            id: "reya",
            controllerId: "p1",
            ownerId: "p1",
        });
        const deadCreature = makeInstance(savannahLions.id, {
            id: "dead-lion",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [reya],
                    graveyard: [deadCreature],
                }),
                makePlayer("p2"),
            ],
        });
        reyaUpkeepTriggerOnStack(state, reya);
        chooseReyaTarget(state, { id: "dead-lion", playerId: "p1" });
        expect(resolveTopOfStack(state)).toBeNull();
        applyMayPaySubmit(state, { playerId: "p1", accept: false });

        expect(
            state.players[0].graveyard.find((c) => c.id === "dead-lion")
        ).toBeDefined();
        expect(
            state.players[0].battlefield.find((c) => c.id === "dead-lion")
        ).toBeUndefined();
    });
});

describe("Death or Glory (CR 406 exile / 400.7 reanimation, ADR 0053 pile division, issue #1067)", () => {
    it("divides the caster's own graveyard creatures; an opponent chooses the exiled pile; the other returns to the battlefield", () => {
        const graveyard = ["dg-1", "dg-2", "dg-3"].map((id) =>
            makeInstance(savannahLions.id, {
                id,
                controllerId: "p1",
                ownerId: "p1",
                zone: "graveyard",
            })
        );
        const state = makeState({
            players: [makePlayer("p1", { graveyard }), makePlayer("p2")],
        });
        pushSpell(state, deathOrGlory.id, "p1");
        expect(resolveTopOfStack(state)).toBeNull(); // suspended

        const divide = state.pendingChoices![0];
        expect(divide.kind).toBe("divide-piles");
        expect(divide.playerId).toBe("p1"); // the caster divides their OWN graveyard
        expect(divide.zone).toBe("graveyard");
        expect(divide.candidateIds?.slice().sort()).toEqual([
            "dg-1",
            "dg-2",
            "dg-3",
        ]);
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: divide.stackItemId,
            step: divide.step,
            choiceId: divide.choiceId,
            cardInstanceIds: ["dg-1"],
        });

        const pick = state.pendingChoices![0];
        expect(pick.kind).toBe("pick-pile");
        expect(pick.playerId).toBe("p2"); // an opponent chooses
        applyPendingChoiceSubmit(state, {
            playerId: "p2",
            stackItemId: pick.stackItemId,
            step: pick.step,
            choiceId: pick.choiceId,
            cardInstanceIds: ["A"],
        });

        expect(state.players[0].exile.map((c) => c.id)).toEqual(["dg-1"]);
        expect(state.players[0].battlefield.map((c) => c.id).sort()).toEqual([
            "dg-2",
            "dg-3",
        ]);
        expect(
            state.players[0].graveyard.some(
                (c) => c.id === "dg-2" || c.id === "dg-3"
            )
        ).toBe(false);
    });

    it("only creature cards in the graveyard are divided (a noncreature card is untouched)", () => {
        const creature = makeInstance(savannahLions.id, {
            id: "dg-creature",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const land = makeInstance(plains.id, {
            id: "dg-land",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { graveyard: [creature, land] }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, deathOrGlory.id, "p1");
        resolveTopOfStack(state);
        const divide = state.pendingChoices![0];
        expect(divide.candidateIds).toEqual(["dg-creature"]);
    });
});

describe("Fight or Flight (CR 603.6a combat-begin trigger / 508.1a attack restriction, ADR 0053 pile division, issue #1067)", () => {
    function fireCombatBegin(
        state: GameState,
        source: ReturnType<typeof makeInstance>,
        activePlayerId: string
    ) {
        state.stack.push({
            ...source,
            zone: "stack",
            castById: source.controllerId,
            triggeredAbilityId: "fight-or-flight-divide",
            triggerSourceId: source.id,
            triggerEvent: {
                type: "PHASE_BEGIN",
                phase: "BEGINNING_OF_COMBAT",
                activePlayerId,
            },
            targets: [],
        });
        resolveTopOfStack(state);
    }

    it("divides the OPPONENT's creatures on their combat (scope: opponents); the opponent chooses; the OTHER pile can't attack", () => {
        const enchantment = makeInstance(fightOrFlight.id, {
            id: "fof",
            controllerId: "p1",
            ownerId: "p1",
        });
        const creatures = ["fof-1", "fof-2"].map((id) =>
            makeInstance(savannahLions.id, {
                id,
                controllerId: "p2",
                ownerId: "p2",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [enchantment] }),
                makePlayer("p2", { battlefield: creatures }),
            ],
        });
        fireCombatBegin(state, enchantment, "p2");
        const divide = state.pendingChoices![0];
        expect(divide.kind).toBe("divide-piles");
        // Divider stays the enchantment's controller (`"controller"`, fixed)
        // regardless of scope; the object set is the ACTIVE player's (p2's)
        // creatures.
        expect(divide.playerId).toBe("p1");
        expect(divide.zoneOwnerId).toBe("p2");
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: divide.stackItemId,
            step: divide.step,
            choiceId: divide.choiceId,
            cardInstanceIds: ["fof-1"],
        });

        const pick = state.pendingChoices![0];
        expect(pick.kind).toBe("pick-pile");
        // The chooser is the active player (p2), read via $event, not a
        // plain "opponent" (which would wrongly resolve to p1 here).
        expect(pick.playerId).toBe("p2");
        applyPendingChoiceSubmit(state, {
            playerId: "p2",
            stackItemId: pick.stackItemId,
            step: pick.step,
            choiceId: pick.choiceId,
            cardInstanceIds: ["A"], // choose pile A (fof-1) — may attack
        });

        const chosen = state.players[1].battlefield.find(
            (c) => c.id === "fof-1"
        )!;
        const other = state.players[1].battlefield.find(
            (c) => c.id === "fof-2"
        )!;
        expect(chosen.cantAttackThisTurn).toBeUndefined();
        expect(validateAttackerEligibility(chosen).eligible).toBe(true);
        expect(other.cantAttackThisTurn).toBe(true);
        expect(validateAttackerEligibility(other).eligible).toBe(false);
    });

    it("survives the wire projection (cantAttackThisTurn crosses the wire)", () => {
        const enchantment = makeInstance(fightOrFlight.id, {
            id: "fof-wire",
            controllerId: "p1",
            ownerId: "p1",
        });
        const creature = makeInstance(savannahLions.id, {
            id: "fof-wire-creature",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [enchantment] }),
                makePlayer("p2", { battlefield: [creature] }),
            ],
        });
        fireCombatBegin(state, enchantment, "p2");
        const divide = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: divide.stackItemId,
            step: divide.step,
            choiceId: divide.choiceId,
            cardInstanceIds: [], // pile A empty — the creature lands in pile B
        });
        const pick = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: "p2",
            stackItemId: pick.stackItemId,
            step: pick.step,
            choiceId: pick.choiceId,
            cardInstanceIds: ["A"], // choose the (empty) pile A — B can't attack
        });
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[1].battlefield.find(
            (c) => c.id === "fof-wire-creature"
        );
        expect(slim?.cantAttackThisTurn).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// Benalish Emissary — single Kicker, ETB destroy-target-land (issue #1328,
// decomposed from #1086). The auto-generated DSL smoke sweep explicitly
// SKIPS this card's ability ("construct 'if' branches on a runtime
// predicate — covered by the card's own tests"), so per
// `.claude/rules/gre-development.md` this hand-written suite is the required
// proof obligation, not optional per-Op coverage. Uses the Waterspout
// Elemental (`pls/blue.cards.ts`) / Thunderscape Battlemage (`pls/red.cards.ts`)
// template: `conditionOnSelf: additionalCostPaidCondition` at CR 603.4 check time
// (exercised via the REAL cast path below), `if { additionalCostPaid }` inside
// `effects[]` at resolution time (exercised via `resolveTrigger`, which
// bypasses CR 603.3d target ANNOUNCEMENT itself — a separate,
// already-tested engine concern, same precedent comment as
// `pls/__tests__/blue.test.ts`).
// ---------------------------------------------------------------------------

describe("Benalish Emissary (single Kicker ETB — destroy target land, issue #1328)", () => {
    it("unkicked: the ETB trigger never even reaches the stack (CR 603.4 check-time gate)", () => {
        const targetLand = makeInstance(plains.id, {
            id: "be-target-land",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [targetLand] }),
            ],
        });
        pushSpell(state, benalishEmissary.id, "p1"); // no kickerPayments — unkicked
        resolveTopOfStack(state); // creature resolves, enters, triggers scanned
        expect(state.stack).toHaveLength(0);
        expect(
            state.players[1].battlefield.some((c) => c.id === "be-target-land")
        ).toBe(true);
    });

    it("kicked: the ETB trigger destroys the announced target land", () => {
        const emissary = makeInstance(benalishEmissary.id, {
            id: "be-kicked",
            controllerId: "p1",
            ownerId: "p1",
        });
        const targetLand = makeInstance(plains.id, {
            id: "be-target-land-2",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [emissary] }),
                makePlayer("p2", { battlefield: [targetLand] }),
            ],
        });
        (
            emissary as CardInstanceState & {
                kickerPayments?: Record<string, number>;
            }
        ).kickerPayments = { kicker: 1 };
        resolveTrigger(
            state,
            emissary,
            "benalish-emissary-trigger",
            {
                type: "PERMANENT_ENTERED",
                instanceId: emissary.id,
                controllerId: emissary.controllerId,
                types: emissary.types,
            } as StackItem["triggerEvent"],
            [{ type: "permanent", id: "be-target-land-2" }]
        );
        expect(
            state.players[1].battlefield.some(
                (c) => c.id === "be-target-land-2"
            )
        ).toBe(false);
        expect(
            state.players[1].graveyard.some((c) => c.id === "be-target-land-2")
        ).toBe(true);
    });

    // Defense in depth (CR 707.10 — an ability copy could reach the stack
    // without re-running `matches`): even manually forced onto the stack
    // without a paid kicker, the resolution-time `if { additionalCostPaid }` branch
    // inside `effects[]` still blocks the destroy. Same precedent as
    // Thunderscape Battlemage's "unkicked: neither trigger does anything
    // even though both still announce a target" (`pls/__tests__/red.test.ts`).
    it("resolution-time gate: forced onto the stack unkicked, the destroy still does not fire", () => {
        const emissary = makeInstance(benalishEmissary.id, {
            id: "be-unkicked-forced",
            controllerId: "p1",
            ownerId: "p1",
        });
        const targetLand = makeInstance(plains.id, {
            id: "be-target-land-3",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [emissary] }),
                makePlayer("p2", { battlefield: [targetLand] }),
            ],
        });
        resolveTrigger(
            state,
            emissary,
            "benalish-emissary-trigger",
            {
                type: "PERMANENT_ENTERED",
                instanceId: emissary.id,
                controllerId: emissary.controllerId,
                types: emissary.types,
            } as StackItem["triggerEvent"],
            [{ type: "permanent", id: "be-target-land-3" }]
        );
        expect(
            state.players[1].battlefield.some(
                (c) => c.id === "be-target-land-3"
            )
        ).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// Benalish Lancer — single Kicker, entersWith two +1/+1 counters + a
// `keyword-grant` of first strike gated on `wasKicked` (issue #1328). Exact
// Pouncing Kavu / Duskwalker template (`inv/red.cards.ts` / `inv/black.cards.ts`) —
// already-exercised composition, so this is a confirming test of THIS
// card's specific outcome (per-Op regime), not a re-proof of the underlying
// `wasKicked` mechanism (which carries its own regression suite on Pouncing
// Kavu).
// ---------------------------------------------------------------------------

describe("Benalish Lancer (Kicker -> two +1/+1 counters + first strike, issue #1328)", () => {
    function enterKicked(kicked: boolean) {
        const state = makeState();
        const item = pushSpell(state, benalishLancer.id, "p1");
        if (kicked) item.kickerPayments = { kicker: 1 };
        resolveTopOfStack(state);
        return state;
    }

    it("kicked: enters with two +1/+1 counters and first strike", () => {
        const state = enterKicked(true);
        const lancer = state.players[0].battlefield.find(
            (c) => c.card.id === benalishLancer.id
        )!;
        expect(lancer.counters?.["+1/+1"]).toBe(2);
        expect(lancer.wasKicked).toBe(true);
        expect(lancer.staticAbilities).toContain("first strike");
    });

    it("not kicked: no counters, no first strike, wasKicked unset", () => {
        const state = enterKicked(false);
        const lancer = state.players[0].battlefield.find(
            (c) => c.card.id === benalishLancer.id
        )!;
        expect(lancer.counters?.["+1/+1"] ?? 0).toBe(0);
        expect(lancer.wasKicked).toBeUndefined();
        expect(lancer.staticAbilities).not.toContain("first strike");
    });

    // Wire format (mandatory for a `staticEffects[]` card, per the "Card
    // testing convention" table) — the materialized "first strike" keyword
    // must survive `projectPublicState`'s slim reshape.
    it("kicked first strike grant survives projectPublicState (wire format)", () => {
        const state = enterKicked(true);
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.card.id === benalishLancer.id
        )!;
        expect(slim.wasKicked).toBe(true);
        expect(slim.staticAbilities).toContain("first strike");
    });
});

// ---------------------------------------------------------------------------
// Prison Barricade — single Kicker, entersWith a +1/+1 counter + a
// `keyword-remove` of "defender" gated on `wasKicked` (issue #1328). Sibling
// of the keyword-grant shape above, using `StaticKeywordRemove` instead
// (`cards/types.ts`) — CR 702.3a's entire effect of defender is "can't
// attack", so stripping the printed keyword IS "can attack as though it
// didn't have defender": `evaluateAttackerKeywords`
// (`gre/combatRegistry.ts`) only ever consults the DEFENDER_RULE when
// `staticAbilities.includes("defender")`.
// ---------------------------------------------------------------------------

describe("Prison Barricade (Kicker -> +1/+1 counter + loses defender, issue #1328)", () => {
    function enterKicked(kicked: boolean) {
        const state = makeState();
        const item = pushSpell(state, prisonBarricade.id, "p1");
        if (kicked) item.kickerPayments = { kicker: 1 };
        resolveTopOfStack(state);
        return state;
    }

    it("unkicked: still has defender, cannot attack", () => {
        const state = enterKicked(false);
        const barricade = state.players[0].battlefield.find(
            (c) => c.card.id === prisonBarricade.id
        )!;
        expect(barricade.counters?.["+1/+1"] ?? 0).toBe(0);
        expect(barricade.wasKicked).toBeUndefined();
        expect(barricade.staticAbilities).toContain("defender");
        // Isolate from CR 302.6 summoning sickness (see the kicked case
        // below) so this assertion is specifically about defender, not a
        // coincidentally-false result from two independent restrictions.
        barricade.isSummoningSick = false;
        const attackCheck = validateAttackerEligibility(barricade);
        expect(attackCheck.eligible).toBe(false);
        if (!attackCheck.eligible) {
            expect(attackCheck.reason).toMatch(/defender/i);
        }
    });

    it("kicked: enters with a +1/+1 counter, loses defender, can attack", () => {
        const state = enterKicked(true);
        const barricade = state.players[0].battlefield.find(
            (c) => c.card.id === prisonBarricade.id
        )!;
        expect(barricade.counters?.["+1/+1"]).toBe(1);
        expect(barricade.wasKicked).toBe(true);
        expect(barricade.staticAbilities).not.toContain("defender");
        // Isolate the defender-removal check from CR 302.6 summoning
        // sickness (a separate, unrelated attack restriction every fresh
        // permanent has regardless of this card's ability).
        barricade.isSummoningSick = false;
        const attackCheck = validateAttackerEligibility(barricade);
        expect(attackCheck.eligible).toBe(true);
    });

    // Wire format (mandatory for a `staticEffects[]` card) — the removed
    // "defender" keyword must survive `projectPublicState`'s slim reshape.
    it("kicked defender removal survives projectPublicState (wire format)", () => {
        const state = enterKicked(true);
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.card.id === prisonBarricade.id
        )!;
        expect(slim.wasKicked).toBe(true);
        expect(slim.staticAbilities).not.toContain("defender");
    });
});

// ---------------------------------------------------------------------------
// Winnow — "Destroy target nonland permanent if another permanent with the
// same name is on the battlefield. Draw a card." (issue #2065)
//
// The same-name condition is a CR 608.2 RESOLUTION check, not a targeting
// restriction: Winnow legally targets any nonland permanent and simply fails
// its condition (and still draws) when the name is unique on resolution.
// ---------------------------------------------------------------------------

describe("Winnow (CR 608.2 resolution condition + CR 201.2 same name, issue #2065)", () => {
    /** Two seats, `p2` holding the intended target; `p1` has a library so the
     *  unconditional draw is observable. */
    const winnowState = (
        p1Battlefield: CardInstanceState[],
        p2Battlefield: CardInstanceState[]
    ): GameState =>
        makeState({
            players: [
                makePlayer("p1", {
                    battlefield: p1Battlefield,
                    library: [
                        makeInstance(plains.id, {
                            id: "draw-me",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                    ],
                }),
                makePlayer("p2", { battlefield: p2Battlefield }),
            ],
        });

    it("destroys the target when another permanent shares its name", () => {
        const target = makeInstance(balduvianBears.id, {
            id: "bears-target",
            controllerId: "p2",
            ownerId: "p2",
        });
        const twin = makeInstance(balduvianBears.id, {
            id: "bears-twin",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = winnowState([twin], [target]);
        pushSpell(state, winnow.id, "p1", [
            { type: "permanent", id: "bears-target" },
        ]);
        resolveTopOfStack(state);
        expect(
            state.players[1].battlefield.some((c) => c.id === "bears-target")
        ).toBe(false);
        expect(state.players[1].graveyard.map((c) => c.id)).toContain(
            "bears-target"
        );
        // The permanent that SATISFIED the condition is not itself destroyed.
        expect(
            state.players[0].battlefield.some((c) => c.id === "bears-twin")
        ).toBe(true);
        // Second Oracle sentence — unconditional.
        expect(state.players[0].hand.map((c) => c.id)).toContain("draw-me");
    });

    it("destroys nothing when the target's name is unique, and still draws (CR 608.2)", () => {
        // Three permanents, three distinct names: were the name constraint
        // dropped, the board count would be 3 (>= 2) and the target would die.
        const target = makeInstance(balduvianBears.id, {
            id: "solo-bears",
            controllerId: "p2",
            ownerId: "p2",
        });
        const lions = makeInstance(savannahLions.id, {
            id: "solo-lions",
            controllerId: "p2",
            ownerId: "p2",
        });
        const knight = makeInstance(blackKnight.id, {
            id: "solo-knight",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = winnowState([knight], [target, lions]);
        pushSpell(state, winnow.id, "p1", [
            { type: "permanent", id: "solo-bears" },
        ]);
        resolveTopOfStack(state);
        expect(
            state.players[1].battlefield.some((c) => c.id === "solo-bears")
        ).toBe(true);
        expect(state.players[1].graveyard).toHaveLength(0);
        expect(state.players[0].hand.map((c) => c.id)).toContain("draw-me");
    });

    it("counts NONCREATURE permanents too — the count is not type-scoped", () => {
        // The Oracle says "another permanent", not "another creature": a
        // same-named ARTIFACT pair satisfies the condition exactly as a
        // creature pair does (and the `nonland` word lives on the targeting
        // requirement only).
        const target = makeInstance(blackVise.id, {
            id: "vise-target",
            controllerId: "p2",
            ownerId: "p2",
        });
        const twin = makeInstance(blackVise.id, {
            id: "vise-twin",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = winnowState([twin], [target]);
        pushSpell(state, winnow.id, "p1", [
            { type: "permanent", id: "vise-target" },
        ]);
        resolveTopOfStack(state);
        expect(
            state.players[1].battlefield.some((c) => c.id === "vise-target")
        ).toBe(false);
        expect(state.players[0].hand.map((c) => c.id)).toContain("draw-me");
    });

    it("the destroy survives projection (wire format)", () => {
        const target = makeInstance(balduvianBears.id, {
            id: "wire-target",
            controllerId: "p2",
            ownerId: "p2",
        });
        const twin = makeInstance(balduvianBears.id, {
            id: "wire-twin",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = winnowState([twin], [target]);
        // The name read is `card.card.id` on both sides — the field the
        // projection slims to `{ id }`.
        const before = projectPublicState(state, 1, "p1");
        expect(
            (
                before.players[0].battlefield.find((c) => c.id === "wire-twin")!
                    .card as { id?: string }
            ).id
        ).toBe(balduvianBears.id);
        pushSpell(state, winnow.id, "p1", [
            { type: "permanent", id: "wire-target" },
        ]);
        resolveTopOfStack(state);
        const projected = projectPublicState(state, 1, "p1");
        expect(
            projected.players[1].battlefield.some((c) => c.id === "wire-target")
        ).toBe(false);
        expect(
            projected.players[1].graveyard.some((c) => c.id === "wire-target")
        ).toBe(true);
    });
});

// Protective Sphere (CR 602.2b / 609.7a / 615.1a, issue #5410) — driven through
// the REAL activation entry point, so the colours checked are the ones
// `noteManaSpent` recorded off the actual pool payment, never a hand-set
// snapshot.
describe("Protective Sphere — source of your choice sharing a colour with the mana spent (issue #5410)", () => {
    const SPHERE_ID = "ef5ef13e-1cf0-42a9-95d0-30ade254d6a8";
    const GRIZZLY_BEARS_ID = "ce2d603a-3231-4a8c-bf39-1617586ea870"; // green
    const SAVANNAH_LIONS_ID = "d05b92bd-797e-413f-a8b0-32e0937a1ee0"; // white
    const GRAY_OGRE_ID = "73ae5276-b607-4f23-a9d2-e8cc7b8e3693"; // red

    /** p1: the Sphere, a green creature of its own, and a one-mana pool;
     *  p2: a white source and a red source. */
    function board(pool: Partial<Record<string, number>>): GameState {
        const creature = (cardId: string, id: string, controllerId: string) =>
            makeInstance(cardId, { id, controllerId, ownerId: controllerId });
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        creature(SPHERE_ID, "sphere", "p1"),
                        creature(GRIZZLY_BEARS_ID, "mine", "p1"),
                    ],
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0, ...pool },
                }),
                makePlayer("p2", {
                    battlefield: [
                        creature(SAVANNAH_LIONS_ID, "white-src", "p2"),
                        creature(GRAY_OGRE_ID, "red-src", "p2"),
                    ],
                }),
            ],
        });
    }

    function activateAndResolve(state: GameState): void {
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "sphere",
            abilityId: "protective-sphere-prevent",
        });
        resolveTopOfStack(state);
    }

    function prevented(
        state: GameState,
        sourceId: string,
        target: { type: "player" | "permanent"; id: string }
    ): boolean {
        return (
            runDamageReplacement(state, sourceId, "p2", target, 2, false) ===
            null
        );
    }

    const ME = { type: "player", id: "p1" } as const;

    it("paid with {W}: only a white source is offered; its damage to you — and only to you — is prevented", () => {
        const state = board({ W: 1 });
        const lifeBefore = state.players[0].life;
        activateAndResolve(state);
        // "Pay 1 life" (CR 119.4 / 602.2).
        expect(state.players[0].life).toBe(lifeBefore - 1);
        const head = state.pendingChoices![0];
        expect(head.playerId).toBe("p1");
        const submit = (pick: string) =>
            applyPendingChoiceSubmit(state, {
                playerId: head.playerId,
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: [pick],
            });
        // The red source shares no colour with {W} (CR 105.2).
        expect(() => submit("red-src")).toThrow();
        submit("white-src");
        expect(prevented(state, "white-src", ME)).toBe(true);
        // CR 615.1a — "dealt to you": the chosen source's damage to your
        // creature is untouched, and so is another source's damage to you.
        expect(
            prevented(state, "white-src", { type: "permanent", id: "mine" })
        ).toBe(false);
        expect(prevented(state, "red-src", ME)).toBe(false);
    });

    it("paid with {C}: colourless mana gives no colour to share — no choice, no shield (CR 105.1)", () => {
        const state = board({ C: 1 });
        activateAndResolve(state);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(prevented(state, "white-src", ME)).toBe(false);
        expect(prevented(state, "red-src", ME)).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// Atalya, Samite Master — a MODAL `{X}, {T}:` ability (issue #3688). CR 700.2a
// (the mode) and CR 107.3a (the value of X) are both chosen as part of
// activating it, so one `activateAbilityOnState` call carries both; the
// resolving mode reads the announced X. "Spend only white mana on X" is the
// cost's `xSpendColors: ["W"]`.
// ---------------------------------------------------------------------------

describe("Atalya, Samite Master (CR 700.2a + CR 107.3a — modal {X} activation)", () => {
    const ATALYA_ID = "90500e7a-f76d-453a-bda0-d56d3f7c7534";
    const ABILITY = "atalya-samite-master-x";

    function board(pool: Partial<Record<string, number>>): GameState {
        return makeState({
            phase: "PRECOMBAT_MAIN",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(ATALYA_ID, {
                            id: "atalya",
                            controllerId: "p1",
                            ownerId: "p1",
                            isSummoningSick: false,
                        }),
                        makeInstance(savannahLions.id, {
                            id: "lions",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ],
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0, ...pool },
                }),
                makePlayer("p2"),
            ],
        });
    }

    it("gain-life mode with X = 3 charges three white mana and gains 3 life", () => {
        const state = board({ W: 3, R: 2 });
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "atalya",
            abilityId: ABILITY,
            chosenModeIds: ["gain-life"],
            chosenX: 3,
        });
        expect(state.pendingActivation).toBeUndefined();
        const item = state.stack.find((i) => i.abilityId === ABILITY)!;
        expect(item.chosenX).toBe(3);
        expect(state.players[0].manaPool.W).toBe(0);
        expect(state.players[0].manaPool.R).toBe(2);
        const lifeBefore = state.players[0].life;
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(lifeBefore + 3);
    });

    it("non-white mana cannot pay X: red floating mana leaves the activation unpaid", () => {
        const state = board({ W: 2, R: 3 });
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "atalya",
            abilityId: ABILITY,
            chosenModeIds: ["gain-life"],
            chosenX: 3,
        });
        // Five mana floats, but only two of it is white: X = 3 is not paid.
        expect(state.stack.some((i) => i.abilityId === ABILITY)).toBe(false);
        expect(state.players[0].manaPool.R).toBe(3);
    });

    it("prevent mode with X = 2 shields the target creature from the next 2 damage", () => {
        const state = board({ W: 2 });
        activateAbilityOnState(state, {
            playerId: "p1",
            cardInstanceId: "atalya",
            abilityId: ABILITY,
            chosenModeIds: ["prevent"],
            chosenX: 2,
        });
        const pt = state.pendingTarget!;
        expect(pt).toBeDefined();
        pt.selected = [{ type: "permanent", id: "lions" }];
        finalizeTargetSelection(state, pt, "p1");
        resolveTopOfStack(state);
        // CR 615.7 — a shield sized by the announced X, on the chosen target.
        expect(state.targetPreventionShields).toEqual([
            expect.objectContaining({
                targetType: "permanent",
                targetId: "lions",
                remaining: 2,
            }),
        ]);
    });
});

// ---------------------------------------------------------------------------
// Samite Ministration — a this-turn, player-scoped shield on a CHOSEN source
// (CR 609.7a / 615.1a) whose every prevention of damage from a black or red
// source triggers a delayed "gain that much life" (CR 603.7a / 603.7b).
// ---------------------------------------------------------------------------

describe("Samite Ministration (CR 615.1a shield + CR 603.7b per-prevention delayed trigger)", () => {
    const WATCH = "this-turn-damage-prevented-this-way";

    /** p1 casts it (life 10, a white creature); p2 has a red Hill Giant and
     *  a green Balduvian Bears, both attacking p1 unblocked. */
    function board(): GameState {
        return makeState({
            activePlayerId: "p2",
            players: [
                makePlayer("p1", {
                    life: 10,
                    battlefield: [
                        makeInstance(savannahLions.id, {
                            id: "mine",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(hillGiant.id, {
                            id: "giant",
                            controllerId: "p2",
                            ownerId: "p2",
                            isAttacking: true,
                        }),
                        makeInstance(balduvianBears.id, {
                            id: "bears",
                            controllerId: "p2",
                            ownerId: "p2",
                            isAttacking: true,
                        }),
                    ],
                }),
            ],
        });
    }

    /** Casts Samite Ministration for p1 and answers the CR 609.7a choice. */
    function cast(state: GameState, sourceId: string): void {
        pushSpell(state, samiteMinistration.id, "p1");
        resolveTopOfStack(state);
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("pick-source");
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: [sourceId],
        });
    }

    /** A noncombat hit from a p2 permanent to p1, then the trigger scan over
     *  the events it left, its triggers put on the stack. */
    function ping(
        state: GameState,
        sourceId: string,
        amount: number,
        unpreventable = false
    ): StackItem[] {
        const source = state.players[1].battlefield.find(
            (c) => c.id === sourceId
        )!;
        dealDamageFromPermanentToPlayer(
            state,
            source,
            "p2",
            "p1",
            amount,
            unpreventable
        );
        const items = collectTriggers(state, flushPendingEvents(state));
        state.stack.push(...items);
        return items;
    }

    const combat = (state: GameState, attackerIds: string[]) => {
        state.combat = {
            attackerIds,
            confirmed: true,
            blockerAssignments: {},
            blockersConfirmed: true,
        };
        applyAllCombatDamage(state, {});
    };

    const fired = (state: GameState) =>
        state.stack.filter((i) => i.delayedTriggerId !== undefined);

    it("is a valid Effect Script", () => {
        expect(validateEffectScript(samiteMinistration)).toEqual([]);
    });

    it("CR 615.1a — prevents ALL the chosen source's damage to you, across a combat and a noncombat event", () => {
        const state = board();
        cast(state, "bears");
        combat(state, ["bears"]);
        expect(state.players[0].life).toBe(10);
        ping(state, "bears", 2);
        expect(state.players[0].life).toBe(10);
        // Another source's damage is not prevented.
        ping(state, "giant", 3);
        expect(state.players[0].life).toBe(7);
    });

    it("CR 615.1a — the chosen source's damage to anything other than you is untouched", () => {
        const state = board();
        pushSpell(state, lightningBolt.id, "p2", [
            { type: "permanent", id: "mine" },
        ]);
        const bolt = state.stack[0];
        cast(state, bolt.id);
        expect(state.stack.map((i) => i.id)).toEqual([bolt.id]);
        resolveTopOfStack(state);
        const mine = state.players[0].battlefield.find((c) => c.id === "mine");
        expect(mine?.damageMarked ?? 0).toBe(3);
        expect(collectTriggers(state, flushPendingEvents(state))).toEqual([]);
    });

    it("CR 603.7b — each prevented event from a red source triggers, gaining THAT event's amount", () => {
        const state = board();
        cast(state, "giant");
        const first = ping(state, "giant", 3);
        expect(state.players[0].life).toBe(10);
        expect(first).toHaveLength(1);
        combat(state, ["giant"]);
        expect(fired(state)).toHaveLength(2);
        // The trigger's text reaches the client.
        const projected = projectPublicState(state, 0, "p1").stack.filter(
            (i) => i.delayedTriggerId !== undefined
        );
        expect(projected).toHaveLength(2);
        expect(projected[0].delayedOracleText).toBe(
            "Whenever damage from a black or red source is prevented this way this turn, you gain that much life."
        );
        resolveTopOfStack(state);
        resolveTopOfStack(state);
        // 3 (noncombat) + 3 (Hill Giant's combat damage).
        expect(state.players[0].life).toBe(16);
        expect(
            (state.delayedTriggers ?? []).filter((t) => t.timing === WATCH)
        ).toHaveLength(1);
    });

    it("CR 603.7b — a green source's damage is prevented but triggers nothing", () => {
        const state = board();
        cast(state, "bears");
        expect(ping(state, "bears", 2)).toEqual([]);
        expect(state.players[0].life).toBe(10);
    });

    it("CR 603.2 — a source that turns black after the shield resolves triggers on its later damage", () => {
        const state = board();
        cast(state, "bears");
        expect(ping(state, "bears", 2)).toEqual([]);
        state.players[1].battlefield.find(
            (c) => c.id === "bears"
        )!.colorOverride = ["B"];
        expect(ping(state, "bears", 2)).toHaveLength(1);
        resolveTopOfStack(state);
        expect(state.players[0].life).toBe(12);
    });

    it("CR 615.12 — unpreventable damage is neither prevented nor triggers, and the shield stays", () => {
        const state = board();
        cast(state, "giant");
        expect(ping(state, "giant", 3, true)).toEqual([]);
        expect(state.players[0].life).toBe(7);
        expect(ping(state, "giant", 2)).toHaveLength(1);
        expect(state.players[0].life).toBe(7);
    });

    it("CR 603.7b — damage another shield prevents was not prevented THIS way", () => {
        const state = board();
        // An earlier shield on the same source and recipient applies first.
        state.sourcePreventionShields = [
            { sourceIds: ["giant"], recipientPlayerId: "p1" },
        ];
        cast(state, "giant");
        expect(state.sourcePreventionShields).toHaveLength(2);
        expect(ping(state, "giant", 3)).toEqual([]);
        expect(state.players[0].life).toBe(10);
    });

    it("CR 514.2 — the shield and the trigger end at cleanup", () => {
        const state = board();
        cast(state, "giant");
        state.phase = "CLEANUP";
        finalizeCleanup(state);
        expect(state.sourcePreventionShields).toBeUndefined();
        expect(
            (state.delayedTriggers ?? []).filter((t) => t.timing === WATCH)
        ).toHaveLength(0);
        expect(ping(state, "giant", 3)).toEqual([]);
        expect(state.players[0].life).toBe(7);
    });

    it("the shield and its watch survive a storage round trip", () => {
        const state = board();
        cast(state, "giant");
        const restored = expandState(
            compactState(state) as Record<string, unknown>
        );
        expect(restored.sourcePreventionShields).toEqual(
            state.sourcePreventionShields
        );
        expect(restored.sourcePreventionShields?.[0].preventionWatchId).toBe(
            restored.delayedTriggers?.[0].id
        );
        expect(restored.delayedTriggers?.[0].preventedSourceColors).toEqual([
            "B",
            "R",
        ]);
        expect(ping(restored, "giant", 3)).toHaveLength(1);
    });
});

describe("Teferi's Care (CR 115.2 — a counter targets a spell, never a permanent)", () => {
    it("offers the enchantment spell on the stack and no enchantment on the battlefield", () => {
        const care = resolveCardExport(teferisCareExport)!;
        const counter = care.activatedAbilities!.find(
            (a) => a.id === "teferis-care-counter"
        )!;
        const onBattlefield = makeInstance(care.id, {
            id: "standing-enchantment",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [onBattlefield] }),
            ],
        });
        const spell = pushSpell(state, care.id, "p2");
        const legal = getLegalTargets(
            state,
            counter.targetRequirement!,
            { ...NO_TARGETING_SOURCE, types: ["Enchantment"] },
            "p1"
        ).map((t) => t.id);
        expect(legal).toEqual([spell.id]);
    });
});

// Pure Reflection — "Whenever a player casts a creature spell, destroy all
// Reflections. Then that player creates an X/X white Reflection creature
// token, where X is the mana value of that spell." Driven through the real
// cast-trigger pass (emit SPELL_CAST, collect, place). The cast spell is taken
// off the stack before the trigger resolves, as a counterspell in response
// would: X must come from the cast-time snapshot on the event, never from a
// stack read (CR 608.2h).
describe("Pure Reflection — cast-time mana value, caster's token", () => {
    const pureReflection = getDefinition(
        "bbff85a6-a51b-424e-a86b-da52c9b3a9da"
    );
    // Craw Wurm — {4}{G}{G}, mana value 6.
    const CREATURE_SPELL = "bfed1a95-bd67-4e16-a781-81866028af2f";
    const LIGHTNING_BOLT = "d573ef03-4730-45aa-93dd-e45ac1dbaf4a";
    const BALDUVIAN_BEARS = "ef5297cb-e763-4871-9cd3-0e2dbcc52095";

    function board(): GameState {
        // A vanilla body standing in for an earlier Reflection token.
        const reflectionOf = (id: string, owner: string) =>
            makeInstance(BALDUVIAN_BEARS, {
                id,
                controllerId: owner,
                ownerId: owner,
                types: ["Creature"],
                subtypes: ["Reflection"],
                power: 3,
                toughness: 3,
                isToken: true,
            });
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [
                        makeInstance(pureReflection.id, {
                            id: "pure",
                            controllerId: "p1",
                        }),
                        reflectionOf("old-p1", "p1"),
                    ],
                }),
                makePlayer("p2", {
                    battlefield: [reflectionOf("old-p2", "p2")],
                }),
            ],
        });
    }

    function castThenCounter(
        state: GameState,
        cardId: string,
        casterId: string
    ): number {
        const spell = pushSpell(state, cardId, casterId, []);
        emitSpellCastEvent(state, spell);
        const triggers = collectTriggers(state, state.pendingEvents ?? []);
        state.pendingEvents = [];
        state.stack = state.stack.filter((s) => s.id !== spell.id);
        placeTriggersOnStack(state, triggers);
        return triggers.length;
    }

    const reflections = (state: GameState) =>
        state.players.flatMap((p) =>
            p.battlefield
                .filter((c) => c.subtypes?.includes("Reflection"))
                .map((c) => ({ ...c, holder: p.id }))
        );

    it("an opponent's creature spell: destroys every Reflection, the CASTER gets a 6/6", () => {
        const state = board();
        expect(castThenCounter(state, CREATURE_SPELL, "p2")).toBe(1);
        resolveTopOfStack(state);
        const left = reflections(state);
        expect(left.map((c) => c.id)).not.toContain("old-p1");
        expect(left.map((c) => c.id)).not.toContain("old-p2");
        expect(left).toHaveLength(1);
        const token = left[0];
        expect(token.holder).toBe("p2");
        expect(token.controllerId).toBe("p2");
        expect(getEffectivePower(state, token)).toBe(6);
        expect(getEffectiveToughness(state, token)).toBe(6);
        expect(getEffectiveColors(token)).toEqual(["W"]);

        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[1].battlefield.find(
            (c) => c.id === token.id
        )!;
        expect(getEffectivePower(projected, slim)).toBe(6);
        expect(getEffectiveToughness(projected, slim)).toBe(6);
    });

    it("fires on its controller's own creature spell too", () => {
        const state = board();
        expect(castThenCounter(state, CREATURE_SPELL, "p1")).toBe(1);
        resolveTopOfStack(state);
        const left = reflections(state);
        expect(left).toHaveLength(1);
        expect(left[0].holder).toBe("p1");
    });

    it("does not fire on a noncreature spell", () => {
        const state = board();
        expect(castThenCounter(state, LIGHTNING_BOLT, "p2")).toBe(0);
    });
});
