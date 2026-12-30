// Tapped-for-mana triggers played through the real payment, resolution and
// prediction paths (CR 106.12, CR 605.1b, CR 605.4a, CR 605.5a). The cards are
// compiled here from their Oracle text: the packed catalogue is the base's.

import { describe, expect, it } from "vitest";
import {
    submitChoice,
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../cards/__tests__/setup.helper";
import {
    tapSourceIntoPayment,
    tapUntap,
    tryAutoCommitPendingCast,
} from "../game";
import * as game from "../game";
import { getCardByName } from "../cards";
import { preloadDefinitions } from "../cards/registry";
import { projectPublicState } from "../gameProjections";
import { compiledDefinition } from "../oracle/__tests__/compiledDefinition.fixture";
import { buildAutoTapSources, solveSmartAutoTap } from "../gre/autoTap";
import { boardManaCensus } from "../gre/manaAvailability";
import { tryCommitAttackManaTax } from "../gre/attackDeclaration";
import { untapSourceFromPayment } from "../gre/paymentRollback";
import {
    emitPermanentTapped,
    processPendingActionTriggers,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../gre/state";
import type { ManaCost } from "../cards/types";
import type { Id } from "../_generated/dataModel";
import {
    gameStateSeed,
    makeMutationCtx,
    runMutation,
    type Handler,
} from "./gameMutationHarness.fixture";

const FOREST = "6f1c8cb0-38eb-408b-94e8-16db83999b3b";
const SNOW_FOREST = "4c0ad95c-d62c-4138-ada0-fa39a63a449e";
const TAIGA = "60df6592-0b3b-4b87-aeb2-8fa94b4fb7be";
const ELVES = "d4f1cc9e-4f99-4c26-ac1b-8ef069fa8ceb";
const BEARS = "ce2d603a-3231-4a8c-bf39-1617586ea870";
const WILD_GROWTH = "fd896dfa-66c0-4327-8e5b-489bbe350c95";

const compiled = (
    name: string,
    typeLine: string,
    manaCost: string,
    oracleText: string,
    stats: { power?: string; toughness?: string } = {}
) => {
    const definition = compiledDefinition({
        name,
        typeLine,
        manaCost,
        oracleText,
        ...stats,
    });
    preloadDefinitions([definition]);
    return definition.id;
};
const UTOPIA_SPRAWL = compiled(
    "Utopia Sprawl",
    "Enchantment — Aura",
    "{G}",
    "Enchant Forest\nAs this Aura enters, choose a color.\nWhenever enchanted Forest is tapped for mana, its controller adds an additional one mana of the chosen color."
);
const MARKET_FESTIVAL = compiled(
    "Market Festival",
    "Enchantment — Aura",
    "{3}{G}",
    "Enchant land\nWhenever enchanted land is tapped for mana, its controller adds an additional two mana in any combination of colors."
);
const VERDANT_HAVEN = compiled(
    "Verdant Haven",
    "Enchantment — Aura",
    "{2}{G}",
    "Enchant land\nWhen this Aura enters, you gain 2 life.\nWhenever enchanted land is tapped for mana, its controller adds an additional one mana of any color."
);
const OVERABUNDANCE = compiled(
    "Overabundance",
    "Enchantment",
    "{1}{R}{G}",
    "Whenever a player taps a land for mana, that player adds one mana of any type that land produced, and this enchantment deals 1 damage to the player."
);
const ORCHARD = compiled(
    "Forbidden Orchard",
    "Land",
    "",
    "{T}: Add one mana of any color.\nWhenever you tap this land for mana, target opponent creates a 1/1 colorless Spirit creature token."
);
const BURNING_EARTH = compiled(
    "Burning Earth",
    "Enchantment",
    "{3}{R}",
    "Whenever a player taps a nonbasic land for mana, this enchantment deals 1 damage to that player."
);
const LAVALEAPER = compiled(
    "Lavaleaper",
    "Creature — Elemental",
    "{3}{R}",
    "All creatures have haste.\nWhenever a player taps a basic land for mana, that player adds one mana of any type that land produced.",
    { power: "4", toughness: "4" }
);
const LEYLINE = compiled(
    "Leyline of Abundance",
    "Enchantment",
    "{2}{G}{G}",
    "If this card is in your opening hand, you may begin the game with it on the battlefield.\nWhenever you tap a creature for mana, add an additional {G}.\n{6}{G}{G}: Put a +1/+1 counter on each creature you control."
);

const permanent = (
    cardId: string,
    id: string,
    over: Partial<CardInstanceState> = {}
) =>
    makeInstance(cardId, {
        id,
        controllerId: "p1",
        ownerId: "p1",
        ...over,
    });

function board(
    mine: CardInstanceState[],
    theirs: CardInstanceState[] = [],
    hand: CardInstanceState[] = []
): GameState {
    return makeState({
        players: [
            makePlayer("p1", { battlefield: mine, hand }),
            makePlayer("p2", { battlefield: theirs }),
        ],
    });
}

const theirs = (cardId: string, id: string) =>
    permanent(cardId, id, { controllerId: "p2", ownerId: "p2" });

const sprawl = (color: string) =>
    permanent(UTOPIA_SPRAWL, "sprawl", {
        attachedTo: "land",
        chosenModeId: color,
    });

/** The pool as it reads, empty colours dropped. */
const poolOf = (state: GameState, seat = 0) =>
    Object.fromEntries(
        Object.entries(state.players[seat].manaPool).filter(
            ([, n]) => typeof n === "number" && n > 0
        )
    );

/** Taps `id` into a cost payment, through the real payment path. */
function pay(state: GameState, id = "land", choice?: number) {
    const player = state.players[0];
    const card = player.battlefield.find((c) => c.id === id)!;
    const tapped: string[] = [];
    tapSourceIntoPayment(state, player, card, choice, tapped);
    return card;
}

/** The trigger pass behind a for-mana tap made with priority. */
function tapAtPriority(state: GameState, id: string, produced: ManaCost) {
    const owner = state.players.find((p) =>
        p.battlefield.some((c) => c.id === id)
    )!;
    const card = owner.battlefield.find((c) => c.id === id)!;
    card.isTapped = true;
    emitPermanentTapped(state, card, true, produced);
    processPendingActionTriggers(state);
}

describe("Utopia Sprawl — mana of the chosen color (CR 607.2d, CR 605.4a)", () => {
    it("the Forest pays two mana, the second in the chosen color, off the stack", () => {
        const state = board([permanent(FOREST, "land"), sprawl("W")]);
        const land = pay(state);
        expect(poolOf(state)).toEqual({ G: 1, W: 1 });
        expect(state.stack).toHaveLength(0);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        // Stamped on the land, so the undo refunds it.
        expect(land.tapBonusMana).toEqual({ W: 1 });
        const projected = projectPublicState(state, 1, "p1");
        expect(projected.players[0].manaPool.W).toBe(1);
    });

    it("a source that chose no color adds nothing (CR 106.5)", () => {
        const aura = permanent(UTOPIA_SPRAWL, "sprawl", { attachedTo: "land" });
        const state = board([permanent(FOREST, "land"), aura]);
        expect(boardManaCensus(state.players[0].battlefield).now).toHaveLength(
            1
        );
        pay(state);
        expect(poolOf(state)).toEqual({ G: 1 });
    });

    it("the mana census counts two units, the second only the chosen color", () => {
        const state = board([permanent(FOREST, "land"), sprawl("W")]);
        const { now } = boardManaCensus(state.players[0].battlefield);
        expect(now.map((unit) => [...unit]).sort()).toEqual([["G"], ["W"]]);
    });

    it("auto-tap pays {G}{W} off the one Forest, and refuses {G}{U}", () => {
        const state = board([permanent(FOREST, "land"), sprawl("W")]);
        const { battlefield, manaPool } = state.players[0];
        const plan = (cost: Record<string, number>) =>
            solveSmartAutoTap(
                manaPool,
                cost as never,
                [] as never,
                buildAutoTapSources(battlefield),
                [],
                undefined,
                () => 0
            );
        expect(plan({ G: 1, W: 1 })?.map((step) => step.cardId)).toEqual([
            "land",
        ]);
        expect(plan({ G: 1, U: 1 })).toBeNull();
    });

    it("beside Wild Growth on one Forest, BOTH bonuses arrive in a payment", () => {
        const state = board([
            permanent(FOREST, "land"),
            permanent(WILD_GROWTH, "growth", { attachedTo: "land" }),
            sprawl("W"),
        ]);
        const land = pay(state);
        expect(poolOf(state)).toEqual({ G: 2, W: 1 });
        expect(land.tapBonusMana).toEqual({ G: 1, W: 1 });
        // The commit-time flush adds neither again.
        processPendingActionTriggers(state);
        expect(poolOf(state)).toEqual({ G: 2, W: 1 });
    });
});

describe("Market Festival — two mana in any combination of colors", () => {
    it.each([
        ["first", ["fest", "sprawl"]],
        ["last", ["sprawl", "fest"]],
    ])("beside Utopia Sprawl, listed %s, in a payment", (_where, order) => {
        const auras: Record<string, CardInstanceState> = {
            fest: permanent(MARKET_FESTIVAL, "fest", { attachedTo: "land" }),
            sprawl: sprawl("W"),
        };
        const state = board([
            permanent(FOREST, "land"),
            ...order.map((id) => auras[id]!),
        ]);
        pay(state);
        submitChoice(state, ["U"]);
        submitChoice(state, ["R"]);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(poolOf(state)).toEqual({ G: 1, W: 1, U: 1, R: 1 });
    });

    it("asks once per mana, and both land in the tapper's pool", () => {
        const aura = permanent(MARKET_FESTIVAL, "fest", { attachedTo: "land" });
        const state = board([permanent(FOREST, "land"), aura]);
        expect(boardManaCensus(state.players[0].battlefield).now).toHaveLength(
            3
        );
        tapAtPriority(state, "land", { G: 1 });
        submitChoice(state, ["U"]);
        submitChoice(state, ["R"]);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
        expect(poolOf(state)).toEqual({ U: 1, R: 1 });
    });
});

describe("Overabundance — a mana ability that also deals damage (CR 605.1b)", () => {
    it("adds the mana and deals 1 damage to the tapper, off the stack", () => {
        const state = board(
            [permanent(FOREST, "land")],
            [theirs(OVERABUNDANCE, "over")]
        );
        pay(state);
        expect(state.stack).toHaveLength(0);
        expect(poolOf(state)).toEqual({ G: 2 });
        expect(state.players.map((p) => p.life)).toEqual([19, 20]);
    });

    it("undoing the payment tap gives the life back with the mana", () => {
        const state = board([
            permanent(FOREST, "land"),
            permanent(OVERABUNDANCE, "over"),
        ]);
        const land = pay(state);
        expect(land.lifePaidThisTap).toBe(1);
        untapSourceFromPayment(state, state.players[0], land);
        expect(poolOf(state)).toEqual({});
        expect(state.players[0].life).toBe(20);
    });

    it("the priority tap toggles off whole: mana and life both (tapUntap)", async () => {
        const stub = makeMutationCtx("p1", [
            gameStateSeed(
                board([
                    permanent(FOREST, "land"),
                    permanent(OVERABUNDANCE, "over"),
                ])
            ),
        ]);
        const toggle = () =>
            runMutation(
                tapUntap as unknown as Handler<Record<string, unknown>, void>,
                stub.ctx,
                {
                    gameId: "game-1" as Id<"games">,
                    playerId: "p1",
                    cardInstanceId: "land",
                }
            );
        await toggle();
        expect(poolOf(stub.state())).toEqual({ G: 2 });
        expect(stub.state().players[0].life).toBe(19);
        await toggle();
        expect(poolOf(stub.state())).toEqual({});
        expect(stub.state().players[0].life).toBe(20);
    });
});

describe("Forbidden Orchard — a targeted tap trigger uses the stack (CR 605.5a)", () => {
    const spirits = (state: GameState, seat: number) =>
        state.players[seat].battlefield.filter((c) =>
            c.subtypes.includes("Spirit")
        );

    it("goes on the stack once the mana is in the pool, and the opponent gets the Spirit", () => {
        const state = board([permanent(ORCHARD, "land")]);
        tapAtPriority(state, "land", { U: 1 });
        expect(state.stack).toHaveLength(1);
        expect(state.stack[0].targets).toMatchObject([{ id: "p2" }]);
        resolveTopOfStack(state);
        expect(spirits(state, 0)).toHaveLength(0);
        expect(spirits(state, 1)).toHaveLength(1);
        const seen = projectPublicState(state, 1, "p1").players[1].battlefield;
        expect(seen.map((c) => [c.power, c.toughness])).toEqual([[1, 1]]);
    });

    it("tapped while casting: the mana pays, and the trigger lands above the spell", () => {
        const bears = permanent(BEARS, "bears", { zone: "hand" });
        const state = board(
            [permanent(ORCHARD, "land"), permanent(FOREST, "forest")],
            [],
            [bears]
        );
        state.pendingCast = {
            playerId: "p1",
            cardInstanceId: "bears",
            manaCost: { X: 1, G: 1 },
            tappedLandIds: [],
        };
        pay(state, "land", 1);
        // CR 601.2h — the total cost is not paid yet: the trigger waits.
        expect(state.stack).toHaveLength(0);
        expect(poolOf(state)).toEqual({ U: 1 });
        pay(state, "forest");
        expect(tryAutoCommitPendingCast(state, "p1")).not.toBeNull();
        expect(
            state.stack.map((item) => item.triggeredAbilityId !== undefined)
        ).toEqual([false, true]);
    });

    it("tapped by another effect, it does nothing (CR 106.12)", () => {
        const state = board([permanent(ORCHARD, "land")]);
        emitPermanentTapped(state, state.players[0].battlefield[0], false);
        processPendingActionTriggers(state);
        expect(state.stack).toHaveLength(0);
    });
});

describe("basic and nonbasic lands (CR 205.4a)", () => {
    it.each([
        ["Forest", FOREST, 0],
        ["Snow-Covered Forest", SNOW_FOREST, 0],
        ["Taiga", TAIGA, 1],
    ])("Burning Earth watches %s: %#", (_name, land, triggers) => {
        const state = board([
            permanent(land, "land"),
            permanent(BURNING_EARTH, "earth"),
        ]);
        tapAtPriority(state, "land", { G: 1 });
        expect(state.stack).toHaveLength(triggers);
    });

    it.each([
        ["Forest", FOREST, { G: 1 }, 2],
        ["Taiga", TAIGA, {}, 1],
    ])("Lavaleaper doubles %s: %#", (_name, land, bonus, units) => {
        const state = board([
            permanent(land, "land"),
            permanent(LAVALEAPER, "leaper"),
        ]);
        // The prediction and the tap agree.
        expect(boardManaCensus(state.players[0].battlefield).now).toHaveLength(
            units
        );
        tapAtPriority(state, "land", { G: 1 });
        expect(poolOf(state)).toEqual(bonus);
    });
});

describe("Leyline of Abundance — a creature you tap for mana", () => {
    it("adds {G} for your creature, not for a land or an opponent's creature", () => {
        const state = board(
            [
                permanent(ELVES, "elves"),
                permanent(FOREST, "land"),
                permanent(LEYLINE, "leyline"),
            ],
            [theirs(ELVES, "their-elves")]
        );
        tapAtPriority(state, "land", { G: 1 });
        tapAtPriority(state, "their-elves", { G: 1 });
        expect(poolOf(state)).toEqual({});
        tapAtPriority(state, "elves", { G: 1 });
        expect(poolOf(state)).toEqual({ G: 1 });
        expect(poolOf(state, 1)).toEqual({});
    });
});

// CR 605.4a — a triggered mana ability resolves at once, also when it asks a
// choice: nothing overtakes it, and it stays part of the tap that fired it.
describe("a triggered mana ability that asks a choice", () => {
    const havenOn = (land: string, over: Partial<GameState> = {}) => {
        const state = board(
            [
                permanent(land, "land"),
                permanent(VERDANT_HAVEN, "haven", { attachedTo: "land" }),
            ],
            [],
            [permanent(BEARS, "bears", { zone: "hand" })]
        );
        return Object.assign(state, over);
    };
    const casting = (manaCost: Record<string, number>) => ({
        pendingCast: {
            playerId: "p1",
            cardInstanceId: "bears",
            manaCost,
            tappedLandIds: [] as string[],
        } as GameState["pendingCast"],
    });
    const stackOf = (state: GameState) =>
        state.stack.map((item) => item.triggeredAbilityId ?? item.id);

    it("undoing the payment tap refunds the chosen mana too", () => {
        const state = havenOn(FOREST);
        const land = pay(state);
        submitChoice(state, ["W"]);
        expect(poolOf(state)).toEqual({ G: 1, W: 1 });
        untapSourceFromPayment(state, state.players[0], land);
        expect(poolOf(state)).toEqual({});
    });

    it("the spell being paid for is not cast above it, and commits on the answer", () => {
        const state = havenOn(FOREST, casting({ G: 1 }));
        pay(state);
        expect(tryAutoCommitPendingCast(state, "p1")).toBeNull();
        submitChoice(state, ["W"]);
        // Cast, not resolved: the opponent may respond.
        expect(stackOf(state)).toEqual(["bears"]);
        expect(poolOf(state)).toEqual({ W: 1 });
    });

    it("the chosen mana pays for the spell", () => {
        const state = havenOn(FOREST, casting({ G: 1, W: 1 }));
        pay(state);
        submitChoice(state, ["W"]);
        expect(stackOf(state)).toEqual(["bears"]);
        expect(poolOf(state)).toEqual({});
    });

    it("the land's own stack trigger waits for it, at priority and mid-cast", () => {
        const atPriority = havenOn(ORCHARD);
        tapAtPriority(atPriority, "land", { U: 1 });
        submitChoice(atPriority, ["W"]);
        expect(stackOf(atPriority)).toEqual(["forbidden-orchard-trigger"]);
        expect(poolOf(atPriority)).toEqual({ W: 1 });

        const midCast = havenOn(ORCHARD, casting({ X: 1, G: 1, C: 1 }));
        pay(midCast, "land", 1);
        submitChoice(midCast, ["W"]);
        // Not paid yet: the trigger is still waiting for the spell.
        expect(stackOf(midCast)).toEqual([]);
        midCast.pendingCast!.manaCost = { U: 1, W: 1 };
        tryAutoCommitPendingCast(midCast, "p1");
        expect(stackOf(midCast)).toEqual([
            "bears",
            "forbidden-orchard-trigger",
        ]);
    });

    it("a second land tapped before the answer resolves its own once", () => {
        const state = havenOn(FOREST);
        state.players[0].battlefield.push(
            permanent(FOREST, "forest"),
            permanent(WILD_GROWTH, "growth", { attachedTo: "forest" })
        );
        pay(state);
        pay(state, "forest");
        submitChoice(state, ["W"]);
        expect(poolOf(state)).toEqual({ G: 3, W: 1 });
        expect(state.stack).toHaveLength(0);
    });

    it("priority stays with the caster on the opponent's turn", () => {
        const state = havenOn(FOREST, {
            ...casting({ X: 5 }),
            activePlayerId: "p2",
            priorityPlayerId: "p1",
        });
        pay(state);
        submitChoice(state, ["W"]);
        expect(state.priorityPlayerId).toBe("p1");
    });
});

// The same abilities inside every window a cost is paid in, through the public
// mutations.
describe("triggered mana abilities inside another payment", () => {
    const named = (
        name: string,
        id: string,
        over: Partial<CardInstanceState> = {}
    ) => permanent(getCardByName(name).id, id, over);
    const played = (state: GameState) => {
        const stub = makeMutationCtx("p1", [gameStateSeed(state, 1)]);
        const run = (
            name: keyof typeof game,
            playerId: string,
            args: Record<string, unknown> = {}
        ) =>
            runMutation(
                game[name] as unknown as Handler<Record<string, unknown>, void>,
                stub.asUser(playerId),
                { gameId: "game-1" as Id<"games">, playerId, ...args }
            );
        const now = () => stub.state() as GameState;
        const answer = (playerId: string, id: string) => {
            const head = now().pendingChoices![0];
            return run("submitResolutionChoice", playerId, {
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: [id],
            });
        };
        return { run, now, answer };
    };

    it("a may-pay window: every land's bonus arrives, and pays (CR 608.2g)", async () => {
        const state = board([
            permanent(FOREST, "f1"),
            permanent(FOREST, "f2"),
            permanent(WILD_GROWTH, "w1", { attachedTo: "f1" }),
            permanent(WILD_GROWTH, "w2", { attachedTo: "f2" }),
        ]);
        const bolt = pushSpell(
            state,
            getCardByName("Lightning Bolt").id,
            "p1",
            [{ type: "player", id: "p2" }]
        );
        pushSpell(state, getCardByName("Convolute").id, "p2", [
            { type: "spell", id: bolt.id },
        ]);
        resolveTopOfStack(state);
        const { run, now } = played(state);
        await run("submitMayPay", "p1", { accept: true });
        // Paid {4}: the Bolt was not countered, and nothing else is left.
        expect(poolOf(now())).toEqual({});
        expect(now().stack.map((i) => i.id)).toEqual([bolt.id]);
    });

    it("an attack tax waits for the colour, then the attack goes on (CR 508.1i)", async () => {
        const state = board(
            [
                named("Goblin Guide", "guide"),
                permanent(FOREST, "f1"),
                permanent(VERDANT_HAVEN, "haven", { attachedTo: "f1" }),
            ],
            [
                named("Propaganda", "prop", {
                    controllerId: "p2",
                    ownerId: "p2",
                }),
            ]
        );
        state.phase = "DECLARE_ATTACKERS";
        state.combat = {
            attackerIds: ["guide"],
            blockerAssignments: {},
            pendingAttackManaTax: {
                playerId: "p1",
                cost: { X: 2 },
                reason: "Propaganda",
                tappedLandIds: [],
            },
        } as unknown as GameState["combat"];
        const tapped = state.players[0].battlefield[1];
        tapSourceIntoPayment(
            state,
            state.players[0],
            tapped,
            undefined,
            state.combat!.pendingAttackManaTax!.tappedLandIds
        );
        state.players[0].manaPool.G = 2;
        expect(tryCommitAttackManaTax(state)).toBe(false);
        submitChoice(state, ["W"]);
        expect(state.combat!.pendingAttackManaTax).toBeUndefined();
        expect(state.stack.map((i) => i.triggeredAbilityId)).toEqual([
            "goblin-guide-attack-reveal",
        ]);
    });

    it("an assisting player's colour pick leaves priority with the caster (CR 702.132a)", () => {
        const state = board(
            [],
            [
                theirs(FOREST, "g1"),
                { ...theirs(VERDANT_HAVEN, "haven"), attachedTo: "g1" },
            ]
        );
        state.pendingCast = {
            playerId: "p1",
            cardInstanceId: "spell",
            manaCost: { X: 5 },
            tappedLandIds: [],
        } as GameState["pendingCast"];
        tapSourceIntoPayment(
            state,
            state.players[1],
            state.players[1].battlefield[0],
            undefined,
            []
        );
        submitChoice(state, ["W"]);
        expect(poolOf(state, 1)).toEqual({ G: 1, W: 1 });
        expect(state.priorityPlayerId).toBe("p1");
    });

    it("a replacement-order answer commits the cast it held (CR 616.1)", async () => {
        const state = board(
            [
                permanent(FOREST, "f1"),
                permanent(OVERABUNDANCE, "over"),
                named("Furnace of Rath", "furnace"),
            ],
            [],
            [permanent(BEARS, "bears", { zone: "hand" })]
        );
        // Doubled, then 1 prevented, or the other way round: the order matters.
        state.targetPreventionShields = [
            {
                targetType: "player",
                targetId: "p1",
                remaining: 1,
                duration: { phase: "end-of-turn" },
            },
        ];
        const { run, now } = played(state);
        await run("announceCast", "p1", { cardInstanceId: "bears" });
        await run("tapForPayment", "p1", {
            payments: [{ cardInstanceId: "f1" }],
        });
        const head = now().pendingChoices![0];
        expect(head.kind).toBe("replacement-order");
        await run("submitReplacementOrder", "p1", {
            optionId: head.options![0].id,
        });
        expect(now().pendingCast).toBeUndefined();
        expect(now().stack.map((i) => i.id)).toEqual(["bears"]);
    });

    it("cancelling the cast gives back the life the tap cost", async () => {
        const state = board(
            [
                permanent(FOREST, "f1"),
                permanent(FOREST, "f2"),
                permanent(OVERABUNDANCE, "over"),
            ],
            [],
            [permanent(LEYLINE, "leyline", { zone: "hand" })]
        );
        const { run, now } = played(state);
        await run("announceCast", "p1", { cardInstanceId: "leyline" });
        await run("tapForPayment", "p1", {
            payments: [{ cardInstanceId: "f1" }],
        });
        expect(now().players[0].life).toBe(19);
        await run("cancelCast", "p1");
        expect(now().players[0].life).toBe(20);
        expect(poolOf(now())).toEqual({});
    });
});
