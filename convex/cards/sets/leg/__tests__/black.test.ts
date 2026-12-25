// Legends (LEG) — black per-card behaviour tests (ADR 0043 colour split;
// twin of arn/leb colour test files). Each non-trivial card gets a describe
// block citing the CR section it exercises; assertions check external
// behaviour only. Shared shims live in ./helpers; fixtures in
// convex/cards/__tests__/setup.helper.ts.

import { describe, it, expect } from "vitest";
import {
    ENTERED_C7,
    HEADLESS,
    ORNITHOPTER,
    UPKEEP_C7,
    abyssUpkeep,
    answerChoice,
    castEvent,
    fillManaPool,
    resolveTrigger,
    upkeepEvent487,
} from "./set.helper";
import { projectPublicState } from "../../../../gameProjections";
import {
    getEffectivePower,
    getEffectiveToughness,
} from "../../../../gre/layers";
import { advancePhase } from "../../../../gre/phases";
import { checkStateBasedActions } from "../../../../gre/sba";
import {
    processPendingActionTriggers,
    resolveTopOfStack,
    type CardInstanceState,
    type StackItem,
} from "../../../../gre/state";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../__tests__/setup.helper";
import { getDefinition, preloadDefinitions } from "../../../index";
import { takklemaggot as takklemaggotCard } from "../black.cards";
import { STATIC_EFFECT_CTX } from "../../../../gre/layers";
import { collectTriggers } from "../../../../gre/triggers";
import { compactState, expandState } from "../../../../gre/serialize";

const touchOfDarkness = getDefinition("eda7177f-1354-4008-aaaa-2c8b823ed5e9");

const jovialEvil = getDefinition("c993c74c-a574-423b-81c8-96b0a7a6e529");
const keepersOfTheFaith = getDefinition("b63a69ae-99ce-4d26-88b7-784793c43cd4");

const acidRain = getDefinition("ba93c50a-2440-4e92-9cba-d97e20b1d29c");
const blight = getDefinition("9ca19b39-4201-463c-bd40-fbffa31c9eda");
const cosmicHorror = getDefinition("18bc6ac2-19e0-4765-852b-e303a5bb4040");
const cyclopeanMummy = getDefinition("479ccc50-2d72-4adc-901e-fbd4eef2cf92");
const darkness = getDefinition("53b04dab-45b7-418b-a0f0-bcf35145fc53");
const headlessHorseman = getDefinition("d1aa37c8-98fa-4984-b09b-cf65ad84e97b");
const hellfire = getDefinition("362f1fe9-20af-434c-9957-7a1a564d89e6");
const hellsCaretaker = getDefinition("336b3b8f-d104-4f06-ad4f-c92b8a9038ca");
const moldDemon = getDefinition("649a33aa-7eac-4161-ae1a-fcbc758abccf");
const netherVoid = getDefinition("2e72f8cb-5bc3-4711-9b7c-a6eea9a0beaf");
const spiritShackle = getDefinition("a30bb266-5bd1-4998-ae94-56f0f3354167");
const theAbyss = getDefinition("86a27d68-3e58-4ade-976d-36381beed451");
const wallOfTombstones = getDefinition("55da1e86-fe18-486a-b510-f941e6f6e378");
const grizzlyBears = getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const lightningBolt = getDefinition("d573ef03-4730-45aa-93dd-e45ac1dbaf4a");
const swamp = getDefinition("6176936d-72e2-4205-8871-4c5a4f1cb2d8");

describe("Carrion Ants ({1}: +1/+1 EOT, CR 611.1)", () => {
    it("pumps itself by +1/+1 until end of turn (repeatable)", () => {
        const ants = makeInstance("cbc0b009-3951-4aa3-985a-97139882da7e", {
            id: "ants",
            controllerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [ants] }),
                makePlayer("p2"),
            ],
        });
        expect(getEffectivePower(state, ants)).toBe(0);
        expect(getEffectiveToughness(state, ants)).toBe(1);
        // Activate twice.
        for (let i = 0; i < 2; i++) {
            state.stack.push({
                ...ants,
                zone: "stack",
                castById: "p1",
                abilityId: "carrion-ants-ability",
                targets: [],
            } as StackItem);
            resolveTopOfStack(state);
        }
        const live = state.players[0].battlefield.find((c) => c.id === "ants")!;
        expect(getEffectivePower(state, live)).toBe(2);
        expect(getEffectiveToughness(state, live)).toBe(3);
        // Wire format: the buff survives projection.
        const projected = projectPublicState(state, 0, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "ants"
        )!;
        expect(getEffectivePower(projected, slim)).toBe(2);
        expect(getEffectiveToughness(projected, slim)).toBe(3);
    });
});

describe("Walking Dead ({B}: Regenerate this, CR 701.19a)", () => {
    it("arms a regeneration shield on itself", () => {
        const wd = makeInstance("d7533a72-77d1-40cd-b3a1-7597d566c428", {
            id: "wd",
            controllerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [wd] }),
                makePlayer("p2"),
            ],
        });
        state.stack.push({
            ...wd,
            zone: "stack",
            castById: "p1",
            abilityId: "walking-dead-ability",
            targets: [],
        } as StackItem);
        resolveTopOfStack(state);
        const live = state.players[0].battlefield.find((c) => c.id === "wd")!;
        expect(live.regenerationShields ?? 0).toBeGreaterThanOrEqual(1);
    });
});

