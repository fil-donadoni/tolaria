// Zone-change events carry the moving permanent's KEYWORDS (CR 603.10,
// CR 603.10a, CR 613.1f).
//
// "Whenever this creature or another creature you control with flying enters"
// (Plumecreed Mentor) and "... with flying dies" (Jackdaw Savior) narrow the
// trigger by a keyword of the moving permanent. The three zone-change
// factories build their filter subject from the EVENT, so a
// `requireAbility` / `excludeAbility` filter can only match what the event
// snapshots:
//
//  - entry: the permanent as it stands immediately after the event,
//    continuous effects applied (CR 603.10) — a creature an anthem gives
//    flying enters WITH flying;
//  - departure: its last known information (CR 603.10a) — a creature whose
//    flying came from an Aura dies with flying, though the Aura's effect ends
//    with it.
//
// Every assertion runs the real producer (`createTokenPermanents`,
// `removePermanentTo`) and the real trigger scan (`collectTriggers`).

import { describe, it, expect } from "vitest";
import {
    beginApplyingStaticEffects,
    createTokenPermanents,
    emitPermanentEntered,
    removePermanentTo,
    type GameState,
} from "../state";
import { syncLayer6 } from "../layer6";
import { collectTriggers } from "../triggers";
import { registerTokenDefinition } from "../../cards";
import { enteredTrigger } from "../../cards/abilities/triggers/enteredTrigger";
import { diedTrigger } from "../../cards/abilities/triggers/diedTrigger";
import { leftTrigger } from "../../cards/abilities/triggers/leftTrigger";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    type ExpandedCardDefinition,
    AURA_AFFECTS_HOST,
    type EffectOp,
    type TokenSpec,
} from "../../cards/types";

// ─── Fixtures ────────────────────────────────────────────────────────────────

const FLYER_TOKEN: TokenSpec = {
    name: "Bird",
    types: ["Creature"],
    subtypes: ["Bird"],
    power: 1,
    toughness: 1,
    colors: ["W"],
    staticAbilities: ["flying"],
};

const GROUND_TOKEN: TokenSpec = {
    name: "Rabbit",
    types: ["Creature"],
    subtypes: ["Rabbit"],
    power: 1,
    toughness: 1,
    colors: ["W"],
};

const gain1: EffectOp[] = [{ op: "gainLife", player: "controller", amount: 1 }];

/** "Whenever another creature you control with flying enters, gain 1." */
const ENTER_FLYING_WATCHER = "test-11027-enter-flying-watcher";
registerTokenDefinition({
    id: ENTER_FLYING_WATCHER,
    name: "Test Enter Flying Watcher",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    triggeredAbilities: [
        enteredTrigger({
            id: `${ENTER_FLYING_WATCHER}-t`,
            oracleText:
                "Whenever another creature you control with flying enters, you gain 1 life.",
            scope: "another-yours",
            filter: { types: "Creature", requireAbility: "flying" },
            effects: gain1,
        }),
    ],
} satisfies ExpandedCardDefinition);

/** "Whenever another creature you control without flying enters, gain 1." */
const ENTER_GROUND_WATCHER = "test-11027-enter-ground-watcher";
registerTokenDefinition({
    id: ENTER_GROUND_WATCHER,
    name: "Test Enter Ground Watcher",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    triggeredAbilities: [
        enteredTrigger({
            id: `${ENTER_GROUND_WATCHER}-t`,
            oracleText:
                "Whenever another creature you control without flying enters, you gain 1 life.",
            scope: "another-yours",
            filter: { types: "Creature", excludeAbility: "flying" },
            effects: gain1,
        }),
    ],
} satisfies ExpandedCardDefinition);

/** "Whenever another creature you control with flying dies, gain 1." */
const DIE_FLYING_WATCHER = "test-11027-die-flying-watcher";
registerTokenDefinition({
    id: DIE_FLYING_WATCHER,
    name: "Test Die Flying Watcher",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    triggeredAbilities: [
        diedTrigger({
            id: `${DIE_FLYING_WATCHER}-t`,
            oracleText:
                "Whenever another creature you control with flying dies, you gain 1 life.",
            scope: "another-yours",
            filter: { requireAbility: "flying" },
            effects: gain1,
        }),
    ],
} satisfies ExpandedCardDefinition);

