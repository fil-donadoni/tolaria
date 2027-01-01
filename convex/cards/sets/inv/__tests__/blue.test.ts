// Invasion (INV) — blue behavior tests (ADR 0043 colour split).
//
// Opt is a pure-DSL card reusing already-shipped Ops (`scryReorder` + `draw`,
// issue #885). The catalogue-wide static sweep (effectScripts.test.ts) and the
// auto-generated smoke sweep cover most DSL cards without a hand-written test —
// but the smoke generator emits an explicit skip-with-reason for `scryReorder`
// (it suspends for a live order-top choice the canned generator can't drive), so
// per the per-Op regime this card earns a minimal hand-written scry-then-draw
// behavior test (CR 701.22 Scry, CR 121.1 draw).
//
// The rest of this file covers the free tranche's other cards (issue #1070):
// every one either hits a smoke-sweep explicit skip (a suspending choice/mayPay,
// a spell-targeting counter, a control change, an ambiguous moveZone source
// zone, or an optionChoice live pick — each documented "covered by the card's
// own test") or carries a `staticEffects[]` continuous effect, which the
// project's testing convention mandates a hand-written GRE + wire-format test
// for regardless of DSL/resolve status.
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
    resolveActivated,
    submitChoice,
} from "../../../__tests__/setup.helper";
import {
    beginApplyingStaticEffects,
    processPendingActionTriggers,
    resolveTopOfStack,
    runDamageReplacement,
    stopApplyingStaticEffects,
    type GameState,
    type StackItem,
} from "../../../../gre/state";
import {
    getLegalTargets,
    NO_TARGETING_SOURCE,
    pendingTargetFiltersFromRequirement,
} from "../../../../gre/rules";
import { checkStateBasedActions } from "../../../../gre/sba";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
} from "../../../../gre/pendingChoiceSubmit";
import {
    collectAttackManaTax,
    validateAttackerEligibility,
    validateBlockerEligibility,
} from "../../../../gre/combat";
import {
    getEffectivePower,
    getEffectiveToughness,
    STATIC_EFFECT_CTX,
} from "../../../../gre/layers";
import { projectPublicState } from "../../../../gameProjections";
import {
    applyOneTargetSelection,
    beginAttackManaTax,
    tryCommitAttackManaTax,
    tapSourceIntoPayment,
} from "../../../../game";
import { resolveTrigger } from "./set.helper";
import { buildActivatedAbilityStackItem } from "../../../../gre/activationCommit";
import type { CardDefinition } from "../../../types";
import { getDefinition, preloadDefinitions } from "../../../index";
import { breakingWave as breakingWaveCard } from "../blue.cards";

preloadDefinitions([breakingWaveCard()]);
const breakingWave = getDefinition("1b39cd77-97aa-4099-8405-366f82079758");
const blindSeer = getDefinition("5c54ec26-c7f1-4258-9cc9-1709987f293c");
const collectiveRestraint = getDefinition(
    "d71daa57-ac02-4dd9-8c90-d38bdd45fb51"
);
const dreamThrush = getDefinition("258217df-ae88-4d93-895a-3fd242baacd1");
const empressGalina = getDefinition("6851dbc7-f072-41e7-a899-897445d99425");
const exclude = getDefinition("aeb359c8-209c-455f-84b2-970e5678a9fa");
const factOrFiction = getDefinition("7fd4d018-dcf3-4439-8445-02d66e44f7d3");
const faerieSquadron = getDefinition("4c707c81-dbbd-43be-a79a-7bc92a584839");
const manipulateFate = getDefinition("5bb52acb-dedb-4ed6-a6da-8c036f2b2958");
const metathranAerostat = getDefinition("59f34850-fb6f-4ac5-8309-4d53d770e28c");
const metathranTransport = getDefinition(
    "4fa9048d-1599-44a5-b4b2-45382c5b238d"
);
const opt = getDefinition("958262ec-8e52-40cf-a9fd-a60e42643e15");
const prohibit = getDefinition("0daa5458-2a97-40d0-b18d-2381a7a68ee1");
const rainbowCrow = getDefinition("7e622ad2-473f-489e-b4cf-bbdcc44d0cde");
const repulse = getDefinition("9a04e9be-48be-440e-9825-cfffd4c2b1a4");
const sapphireLeech = getDefinition("e6763ffd-9d89-4f26-871a-be24fbdef38d");
const skyWeaver = getDefinition("04974146-42a8-4f10-b443-67bfeaa54d5d");
const swayOfIllusion = getDefinition("ff65e386-9aec-4deb-a4ec-d9a97bd87645");
const tidalVisionary = getDefinition("a72a3051-7f46-4b6b-b4fb-0f170d9687ab");
const travelersCloak = getDefinition("977f0f82-0542-40c9-9a48-73077941dbd1");
const vodalianMerchant = getDefinition("c1c0effa-a4b8-4166-a66a-90cf01c6ea0d");
const vodalianSerpent = getDefinition("92adcf6c-ab14-414c-a5cb-56feae048c84");
const washOut = getDefinition("7719d043-5827-4479-825b-23d9e979ead7");
const wellLaidPlans = getDefinition("1c55eb8f-925a-42c1-9e48-d7f99cab3b01");
const worldlyCounsel = getDefinition("8fc66fbf-f411-4607-aece-7c35d9a07c80");
const zanamDjinn = getDefinition("57a3c1d5-0ca8-443b-ae7a-66e0363e377b");
const shimmeringWings = getDefinition("a6a8dc46-04c7-479a-90c1-b55e6c67e0e3");
const disrupt = getDefinition("c6cc89b0-9acf-452b-ac1a-bc7e90eb32fc");
const island = getDefinition("90a57c0e-fa61-45ef-955d-d296403967d5");
const plains = getDefinition("b1623d57-4729-4796-b3f7-f1837a05c6ed");
const swamp = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8");
const lightningBolt = getDefinition("d573ef03-4730-45aa-93dd-e45ac1dbaf4a");
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

const lib = (ids: string[]) =>
    ids.map((id) =>
        makeInstance(opt.id, {
            id,
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        })
    );

describe("Opt (scry 1 then draw; CR 701.22 / 121.1)", () => {
    it("keeping the top card on top draws it", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { library: lib(["a", "b", "c"]) }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, opt.id, "p1");
        const first = resolveTopOfStack(state);
        expect(first).toBeNull(); // suspended on the scry choice

        const head = state.pendingChoices![0];
        expect(head.kind).toBe("order-top");
        expect(head.destination).toBe("library-bottom");
        // Scry 1: keep "a" on top.
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["a"],
            secondZoneIds: [],
        });

        // "a" stayed on top → it is the card drawn.
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["a"]);
        expect(state.players[0].library.map((c) => c.id)).toEqual(["b", "c"]);
    });

    it("sending the top card to the bottom draws the next card", () => {
        const state = makeState({
            players: [
                makePlayer("p1", { library: lib(["a", "b", "c"]) }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, opt.id, "p1");
        resolveTopOfStack(state);

        const head = state.pendingChoices![0];
        // Scry 1: put "a" on the bottom (keep nothing on top).
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: [],
            secondZoneIds: ["a"],
        });

        // "b" is the new top → it is drawn; "a" sits at the true bottom.
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["b"]);
        const libIds = state.players[0].library.map((c) => c.id);
        expect(libIds).toEqual(["c", "a"]);
    });
});

describe("Disrupt (counter unless controller pays {1}, then draw; CR 701.6a / 121.1)", () => {
    it("counters the spell when the controller declines to pay", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: [
                        makeInstance(grizzlyBears.id, {
                            id: "top",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    manaPool: { W: 0, U: 0, B: 0, R: 3, G: 0, C: 0 },
                }),
            ],
        });
        const bolt = pushSpell(state, lightningBolt.id, "p2", [
            { type: "player", id: "p1" },
        ]);
        pushSpell(state, disrupt.id, "p1", [{ type: "spell", id: bolt.id }]);
        resolveTopOfStack(state);
        expect(state.pendingChoices?.[0].kind).toBe("may-pay");
        applyMayPaySubmit(state, { playerId: "p2", accept: false });
        expect(state.stack.find((s) => s.id === bolt.id)).toBeUndefined();
        expect(state.players[0].hand).toHaveLength(1); // the draw resolved
    });

    it("lets the spell resolve when the controller pays {1}", () => {
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", {
                    manaPool: { W: 0, U: 0, B: 0, R: 3, G: 0, C: 0 },
                }),
            ],
        });
        const bolt = pushSpell(state, lightningBolt.id, "p2", [
            { type: "player", id: "p1" },
        ]);
        pushSpell(state, disrupt.id, "p1", [{ type: "spell", id: bolt.id }]);
        resolveTopOfStack(state);
        applyMayPaySubmit(state, { playerId: "p2", accept: true });
        expect(state.stack.find((s) => s.id === bolt.id)).toBeDefined();
    });
});