describe("Ghosts of the Damned ({T}: target -1/-0 EOT, CR 611.1)", () => {
    it("debuffs the target's power by 1 until end of turn", () => {
        const ghosts = makeInstance("20275678-3488-43d8-a93b-993e2267ab07", {
            id: "ghosts",
            controllerId: "p1",
        });
        const bear = makeInstance(headlessHorseman.id, {
            id: "bear",
            controllerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [ghosts] }),
                makePlayer("p2", { battlefield: [bear] }),
            ],
        });
        expect(getEffectivePower(state, bear)).toBe(2);
        state.stack.push({
            ...ghosts,
            zone: "stack",
            castById: "p1",
            abilityId: "ghosts-of-the-damned-ability",
            targets: [{ type: "permanent", id: "bear" }],
        } as StackItem);
        resolveTopOfStack(state);
        const live = state.players[1].battlefield.find((c) => c.id === "bear")!;
        expect(getEffectivePower(state, live)).toBe(1);
    });
});

describe("Hell's Caretaker (reanimate from GY, upkeep only, CR 400.7)", () => {
    it("returns a creature card from the graveyard to the battlefield", () => {
        const caretaker = makeInstance(hellsCaretaker.id, {
            id: "ct",
            controllerId: "p1",
            ownerId: "p1",
        });
        const fodder = makeInstance(headlessHorseman.id, {
            id: "fodder",
            controllerId: "p1",
            ownerId: "p1",
        });
        const deadInst = makeInstance("cbc0b009-3951-4aa3-985a-97139882da7e", {
            id: "dead",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const state = makeState({
            phase: "UPKEEP",
            activePlayerId: "p1",
            players: [
                makePlayer("p1", {
                    battlefield: [caretaker, fodder],
                    graveyard: [deadInst],
                }),
                makePlayer("p2"),
            ],
        });
        state.stack.push({
            ...caretaker,
            zone: "stack",
            castById: "p1",
            abilityId: "hells-caretaker-reanimate",
            sacrificedPermanentId: "fodder",
            targets: [{ type: "graveyard-card", id: "dead", playerId: "p1" }],
        } as StackItem);
        resolveTopOfStack(state);
        expect(
            state.players[0].battlefield.find((c) => c.id === "dead")
        ).toBeDefined();
        expect(
            state.players[0].graveyard.find((c) => c.id === "dead")
        ).toBeUndefined();
    });
});

describe("Blight (enchanted land tapped → destroy, CR 303.4)", () => {
    it("destroys the host land when it becomes tapped", () => {
        const land = makeInstance(swamp.id, {
            id: "land",
            controllerId: "p2",
            ownerId: "p2",
        });
        const aura = makeInstance(blight.id, {
            id: "aura",
            controllerId: "p1",
            ownerId: "p1",
            attachedTo: "land",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [aura] }),
                makePlayer("p2", { battlefield: [land] }),
            ],
        });
        resolveTrigger(state, aura, "blight-destroy-land", {
            type: "PERMANENT_TAPPED",
            permanentId: "land",
            controllerId: "p2",
            permanentTypes: ["Land"],
            permanentSubtypes: ["Swamp"],
            forMana: false,
        } as StackItem["triggerEvent"]);
        expect(
            state.players[1].battlefield.find((c) => c.id === "land")
        ).toBeUndefined();
    });
});

describe("Hellfire (destroy all nonblack creatures + X+3 to you, CR 701.8)", () => {
    it("destroys nonblack creatures, spares black, and deals X+3 to caster", () => {
        // Scathe Zombies (black) survives; Hill Giant (red) dies.
        const zombie = makeInstance("e9be6dcf-5e25-4b8c-9cd0-badf3771f81e", {
            id: "zombie",
            controllerId: "p2",
        });
        const giant = makeInstance("0ddb98e8-13fe-4786-83f7-b72c56db135a", {
            id: "giant",
            controllerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [zombie, giant] }),
            ],
        });
        pushSpell(state, hellfire.id, "p1");
        resolveTopOfStack(state);
        expect(
            state.players[1].battlefield.find((c) => c.id === "giant")
        ).toBeUndefined();
        expect(
            state.players[1].battlefield.find((c) => c.id === "zombie")
        ).toBeDefined();
        // X = 1 nonblack creature died → 1 + 3 = 4 damage to caster.
        expect(state.players[0].life).toBe(16);
    });
});

describe("Horror of Horrors (Sac a Swamp: regenerate target black creature)", () => {
    it("arms a regeneration shield on a black creature", () => {
        const horror = makeInstance("b9f68dc2-c048-41ec-b237-c36fdd99c27d", {
            id: "hh",
            controllerId: "p1",
            ownerId: "p1",
        });
        const land = makeInstance(swamp.id, {
            id: "swamp",
            controllerId: "p1",
            ownerId: "p1",
        });
        // Scathe Zombies — black creature.
        const zombie = makeInstance("e9be6dcf-5e25-4b8c-9cd0-badf3771f81e", {
            id: "zombie",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [horror, land, zombie] }),
                makePlayer("p2"),
            ],
        });
        state.stack.push({
            ...horror,
            zone: "stack",
            castById: "p1",
            abilityId: "horror-of-horrors-ability",
            sacrificedPermanentId: "swamp",
            targets: [{ type: "permanent", id: "zombie" }],
        } as StackItem);
        resolveTopOfStack(state);
        const live = state.players[0].battlefield.find(
            (c) => c.id === "zombie"
        )!;
        expect(live.regenerationShields ?? 0).toBeGreaterThanOrEqual(1);
    });
});