/** "Whenever another creature you control without flying dies, gain 1." */
const DIE_GROUND_WATCHER = "test-11027-die-ground-watcher";
registerTokenDefinition({
    id: DIE_GROUND_WATCHER,
    name: "Test Die Ground Watcher",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    triggeredAbilities: [
        diedTrigger({
            id: `${DIE_GROUND_WATCHER}-t`,
            oracleText:
                "Whenever another creature you control without flying dies, you gain 1 life.",
            scope: "another-yours",
            filter: { excludeAbility: "flying" },
            effects: gain1,
        }),
    ],
} satisfies ExpandedCardDefinition);

/** "Whenever another creature you control with flying leaves the
 *  battlefield, gain 1." */
const LEAVE_FLYING_WATCHER = "test-11027-leave-flying-watcher";
registerTokenDefinition({
    id: LEAVE_FLYING_WATCHER,
    name: "Test Leave Flying Watcher",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    triggeredAbilities: [
        leftTrigger({
            id: `${LEAVE_FLYING_WATCHER}-t`,
            oracleText:
                "Whenever another creature you control with flying leaves the battlefield, you gain 1 life.",
            scope: "another-yours",
            filter: { types: "Creature", requireAbility: "flying" },
            effects: gain1,
        }),
    ],
} satisfies ExpandedCardDefinition);

/** "Whenever another creature you control without flying leaves the
 *  battlefield, gain 1." */
const LEAVE_GROUND_WATCHER = "test-11027-leave-ground-watcher";
registerTokenDefinition({
    id: LEAVE_GROUND_WATCHER,
    name: "Test Leave Ground Watcher",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Enchantment"],
    triggeredAbilities: [
        leftTrigger({
            id: `${LEAVE_GROUND_WATCHER}-t`,
            oracleText:
                "Whenever another creature you control without flying leaves the battlefield, you gain 1 life.",
            scope: "another-yours",
            filter: { types: "Creature", excludeAbility: "flying" },
            effects: gain1,
        }),
    ],
} satisfies ExpandedCardDefinition);

/** "Creatures you control have flying." — a layer-6 grant (CR 613.1f). */
const FLYING_ANTHEM = "test-11027-flying-anthem";
registerTokenDefinition({
    id: FLYING_ANTHEM,
    name: "Test Flying Anthem",
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Enchantment"],
    staticEffects: [
        {
            kind: "keyword-grant",
            applies: (target, source) =>
                target.controllerId === source.controllerId &&
                target.types.includes("Creature"),
            keyword: "flying",
        },
    ],
} satisfies ExpandedCardDefinition);

/** "Enchanted creature has flying." — the grant ends with its host. */
const FLYING_AURA = "test-11027-flying-aura";
registerTokenDefinition({
    id: FLYING_AURA,
    name: "Test Flying Aura",
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Enchantment"],
    subtypes: ["Aura"],
    targetRequirement: { type: "Creature", count: 1 },
    staticEffects: [
        {
            kind: "keyword-grant",
            applies: AURA_AFFECTS_HOST,
            keyword: "flying",
        },
    ],
} satisfies ExpandedCardDefinition);

const FLYER = "test-11027-flyer";
registerTokenDefinition({
    id: FLYER,
    name: "Test Flyer",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Creature"],
    power: 1,
    toughness: 1,
    staticAbilities: ["flying"],
} satisfies ExpandedCardDefinition);

const GROUNDER = "test-11027-grounder";
registerTokenDefinition({
    id: GROUNDER,
    name: "Test Grounder",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Creature"],
    power: 1,
    toughness: 1,
} satisfies ExpandedCardDefinition);

/** "Whenever this creature or another creature you control with flying
 *  enters / dies, gain 1." — on a creature WITHOUT flying, so its own event
 *  shows the source exempt from the keyword (CR 201.5). */
const OR_SELF_WATCHER = "test-11027-or-self-watcher";
registerTokenDefinition({
    id: OR_SELF_WATCHER,
    name: "Test Or Self Watcher",
    rarity: "common",
    manaCost: { W: 1 },
    types: ["Creature"],
    power: 1,
    toughness: 1,
    triggeredAbilities: [
        enteredTrigger({
            id: `${OR_SELF_WATCHER}-enters`,
            oracleText:
                "Whenever this creature or another creature you control with flying enters, you gain 1 life.",
            scope: "yours",
            filter: { types: "Creature", requireAbility: "flying" },
            orSelf: true,
            effects: gain1,
        }),
        diedTrigger({
            id: `${OR_SELF_WATCHER}-dies`,
            oracleText:
                "Whenever this creature or another creature you control with flying dies, you gain 1 life.",
            scope: "yours",
            filter: { requireAbility: "flying" },
            orSelf: true,
            effects: gain1,
        }),
    ],
} satisfies ExpandedCardDefinition);

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** p1's battlefield holds `defIds` as `p1-<i>` (`attach` maps an Aura's index
 *  to its host's), its static abilities applying and layer 6 synced. */