describe("Exclude (counter target creature spell, then draw; CR 701.6a / 121.1)", () => {
    it("counters a creature spell and draws a card", () => {
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: [
                        makeInstance(grizzlyBears.id, {
                            id: "top",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                    ],
                }),
                makePlayer("p2"),
            ],
        });
        const bear = pushSpell(state, grizzlyBears.id, "p2");
        pushSpell(state, exclude.id, "p1", [{ type: "spell", id: bear.id }]);
        resolveTopOfStack(state);
        expect(state.stack.find((s) => s.id === bear.id)).toBeUndefined();
        expect(state.players[1].graveyard.map((c) => c.id)).toContain(bear.id);
        expect(state.players[0].hand).toHaveLength(1);
    });
});

describe("Manipulate Fate (search 3, exile, shuffle, then draw; CR 701.23 / 701.13 / 701.24 / 121.1)", () => {
    it("exiles the three found cards, shuffles, and draws", () => {
        const cards = ["a", "b", "c", "d", "e"].map((id) =>
            makeInstance(grizzlyBears.id, {
                id,
                controllerId: "p1",
                ownerId: "p1",
                zone: "library",
            })
        );
        const state = makeState({
            players: [makePlayer("p1", { library: cards }), makePlayer("p2")],
        });
        pushSpell(state, manipulateFate.id, "p1");
        expect(resolveTopOfStack(state)).toBeNull(); // suspends on the search
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("search-library");
        expect(head.count).toBe(3);
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["a", "b", "c"],
        });
        expect(state.players[0].exile.map((c) => c.id).sort()).toEqual([
            "a",
            "b",
            "c",
        ]);
        expect(state.players[0].library).toHaveLength(1); // d/e minus the draw
        expect(state.players[0].hand).toHaveLength(1);
    });
});

describe("Prohibit (counter cheap spells, wider if kicked; CR 702.33 kicker / 701.6a counter)", () => {
    it("unkicked: counters a spell with mana value 2 or less", () => {
        const state = makeState();
        const bear = pushSpell(state, grizzlyBears.id, "p2"); // MV 2
        pushSpell(state, prohibit.id, "p1", [{ type: "spell", id: bear.id }]);
        resolveTopOfStack(state);
        expect(state.stack.find((s) => s.id === bear.id)).toBeUndefined();
    });
});

describe("Repulse (return target creature to hand, then draw; CR 400.7 / 121.1)", () => {
    it("bounces the target and draws a card", () => {
        const bear = makeInstance(grizzlyBears.id, {
            id: "bear",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: [
                        makeInstance(grizzlyBears.id, {
                            id: "top",
                            controllerId: "p1",
                            ownerId: "p1",
                            zone: "library",
                        }),
                    ],
                }),
                makePlayer("p2", { battlefield: [bear] }),
            ],
        });
        pushSpell(state, repulse.id, "p1", [{ type: "permanent", id: "bear" }]);
        resolveTopOfStack(state);
        expect(
            state.players[1].battlefield.find((c) => c.id === "bear")
        ).toBeUndefined();
        expect(state.players[1].hand.map((c) => c.id)).toContain("bear");
        expect(state.players[0].hand).toHaveLength(1);
    });
});

describe("Sapphire Leech (flying + blue spells you cast cost {U} more; CR 702.9 / 601.2f)", () => {
    it("taxes only the controller's own blue spells (Derelor template)", () => {
        const effect = sapphireLeech.staticEffects?.[0];
        expect(effect?.kind).toBe("cost-modifier");
        if (effect?.kind !== "cost-modifier") return;
        expect(effect.costIncrease).toEqual({ U: 1 });
        const leech = makeInstance(sapphireLeech.id, {
            id: "leech",
            controllerId: "p1",
            ownerId: "p1",
        });
        const oppLeech = makeInstance(sapphireLeech.id, {
            id: "opp-leech",
            controllerId: "p2",
            ownerId: "p2",
        });
        const blueBolt = makeInstance(opt.id, {
            id: "spell",
            controllerId: "p1",
            ownerId: "p1",
            zone: "stack",
        });
        expect(effect.appliesToSpell!(blueBolt, STATIC_EFFECT_CTX, leech)).toBe(
            true
        );
        expect(
            effect.appliesToSpell!(blueBolt, STATIC_EFFECT_CTX, oppLeech)
        ).toBe(false);
    });
});

describe("Shimmering Wings (Aura grants flying; {U}: return to hand; CR 702.9 / 400.7)", () => {
    it("returns itself to its owner's hand when activated", () => {
        const bear = makeInstance(grizzlyBears.id, {
            id: "bear",
            controllerId: "p1",
            ownerId: "p1",
        });
        const aura = makeInstance(shimmeringWings.id, {
            id: "aura",
            controllerId: "p1",
            ownerId: "p1",
            attachedTo: "bear",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [bear, aura] }),
                makePlayer("p2"),
            ],
        });
        resolveActivated(state, aura, "shimmering-wings-ability");
        expect(
            state.players[0].battlefield.find((c) => c.id === "aura")
        ).toBeUndefined();
        expect(state.players[0].hand.map((c) => c.id)).toContain("aura");
    });
});

describe("Sky Weaver ({2}: target white or black creature gains flying EOT; CR 611.2a)", () => {
    it("grants flying to a legal white-or-black target", () => {
        const weaver = makeInstance(skyWeaver.id, {
            id: "weaver",
            controllerId: "p1",
            ownerId: "p1",
        });
        // `colorOverride` (CR 613.1d layer 5) makes this fixture GENUINELY
        // white (issue #1853 review) — `colorFilterAny` is now re-checked at
        // resolution too (`isTargetStillLegal`, gre/state.ts), same as at
        // selection, so a green stand-in (Grizzly Bears) would make the
        // ability correctly fizzle instead of granting flying.
        const wight = makeInstance(grizzlyBears.id, {
            id: "target",
            controllerId: "p1",
            ownerId: "p1",
            colorOverride: ["W"],
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [weaver, wight],
                    manaPool: { W: 0, U: 0, B: 0, R: 0, G: 2, C: 0 },
                }),
                makePlayer("p2"),
            ],
        });
        resolveActivated(state, weaver, "sky-weaver-grant-flying", [
            { type: "permanent", id: "target" },
        ]);
        expect(
            state.players[0].battlefield.find((c) => c.id === "target")
                ?.staticAbilities
        ).toContain("flying");
    });
});

describe("Vodalian Merchant (ETB: draw, then discard; CR 603.6a / 121.1 / 701.9)", () => {
    it("draws a card then discards the chosen one", () => {
        const drawn = makeInstance(grizzlyBears.id, {
            id: "drawn",
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        });
        const inHand = makeInstance(grizzlyBears.id, {
            id: "inHand",
            controllerId: "p1",
            ownerId: "p1",
            zone: "hand",
        });
        const merchant = makeInstance(vodalianMerchant.id, {
            id: "merchant",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [merchant],
                    hand: [inHand],
                    library: [drawn],
                }),
                makePlayer("p2"),
            ],
        });
        resolveTrigger(state, merchant, "vodalian-merchant-trigger", {
            type: "PERMANENT_ENTERED",
            instanceId: "merchant",
            controllerId: "p1",
            types: merchant.types,
        });
        expect(state.players[0].hand.map((c) => c.id).sort()).toEqual([
            "drawn",
            "inHand",
        ]);
        const head = state.pendingChoices![0];
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["drawn"],
        });
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["inHand"]);
        expect(state.players[0].graveyard.map((c) => c.id)).toEqual(["drawn"]);
    });
});

describe("Vodalian Serpent (attack restriction + kicked counters; CR 508.1c / 702.33)", () => {
    it("cannot attack when defending player has no Island", () => {
        const serpent = makeInstance(vodalianSerpent.id, {
            id: "serpent",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [serpent] }),
                makePlayer("p2"),
            ],
        });
        const result = validateAttackerEligibility(
            state.players[0].battlefield[0],
            state.players[1].battlefield
        );
        expect(result.eligible).toBe(false);
    });

    it("can attack when defending player controls an Island", () => {
        const serpent = makeInstance(vodalianSerpent.id, {
            id: "serpent",
            controllerId: "p1",
            ownerId: "p1",
        });
        const isle = makeInstance(island.id, {
            id: "isle",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [serpent] }),
                makePlayer("p2", { battlefield: [isle] }),
            ],
        });
        expect(
            validateAttackerEligibility(
                state.players[0].battlefield[0],
                state.players[1].battlefield
            )
        ).toEqual({ eligible: true });
    });

    it("enters with four +1/+1 counters when kicked, nothing on the stack (CR 121.6 / 614.1c)", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        const item = pushSpell(state, vodalianSerpent.id, "p1");
        item.kickerPayments = { kicker: 1 };
        resolveTopOfStack(state);

        const live = state.players[0].battlefield.find(
            (c) => c.id === item.id
        )!;
        expect(live.counters?.["+1/+1"]).toBe(4);
        // A 2/2 printed body is a 6/6 the first instant it is observable…
        expect(getEffectivePower(state, live)).toBe(6);
        expect(getEffectiveToughness(state, live)).toBe(6);
        // …with no stack item for the placement, before or after the trigger
        // scan drains the PERMANENT_ENTERED event.
        expect(state.stack).toEqual([]);
        processPendingActionTriggers(state);
        expect(state.stack).toEqual([]);

        // Wire format — same assertions through the projection.
        const projected = projectPublicState(state, 1, "p2");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === item.id
        )!;
        expect(slim.counters?.["+1/+1"]).toBe(4);
        expect(getEffectivePower(projected, slim)).toBe(6);
        expect(projected.stack).toEqual([]);
    });

    it("enters with no counters when not kicked", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        const item = pushSpell(state, vodalianSerpent.id, "p1");
        resolveTopOfStack(state);
        const live = state.players[0].battlefield.find(
            (c) => c.id === item.id
        )!;
        expect(live.counters?.["+1/+1"]).toBeUndefined();
        expect(getEffectivePower(state, live)).toBe(2);
    });
});