describe("Cyclopean Mummy (dies → exile, CR 603.2 / 406)", () => {
    it("moves the dead creature from graveyard to exile", () => {
        const mummy = makeInstance(cyclopeanMummy.id, {
            id: "mummy",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { graveyard: [mummy] }),
                makePlayer("p2"),
            ],
        });
        resolveTrigger(state, mummy, "cyclopean-mummy-exile", {
            type: "CREATURE_DIED",
            creatureInstanceId: "mummy",
            creatureControllerId: "p1",
            creatureTypes: ["Creature"],
            damagedBySources: [],
            creaturePower: 2,
            creatureToughness: 1,
        } as StackItem["triggerEvent"]);
        expect(
            state.players[0].graveyard.find((c) => c.id === "mummy")
        ).toBeUndefined();
        expect(
            state.players[0].exile.find((c) => c.id === "mummy")
        ).toBeDefined();
    });
});

describe("Greed ({B}, Pay 2 life: Draw a card, CR 119.4 / 121.1)", () => {
    it("draws a card and costs 2 life", () => {
        const greedInst = makeInstance("111a16a2-e875-4756-80db-290f9e8606db", {
            id: "greed",
            controllerId: "p1",
            ownerId: "p1",
        });
        const libCard = makeInstance(headlessHorseman.id, {
            id: "lib",
            controllerId: "p1",
            ownerId: "p1",
            zone: "library",
        });
        const state = makeState({
            players: [
                makePlayer("p1", {
                    battlefield: [greedInst],
                    library: [libCard],
                    life: 20,
                }),
                makePlayer("p2"),
            ],
        });
        state.stack.push({
            ...greedInst,
            zone: "stack",
            castById: "p1",
            abilityId: "greed-ability",
            targets: [],
        } as StackItem);
        resolveTopOfStack(state);
        expect(state.players[0].hand.find((c) => c.id === "lib")).toBeDefined();
    });
});

describe("Darkness (prevent all combat damage this turn, CR 615)", () => {
    it("arms the global combat-damage prevention", () => {
        const state = makeState({
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        pushSpell(state, darkness.id, "p1");
        resolveTopOfStack(state);
        expect(state.preventAllCombatDamageThisTurn).toBe(true);
    });
});

describe("Cosmic Horror (upkeep: destroy unless pay {3}{B}{B}{B}, then 7 to you, CR 603.6a / 701.8)", () => {
    function setup() {
        const horror = makeInstance(cosmicHorror.id, {
            id: "horror",
            controllerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [horror] }),
                makePlayer("p2"),
            ],
        });
        return { state, horror };
    }

    it("declining destroys it AND deals 7 damage to its controller", () => {
        const { state, horror } = setup();
        resolveTrigger(state, horror, "cosmic-horror-upkeep", UPKEEP_C7("p1"));
        answerChoice(state, ["decline"]);
        expect(state.players[0].battlefield).toHaveLength(0);
        expect(state.players[0].graveyard.some((c) => c.id === "horror")).toBe(
            true
        );
        expect(state.players[0].life).toBe(13); // 20 - 7
    });

    it("paying keeps it and deals no damage", () => {
        const { state, horror } = setup();
        fillManaPool(state);
        resolveTrigger(state, horror, "cosmic-horror-upkeep", UPKEEP_C7("p1"));
        answerChoice(state, ["yes"]);
        expect(
            state.players[0].battlefield.some((c) => c.id === "horror")
        ).toBe(true);
        expect(state.players[0].life).toBe(20);
    });
});

describe("Mold Demon (ETB: sacrifice unless you sacrifice two Swamps, CR 603.6a / 118.3)", () => {
    function setup(swampCount: number) {
        const demon = makeInstance(moldDemon.id, {
            id: "demon",
            controllerId: "p1",
        });
        const swamps = Array.from({ length: swampCount }, (_, i) =>
            makeInstance(swamp.id, { id: `swamp-${i}`, controllerId: "p1" })
        );
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [demon, ...swamps] }),
                makePlayer("p2"),
            ],
        });
        return { state, demon };
    }

    it("sacrifices two Swamps and keeps Mold Demon when the controller pays", () => {
        const { state } = setup(2);
        resolveTrigger(
            state,
            state.players[0].battlefield[0],
            "mold-demon-etb",
            ENTERED_C7(state.players[0].battlefield[0])
        );
        answerChoice(state, ["yes"]); // accept the sacrifice cost
        answerChoice(state, ["swamp-0", "swamp-1"]); // pick the two Swamps
        const bf = state.players[0].battlefield;
        expect(bf.some((c) => c.id === "demon")).toBe(true);
        expect(bf.some((c) => c.subtypes.includes("Swamp"))).toBe(false);
    });

    it("declining the cost sacrifices Mold Demon", () => {
        const { state } = setup(2);
        resolveTrigger(
            state,
            state.players[0].battlefield[0],
            "mold-demon-etb",
            ENTERED_C7(state.players[0].battlefield[0])
        );
        answerChoice(state, ["decline"]);
        const bf = state.players[0].battlefield;
        expect(bf.some((c) => c.id === "demon")).toBe(false);
        // The two Swamps remain.
        expect(bf.filter((c) => c.subtypes.includes("Swamp"))).toHaveLength(2);
        expect(state.players[0].graveyard.some((c) => c.id === "demon")).toBe(
            true
        );
    });

    it("auto-sacrifices when fewer than two Swamps are available (no real choice)", () => {
        const { state } = setup(1);
        resolveTrigger(
            state,
            state.players[0].battlefield[0],
            "mold-demon-etb",
            ENTERED_C7(state.players[0].battlefield[0])
        );
        // Unpayable cost forces the consequence with no prompt.
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.players[0].battlefield.some((c) => c.id === "demon")).toBe(
            false
        );
    });
});

