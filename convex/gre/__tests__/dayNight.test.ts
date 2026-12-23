// Daybound / nightbound and the day/night designation.
//   CR 702.145b/e — the static abilities: enters transformed at night, turns
//     with the designation, and can't transform any other way.
//   CR 702.145c/d/f/g — the "any time" checks.
//   CR 731.1 / 731.2, 502.2 — the designation and its untap-step check.
import { describe, it, expect } from "vitest";
import type { CardInstanceState, GameState } from "../state";
import {
    buildSpellContext,
    createTokenPermanents,
    emitPermanentEntered,
    phaseInBundle,
    resolveTopOfStack,
} from "../state";
import { advancePhase } from "../phases";
import { checkStateBasedActions } from "../sba";
import { becomeDayOrNight, checkDayNight } from "../dayNight";
import { applyCopy } from "../copy";
import { transformPermanent } from "../transform";
import { compactState, expandState } from "../serialize";
import { buildStateFromScenario, specFromState } from "../scenarioBuilder";
import { getCardByName, registerTokenDefinition } from "../../cards";
import type { CardDefinition, CardType } from "../../cards/types";
import { projectPublicState } from "../../gameProjections";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";

const WOLF = "test-daybound-front-702-145";
const WOLF_DEF = {
    id: WOLF,
    name: "Test Villager",
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"] as CardType[],
    subtypes: ["Human", "Werewolf"],
    power: 2,
    toughness: 2,
    staticAbilities: ["daybound"],
    backFace: {
        name: "Test Howler",
        types: ["Creature"] as CardType[],
        subtypes: ["Werewolf"],
        colors: ["G"],
        power: 4,
        toughness: 4,
        staticAbilities: ["nightbound"],
    },
} as unknown as CardDefinition;
registerTokenDefinition(WOLF_DEF);

const CLONE = "test-single-faced-702-145";
registerTokenDefinition({
    id: CLONE,
    name: "Test Single-Faced",
    rarity: "common",
    manaCost: {},
    types: ["Creature"],
    power: 0,
    toughness: 1,
} as unknown as CardDefinition);

// A transforming card without daybound: only an instruction turns it.
const FLIP = "test-transforming-front-707-8a";
registerTokenDefinition({
    id: FLIP,
    name: "Test Flipper",
    rarity: "common",
    manaCost: { U: 1 },
    types: ["Creature"],
    subtypes: ["Human"],
    power: 1,
    toughness: 1,
    backFace: {
        name: "Test Flipped",
        types: ["Creature"],
        subtypes: ["Horror"],
        colors: ["U"],
        power: 5,
        toughness: 5,
    },
} as unknown as CardDefinition);

const wolf = (id: string, controllerId = "p1") =>
    makeInstance(WOLF, {
        id,
        controllerId,
        ownerId: controllerId,
        types: ["Creature"],
        subtypes: ["Human", "Werewolf"],
        power: 2,
        toughness: 2,
        staticAbilities: ["daybound"],
    });

function board(
    p1: CardInstanceState[],
    p2: CardInstanceState[] = [],
    over: Partial<GameState> = {}
): GameState {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: p1 }),
            makePlayer("p2", { battlefield: p2 }),
        ],
        ...over,
    });
}
const find = (state: GameState, id: string) =>
    state.players.flatMap((p) => p.battlefield).find((c) => c.id === id)!;

describe("the designation comes from the keywords (CR 702.145d/g, 731.1)", () => {
    it("starts as neither and becomes day once a daybound permanent is controlled", () => {
        const empty = board([]);
        checkDayNight(empty);
        expect(empty.dayNight).toBeUndefined();

        const state = board([wolf("w")]);
        checkDayNight(state);
        expect(state.dayNight).toBe("day");
        expect(find(state, "w").transformed).toBeUndefined();
    });

    it("the state-based sweep and a permanent entering both reach the check", () => {
        const swept = board([wolf("w")]);
        checkStateBasedActions(swept);
        expect(swept.dayNight).toBe("day");

        const entered = board([wolf("w")]);
        emitPermanentEntered(entered, find(entered, "w"));
        expect(entered.dayNight).toBe("day");
    });

    it("nightbound alone makes it night; beside a daybound permanent it is day", () => {
        const howler = () =>
            makeInstance(CLONE, {
                id: "h",
                controllerId: "p1",
                ownerId: "p1",
                types: ["Creature"],
                staticAbilities: ["nightbound"],
            });
        const alone = board([howler()]);
        checkDayNight(alone);
        expect(alone.dayNight).toBe("night");

        const both = board([howler()], [wolf("w", "p2")]);
        checkDayNight(both);
        expect(both.dayNight).toBe("day");
    });
});