function boardWith(
    defIds: string[],
    attach: Record<number, number> = {}
): GameState {
    const state = makeState({
        players: [
            makePlayer("p1", {
                battlefield: defIds.map((id, i) =>
                    makeInstance(id, {
                        id: `p1-${i}`,
                        controllerId: "p1",
                        ownerId: "p1",
                        ...(attach[i] !== undefined
                            ? { attachedTo: `p1-${attach[i]}` }
                            : {}),
                    })
                ),
            }),
            makePlayer("p2"),
        ],
    });
    // CR 613.7a — a static ability's effects apply from the timestamp its
    // object began applying; a hand-built board stamps it here, as every
    // battlefield entry path does.
    for (const card of state.players[0].battlefield)
        beginApplyingStaticEffects(state, card);
    syncLayer6(state);
    return state;
}

/** How many triggers the pending events put on the stack. */
const fired = (state: GameState) =>
    collectTriggers(state, state.pendingEvents ?? []).length;

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("entry snapshots keywords (CR 603.10 + CR 613.1f)", () => {
    it("the PERMANENT_ENTERED event carries the entrant's keywords", () => {
        const state = boardWith([]);
        createTokenPermanents(state, FLYER_TOKEN, "p1", 1);
        const entered = (state.pendingEvents ?? []).find(
            (e) => e.type === "PERMANENT_ENTERED"
        );
        expect(entered).toMatchObject({ keywords: ["flying"] });
    });

    it("`requireAbility: flying` fires on a flyer and NOT on a ground creature", () => {
        const withFlyer = boardWith([ENTER_FLYING_WATCHER]);
        createTokenPermanents(withFlyer, FLYER_TOKEN, "p1", 1);
        expect(fired(withFlyer)).toBe(1);

        const withGround = boardWith([ENTER_FLYING_WATCHER]);
        createTokenPermanents(withGround, GROUND_TOKEN, "p1", 1);
        expect(fired(withGround)).toBe(0);
    });

    it("`excludeAbility: flying` fires on a ground creature and NOT on a flyer", () => {
        const withFlyer = boardWith([ENTER_GROUND_WATCHER]);
        createTokenPermanents(withFlyer, FLYER_TOKEN, "p1", 1);
        expect(fired(withFlyer)).toBe(0);

        const withGround = boardWith([ENTER_GROUND_WATCHER]);
        createTokenPermanents(withGround, GROUND_TOKEN, "p1", 1);
        expect(fired(withGround)).toBe(1);
    });

    it("a ground creature entering under a flying anthem enters WITH flying (CR 603.10)", () => {
        const state = boardWith([ENTER_FLYING_WATCHER, FLYING_ANTHEM]);
        createTokenPermanents(state, GROUND_TOKEN, "p1", 1);
        expect(fired(state)).toBe(1);
    });
});

describe("death snapshots keywords as last known information (CR 603.10a)", () => {
    it("the CREATURE_DIED event carries the dying creature's keywords", () => {
        const state = boardWith([FLYER]);
        removePermanentTo(state, "p1-0", "graveyard");
        const died = (state.pendingEvents ?? []).find(
            (e) => e.type === "CREATURE_DIED"
        );
        expect(died).toMatchObject({ creatureKeywords: ["flying"] });
    });

    it("`requireAbility: flying` fires on a dying flyer and NOT on a dying ground creature", () => {
        const withFlyer = boardWith([DIE_FLYING_WATCHER, FLYER]);
        removePermanentTo(withFlyer, "p1-1", "graveyard");
        expect(fired(withFlyer)).toBe(1);

        const withGround = boardWith([DIE_FLYING_WATCHER, GROUNDER]);
        removePermanentTo(withGround, "p1-1", "graveyard");
        expect(fired(withGround)).toBe(0);
    });

    it("`excludeAbility: flying` fires on a dying ground creature and NOT on a dying flyer", () => {
        const withFlyer = boardWith([DIE_GROUND_WATCHER, FLYER]);
        removePermanentTo(withFlyer, "p1-1", "graveyard");
        expect(fired(withFlyer)).toBe(0);

        const withGround = boardWith([DIE_GROUND_WATCHER, GROUNDER]);
        removePermanentTo(withGround, "p1-1", "graveyard");
        expect(fired(withGround)).toBe(1);
    });

    it("a creature whose flying came from its Aura dies WITH flying (CR 603.10a look-back)", () => {
        // p1-2 (the Aura) is attached to p1-1 (the ground creature).
        const state = boardWith([DIE_FLYING_WATCHER, GROUNDER, FLYING_AURA], {
            2: 1,
        });
        removePermanentTo(state, "p1-1", "graveyard");
        expect(fired(state)).toBe(1);
    });
});