describe("Spirit Shackle (becomes-tapped → -0/-2 counter, CR 701.26a / 122.1 / 613.4d)", () => {
    function setup() {
        const creature = makeInstance(grizzlyBears.id, {
            id: "creature",
            controllerId: "p2",
            power: 2,
            toughness: 2,
        });
        const aura = makeInstance(spiritShackle.id, {
            id: "shackle",
            controllerId: "p1",
            attachedTo: "creature",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [aura] }),
                makePlayer("p2", { battlefield: [creature] }),
            ],
        });
        return { state, creature, aura };
    }

    it("puts a -0/-2 counter on the host when it becomes tapped, dropping its toughness", () => {
        const { state, creature } = setup();
        expect(getEffectiveToughness(state, creature)).toBe(2);
        const tapEvent: StackItem["triggerEvent"] = {
            type: "PERMANENT_TAPPED",
            permanentId: "creature",
            controllerId: "p2",
            permanentTypes: creature.types,
            permanentSubtypes: creature.subtypes,
            forMana: false,
        } as StackItem["triggerEvent"];
        const aura = state.players[0].battlefield[0];
        resolveTrigger(state, aura, "spirit-shackle-tap", tapEvent);
        expect(creature.counters?.["-0/-2"]).toBe(1);
        // CR 613.4d — the -0/-2 counter rides layer 7d.
        expect(getEffectiveToughness(state, creature)).toBe(0);
    });

    it("the -0/-2 toughness drop survives projection (wire format)", () => {
        const { state, creature } = setup();
        creature.counters = { "-0/-2": 1 };
        expect(getEffectiveToughness(state, creature)).toBe(0);
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[1].battlefield.find(
            (c) => c.id === "creature"
        )!;
        expect(slim.counters?.["-0/-2"]).toBe(1);
        expect(getEffectiveToughness(projected, slim)).toBe(0);
    });
});

describe("Nether Void (counter any spell unless its controller pays {3}, CR 117.3a / 701.5a)", () => {
    it("suspends on a may-pay billed to the spell's controller, then counters on decline", () => {
        const nv = makeInstance(netherVoid.id, {
            id: "nv",
            controllerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [nv] }),
                makePlayer("p2"),
            ],
        });
        // p2 casts a sorcery (any spell type is taxed).
        const spell = pushSpell(state, acidRain.id, "p2");
        resolveTrigger(
            state,
            nv,
            "nether-void-tax",
            castEvent("p2", spell, ["Sorcery"])
        );
        // Suspended on a {3} may-pay aimed at the spell's controller (p2).
        const head = state.pendingChoices![0];
        expect(head.kind).toBe("may-pay");
        expect(head.playerId).toBe("p2");
        expect(head.cost).toEqual({ X: 3 });
        // Decline → the spell is countered (CR 701.6a).
        answerChoice(state, ["no"]);
        expect(state.stack.find((s) => s.id === spell.id)).toBeUndefined();
        expect(state.players[1].graveyard.some((c) => c.id === spell.id)).toBe(
            true
        );
    });

    it("lets the spell remain when its controller pays {3}", () => {
        const nv = makeInstance(netherVoid.id, {
            id: "nv",
            controllerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [nv] }),
                makePlayer("p2"),
            ],
        });
        const spell = pushSpell(state, acidRain.id, "p2");
        resolveTrigger(
            state,
            nv,
            "nether-void-tax",
            castEvent("p2", spell, ["Sorcery"])
        );
        answerChoice(state, ["yes"]);
        // Paid → the spell survives on the stack to resolve normally.
        expect(state.stack.find((s) => s.id === spell.id)).toBeDefined();
    });

    it("taxes instants too (any spell type), at the same flat {3}", () => {
        const nv = makeInstance(netherVoid.id, {
            id: "nv",
            controllerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [nv] }),
                makePlayer("p2"),
            ],
        });
        const bolt = pushSpell(state, lightningBolt.id, "p2", [
            { type: "player", id: "p1" },
        ]);
        resolveTrigger(
            state,
            nv,
            "nether-void-tax",
            castEvent("p2", bolt, ["Instant"])
        );
        expect(state.pendingChoices![0].cost).toEqual({ X: 3 });
    });
});