describe("permanents turn with the designation (CR 702.145b/c/e/f)", () => {
    it("turns every daybound permanent, both seats, and back again", () => {
        const state = board([wolf("a")], [wolf("b", "p2")], {
            dayNight: "day",
        });
        becomeDayOrNight(state, "night");
        for (const id of ["a", "b"]) {
            expect(find(state, id)).toMatchObject({
                transformed: true,
                power: 4,
                staticAbilities: ["nightbound"],
            });
        }
        expect(
            state.pendingEvents?.filter(
                (e) => e.type === "PERMANENT_TRANSFORMED"
            )
        ).toHaveLength(2);
        becomeDayOrNight(state, "day");
        for (const id of ["a", "b"]) {
            expect(find(state, id).transformed).toBeUndefined();
            expect(find(state, id).power).toBe(2);
        }
    });

    it("a front-face daybound permanent phasing in at night turns at once", () => {
        const w = wolf("w");
        const state = board([], [], {
            dayNight: "night",
            phasedOut: [
                { id: "w", cards: [w] },
            ] as unknown as GameState["phasedOut"],
        });
        phaseInBundle(state, "w");
        expect(find(state, "w").transformed).toBe(true);
    });

    it("no other instruction transforms it", () => {
        const state = board([wolf("w")], [], { dayNight: "day" });
        const item = pushSpell(state, CLONE, "p1", []);
        buildSpellContext(state, item).transform({
            type: "permanent",
            id: "w",
        });
        expect(find(state, "w").transformed).toBeUndefined();
    });

    it("a single-faced card copying a daybound creature never turns (CR 712.9)", () => {
        const clone = makeInstance(CLONE, {
            id: "c",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Creature"],
        });
        const state = board([clone], [wolf("w", "p2")], { dayNight: "day" });
        applyCopy(state, find(state, "c"), find(state, "w"), {});
        expect(find(state, "c").staticAbilities).toContain("daybound");
        becomeDayOrNight(state, "night");
        expect(find(state, "w").transformed).toBe(true);
        expect(find(state, "c").transformed).toBeUndefined();
    });
});

describe("entering at night (CR 702.145b, 614.12)", () => {
    it.each([
        ["day", undefined, 2],
        ["night", true, 4],
    ] as const)("a daybound spell resolving at %s", (when, transformed, p) => {
        const state = board([], [], { dayNight: when });
        const item = pushSpell(state, WOLF, "p1", []);
        resolveTopOfStack(state);
        const entered = find(state, item.id);
        expect(entered.transformed).toBe(transformed);
        expect(entered.power).toBe(p);
        // It ENTERED that way: nothing transformed (CR 702.145b).
        expect(entered.transformCount).toBeUndefined();
    });

    it("a daybound card put onto the battlefield from a graveyard", () => {
        const dead = { ...wolf("g"), zone: "graveyard" as const };
        const state = makeState({
            dayNight: "night",
            players: [
                makePlayer("p1", { graveyard: [dead] }),
                makePlayer("p2"),
            ],
        });
        const item = pushSpell(state, CLONE, "p1", []);
        buildSpellContext(state, item).returnToBattlefield(
            "p1",
            "g",
            "graveyard"
        );
        expect(find(state, "g")).toMatchObject({ transformed: true, power: 4 });
        expect(find(state, "g").transformCount).toBeUndefined();
    });

    it("a token copy of a daybound creature is double-faced too (CR 707.8a)", () => {
        const state = board([wolf("w")], [], { dayNight: "night" });
        const [id] = createTokenPermanents(
            state,
            { name: "Copy", types: ["Creature"], power: 0, toughness: 0 },
            "p1",
            1,
            undefined,
            { copyOf: { source: wolf("src") } }
        );
        expect(find(state, id).transformed).toBe(true);
    });
});