describe("Wash Out (return all permanents of the chosen color; CR 700.2 / 400.7)", () => {
    it("bounces every permanent of the chosen color, leaving others untouched", () => {
        const blueGuy = makeInstance(vodalianMerchant.id, {
            id: "blue1",
            controllerId: "p1",
            ownerId: "p1",
        });
        const greenGuy = makeInstance(grizzlyBears.id, {
            id: "green1",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [blueGuy] }),
                makePlayer("p2", { battlefield: [greenGuy] }),
            ],
        });
        pushSpell(state, washOut.id, "p1");
        expect(resolveTopOfStack(state)).toBeNull(); // suspends on the modal pick
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("option-pick");
        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["G"],
        });
        expect(
            state.players[1].battlefield.find((c) => c.id === "green1")
        ).toBeUndefined();
        expect(state.players[1].hand.map((c) => c.id)).toContain("green1");
        // Blue permanent untouched.
        expect(
            state.players[0].battlefield.find((c) => c.id === "blue1")
        ).toBeDefined();
    });
});

describe("Zanam Djinn (flying; -2/-2 while blue is most common or tied; CR 702.9 / 611.2c)", () => {
    it("is a 5/6 flier at baseline with no other colored permanents", () => {
        const djinn = makeInstance(zanamDjinn.id, {
            id: "djinn",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [djinn] }),
                makePlayer("p2"),
            ],
        });
        // Blue (Zanam Djinn itself) is tied for most common (all others at 0)
        // → the -2/-2 applies.
        expect(getEffectivePower(state, djinn)).toBe(3);
        expect(getEffectiveToughness(state, djinn)).toBe(4);

        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "djinn"
        )!;
        expect(getEffectivePower(projected, slim)).toBe(3);
        expect(getEffectiveToughness(projected, slim)).toBe(4);
    });

    it("is at full strength when another color strictly outnumbers blue", () => {
        const djinn = makeInstance(zanamDjinn.id, {
            id: "djinn",
            controllerId: "p1",
            ownerId: "p1",
        });
        const greenA = makeInstance(grizzlyBears.id, {
            id: "greenA",
            controllerId: "p2",
            ownerId: "p2",
        });
        const greenB = makeInstance(grizzlyBears.id, {
            id: "greenB",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [djinn] }),
                makePlayer("p2", { battlefield: [greenA, greenB] }),
            ],
        });
        expect(getEffectivePower(state, djinn)).toBe(5);
        expect(getEffectiveToughness(state, djinn)).toBe(6);
    });
});

describe("Traveler's Cloak (Aura, as-enters land type, ETB draw, grant landwalk; CR 614.12a / 702.14)", () => {
    // Issue #2672 — the land type is chosen BEFORE the Aura enters (an
    // as-enters replacement, not an ETB trigger), so the landwalk grant is
    // live the moment it is on the battlefield.
    it("chooses the land type before entering; the landwalk is live on entry", () => {
        const bear = makeInstance(grizzlyBears.id, {
            id: "bear",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [bear],
                    library: [makeInstance(grizzlyBears.id, { id: "lib" })],
                }),
                makePlayer("p2"),
            ],
        });
        state.activePlayerId = "p1";
        pushSpell(state, travelersCloak.id, "p1", [
            { type: "permanent", id: "bear" },
        ]);
        resolveTopOfStack(state);

        const head = state.pendingChoices![0];
        expect(head.asEntersKind).toBe("subtypes");
        expect(head.kind).toBe("option-pick");
        // Not on the battlefield, and so no ETB draw on the stack yet.
        expect(
            state.players[0].battlefield.some(
                (c) => c.card.id === travelersCloak.id
            )
        ).toBe(false);
        expect(state.stack).toHaveLength(0);

        submitChoice(state, ["Island"]);
        const cloak = state.players[0].battlefield.find(
            (c) => c.card.id === travelersCloak.id
        )!;
        expect(cloak.attachedTo).toBe("bear");
        expect(cloak.chosenSubtypes).toEqual(["Island"]);
        const bearAfter = state.players[0].battlefield.find(
            (c) => c.id === "bear"
        )!;
        expect(bearAfter.staticAbilities).toContain("islandwalk");
        expect(bearAfter.staticAbilities).not.toContain("forestwalk");
        // CR 603.6a — the ETB draw triggers off the entry that already
        // carries the chosen type.
        expect(state.stack.map((i) => i.triggeredAbilityId)).toEqual([
            "travelers-cloak-draw",
        ]);
    });

    it("grants only the chosen type's landwalk once the choice is stored", () => {
        const bear = makeInstance(grizzlyBears.id, {
            id: "bear",
            controllerId: "p1",
            ownerId: "p1",
        });
        const aura = makeInstance(travelersCloak.id, {
            id: "cloak",
            controllerId: "p1",
            ownerId: "p1",
            attachedTo: "bear",
            chosenSubtypes: ["Forest"],
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [bear, aura] }),
                makePlayer("p2"),
            ],
        });
        const attachedBear = state.players[0].battlefield[0];
        expect(getEffectivePower(state, attachedBear)).toBeDefined();
        // Directly probe the granting predicate: only "forestwalk" applies.
        const forestGrant = travelersCloak.staticEffects!.find(
            (e) => e.kind === "keyword-grant" && e.keyword === "forestwalk"
        );
        const islandGrant = travelersCloak.staticEffects!.find(
            (e) => e.kind === "keyword-grant" && e.keyword === "islandwalk"
        );
        expect(forestGrant?.kind).toBe("keyword-grant");
        expect(islandGrant?.kind).toBe("keyword-grant");
        if (
            forestGrant?.kind === "keyword-grant" &&
            islandGrant?.kind === "keyword-grant"
        ) {
            expect(
                forestGrant.applies(attachedBear, aura, STATIC_EFFECT_CTX)
            ).toBe(true);
            expect(
                islandGrant.applies(attachedBear, aura, STATIC_EFFECT_CTX)
            ).toBe(false);
        }
    });
});

describe("Empress Galina ({U}{U},{T}: gain control of target legendary permanent indefinitely; CR 613.1b)", () => {
    it("takes control of a legendary permanent with no reverting condition", () => {
        const galina = makeInstance(empressGalina.id, {
            id: "galina",
            controllerId: "p1",
            ownerId: "p1",
        });
        // A second copy of a Legendary card (printed supertypes come from the
        // registry via the card id, not an instance override) as the target.
        const legend = makeInstance(empressGalina.id, {
            id: "legend",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [galina],
                    manaPool: { W: 0, U: 2, B: 0, R: 0, G: 0, C: 0 },
                }),
                makePlayer("p2", { battlefield: [legend] }),
            ],
        });
        resolveActivated(state, galina, "empress-galina-steal-legendary", [
            { type: "permanent", id: "legend" },
        ]);
        checkStateBasedActions(state);
        expect(
            state.players[0].battlefield.find((c) => c.id === "legend")
                ?.controllerId
        ).toBe("p1");
        expect(
            state.players[1].battlefield.find((c) => c.id === "legend")
        ).toBeUndefined();

        const projected = projectPublicState(state, 1, "p1");
        expect(
            projected.players[0].battlefield.find((c) => c.id === "legend")
        ).toBeDefined();
    });
});

// ---------------------------------------------------------------------------
// Domain cluster (parent PRD #1063, issue #1066). Collective Restraint's
// dynamic `costPerAttacker` earns the mandatory combat integration test
// (issue #1066 acceptance criteria); Worldly Counsel reuses the already
// per-Op-tested `lookDistribute` + `{ domain: { of } }` combination (a light
// sanity check, not a mandated hand-written test).
// ---------------------------------------------------------------------------