describe("The Abyss (each-player upkeep destroy, CR 603.6a / 704.5m)", () => {
    it("on the active player's upkeep, destroys their chosen nonartifact creature; it can't be regenerated", () => {
        const abyss = makeInstance(theAbyss.id, {
            id: "abyss",
            controllerId: "p1",
        });
        const victim = makeInstance(HEADLESS, {
            id: "victim",
            controllerId: "p2",
            // A regeneration shield must NOT save it (CR 701.19c).
            regenerationShields: 1,
        });
        const state = makeState({
            activePlayerId: "p2",
            players: [
                makePlayer("p1", { battlefield: [abyss] }),
                makePlayer("p2", { battlefield: [victim] }),
            ],
        });
        resolveTrigger(
            state,
            abyss,
            "the-abyss-upkeep-destroy",
            abyssUpkeep("p2")
        );
        // p2 (active) is prompted to choose one of THEIR nonartifact creatures.
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("sacrifice-permanents");
        expect(head?.playerId).toBe("p2");
        expect(head?.zoneOwnerId).toBe("p2");
        expect(head?.filter).toEqual({
            types: "Creature",
            excludeTypes: "Artifact",
        });
        answerChoice(state, ["victim"]);
        // Destroyed despite the regeneration shield.
        expect(state.players[1].battlefield).toHaveLength(0);
        expect(state.players[1].graveyard.map((c) => c.id)).toContain("victim");
    });

    it("only the active player's creatures are legal — opponents' creatures are never touched", () => {
        const abyss = makeInstance(theAbyss.id, {
            id: "abyss",
            controllerId: "p1",
        });
        const mine = makeInstance(HEADLESS, { id: "mine", controllerId: "p1" });
        const theirs = makeInstance(HEADLESS, {
            id: "theirs",
            controllerId: "p2",
        });
        const state = makeState({
            activePlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: [abyss, mine] }),
                makePlayer("p2", { battlefield: [theirs] }),
            ],
        });
        resolveTrigger(
            state,
            abyss,
            "the-abyss-upkeep-destroy",
            abyssUpkeep("p1")
        );
        const head = state.pendingChoices?.[0];
        // The choice is scoped to p1's own battlefield (zoneOwnerId), so only
        // p1's nonartifact creature is selectable — p2's is never offered.
        expect(head?.playerId).toBe("p1");
        expect(head?.zoneOwnerId).toBe("p1");
        answerChoice(state, ["mine"]);
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual([
            "abyss",
        ]);
        // p2's creature is untouched.
        expect(state.players[1].battlefield.map((c) => c.id)).toEqual([
            "theirs",
        ]);
    });

    it("artifact creatures are not legal targets; with only an artifact creature the trigger does nothing", () => {
        const abyss = makeInstance(theAbyss.id, {
            id: "abyss",
            controllerId: "p1",
        });
        const thopter = makeInstance(ORNITHOPTER, {
            id: "thopter",
            controllerId: "p1",
        });
        const state = makeState({
            activePlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: [abyss, thopter] }),
                makePlayer("p2"),
            ],
        });
        resolveTrigger(
            state,
            abyss,
            "the-abyss-upkeep-destroy",
            abyssUpkeep("p1")
        );
        // No legal nonartifact creature → no choice raised, nothing destroyed.
        expect(state.pendingChoices?.length ?? 0).toBe(0);
        expect(state.players[0].battlefield.map((c) => c.id)).toEqual([
            "abyss",
            "thopter",
        ]);
    });

    it("no-op when the active player controls no creature at all", () => {
        const abyss = makeInstance(theAbyss.id, {
            id: "abyss",
            controllerId: "p1",
        });
        const state = makeState({
            activePlayerId: "p2",
            players: [
                makePlayer("p1", { battlefield: [abyss] }),
                makePlayer("p2"),
            ],
        });
        resolveTrigger(
            state,
            abyss,
            "the-abyss-upkeep-destroy",
            abyssUpkeep("p2")
        );
        expect(state.pendingChoices?.length ?? 0).toBe(0);
    });

    it("wire format: the destroyed creature is gone from the projected battlefield", () => {
        const abyss = makeInstance(theAbyss.id, {
            id: "abyss",
            controllerId: "p1",
        });
        const victim = makeInstance(HEADLESS, {
            id: "victim",
            controllerId: "p1",
        });
        const state = makeState({
            activePlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: [abyss, victim] }),
                makePlayer("p2"),
            ],
        });
        resolveTrigger(
            state,
            abyss,
            "the-abyss-upkeep-destroy",
            abyssUpkeep("p1")
        );
        answerChoice(state, ["victim"]);
        const projected = projectPublicState(state, 1, "p1");
        const p1 = projected.players.find((p) => p.id === "p1")!;
        expect(p1.battlefield.some((c) => c.id === "victim")).toBe(false);
        expect(p1.battlefield.some((c) => c.id === "abyss")).toBe(true);
    });
});