// CR 702.145b + 614.12 (issue #14094) — "it enters transformed" is an ability
// of the entering permanent, so an ability-loss effect already on the
// battlefield that would apply to it once it has entered removes it: it enters
// front face up. Two synthetic layer-6 statics: Humility's "all creatures", and
// one that reads the ENTERING controller, so a probe asked of the wrong
// controller gives the wrong face.
const HUMBLE = "test-ability-loss-all-14094";
registerTokenDefinition({
    id: HUMBLE,
    name: "Test Humility",
    rarity: "rare",
    manaCost: { W: 2 },
    types: ["Enchantment"],
    staticEffects: [
        {
            kind: "ability-loss",
            applies: (p: { types: readonly string[] }) =>
                p.types.includes("Creature"),
        },
    ],
} as unknown as CardDefinition);
const SILENCER = "test-ability-loss-opponents-14094";
registerTokenDefinition({
    id: SILENCER,
    name: "Test Silencer",
    rarity: "rare",
    manaCost: { U: 2 },
    types: ["Enchantment"],
    staticEffects: [
        {
            kind: "ability-loss",
            applies: (
                p: { types: readonly string[]; controllerId: string },
                src: { controllerId: string }
            ) =>
                p.types.includes("Creature") &&
                p.controllerId !== src.controllerId,
        },
    ],
} as unknown as CardDefinition);
const lock = (def: string, id: string, controllerId: string) =>
    makeInstance(def, {
        id,
        controllerId,
        ownerId: controllerId,
        types: ["Enchantment"],
        zone: "battlefield",
        // CR 613.7a — the timestamp a source has once it began applying.
        staticSeq: 1,
    });

describe("entering at night under ability loss (CR 702.145b, 614.12, issue #14094)", () => {
    it.each([
        ["Humility", HUMBLE, "p1"],
        ["an opponent's lock", SILENCER, "p2"],
    ] as const)(
        "a daybound spell resolving under %s enters front face up",
        (_, def, holder) => {
            const state = board([], [], { dayNight: "night" });
            state.players
                .find((p) => p.id === holder)!
                .battlefield.push(lock(def, "lock", holder));
            const item = pushSpell(state, WOLF, "p1", []);
            resolveTopOfStack(state);
            expect(find(state, item.id).transformed).toBeUndefined();
            expect(find(state, item.id).power).toBe(2);
        }
    );

    it("a lock that does not apply to it leaves it entering back face up", () => {
        const state = board([lock(SILENCER, "lock", "p1")], [], {
            dayNight: "night",
        });
        const item = pushSpell(state, WOLF, "p1", []);
        resolveTopOfStack(state);
        expect(find(state, item.id)).toMatchObject({
            transformed: true,
            power: 4,
        });
        expect(find(state, item.id).transformCount).toBeUndefined();
    });

    it("a card put onto the battlefield under Humility enters front face up", () => {
        const dead = { ...wolf("g"), zone: "graveyard" as const };
        const state = makeState({
            dayNight: "night",
            players: [
                makePlayer("p1", {
                    graveyard: [dead],
                    battlefield: [lock(HUMBLE, "lock", "p1")],
                }),
                makePlayer("p2"),
            ],
        });
        const item = pushSpell(state, CLONE, "p1", []);
        buildSpellContext(state, item).returnToBattlefield(
            "p1",
            "g",
            "graveyard"
        );
        expect(find(state, "g").transformed).toBeUndefined();
        expect(find(state, "g").power).toBe(2);
    });

    it("the put-onto-battlefield probe asks about the controller it enters under", () => {
        // An opponent's card, put onto the battlefield under p1's control,
        // beside p1's lock on opponents' creatures: once entered, p1 controls
        // it, the lock does not apply, and it enters back face up.
        const dead = { ...wolf("g", "p2"), zone: "graveyard" as const };
        const state = makeState({
            dayNight: "night",
            players: [
                makePlayer("p1", {
                    battlefield: [lock(SILENCER, "lock", "p1")],
                }),
                makePlayer("p2", { graveyard: [dead] }),
            ],
        });
        const item = pushSpell(state, CLONE, "p1", []);
        buildSpellContext(state, item).returnToBattlefield(
            "p2",
            "g",
            "graveyard",
            "p1"
        );
        expect(find(state, "g").controllerId).toBe("p1");
        expect(find(state, "g")).toMatchObject({ transformed: true, power: 4 });
        // It ENTERED that way: entering front face up and turning at once
        // would be a transform (CR 702.145b).
        expect(find(state, "g").transformCount).toBeUndefined();
    });

    it("a token copy of a daybound creature under Humility enters front face up", () => {
        const state = board([wolf("w"), lock(HUMBLE, "lock", "p1")], [], {
            dayNight: "night",
        });
        const [id] = createTokenPermanents(
            state,
            { name: "Copy", types: ["Creature"], power: 0, toughness: 0 },
            "p1",
            1,
            undefined,
            { copyOf: { source: wolf("src") } }
        );
        expect(find(state, id).transformed).toBeUndefined();
    });
});