describe("Collective Restraint (CR 508.1c/1g dynamic attack-mana-tax — Domain, issue #1066)", () => {
    it("taxes each attacker {X} where X is the DEFENDING player's (Restraint's controller's) Domain", () => {
        const attacker1 = makeInstance(grizzlyBears.id, {
            id: "atk1",
            controllerId: "p1",
            isAttacking: true,
        });
        const attacker2 = makeInstance(grizzlyBears.id, {
            id: "atk2",
            controllerId: "p1",
            isAttacking: true,
        });
        const restraint = makeInstance(collectiveRestraint.id, {
            id: "restraint",
            controllerId: "p2",
        });
        // p2 (the defender, Collective Restraint's controller) has Domain 3;
        // p1 (the attacker) has none — proving the read is the ENCHANTMENT
        // controller's Domain, not the attacking player's.
        const p2Lands = [plains, island, swamp].map((def, i) =>
            makeInstance(def.id, {
                id: `cr-land-${i}`,
                controllerId: "p2",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [attacker1, attacker2] }),
                makePlayer("p2", {
                    battlefield: [restraint, ...p2Lands],
                }),
            ],
            phase: "DECLARE_ATTACKERS",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            combat: {
                attackerIds: ["atk1", "atk2"],
                blockerAssignments: {},
                confirmed: false,
                blockersConfirmed: false,
            },
        });
        const charges = collectAttackManaTax(state);
        expect(charges).toHaveLength(2);
        for (const charge of charges) {
            expect(charge.controllerId).toBe("p1");
            expect(charge.cost).toEqual({ X: 3 });
        }
    });

    it("scales down to {X:0} (no charge) when the defender has no basic lands", () => {
        const attacker = makeInstance(grizzlyBears.id, {
            id: "atk1",
            controllerId: "p1",
            isAttacking: true,
        });
        const restraint = makeInstance(collectiveRestraint.id, {
            id: "restraint",
            controllerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [attacker] }),
                makePlayer("p2", { battlefield: [restraint] }),
            ],
            phase: "DECLARE_ATTACKERS",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            combat: {
                attackerIds: ["atk1"],
                blockerAssignments: {},
                confirmed: false,
                blockersConfirmed: false,
            },
        });
        const charges = collectAttackManaTax(state);
        expect(charges).toEqual([
            { controllerId: "p1", cost: { X: 0 }, reason: expect.any(String) },
        ]);
    });
});

// The declare-attackers PARKING flow (game.ts, #1053/#1066): confirmAttackers no
// longer silently auto-taps or throws when a mana attack tax is owed — it parks
// the aggregated tax on `combat.pendingAttackManaTax` and the attacking player
// pays it via a prompt (auto-tap or manual land taps). Drives the real
// `beginAttackManaTax` / `tryCommitAttackManaTax` game.ts helpers over GRE
// primitives (the ADR 0000 mutation-replica convention — no convex-test harness).
describe("Collective Restraint — parked mana attack tax (CR 508.1c/1g, #1053/#1066)", () => {
    /** p1 attacks with two Grizzly Bears into p2's Collective Restraint. p2 has
     *  Plains + Island → Domain 2, so the tax is {2}/attacker = {4} total. p1
     *  gets `p1Lands` untapped Islands to pay it. */
    function taxedAttackState(p1Lands: number) {
        const atk1 = makeInstance(grizzlyBears.id, {
            id: "atk1",
            controllerId: "p1",
            ownerId: "p1",
        });
        const atk2 = makeInstance(grizzlyBears.id, {
            id: "atk2",
            controllerId: "p1",
            ownerId: "p1",
        });
        const restraint = makeInstance(collectiveRestraint.id, {
            id: "restraint",
            controllerId: "p2",
            ownerId: "p2",
        });
        const defenderLands = [plains, island].map((def, i) =>
            makeInstance(def.id, {
                id: `def-land-${i}`,
                controllerId: "p2",
                ownerId: "p2",
            })
        );
        const attackerLands = Array.from({ length: p1Lands }, (_, i) =>
            makeInstance(island.id, {
                id: `p1-land-${i}`,
                controllerId: "p1",
                ownerId: "p1",
            })
        );
        return makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [atk1, atk2, ...attackerLands],
                }),
                makePlayer("p2", {
                    battlefield: [restraint, ...defenderLands],
                }),
            ],
            phase: "DECLARE_ATTACKERS",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            combat: {
                attackerIds: ["atk1", "atk2"],
                blockerAssignments: {},
                confirmed: false,
                blockersConfirmed: false,
            },
        });
    }

    it("parks the tax instead of throwing (the reported bug)", () => {
        const state = taxedAttackState(4);
        let parked: boolean | undefined;
        expect(() => {
            parked = beginAttackManaTax(state);
        }).not.toThrow();
        expect(parked).toBe(true);
        const pending = state.combat!.pendingAttackManaTax;
        expect(pending).toBeDefined();
        expect(pending!.playerId).toBe("p1");
        // Domain 2 × 2 attackers = {4} generic.
        expect(pending!.cost).toEqual({ generic: 4 });
        // The declaration is NOT finalized while the tax is unpaid.
        expect(state.combat!.confirmed).toBe(false);
    });

    it("does not park when Domain is 0 (a free attack)", () => {
        const atk = makeInstance(grizzlyBears.id, {
            id: "atk1",
            controllerId: "p1",
            ownerId: "p1",
        });
        const restraint = makeInstance(collectiveRestraint.id, {
            id: "restraint",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [atk] }),
                makePlayer("p2", { battlefield: [restraint] }),
            ],
            phase: "DECLARE_ATTACKERS",
            activePlayerId: "p1",
            priorityPlayerId: "p1",
            combat: {
                attackerIds: ["atk1"],
                blockerAssignments: {},
                confirmed: false,
                blockersConfirmed: false,
            },
        });
        expect(beginAttackManaTax(state)).toBe(false);
        expect(state.combat!.pendingAttackManaTax).toBeUndefined();
    });

    it("finalizes the declaration once the tax is fully paid", () => {
        const state = taxedAttackState(4);
        beginAttackManaTax(state);
        const p1 = state.players[0];
        const pending = state.combat!.pendingAttackManaTax!;
        // Pay {4} by tapping all four Islands into the tax (the auto-tap / manual
        // land-tap path both funnel through tapSourceIntoPayment).
        for (let i = 0; i < 4; i++) {
            const land = p1.battlefield.find((c) => c.id === `p1-land-${i}`)!;
            tapSourceIntoPayment(
                state,
                p1,
                land,
                undefined,
                pending.tappedLandIds
            );
        }
        const committed = tryCommitAttackManaTax(state);
        expect(committed).toBe(true);
        expect(state.combat!.pendingAttackManaTax).toBeUndefined();
        expect(state.combat!.confirmed).toBe(true);
        // finalize ran: the attackers are now marked attacking.
        expect(p1.battlefield.find((c) => c.id === "atk1")!.isAttacking).toBe(
            true
        );
        expect(p1.battlefield.find((c) => c.id === "atk2")!.isAttacking).toBe(
            true
        );
    });

    it("keeps the tax parked on a partial payment (banner stays up)", () => {
        const state = taxedAttackState(4);
        beginAttackManaTax(state);
        const p1 = state.players[0];
        const pending = state.combat!.pendingAttackManaTax!;
        // Only {2} of {4} paid — the cost is not covered.
        for (let i = 0; i < 2; i++) {
            const land = p1.battlefield.find((c) => c.id === `p1-land-${i}`)!;
            tapSourceIntoPayment(
                state,
                p1,
                land,
                undefined,
                pending.tappedLandIds
            );
        }
        expect(tryCommitAttackManaTax(state)).toBe(false);
        expect(state.combat!.pendingAttackManaTax).toBeDefined();
        expect(state.combat!.confirmed).toBe(false);
    });

    it("survives the wire projection so the client can render the banner", () => {
        const state = taxedAttackState(4);
        beginAttackManaTax(state);
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.combat?.pendingAttackManaTax).toEqual(
            state.combat!.pendingAttackManaTax
        );
    });
});