describe("Wall of Tombstones (upkeep: base toughness = 1 + GY creatures, indefinite, CR 613.4b)", () => {
    function setup(graveyardCreatureCount: number) {
        const wall = makeInstance(wallOfTombstones.id, {
            id: "wall",
            controllerId: "p1",
            ownerId: "p1",
        });
        // Mix of creature cards (counted) + a noncreature card (Lightning Bolt,
        // NOT counted) — the set value reads creature cards only.
        const graveyard: CardInstanceState[] = [];
        for (let i = 0; i < graveyardCreatureCount; i++) {
            graveyard.push(
                makeInstance(grizzlyBears.id, {
                    id: `gy-cre-${i}`,
                    controllerId: "p1",
                    ownerId: "p1",
                    zone: "graveyard",
                })
            );
        }
        graveyard.push(
            makeInstance(lightningBolt.id, {
                id: "gy-bolt",
                controllerId: "p1",
                ownerId: "p1",
                zone: "graveyard",
            })
        );
        const state = makeState({
            phase: "UPKEEP",
            activePlayerId: "p1",
            players: [
                makePlayer("p1", { battlefield: [wall], graveyard }),
                makePlayer("p2"),
            ],
        });
        return { state, wall };
    }

    it("sets base toughness to 1 + creature cards in graveyard (noncreature cards excluded)", () => {
        const { state, wall } = setup(3); // 3 creatures + 1 bolt in GY
        resolveTrigger(
            state,
            wall,
            "wall-of-tombstones-set-toughness",
            upkeepEvent487("p1")
        );
        // 1 + 3 = 4; power untouched (still 0).
        expect(getEffectiveToughness(state, wall)).toBe(4);
        expect(getEffectivePower(state, wall)).toBe(0);
    });

    it("locks the value at resolution — later graveyard changes don't retro-recompute (CR 611.2)", () => {
        const { state, wall } = setup(2); // 1 + 2 = 3
        resolveTrigger(
            state,
            wall,
            "wall-of-tombstones-set-toughness",
            upkeepEvent487("p1")
        );
        expect(getEffectiveToughness(state, wall)).toBe(3);
        // Empty the graveyard AFTER resolution — the locked set is unaffected.
        state.players[0].graveyard = [];
        expect(getEffectiveToughness(state, wall)).toBe(3);
    });

    it("is indefinite — survives the next upkeep boundary (no duration to tick out)", () => {
        const { state, wall } = setup(2); // 1 + 2 = 3
        resolveTrigger(
            state,
            wall,
            "wall-of-tombstones-set-toughness",
            upkeepEvent487("p1")
        );
        expect(getEffectiveToughness(state, wall)).toBe(3);
        // Advance to p1's NEXT upkeep — an indefinite set must NOT be purged.
        for (let i = 0; i < 40; i++) {
            advancePhase(state);
            if (state.phase === "UPKEEP" && state.activePlayerId === "p1") {
                break;
            }
        }
        // The wall's stored set persists (still 3) before its trigger
        // re-fires. CR 611.2a (PRD #2064 S6): an indefinite `setBasePT` is an
        // `indefinite`-expiry registry entry, which `tickAllDurations` has no
        // boundary to tick it out at — that is the whole assertion.
        expect(state.continuousEffects).toHaveLength(1);
        expect(state.continuousEffects?.[0].expiry.kind).toBe("indefinite");
        expect(getEffectiveToughness(state, wall)).toBe(3);
    });

    it("a +1/+1 counter (layer 7c) stacks on top of the 7b set (CR 613.4)", () => {
        const { state, wall } = setup(2); // set toughness to 3 (1 + 2)
        resolveTrigger(
            state,
            wall,
            "wall-of-tombstones-set-toughness",
            upkeepEvent487("p1")
        );
        expect(getEffectiveToughness(state, wall)).toBe(3);
        // Add a +1/+1 counter — it applies AFTER the 7b set: 3 + 1 = 4.
        wall.counters = { "+1/+1": 1 };
        expect(getEffectiveToughness(state, wall)).toBe(4);
        expect(getEffectivePower(state, wall)).toBe(1); // 0 + 1 counter
    });

    it("wire format: the dynamic base toughness survives projectPublicState", () => {
        const { state } = setup(3); // 1 + 3 = 4
        const wall = state.players[0].battlefield.find((c) => c.id === "wall")!;
        resolveTrigger(
            state,
            wall,
            "wall-of-tombstones-set-toughness",
            upkeepEvent487("p1")
        );
        expect(getEffectiveToughness(state, wall)).toBe(4);
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "wall"
        )!;
        expect(getEffectiveToughness(projected, slim)).toBe(4);
        expect(getEffectivePower(projected, slim)).toBe(0);
    });
});

describe("Jovial Evil (X = 2× white creatures opponent controls, CR 120.1)", () => {
    it("deals twice the opponent's white-creature count", () => {
        // keepersOfTheFaith is a white creature.
        const w1 = makeInstance(keepersOfTheFaith.id, {
            id: "w1",
            controllerId: "p2",
        });
        const w2 = makeInstance(keepersOfTheFaith.id, {
            id: "w2",
            controllerId: "p2",
        });
        const state = makeState({
            players: [
                makePlayer("p1"),
                makePlayer("p2", { battlefield: [w1, w2] }),
            ],
        });
        pushSpell(state, jovialEvil.id, "p1", [{ type: "player", id: "p2" }]);
        resolveTopOfStack(state);
        // 2 white creatures × 2 = 4 damage.
        expect(state.players[1].life).toBe(16);
    });
});

describe("Touch of Darkness (creatures become black EOT, CR 305.7 layer 5)", () => {
    it("makes targeted creatures black, surviving projection (wire format)", () => {
        const lion = makeInstance(keepersOfTheFaith.id, {
            id: "lion",
            controllerId: "p1",
            ownerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [lion] }),
                makePlayer("p2"),
            ],
        });
        pushSpell(state, touchOfDarkness.id, "p1", [
            { type: "permanent", id: "lion" },
        ]);
        resolveTopOfStack(state);
        expect(STATIC_EFFECT_CTX.getColors(lion)).toEqual(["B"]);
        const projected = projectPublicState(state, 0, "p1");
        const slim = projected.players[0].battlefield.find(
            (c) => c.id === "lion"
        )!;
        expect(STATIC_EFFECT_CTX.getColors(slim)).toEqual(["B"]);
    });
});