describe("a token copy of a back-face-up permanent (CR 707.8a)", () => {
    const copyToken = (state: GameState, source: CardInstanceState) =>
        createTokenPermanents(
            state,
            { name: "Copy", types: ["Creature"], power: 0, toughness: 0 },
            "p1",
            1,
            undefined,
            { copyOf: { source } }
        )[0];
    const nightBoard = () => {
        const state = board([wolf("w")], [], { dayNight: "day" });
        becomeDayOrNight(state, "night");
        state.pendingEvents = [];
        return state;
    };

    it("enters back face up, transforms nothing, and turns when it becomes day (CR 702.145f)", () => {
        const state = nightBoard();
        const id = copyToken(state, find(state, "w"));
        expect(find(state, id)).toMatchObject({
            transformed: true,
            power: 4,
            staticAbilities: ["nightbound"],
        });
        expect(find(state, id).transformCount).toBeUndefined();
        expect(
            state.pendingEvents?.filter(
                (e) => e.type === "PERMANENT_TRANSFORMED"
            )
        ).toHaveLength(0);
        becomeDayOrNight(state, "day");
        expect(find(state, "w").transformed).toBeUndefined();
        expect(find(state, id).transformed).toBeUndefined();
        expect(find(state, id)).toMatchObject({
            power: 2,
            staticAbilities: ["daybound"],
        });
    });

    it("a transforming creature without daybound obeys a transform instruction (CR 701.27a)", () => {
        const flipper = makeInstance(FLIP, {
            id: "f",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Creature"],
            subtypes: ["Human"],
            power: 1,
            toughness: 1,
        });
        const state = board([flipper]);
        transformPermanent(state, find(state, "f"));
        const id = copyToken(state, find(state, "f"));
        expect(find(state, id)).toMatchObject({ transformed: true, power: 5 });
        const item = pushSpell(state, CLONE, "p1", []);
        buildSpellContext(state, item).transform({ type: "permanent", id });
        expect(find(state, id).transformed).toBeUndefined();
        expect(find(state, id).power).toBe(1);
    });

    it("a single-faced card copying it still never turns (CR 712.9)", () => {
        const clone = makeInstance(CLONE, {
            id: "c",
            controllerId: "p1",
            ownerId: "p1",
            types: ["Creature"],
        });
        const state = nightBoard();
        state.players[0].battlefield.push(clone);
        applyCopy(state, find(state, "c"), find(state, "w"), {});
        expect(find(state, "c").power).toBe(4);
        becomeDayOrNight(state, "day");
        expect(find(state, "c").transformed).toBeUndefined();
        expect(find(state, "c").power).toBe(4);
    });

    it("round-trips through the Scenario Spec with both faces (ADR 0189)", () => {
        const def = getCardByName("Tamiyo, Inquisitive Student");
        const live = board([
            makeInstance(def.id, {
                id: "t",
                controllerId: "p1",
                ownerId: "p1",
                types: def.types.slice(),
                power: def.power,
                toughness: def.toughness,
            }),
        ]);
        transformPermanent(live, find(live, "t"));
        const id = copyToken(live, find(live, "t"));
        const { spec, dropped, notCaptured } = specFromState(live, {
            mySeatId: "p1",
        });
        expect([...dropped, ...notCaptured]).toEqual([]);
        const state = buildStateFromScenario(live, spec);
        const token = state.players[0].battlefield.find((c) => c.isToken)!;
        expect(token.card).toEqual(find(live, id).card);
        expect(token.transformedFrom).toBe(def.id);
        const item = pushSpell(state, CLONE, "p1", []);
        buildSpellContext(state, item).transform({
            type: "permanent",
            id: token.id,
        });
        expect(token.transformed).toBeUndefined();
        expect(token.card).toEqual({ id: def.id });
    });

    it("keeps both faces through a save and the client projection", () => {
        const live = nightBoard();
        const id = copyToken(live, find(live, "w"));
        const state = expandState(compactState(live));
        for (const viewer of ["p1", "p2"]) {
            const seen = projectPublicState(state, 1, viewer)
                .players.flatMap((p) => p.battlefield)
                .find((c) => c.id === id)!;
            expect(seen).toMatchObject({ transformed: true, power: 4 });
        }
        becomeDayOrNight(state, "day");
        expect(find(state, id)).toMatchObject({ power: 2 });
        expect(find(state, id).transformed).toBeUndefined();
    });
});