describe("leaving snapshots keywords as last known information (CR 603.10a)", () => {
    it("the PERMANENT_LEFT event carries the leaving permanent's keywords", () => {
        const state = boardWith([FLYER]);
        removePermanentTo(state, "p1-0", "exile");
        const left = (state.pendingEvents ?? []).find(
            (e) => e.type === "PERMANENT_LEFT"
        );
        expect(left).toMatchObject({ keywords: ["flying"] });
    });

    it("`requireAbility: flying` fires on a leaving flyer and NOT on a leaving ground creature", () => {
        const withFlyer = boardWith([LEAVE_FLYING_WATCHER, FLYER]);
        removePermanentTo(withFlyer, "p1-1", "exile");
        expect(fired(withFlyer)).toBe(1);

        const withGround = boardWith([LEAVE_FLYING_WATCHER, GROUNDER]);
        removePermanentTo(withGround, "p1-1", "exile");
        expect(fired(withGround)).toBe(0);
    });

    it("`excludeAbility: flying` fires on a leaving ground creature and NOT on a leaving flyer", () => {
        const withFlyer = boardWith([LEAVE_GROUND_WATCHER, FLYER]);
        removePermanentTo(withFlyer, "p1-1", "hand");
        expect(fired(withFlyer)).toBe(0);

        const withGround = boardWith([LEAVE_GROUND_WATCHER, GROUNDER]);
        removePermanentTo(withGround, "p1-1", "hand");
        expect(fired(withGround)).toBe(1);
    });

    it("a creature given flying by an anthem leaves WITH flying (CR 603.10a)", () => {
        const state = boardWith([
            LEAVE_FLYING_WATCHER,
            FLYING_ANTHEM,
            GROUNDER,
        ]);
        removePermanentTo(state, "p1-2", "exile");
        expect(fired(state)).toBe(1);
    });
});

describe('"this creature or another … with flying": the source is exempt from the keyword (CR 201.5)', () => {
    it("the source's own entry fires though it has no flying", () => {
        const state = boardWith([OR_SELF_WATCHER]);
        emitPermanentEntered(state, state.players[0].battlefield[0]);
        expect(fired(state)).toBe(1);
    });

    it("another creature without flying entering does NOT fire", () => {
        const state = boardWith([OR_SELF_WATCHER]);
        createTokenPermanents(state, GROUND_TOKEN, "p1", 1);
        expect(fired(state)).toBe(0);
    });

    it("another creature with flying entering fires", () => {
        const state = boardWith([OR_SELF_WATCHER]);
        createTokenPermanents(state, FLYER_TOKEN, "p1", 1);
        expect(fired(state)).toBe(1);
    });

    it("an opponent's creature with flying entering does NOT fire (scope gates before the exemption)", () => {
        const state = boardWith([OR_SELF_WATCHER]);
        createTokenPermanents(state, FLYER_TOKEN, "p2", 1);
        expect(fired(state)).toBe(0);
    });

    it("the source's own death fires though it had no flying", () => {
        const state = boardWith([OR_SELF_WATCHER]);
        removePermanentTo(state, "p1-0", "graveyard");
        expect(fired(state)).toBe(1);
    });

    it("another creature without flying dying does NOT fire; one with flying does", () => {
        const ground = boardWith([OR_SELF_WATCHER, GROUNDER]);
        removePermanentTo(ground, "p1-1", "graveyard");
        expect(fired(ground)).toBe(0);

        const flyer = boardWith([OR_SELF_WATCHER, FLYER]);
        removePermanentTo(flyer, "p1-1", "graveyard");
        expect(fired(flyer)).toBe(1);
    });
});