describe("Worldly Counsel (CR 401.4 dig-to-hand — Domain, issue #1066)", () => {
    it("looks at the top Domain cards and keeps one", () => {
        const libCards = ["wc-a", "wc-b", "wc-c"].map((id) =>
            makeInstance(opt.id, { id, controllerId: "p1", zone: "library" })
        );
        const lands = [plains, island].map((def, i) =>
            makeInstance(def.id, {
                id: `wc-land-${i}`,
                controllerId: "p1",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", {
                    library: libCards,
                    battlefield: lands,
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, worldlyCounsel.id, "p1");
        expect(resolveTopOfStack(state)).toBeNull(); // suspended on look-distribute
        const head = state.pendingChoices![0];
        // Domain is 2 — exactly the top two library cards are looked at.
        expect(head.candidateIds).toEqual(["wc-a", "wc-b"]);
        applyPendingChoiceSubmit(state, {
            playerId: head.playerId,
            stackItemId: head.stackItemId,
            step: head.step,
            choiceId: head.choiceId,
            cardInstanceIds: ["wc-a"],
        });
        expect(state.players[0].hand.some((c) => c.id === "wc-a")).toBe(true);
        expect(state.players[0].library.some((c) => c.id === "wc-b")).toBe(
            true
        );
    });
});

describe("Fact or Fiction (CR 701.20 reveal, ADR 0053 pile division, issue #1067)", () => {
    it("reveals the top 5, an opponent divides, and the caster's chosen pile goes to hand while the other goes to the graveyard", () => {
        const libCards = ["ff-1", "ff-2", "ff-3", "ff-4", "ff-5"].map((id) =>
            makeInstance(opt.id, {
                id,
                controllerId: "p1",
                ownerId: "p1",
                zone: "library",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { library: libCards }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, factOrFiction.id, "p1");
        expect(resolveTopOfStack(state)).toBeNull(); // suspended on divide-piles

        const divide = state.pendingChoices![0];
        expect(divide.kind).toBe("divide-piles");
        expect(divide.playerId).toBe("p2"); // an opponent divides
        expect(divide.zone).toBe("library");
        expect(divide.candidateIds).toEqual([
            "ff-1",
            "ff-2",
            "ff-3",
            "ff-4",
            "ff-5",
        ]);
        // CR 701.20 — revealed to all players, not just the divider.
        expect(state.players[0].library[0].knownTo).toContain("p2");

        applyPendingChoiceSubmit(state, {
            playerId: "p2",
            stackItemId: divide.stackItemId,
            step: divide.step,
            choiceId: divide.choiceId,
            cardInstanceIds: ["ff-1", "ff-2"],
        });

        const pick = state.pendingChoices![0];
        expect(pick.kind).toBe("pick-pile");
        expect(pick.playerId).toBe("p1"); // the caster chooses
        expect(pick.pileA).toEqual(["ff-1", "ff-2"]);
        expect(pick.pileB).toEqual(["ff-3", "ff-4", "ff-5"]);

        applyPendingChoiceSubmit(state, {
            playerId: "p1",
            stackItemId: pick.stackItemId,
            step: pick.step,
            choiceId: pick.choiceId,
            cardInstanceIds: ["A"],
        });

        expect(state.players[0].hand.map((c) => c.id).sort()).toEqual([
            "ff-1",
            "ff-2",
        ]);
        // The graveyard also holds the resolved instant itself (CR 608.2k) —
        // assert containment, not exact equality.
        const graveyardIds = state.players[0].graveyard.map((c) => c.id);
        expect(graveyardIds).toContain("ff-3");
        expect(graveyardIds).toContain("ff-4");
        expect(graveyardIds).toContain("ff-5");
    });

    it("reveals fewer than 5 when the library is short (CR 608.2b)", () => {
        const libCards = ["short-1", "short-2"].map((id) =>
            makeInstance(opt.id, {
                id,
                controllerId: "p1",
                ownerId: "p1",
                zone: "library",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { library: libCards }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, factOrFiction.id, "p1");
        resolveTopOfStack(state);
        const divide = state.pendingChoices![0];
        expect(divide.candidateIds).toEqual(["short-1", "short-2"]);
    });

    it("survives the wire projection for both viewers (public reveal, CR 701.20)", () => {
        const libCards = ["wf-1", "wf-2"].map((id) =>
            makeInstance(opt.id, {
                id,
                controllerId: "p1",
                ownerId: "p1",
                zone: "library",
            })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { library: libCards }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, factOrFiction.id, "p1");
        resolveTopOfStack(state);
        // Both viewers see the two revealed cards face-up in the sparse
        // library projection (ADR 0026 — knownTo drives the wire, not who
        // the divider/chooser is).
        const projectedForP2 = projectPublicState(state, 1, "p2");
        const knownP2 = (
            projectedForP2.players[0].library as {
                known: { index: number; card: { id: string } }[];
            }
        ).known;
        expect(knownP2.map((k) => k.card.id).sort()).toEqual(["wf-1", "wf-2"]);
    });
});

// ─────────────────────────────────────────────────────────────────────────
// Issue #1083 slice — the setColor / setSubtype / manaValueEquals /
// forEach{set:"targets"} Op tests live in the interpreter's own per-Op suite
// (convex/gre/effects/__tests__/interpreter.test.ts, the "new Op earns its
// own permanent test" regime). The cards below get a light golden-path test
// each — matching this file's own established convention for every
// optionChoice/choice/forEach card in the free tranche — plus a full
// hand-written GRE test for Metathran Transport / Well-Laid Plans, whose
// `staticEffects[]` / `replacementEffects[]` shapes fall outside the DSL
// smoke sweep entirely (the project's testing convention mandates a
// hand-written test for those regardless of DSL status).
// ─────────────────────────────────────────────────────────────────────────

describe("Blind Seer (CR 613.1e setColor via optionChoice, issue #1083)", () => {
    it("sets a target permanent's color to the chosen mode", () => {
        const seer = makeInstance(blindSeer.id, {
            id: "seer1",
            controllerId: "p1",
            ownerId: "p1",
        });
        const bear = makeInstance(grizzlyBears.id, {
            id: "seerBear",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [seer] }),
                makePlayer("p2", { battlefield: [bear] }),
            ],
        });
        resolveActivated(state, seer, "blind-seer-color", [
            { type: "permanent", id: "seerBear" },
        ]);
        submitChoice(state, ["B"]);
        expect(
            state.players[1].battlefield.find((c) => c.id === "seerBear")
                ?.colorOverride
        ).toEqual(["B"]);
    });
});

describe("Rainbow Crow (CR 613.1e self setColor via optionChoice, issue #1083)", () => {
    it("sets its own color to the chosen mode", () => {
        const crow = makeInstance(rainbowCrow.id, {
            id: "crow1",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [crow] }),
                makePlayer("p2"),
            ],
        });
        resolveActivated(state, crow, "rainbow-crow-ability");
        submitChoice(state, ["G"]);
        expect(
            state.players[0].battlefield.find((c) => c.id === "crow1")
                ?.colorOverride
        ).toEqual(["G"]);
    });
});

describe("Tidal Visionary (CR 613.1e setColor via optionChoice, issue #1083)", () => {
    it("sets a target creature's color to the chosen mode", () => {
        const visionary = makeInstance(tidalVisionary.id, {
            id: "visionary1",
            controllerId: "p1",
            ownerId: "p1",
        });
        const bear = makeInstance(grizzlyBears.id, {
            id: "visionaryBear",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [visionary, bear] }),
                makePlayer("p2"),
            ],
        });
        resolveActivated(state, visionary, "tidal-visionary-color", [
            { type: "permanent", id: "visionaryBear" },
        ]);
        submitChoice(state, ["W"]);
        expect(
            state.players[0].battlefield.find((c) => c.id === "visionaryBear")
                ?.colorOverride
        ).toEqual(["W"]);
    });
});

describe("Metathran Transport (CR 509.1b block restriction + CR 613.1e setColor, issue #1083)", () => {
    it("can't be blocked by blue creatures, but can by non-blue creatures", () => {
        // `staticAbilities: []` overrides away the printed flying keyword —
        // isolates the CR 509.1b color block-restriction under test from the
        // UNRELATED CR 702.9b flying-blocker restriction (Metathran Transport
        // is also a flier, which would independently reject a non-flying,
        // non-reach blocker regardless of color).
        const transport = makeInstance(metathranTransport.id, {
            id: "transport1",
            controllerId: "p1",
            ownerId: "p1",
            isAttacking: true,
            staticAbilities: [],
        });
        const blueBlocker = makeInstance(vodalianSerpent.id, {
            id: "blueBlocker",
            controllerId: "p2",
            ownerId: "p2",
        });
        const greenBlocker = makeInstance(grizzlyBears.id, {
            id: "greenBlocker",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [transport] }),
                makePlayer("p2", {
                    battlefield: [blueBlocker, greenBlocker],
                }),
            ],
        });
        expect(
            validateBlockerEligibility(
                transport,
                blueBlocker,
                [blueBlocker, greenBlocker],
                state
            ).eligible
        ).toBe(false);
        expect(
            validateBlockerEligibility(
                transport,
                greenBlocker,
                [blueBlocker, greenBlocker],
                state
            ).eligible
        ).toBe(true);
    });

    it("reads the EFFECTIVE color (layer 5) — a setColor'd creature becomes an illegal blocker", () => {
        // Same `staticAbilities: []` isolation as above.
        const transport = makeInstance(metathranTransport.id, {
            id: "transport2",
            controllerId: "p1",
            ownerId: "p1",
            isAttacking: true,
            staticAbilities: [],
        });
        // A green creature is a legal blocker UNTIL Metathran Transport's own
        // activated ability makes it blue.
        const bear = makeInstance(grizzlyBears.id, {
            id: "recoloredBear",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [transport] }),
                makePlayer("p2", { battlefield: [bear] }),
            ],
        });
        expect(
            validateBlockerEligibility(transport, bear, [bear], state).eligible
        ).toBe(true);
        resolveActivated(state, transport, "metathran-transport-color", [
            { type: "permanent", id: "recoloredBear" },
        ]);
        const recolored = state.players[1].battlefield.find(
            (c) => c.id === "recoloredBear"
        )!;
        expect(recolored.colorOverride).toEqual(["U"]);
        expect(
            validateBlockerEligibility(transport, recolored, [recolored], state)
                .eligible
        ).toBe(false);
    });
});