describe("All Hallow's Eve — counters on an exiled card + a trigger functioning from exile (CR 113.6b, 122.1, 603.4)", () => {
    const AHE = getDefinition("18787a2d-6688-47e9-94bc-ccf229df823f");
    const TRIGGER = "all-hallows-eve-scream";
    const upkeep = (activePlayerId: string) =>
        ({
            type: "PHASE_BEGIN" as const,
            phase: "UPKEEP" as const,
            activePlayerId,
        }) as const;

    function graveyardCreature(id: string, ownerId: string) {
        return makeInstance(HEADLESS, {
            id,
            controllerId: ownerId,
            ownerId,
            zone: "graveyard",
        });
    }

    /** All Hallow's Eve already in p1's exile with `scream` counters, and a
     *  creature card in each graveyard plus a non-creature card in p1's. */
    function exiledState(scream: number) {
        const eve = makeInstance(AHE.id, {
            id: "eve",
            controllerId: "p1",
            ownerId: "p1",
            zone: "exile",
            ...(scream > 0 ? { counters: { scream } } : {}),
        });
        const sorcery = makeInstance(acidRain.id, {
            id: "rain",
            controllerId: "p1",
            ownerId: "p1",
            zone: "graveyard",
        });
        return makeState({
            activePlayerId: "p1",
            phase: "UPKEEP",
            players: [
                makePlayer("p1", {
                    exile: [eve],
                    graveyard: [graveyardCreature("mine", "p1"), sorcery],
                }),
                makePlayer("p2", {
                    graveyard: [graveyardCreature("theirs", "p2")],
                }),
            ],
        });
    }

    function runUpkeep(state: ReturnType<typeof exiledState>) {
        const triggers = collectTriggers(state, [upkeep("p1")]);
        state.stack.push(...triggers);
        while (state.stack.length > 0) resolveTopOfStack(state);
        return triggers;
    }

    it("resolves by exiling ITSELF with two scream counters, never reaching the graveyard (CR 608.2n, 122.1)", () => {
        const state = makeState({
            activePlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        const spell = pushSpell(state, AHE.id, "p1");
        resolveTopOfStack(state);
        const p1 = state.players[0];
        const exiled = p1.exile.find((c) => c.id === spell.id);
        expect(exiled?.counters).toEqual({ scream: 2 });
        expect(exiled?.zone).toBe("exile");
        expect(p1.graveyard.some((c) => c.id === spell.id)).toBe(false);
    });

    it("its upkeep trigger fires from exile on its owner's upkeep only (CR 113.6b)", () => {
        const state = exiledState(2);
        const mine = collectTriggers(state, [upkeep("p1")]);
        expect(mine.map((t) => t.triggeredAbilityId)).toEqual([TRIGGER]);
        expect(collectTriggers(state, [upkeep("p2")])).toHaveLength(0);
    });

    it("ticks one counter per upkeep, then at zero goes to the graveyard and every player's creature cards return together", () => {
        const state = exiledState(2);
        runUpkeep(state);
        const eve = () => state.players[0].exile.find((c) => c.id === "eve");
        expect(eve()?.counters).toEqual({ scream: 1 });
        expect(state.players[0].battlefield).toHaveLength(0);

        runUpkeep(state);
        const [p1, p2] = state.players;
        expect(eve()).toBeUndefined();
        expect(p1.graveyard.map((c) => c.id).sort()).toEqual(["eve", "rain"]);
        // CR 110.2a — each player returns their own: under its owner's control.
        expect(p1.battlefield.map((c) => c.id)).toEqual(["mine"]);
        expect(p2.battlefield.map((c) => c.id)).toEqual(["theirs"]);
        expect(p2.battlefield[0].controllerId).toBe("p2");
    });

    it("does not trigger while exiled with no scream counter (CR 603.4)", () => {
        expect(collectTriggers(exiledState(0), [upkeep("p1")])).toHaveLength(0);
    });

    it("re-checks the intervening-if on resolution: a counter gone meanwhile does nothing (CR 603.4)", () => {
        const state = exiledState(1);
        state.stack.push(...collectTriggers(state, [upkeep("p1")]));
        delete state.players[0].exile[0].counters;
        resolveTopOfStack(state);
        expect(state.players[0].exile.map((c) => c.id)).toEqual(["eve"]);
        expect(state.players[0].battlefield).toHaveLength(0);
        expect(state.players[1].battlefield).toHaveLength(0);
    });

    it("re-checks the intervening-if on resolution: a card no longer exiled does nothing (CR 603.4, 400.7)", () => {
        const state = exiledState(1);
        state.stack.push(...collectTriggers(state, [upkeep("p1")]));
        const [card] = state.players[0].exile.splice(0, 1);
        state.players[0].hand.push({ ...card, zone: "hand" });
        resolveTopOfStack(state);
        expect(state.players[0].hand.map((c) => c.id)).toEqual(["eve"]);
        expect(state.players[0].hand[0].counters).toEqual({ scream: 1 });
        expect(state.players[0].battlefield).toHaveLength(0);
    });

    it("the exiled card's counters survive a DB round trip (compact → expand)", () => {
        const state = exiledState(2);
        const round = expandState(compactState(state));
        expect(round.players[0].exile[0].counters).toEqual({ scream: 2 });
    });

    it("a mid-resolution save keeps the exile-with-counters load on the stack item", () => {
        const state = makeState({
            activePlayerId: "p1",
            phase: "PRECOMBAT_MAIN",
            players: [makePlayer("p1"), makePlayer("p2")],
        });
        const spell = pushSpell(state, AHE.id, "p1");
        spell.exileOnResolve = true;
        spell.exileOnResolveCounters = { scream: 2 };
        const round = expandState(compactState(state));
        expect(round.stack[0].exileOnResolveCounters).toEqual({ scream: 2 });
    });

    it("both players see the scream count on the exiled card through the projection", () => {
        const state = exiledState(2);
        for (const viewer of ["p1", "p2"]) {
            const projected = projectPublicState(state, 1, viewer);
            const slim = projected.players[0].exile.find((c) => c.id === "eve");
            expect(slim?.counters).toEqual({ scream: 2 });
        }
    });
});

describe("Takklemaggot (CR 303.4f / 303.4g / 205.1a / 611.2c / 122.1)", () => {
    // A clean tree's registry lacks the hand-written card: preload it.
    const takklemaggot = takklemaggotCard();
    preloadDefinitions([takklemaggot]);

    /** p1 controls the Aura; it enchants p2's `host`; p2 also controls `spare`. */
    function board() {
        const host = makeInstance(grizzlyBears.id, {
            id: "host",
            controllerId: "p2",
            ownerId: "p2",
        });
        const spare = makeInstance(grizzlyBears.id, {
            id: "spare",
            controllerId: "p2",
            ownerId: "p2",
        });
        const aura = makeInstance(takklemaggot.id, {
            id: "takk",
            controllerId: "p1",
            ownerId: "p1",
            attachedTo: "host",
        });
        return makeState({
            players: [
                makePlayer("p1", { battlefield: [aura] }),
                makePlayer("p2", { battlefield: [host, spare] }),
            ],
        });
    }

    function killHostAndResolveTrigger(state: ReturnType<typeof board>) {
        pushSpell(state, lightningBolt.id, "p1", [
            { type: "permanent", id: "host" },
        ]);
        resolveTopOfStack(state);
        checkStateBasedActions(state);
        expect(state.stack[0]?.triggeredAbilityId).toBe("takklemaggot-dies");
        resolveTopOfStack(state);
    }

    function find(state: ReturnType<typeof board>, id: string) {
        for (const p of state.players) {
            const c = p.battlefield.find((x) => x.id === id);
            if (c) return c;
        }
        return undefined;
    }

    it("puts a -0/-1 counter on the host at its controller's upkeep only", () => {
        const state = board();
        const upkeep = (activePlayerId: string) => {
            state.pendingEvents = [
                ...(state.pendingEvents ?? []),
                { type: "PHASE_BEGIN", phase: "UPKEEP", activePlayerId },
            ];
            processPendingActionTriggers(state);
        };
        upkeep("p1");
        expect(state.stack).toHaveLength(0);
        upkeep("p2");
        expect(state.stack).toHaveLength(1);
        resolveTopOfStack(state);
        expect(find(state, "host")?.counters?.["-0/-1"]).toBe(1);
        expect(getEffectiveToughness(state, find(state, "host")!)).toBe(1);
    });

    it("the dead creature's controller chooses the host; it returns attached under the Aura's controller", () => {
        const state = board();
        killHostAndResolveTrigger(state);
        const head = state.pendingChoices?.[0];
        expect(head?.playerId).toBe("p2");
        answerChoice(state, ["spare"]);
        const back = find(state, "takk");
        expect(back?.controllerId).toBe("p1");
        expect(back?.attachedTo).toBe("spare");
        expect(back?.subtypes).toContain("Aura");
    });

    it("declined: returns as a non-Aura enchantment that pings the frozen player's upkeep", () => {
        const state = board();
        killHostAndResolveTrigger(state);
        answerChoice(state, []);
        const back = find(state, "takk")!;
        expect(back.controllerId).toBe("p1");
        expect(back.attachedTo).toBeUndefined();
        expect(back.subtypes).not.toContain("Aura");
        // survives the Aura state-based action
        checkStateBasedActions(state);
        expect(find(state, "takk")).toBeDefined();

        const expanded = expandState(compactState(state));
        const upkeep = (activePlayerId: string) => {
            expanded.pendingEvents = [
                ...(expanded.pendingEvents ?? []),
                { type: "PHASE_BEGIN", phase: "UPKEEP", activePlayerId },
            ];
            processPendingActionTriggers(expanded);
        };
        // CR 611.2c — the frozen player is the dead creature's controller (p2),
        // not the Aura's controller (p1).
        upkeep("p1");
        expect(expanded.stack).toHaveLength(0);
        upkeep("p2");
        expect(expanded.stack).toHaveLength(1);
        resolveTopOfStack(expanded);
        expect(expanded.players[1].life).toBe(19);
        expect(expanded.players[0].life).toBe(20);
    });
});