describe("the untap-step check (CR 502.2, 731.2)", () => {
    /** Out of cleanup, through the next turn's untap step, into its upkeep. */
    const endTurn = (state: GameState) => {
        state.phase = "CLEANUP";
        advancePhase(state);
        expect(state.phase).toBe("UPKEEP");
    };
    const turnOver = (
        dayNight: GameState["dayNight"],
        cast: number,
        opponentCast = 0
    ) => {
        const state = board([wolf("w")], [], { dayNight });
        if (dayNight === "night") becomeDayOrNight(state, "night");
        state.players[0].spellsCastThisTurn = cast;
        state.players[1].spellsCastThisTurn = opponentCast;
        endTurn(state);
        return state;
    };

    it.each([
        ["day", 0, 3, "night"],
        ["day", 1, 0, "day"],
        ["night", 1, 5, "night"],
        ["night", 2, 0, "day"],
    ] as const)(
        "%s, active player cast %i (opponent %i) → %s",
        (from, cast, opp, to) => {
            expect(turnOver(from, cast, opp).dayNight).toBe(to);
        }
    );

    it("turns the permanents, and leaves no count behind", () => {
        const state = turnOver("day", 0);
        expect(find(state, "w").transformed).toBe(true);
        expect(state.previousTurnActiveSpells).toBeUndefined();
    });

    it("does nothing while it is neither (CR 731.2c)", () => {
        const state = board([]);
        endTurn(state);
        expect(state.dayNight).toBeUndefined();
    });

    it("reads the turn actually taken when the next one is skipped", () => {
        const state = board([], [], { dayNight: "day" });
        state.players[0].spellsCastThisTurn = 1;
        state.players[1].skipNextTurn = 1;
        endTurn(state);
        expect(state.activePlayerId).toBe("p1");
        expect(state.dayNight).toBe("day");
    });
});

describe("persistence and the wire", () => {
    it("survives a save and reaches both viewers", () => {
        const state = board([wolf("w")], [], { dayNight: "day" });
        becomeDayOrNight(state, "night");
        const back = expandState(compactState(state));
        expect(back.dayNight).toBe("night");
        for (const viewer of ["p1", "p2"]) {
            const projected = projectPublicState(state, 1, viewer);
            expect(projected.dayNight).toBe("night");
            const seen = projected.players
                .flatMap((p) => p.battlefield)
                .find((c) => c.id === "w")!;
            expect(seen).toMatchObject({ transformed: true, power: 4 });
        }
    });

    it("round-trips through the Scenario Spec, and is not inherited", () => {
        const state = buildStateFromScenario(makeState(), {
            cards: [],
            dayNight: "night",
        });
        expect(state.dayNight).toBe("night");
        const { spec } = specFromState(state, {
            mySeatId: state.players[0].id,
        });
        expect(spec.dayNight).toBe("night");
        expect(
            buildStateFromScenario(state, { cards: [] }).dayNight
        ).toBeUndefined();
    });
});