describe("Dream Thrush (CR 305.7 setSubtype via optionChoice, issue #1083)", () => {
    it("changes a target land's subtype to the chosen basic land type", () => {
        const thrush = makeInstance(dreamThrush.id, {
            id: "thrush1",
            controllerId: "p1",
            ownerId: "p1",
            isSummoningSick: false,
        });
        const targetLand = makeInstance(swamp.id, {
            id: "thrushSwamp",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [thrush] }),
                makePlayer("p2", { battlefield: [targetLand] }),
            ],
        });
        resolveActivated(state, thrush, "dream-thrush-ability", [
            { type: "permanent", id: "thrushSwamp" },
        ]);
        submitChoice(state, ["Island"]);
        expect(
            state.players[1].battlefield.find((c) => c.id === "thrushSwamp")
                ?.subtypes
        ).toEqual(["Island"]);
    });
});

describe("Metathran Aerostat (manaValueEquals + moveZone + picksNonEmpty, issue #1083)", () => {
    it("puts a hand creature with mana value X onto the battlefield and returns itself to hand", () => {
        const aerostat = makeInstance(metathranAerostat.id, {
            id: "aerostat1",
            controllerId: "p1",
            ownerId: "p1",
            isSummoningSick: false,
        });
        const handCreature = makeInstance(grizzlyBears.id, {
            id: "handBear",
            controllerId: "p1",
            ownerId: "p1",
            zone: "hand",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [aerostat],
                    hand: [handCreature],
                }),
                makePlayer("p2"),
            ],
        });
        const item = state.players[0].battlefield[0];
        state.stack.push({
            ...item,
            zone: "stack",
            castById: "p1",
            abilityId: "metathran-aerostat-swap",
            targets: [],
            chosenX: 2, // Grizzly Bears is mana value 2 ({X:1,G:1} = 1+1).
        });
        resolveTopOfStack(state);
        submitChoice(state, ["handBear"]);
        expect(
            state.players[0].battlefield.some((c) => c.id === "handBear")
        ).toBe(true);
        // "If you do, return this creature to its owner's hand."
        expect(state.players[0].hand.some((c) => c.id === "aerostat1")).toBe(
            true
        );
        expect(
            state.players[0].battlefield.some((c) => c.id === "aerostat1")
        ).toBe(false);
    });

    it("declining the swap leaves both permanents in place", () => {
        const aerostat = makeInstance(metathranAerostat.id, {
            id: "aerostat2",
            controllerId: "p1",
            ownerId: "p1",
            isSummoningSick: false,
        });
        const handCreature = makeInstance(grizzlyBears.id, {
            id: "handBearDecline",
            controllerId: "p1",
            ownerId: "p1",
            zone: "hand",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [aerostat],
                    hand: [handCreature],
                }),
                makePlayer("p2"),
            ],
        });
        const item = state.players[0].battlefield[0];
        state.stack.push({
            ...item,
            zone: "stack",
            castById: "p1",
            abilityId: "metathran-aerostat-swap",
            targets: [],
            chosenX: 2,
        });
        resolveTopOfStack(state);
        submitChoice(state, []);
        expect(
            state.players[0].battlefield.some((c) => c.id === "aerostat2")
        ).toBe(true);
        expect(
            state.players[0].hand.some((c) => c.id === "handBearDecline")
        ).toBe(true);
    });
});

describe("Sway of Illusion (shared setColor via forEach{set:targets} + draw, issue #1083)", () => {
    it("sets EVERY targeted creature to the SAME chosen color, then draws a card", () => {
        const bear1 = makeInstance(grizzlyBears.id, {
            id: "swayTestBear1",
            controllerId: "p1",
            ownerId: "p1",
        });
        const bear2 = makeInstance(grizzlyBears.id, {
            id: "swayTestBear2",
            controllerId: "p1",
            ownerId: "p1",
        });
        const libCard = makeInstance(opt.id, {
            id: "swayLib1",
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [bear1, bear2],
                    library: [libCard],
                }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, swayOfIllusion.id, "p1", [
            { type: "permanent", id: "swayTestBear1" },
            { type: "permanent", id: "swayTestBear2" },
        ]);
        resolveTopOfStack(state);
        submitChoice(state, ["R"]);
        expect(
            state.players[0].battlefield.find((c) => c.id === "swayTestBear1")
                ?.colorOverride
        ).toEqual(["R"]);
        expect(
            state.players[0].battlefield.find((c) => c.id === "swayTestBear2")
                ?.colorOverride
        ).toEqual(["R"]);
        expect(state.players[0].hand.map((c) => c.id)).toContain("swayLib1");
    });

    it("casting it targeting zero creatures still draws a card (issue-linked ruling)", () => {
        const libCard = makeInstance(opt.id, {
            id: "swayLib2",
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { library: [libCard] }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, swayOfIllusion.id, "p1", []);
        resolveTopOfStack(state);
        // Even with zero targets, the color choice is still prompted (the
        // engine doesn't know in advance the forEach body will be empty) —
        // then the forEach runs zero iterations and the draw still happens.
        submitChoice(state, ["R"]);
        expect(state.players[0].hand.map((c) => c.id)).toContain("swayLib2");
    });
});

describe("Well-Laid Plans (CR 615 shared-color damage prevention, issue #1083)", () => {
    it("prevents damage between two creatures that share a color", () => {
        const plansEnchantment = makeInstance(wellLaidPlans.id, {
            id: "plans1",
            controllerId: "p1",
            ownerId: "p1",
        });
        const blueSource = makeInstance(vodalianSerpent.id, {
            id: "plansBlueSource",
            controllerId: "p1",
            ownerId: "p1",
        });
        const blueTarget = makeInstance(vodalianMerchant.id, {
            id: "plansBlueTarget",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [plansEnchantment, blueSource],
                }),
                makePlayer("p2", { battlefield: [blueTarget] }),
            ],
        });
        const res = runDamageReplacement(
            state,
            "plansBlueSource",
            "p1",
            { type: "permanent", id: "plansBlueTarget" },
            3,
            false
        );
        expect(res).toBeNull(); // prevented (consumed)
    });

    it("does NOT prevent damage between creatures of different colors", () => {
        const plansEnchantment = makeInstance(wellLaidPlans.id, {
            id: "plans2",
            controllerId: "p1",
            ownerId: "p1",
        });
        const blueSource = makeInstance(vodalianSerpent.id, {
            id: "plansDiffBlue",
            controllerId: "p1",
            ownerId: "p1",
        });
        const greenTarget = makeInstance(grizzlyBears.id, {
            id: "plansDiffGreen",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [plansEnchantment, blueSource],
                }),
                makePlayer("p2", { battlefield: [greenTarget] }),
            ],
        });
        const res = runDamageReplacement(
            state,
            "plansDiffBlue",
            "p1",
            { type: "permanent", id: "plansDiffGreen" },
            3,
            false
        );
        expect(res).not.toBeNull();
        expect(res?.amount).toBe(3);
    });

    it("does NOT prevent same-color damage from a NONCREATURE source (CR 208.2 'by another creature')", () => {
        const plansEnchantment = makeInstance(wellLaidPlans.id, {
            id: "plans3",
            controllerId: "p1",
            ownerId: "p1",
        });
        // A blue, NONCREATURE permanent source (Collective Restraint is an
        // Enchantment) — shares blue with the target, but is never "another
        // creature" (CR 208.2), so the source-type gate fails and damage
        // proceeds unprevented.
        const noncreatureSource = makeInstance(collectiveRestraint.id, {
            id: "plansNoncreatureSource",
            controllerId: "p1",
            ownerId: "p1",
        });
        const blueTarget = makeInstance(vodalianMerchant.id, {
            id: "plansNoncreatureTarget",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [plansEnchantment, noncreatureSource],
                }),
                makePlayer("p2", { battlefield: [blueTarget] }),
            ],
        });
        const res = runDamageReplacement(
            state,
            "plansNoncreatureSource",
            "p1",
            { type: "permanent", id: "plansNoncreatureTarget" },
            3,
            false
        );
        expect(res).not.toBeNull();
        expect(res?.amount).toBe(3);
    });
});

// Faerie Squadron exercises the kicker → entersWith-counters →
// wasKicked-gated keyword-grant chain — the exact Pouncing Kavu template
// (inv/red.cards.ts, issue #1716), corrected onto this card in place of the old
// marker's (wrong) `grantAbility`-on-a-conditional-ETB-trigger sketch (issue
// #2761): that shape would reopen a stack window where the creature is on
// the battlefield without flying before a trigger resolves, exactly the bug
// `entersWith.counters` exists to avoid for the counters half.
describe("Faerie Squadron (Kicker → two +1/+1 counters + flying; CR 702.33 / 122.1 / 702.9, issue #2761)", () => {
    function enterKicked(kicked: boolean): GameState {
        const state = makeState();
        const item = pushSpell(state, faerieSquadron.id, "p1");
        if (kicked) item.kickerPayments = { kicker: 1 };
        resolveTopOfStack(state);
        return state;
    }

    it("kicked: enters with two +1/+1 counters and flying", () => {
        const state = enterKicked(true);
        const squadron = state.players[0].battlefield.find(
            (c) => c.card.id === faerieSquadron.id
        )!;
        expect(squadron.counters?.["+1/+1"]).toBe(2);
        expect(squadron.wasKicked).toBe(true);
        expect(squadron.staticAbilities).toContain("flying");
    });

    it("not kicked: no counters, no flying, wasKicked unset", () => {
        const state = enterKicked(false);
        const squadron = state.players[0].battlefield.find(
            (c) => c.card.id === faerieSquadron.id
        )!;
        expect(squadron.counters?.["+1/+1"] ?? 0).toBe(0);
        expect(squadron.wasKicked).toBeUndefined();
        expect(squadron.staticAbilities).not.toContain("flying");
    });

    // Revert-sensitive regression: gating the grant on the +1/+1 counter
    // COUNT rather than `wasKicked` would let an unrelated pump spell forge
    // flying on a never-kicked Squadron.
    it("(regression) unkicked, later pumped to 2+ +1/+1 counters externally: still does not gain flying", () => {
        const state = enterKicked(false);
        const squadron = state.players[0].battlefield.find(
            (c) => c.card.id === faerieSquadron.id
        )!;
        expect(squadron.staticAbilities).not.toContain("flying");
        squadron.counters = { "+1/+1": 2 };
        stopApplyingStaticEffects(state, squadron);
        beginApplyingStaticEffects(state, squadron);
        expect(squadron.staticAbilities).not.toContain("flying");
    });

    it("wire format: flying survives projection", () => {
        const state = enterKicked(true);
        const squadron = state.players[0].battlefield.find(
            (c) => c.card.id === faerieSquadron.id
        )!;
        const projected = projectPublicState(state, 1, "p1");
        const slimSquadron = projected.players[0].battlefield.find(
            (c) => c.id === squadron.id
        )!;
        expect(slimSquadron.staticAbilities).toContain("flying");
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Teferi's Response — "Counter target spell or ability an opponent controls
// that targets a land you control. If a permanent's ability is countered this
// way, destroy that permanent. Draw two cards." (issue #2708)
//
// Two general pieces meet here and each is proven on BOTH sides of its own
// contract:
//
//   `spellTargetsPermanentFilter` (CR 115.2 / 109.2) — the CONJUNCTIVE
//   targeted-permanent clause. The must-NOT rows are the point: a candidate
//   targeting a land an OPPONENT controls, and one targeting a permanent you
//   control that is not a land, each satisfy exactly ONE clause and must be
//   rejected. Two independent filter keys would have admitted both (the
//   registry runs each key on its own), which is why the clause is one key
//   over one witness. Offered set (`getLegalTargets`) and accepted set
//   (`applyOneTargetSelection`, the `selectTarget` mutation's own body) are
//   swept against each other, ADR 0068's whole point.
//
//   `counter.bindSource` (CR 113.7a / 701.6a) — the countered ABILITY's source
//   permanent. A countered SPELL binds nothing, so the same three-Op script
//   destroys a permanent in the ability case and destroys nothing in the spell
//   case, with no `if` construct: the oracle's condition IS the unwritten
//   binding.
// ─────────────────────────────────────────────────────────────────────────────

const teferisResponse = getDefinition("f3bb2df8-c559-4a34-83b0-d48fbc694cc8");
const stoneRainDef = getDefinition("57ff74cb-a2ed-4123-ac42-f72f9820049e");
const islandDef = getDefinition("90a57c0e-fa61-45ef-955d-d296403967d5");
const grizzlyBearsDef = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");

describe("Teferi's Response (issue #2708)", () => {
    const REQ = teferisResponse.targetRequirement!;

    /** p1 casts Teferi's Response. p1 owns "myLand" and "myBear"; p2 owns
     *  "theirLand" and the Icy Manipulator whose ability does the targeting. */
    function board(): GameState {
        return makeState({
            players: [
                makePlayer("p1", {
                    life: 20,
                    library: [
                        makeInstance(islandDef.id, {
                            id: "lib1",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                        makeInstance(islandDef.id, {
                            id: "lib2",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                        makeInstance(islandDef.id, {
                            id: "lib3",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ],
                    battlefield: [
                        makeInstance(islandDef.id, {
                            id: "myLand",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                        makeInstance(grizzlyBearsDef.id, {
                            id: "myBear",
                            controllerId: "p1",
                            ownerId: "p1",
                        }),
                    ],
                }),
                makePlayer("p2", {
                    life: 20,
                    battlefield: [
                        makeInstance(islandDef.id, {
                            id: "theirLand",
                            controllerId: "p2",
                            ownerId: "p2",
                        }),
                        makeInstance("29dc1596-a2e7-4d60-9f99-89babaef8a06", {
                            id: "icy",
                            controllerId: "p2",
                            ownerId: "p2",
                        }),
                        // A SECOND manipulator: an activated ability's stack
                        // item is a clone of its source, so its item id IS the
                        // source id — two activations of the SAME permanent
                        // would collide in the sweep below.
                        makeInstance("29dc1596-a2e7-4d60-9f99-89babaef8a06", {
                            id: "icy2",
                            controllerId: "p2",
                            ownerId: "p2",
                        }),
                    ],
                }),
            ],
        });
    }

    /** Pushes p2's Icy Manipulator activation WITHOUT resolving it — the same
     *  stack-item shape `buildActivatedAbilityStackItem` produces (a clone of
     *  the source, so the item id IS the source permanent's id, CR 113.7a). */
    function pushIcyActivation(
        state: GameState,
        targetLandId: string,
        sourceId = "icy"
    ): StackItem {
        const source = state.players[1].battlefield.find(
            (c) => c.id === sourceId
        )!;
        // The REAL builder, not a hand-rolled literal: the whole
        // `abilitySourcePermanentId === item.id` claim rests on its shape
        // (a `structuredClone` of the source, keeping its id), so a test that
        // re-wrote that shape by hand would prove nothing about it.
        const item = buildActivatedAbilityStackItem(source, {
            castById: "p2",
            abilityId: "icy-manipulator-ability",
            targets: [{ type: "permanent", id: targetLandId }],
        });
        state.stack.push(item);
        return item;
    }

    const offered = (state: GameState) =>
        getLegalTargets(state, REQ, NO_TARGETING_SOURCE, "p1").map((t) => t.id);

    /** The REAL accepted-set path (`selectTarget`'s own body). */
    function accepts(state: GameState, stackItemId: string): boolean {
        const probe: GameState = {
            ...state,
            pendingTarget: {
                playerId: "p1",
                cardInstanceId: "teferis-response-source",
                targetType: REQ.type,
                // Open-ended max so a successful pick does not auto-finalize
                // into the cast-commit path this probe never seeds.
                count: { min: 1, max: 2 },
                selected: [],
                ...pendingTargetFiltersFromRequirement(REQ, undefined),
            },
        };
        try {
            applyOneTargetSelection(probe, "p1", {
                targetType: "spell",
                targetId: stackItemId,
            });
            return true;
        } catch {
            return false;
        }
    }

    // ── The targeted-permanent clause (CR 115.2 / 109.2)

    it("OFFERS an opponent's ability that targets a land you control", () => {
        const state = board();
        const icyAbility = pushIcyActivation(state, "myLand");
        expect(offered(state)).toContain(icyAbility.id);
    });

    it("OFFERS an opponent's SPELL that targets a land you control (spellStackKind: any)", () => {
        const state = board();
        const rain = pushSpell(state, stoneRainDef.id, "p2", [
            { type: "permanent", id: "myLand" },
        ]);
        expect(offered(state)).toContain(rain.id);
    });

    it("does NOT offer a spell targeting a land an OPPONENT controls (the controller clause alone)", () => {
        const state = board();
        const rain = pushSpell(state, stoneRainDef.id, "p2", [
            { type: "permanent", id: "theirLand" },
        ]);
        expect(offered(state)).not.toContain(rain.id);
    });

    it("does NOT offer an ability targeting a NON-land permanent you control (the type clause alone)", () => {
        const state = board();
        const icyAbility = pushIcyActivation(state, "myBear");
        expect(offered(state)).not.toContain(icyAbility.id);
    });

    it("does NOT offer YOUR OWN spell that targets your land (CR 109.4 — an opponent must control it)", () => {
        const state = board();
        const rain = pushSpell(state, stoneRainDef.id, "p1", [
            { type: "permanent", id: "myLand" },
        ]);
        expect(offered(state)).not.toContain(rain.id);
    });

    it("stops offering a candidate whose land target LEFT the battlefield (CR 608.2b)", () => {
        const state = board();
        const rain = pushSpell(state, stoneRainDef.id, "p2", [
            { type: "permanent", id: "myLand" },
        ]);
        expect(offered(state)).toContain(rain.id);
        state.players[0].battlefield = state.players[0].battlefield.filter(
            (c) => c.id !== "myLand"
        );
        expect(offered(state)).not.toContain(rain.id);
    });

    it("offered set and accepted set are IDENTICAL over every candidate (ADR 0068)", () => {
        const state = board();
        const good = pushIcyActivation(state, "myLand");
        const goodSpell = pushSpell(state, stoneRainDef.id, "p2", [
            { type: "permanent", id: "myLand" },
        ]);
        const wrongController = pushSpell(state, stoneRainDef.id, "p2", [
            { type: "permanent", id: "theirLand" },
        ]);
        const wrongType = pushIcyActivation(state, "myBear", "icy2");
        const mine = pushSpell(state, stoneRainDef.id, "p1", [
            { type: "permanent", id: "myLand" },
        ]);

        const offeredIds = offered(state);
        for (const item of [
            good,
            goodSpell,
            wrongController,
            wrongType,
            mine,
        ]) {
            expect(accepts(state, item.id)).toBe(offeredIds.includes(item.id));
        }
        expect(offeredIds).toEqual(
            expect.arrayContaining([good.id, goodSpell.id])
        );
        expect(offeredIds).not.toContain(wrongController.id);
        expect(offeredIds).not.toContain(wrongType.id);
        expect(offeredIds).not.toContain(mine.id);
    });

    // ── Resolution: counter + the conditional destroy + the two cards

    /** Casts Teferi's Response at the top of the stack and resolves it. */
    function resolveResponse(state: GameState, targetStackItemId: string) {
        pushSpell(state, teferisResponse.id, "p1", [
            { type: "spell", id: targetStackItemId },
        ]);
        resolveTopOfStack(state);
    }

    it("counters an ABILITY and DESTROYS its source permanent (CR 701.6a + 113.7a)", () => {
        const state = board();
        const icyAbility = pushIcyActivation(state, "myLand");
        resolveResponse(state, icyAbility.id);

        expect(state.stack.map((s) => s.id)).not.toContain(icyAbility.id);
        expect(state.players[1].battlefield.map((c) => c.id)).not.toContain(
            "icy"
        );
        expect(state.players[1].graveyard.map((c) => c.id)).toContain("icy");
        expect(state.players[0].hand).toHaveLength(2);
    });

    it("counters a SPELL and destroys NOTHING — the unwritten binding IS the oracle's 'if'", () => {
        const state = board();
        const rain = pushSpell(state, stoneRainDef.id, "p2", [
            { type: "permanent", id: "myLand" },
        ]);
        resolveResponse(state, rain.id);

        expect(state.stack.map((s) => s.id)).not.toContain(rain.id);
        expect(state.players[1].graveyard.map((c) => c.card.id)).toContain(
            stoneRainDef.id
        );
        // Every permanent still standing: no collateral destroy.
        expect(state.players[1].battlefield.map((c) => c.id).sort()).toEqual([
            "icy",
            "icy2",
            "theirLand",
        ]);
        expect(state.players[0].battlefield.map((c) => c.id).sort()).toEqual([
            "myBear",
            "myLand",
        ]);
        expect(state.players[0].hand).toHaveLength(2);
    });

    it("does not resolve at all once its only target has LEFT the stack — no destroy, no draw (CR 608.2b)", () => {
        const state = board();
        const icyAbility = pushIcyActivation(state, "myLand");
        pushSpell(state, teferisResponse.id, "p1", [
            { type: "spell", id: icyAbility.id },
        ]);
        // The ability resolves (or is otherwise removed) before the Response
        // does: every instance of "target" is now illegal, so the Response is
        // removed from the stack and NONE of its three Ops runs — the draw is
        // a separate SENTENCE, not a separate spell.
        state.stack = state.stack.filter((s) => s.id !== icyAbility.id);
        resolveTopOfStack(state);

        expect(state.players[0].hand).toHaveLength(0);
        expect(state.players[1].battlefield.map((c) => c.id)).toContain("icy");
    });

    // The ability gate is what makes "a countered SPELL binds nothing" TRUE
    // rather than merely true-so-far: in a real game a spell on the stack is
    // never also on a battlefield, so the binding's battlefield re-check hides
    // the gate. This state constructs exactly that collision — a countered
    // SPELL whose stack-item id matches a permanent — so the only thing that
    // can reject it is the `abilityId`/`triggeredAbilityId` discrimination
    // itself (CR 701.6a: a spell has no permanent source).
    it("a countered SPELL binds nothing even when its stack id names a permanent (the ability gate, isolated)", () => {
        const state = board();
        const rain = pushSpell(state, stoneRainDef.id, "p2", [
            { type: "permanent", id: "myLand" },
        ]);
        rain.id = "icy"; // the collision the battlefield check would miss
        resolveResponse(state, "icy");

        expect(state.players[1].battlefield.map((c) => c.id)).toContain("icy");
        expect(state.players[0].hand).toHaveLength(2);
    });

    // CR 400.7 — instance ids are never reallocated, so a permanent that left
    // and came back wears the SAME id while being a NEW object. `sourceLki` is
    // stamped the moment it leaves, and it is the only thing that tells the
    // two apart; without the gate the rider destroys the returned object,
    // which the ability on the stack has no relation to.
    it("does not destroy a source that has LEFT and returned — sourceLki, not the id, decides (CR 400.7)", () => {
        const state = board();
        const source = state.players[1].battlefield.find(
            (c) => c.id === "icy"
        )!;
        const item = buildActivatedAbilityStackItem(source, {
            castById: "p2",
            abilityId: "icy-manipulator-ability",
            targets: [{ type: "permanent", id: "myLand" }],
        });
        // The blink: the source left (LKI stamped) and an object with the same
        // id is on the battlefield again.
        item.sourceLki = { ...source };
        state.stack.push(item);
        resolveResponse(state, item.id);

        expect(state.stack.map((s) => s.id)).not.toContain(item.id);
        expect(state.players[1].battlefield.map((c) => c.id)).toContain("icy");
        expect(state.players[0].hand).toHaveLength(2);
    });

    // The filter's FLOOR. `{}` names no clause, but it still means "targets at
    // least one permanent" — dropping the key instead would admit an
    // untargeted candidate, the fail-OPEN the conjunction exists to avoid.
    it("an EMPTY targeted-permanent clause still demands a witness", () => {
        const state = board();
        const emptyClause: NonNullable<CardDefinition["targetRequirement"]> = {
            type: "spell",
            count: 1,
            spellStackKind: "any",
            spellTargetsPermanentFilter: {},
        };
        const targeted = pushSpell(state, stoneRainDef.id, "p2", [
            { type: "permanent", id: "theirLand" },
        ]);
        const untargeted = pushSpell(state, teferisResponse.id, "p2", []);
        const ids = getLegalTargets(
            state,
            emptyClause,
            NO_TARGETING_SOURCE,
            "p1"
        ).map((t) => t.id);
        expect(ids).toContain(targeted.id);
        expect(ids).not.toContain(untargeted.id);
    });

    it("wire format: the countered ability is gone and the destroyed source is off the projected battlefield", () => {
        const state = board();
        const icyAbility = pushIcyActivation(state, "myLand");
        resolveResponse(state, icyAbility.id);

        const projected = projectPublicState(state, 1, "p1");
        expect(projected.stack.map((s) => s.id)).not.toContain(icyAbility.id);
        expect(projected.players[1].battlefield.map((c) => c.id)).not.toContain(
            "icy"
        );
        expect(projected.players[0].hand).toHaveLength(2);
    });
});

describe("Breaking Wave — simultaneously untap all tapped creatures and tap all untapped creatures (CR 701.26a, CR 701.26b)", () => {
    function board() {
        const tappedMine = makeInstance(grizzlyBears.id, {
            id: "tapped-mine",
            controllerId: "p1",
            ownerId: "p1",
            isTapped: true,
        });
        const untappedMine = makeInstance(grizzlyBears.id, {
            id: "untapped-mine",
            controllerId: "p1",
            ownerId: "p1",
        });
        const tappedTheirs = makeInstance(grizzlyBears.id, {
            id: "tapped-theirs",
            controllerId: "p2",
            ownerId: "p2",
            isTapped: true,
        });
        const untappedTheirs = makeInstance(grizzlyBears.id, {
            id: "untapped-theirs",
            controllerId: "p2",
            ownerId: "p2",
        });
        const tappedLand = makeInstance(plains.id, {
            id: "tapped-land",
            controllerId: "p1",
            ownerId: "p1",
            isTapped: true,
        });
        const untappedLand = makeInstance(plains.id, {
            id: "untapped-land",
            controllerId: "p2",
            ownerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [tappedMine, untappedMine, tappedLand],
                }),
                makePlayer("p2", {
                    battlefield: [tappedTheirs, untappedTheirs, untappedLand],
                }),
            ],
        });
        return state;
    }

    const tappedOf = (state: GameState) =>
        Object.fromEntries(
            state.players.flatMap((p) =>
                p.battlefield.map((c) => [c.id, c.isTapped === true])
            )
        );

    it("flips every creature's status from the status it had before the spell, and leaves noncreatures alone", () => {
        const state = board();
        pushSpell(state, breakingWave.id, "p1");
        resolveTopOfStack(state);
        expect(tappedOf(state)).toEqual({
            // A creature untapped by the spell is NOT re-tapped by its
            // second clause: both sets are fixed before either changes.
            "tapped-mine": false,
            "untapped-mine": true,
            "tapped-land": true,
            "tapped-theirs": false,
            "untapped-theirs": true,
            "untapped-land": false,
        });
        const projected = projectPublicState(state, 1, "p2");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "untapped-mine"
        )!;
        expect(slim.isTapped).toBe(true);
    });
});
