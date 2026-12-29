// The runs about a library's top card, resolved for real from the script the
// compiler emits for a real card: what the opponent sees, what the card does,
// and where it ends up (CR 701.20, CR 608.2c).

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../cards";
import type { CardDefinition, EffectOp } from "../../cards/types";
import { compileCard } from "../../oracle/compile";
import { oracleCard } from "../../oracle/__tests__/oracle.fixture";
import { GOLDEN_FIXTURES } from "../../oracle/grammar/fixtures";
import { projectPublicState } from "../../gameProjections";
import {
    makeInstance,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";
import {
    applyMayPaySubmit,
    applyPendingChoiceSubmit,
} from "../pendingChoiceSubmit";
import { getPlayer, resolveTopOfStack, type GameState } from "../state";

function define(id: string, rest: Partial<CardDefinition>): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { G: 1 },
        types: ["Sorcery"],
        ...rest,
    } as CardDefinition);
    return id;
}
const body = { power: 1, toughness: 1 };
const INSTANT = define("test-tcr-instant", { types: ["Instant"] });
const LAND = define("test-tcr-land", { types: ["Land"], manaCost: {} });
const ELF = define("test-tcr-elf", {
    types: ["Creature"],
    subtypes: ["Elf"],
    ...body,
});
/** A creature whose entry waits for an answer (CR 614.12a). */
const PAYER = define("test-tcr-payer", {
    types: ["Creature"],
    entersWith: { asEnters: [{ kind: "payLife", cap: 1 }] },
    ...body,
});
const FISH = define("test-tcr-fish", {
    types: ["Creature"],
    subtypes: ["Fish"],
    ...body,
});

/** The one script the compiler emits for a fixture card. */
function scriptOf(name: string): EffectOp[] {
    const { card } = GOLDEN_FIXTURES.find((f) => f.card.name === name)!;
    const outcome = compileCard(card);
    if (outcome.state === "unparsed") throw new Error(name);
    const { effects, triggerDescriptors, activatedAbilities } =
        outcome.definition;
    return [
        ...(effects ?? []),
        ...(triggerDescriptors ?? []).flatMap((t) => t.effects ?? []),
        ...(activatedAbilities ?? []).flatMap((a) => a.effects ?? []),
    ];
}

const spells = new Map<string, string>();
/** Resolves `name`'s script over a library with `top` above a Fish. */
function run(name: string, top: string | null): GameState {
    if (!spells.has(name))
        spells.set(
            name,
            define(`test-tcr-run-${spells.size}`, { effects: scriptOf(name) })
        );
    const state = makeState();
    getPlayer(state, "p1").library = (top === null ? [] : [top, FISH]).map(
        (cardId, i) =>
            makeInstance(cardId, {
                id: `lib${i}`,
                controllerId: "p1",
                ownerId: "p1",
                zone: "library",
            })
    );
    pushSpell(state, spells.get(name)!, "p1");
    resolveTopOfStack(state);
    return state;
}

const head = (state: GameState) => state.pendingChoices?.[0];
function pick(state: GameState, ids: string[]): void {
    const choice = head(state)!;
    applyPendingChoiceSubmit(state, {
        playerId: choice.playerId,
        stackItemId: choice.stackItemId,
        step: choice.step,
        choiceId: choice.choiceId,
        cardInstanceIds: ids,
    });
}
const say = (state: GameState, accept: boolean) =>
    applyMayPaySubmit(state, { playerId: "p1", accept });

/** Where the top card is, and whether the opponent has seen it. */
function topCard(state: GameState) {
    const p1 = getPlayer(state, "p1");
    const zone = (
        ["library", "hand", "battlefield", "graveyard"] as const
    ).find((z) => p1[z].some((c) => c.id === "lib0"))!;
    return {
        zone,
        index: p1[zone].findIndex((c) => c.id === "lib0"),
        shown: p1[zone].find((c) => c.id === "lib0")!.knownTo?.includes("p2"),
    };
}
const onTop = { zone: "library", index: 0 };

describe("a looked-at card offered to be revealed: Delver of Secrets", () => {
    const DELVER = "Delver of Secrets // Insectile Aberration";
    it("the look is private; the reveal is public; the card stays on top", () => {
        const state = run(DELVER, INSTANT);
        expect(
            JSON.stringify(projectPublicState(state, 1, "p2"))
        ).not.toContain(INSTANT);
        expect(topCard(state)).toMatchObject(onTop);
        expect(topCard(state).shown).not.toBe(true);
        pick(state, ["lib0"]);
        expect(topCard(state)).toEqual({ ...onTop, shown: true });
        expect(state.stack).toHaveLength(0);
    });

    it("any card may be revealed, and a declined one stays unseen", () => {
        const land = run(DELVER, LAND);
        expect(head(land)?.candidateIds).toEqual(["lib0"]);
        const state = run(DELVER, INSTANT);
        pick(state, []);
        expect(topCard(state)).toMatchObject(onTop);
        expect(topCard(state).shown).not.toBe(true);
    });

    it("transforms the source for an instant alone", () => {
        const [, , , gate] = scriptOf(DELVER) as [
            unknown,
            unknown,
            unknown,
            Extract<EffectOp, { op: "if" }>,
        ];
        expect(gate.then).toEqual([
            { op: "transform", target: { ref: "$source" } },
        ]);
        // The same gate over a visible payoff.
        spells.set(
            "gate",
            define("test-tcr-gate", {
                effects: [
                    ...scriptOf(DELVER).slice(0, 3),
                    {
                        ...gate,
                        then: [
                            { op: "gainLife", player: "controller", amount: 3 },
                        ],
                    },
                ],
            })
        );
        const gained = (top: string, ids: string[]) => {
            const state = run("gate", top);
            const before = getPlayer(state, "p1").life;
            pick(state, ids);
            return getPlayer(state, "p1").life - before;
        };
        expect(gained(INSTANT, ["lib0"])).toBe(3);
        expect(gained(INSTANT, [])).toBe(0);
        expect(gained(LAND, ["lib0"])).toBe(0);
    });
});

describe("a creature type shared with the source: Winnower Patrol", () => {
    /** The script behind an enters trigger, so its source is a permanent. */
    const kinship = (top: string) => {
        const state = makeState();
        getPlayer(state, "p1").library = [
            makeInstance(top, {
                id: "lib0",
                controllerId: "p1",
                ownerId: "p1",
                zone: "library",
            }),
        ];
        const elf = define(`test-tcr-kin-${top}`, {
            types: ["Creature"],
            subtypes: ["Elf", "Warrior"],
            ...body,
            triggerDescriptors: [
                {
                    id: "kin",
                    oracleText: "Kinship",
                    head: { kind: "entered", scope: "self" },
                    effects: scriptOf("Winnower Patrol"),
                },
            ],
        } as Partial<CardDefinition>);
        pushSpell(state, elf, "p1");
        resolveTopOfStack(state);
        resolveTopOfStack(state);
        say(state, true);
        return state;
    };
    it("offers the reveal of a sharing card, and of no other", () => {
        const state = kinship(ELF);
        expect(head(state)?.candidateIds).toEqual(["lib0"]);
        pick(state, ["lib0"]);
        expect(getPlayer(state, "p1").battlefield[0]!.counters?.["+1/+1"]).toBe(
            1
        );
        expect(head(kinship(FISH))?.candidateIds ?? []).toEqual([]);
    });
});

describe("a revealed card put by what it is: Lurking Predators", () => {
    it("a creature enters with no question asked", () => {
        const state = run("Lurking Predators", ELF);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(topCard(state).zone).toBe("battlefield");
    });
    it.each([
        [true, 1],
        [false, 0],
    ])("another card to the bottom: %s", (yes, index) => {
        const state = run("Lurking Predators", LAND);
        expect(topCard(state).shown).toBe(true);
        say(state, yes);
        expect(topCard(state)).toMatchObject({ zone: "library", index });
    });
    it("an empty library asks nothing", () => {
        const state = run("Lurking Predators", null);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(state.stack).toHaveLength(0);
    });
});

// CR 608.2c — what the card was is answered once: the branch that moves it may
// stop for a decision, and the resumed run must not ask again of a card that
// has left the library.
describe("a gated branch that waits for an answer after the card moved", () => {
    it("a creature with an as-enters choice is not offered the bottom", () => {
        const state = run("Lurking Predators", PAYER);
        expect(head(state)?.asEntersKind).toBe("payLife");
        pick(state, ["0"]);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(topCard(state).zone).toBe("battlefield");
        expect(state.stack).toHaveLength(0);
    });
    /** Resolves `effects` over a land on top and one card in hand, which is
     *  then discarded. */
    function loot(id: string, effects: EffectOp[]) {
        const state = makeState();
        const p1 = getPlayer(state, "p1");
        const card = (cardId: string, name: string, zone: "library" | "hand") =>
            makeInstance(cardId, {
                id: name,
                controllerId: "p1",
                ownerId: "p1",
                zone,
            });
        p1.library = [
            card(LAND, "lib0", "library"),
            card(FISH, "lib1", "library"),
        ];
        p1.hand = [card(FISH, "held", "hand")];
        pushSpell(state, define(id, { effects }), "p1");
        resolveTopOfStack(state);
        pick(state, ["held"]);
        return p1;
    }
    it("the land drawn, the discard behind it still happens", () => {
        const outcome = compileCard(
            oracleCard({
                name: "Probe",
                manaCost: "{1}{U}",
                typeLine: "Sorcery",
                power: undefined,
                toughness: undefined,
                oracleText:
                    "Reveal the top card of your library. If it's a land card, draw a card, then discard a card.",
            })
        );
        if (outcome.state === "unparsed") throw new Error("unparsed");
        const p1 = loot("test-tcr-loot", outcome.definition.effects!);
        expect(p1.hand.map((c) => c.id)).toEqual(["lib0"]);
        expect(p1.graveyard.map((c) => c.id)).toContain("held");
    });
    it("a wait after the branch does not run the other one", () => {
        const gain: EffectOp = {
            op: "gainLife",
            player: "controller",
            amount: 1,
        };
        const p1 = loot("test-tcr-after", [
            {
                op: "reveal",
                player: "controller",
                zone: "library",
                count: 1,
                bind: "$top",
            },
            {
                op: "if",
                predicate: {
                    picksMatchFilter: { ref: "$top" },
                    player: "controller",
                    zone: "library",
                    filter: { type: "Land" },
                },
                then: [{ op: "draw", player: "controller", count: 1 }],
                else: [gain, gain, gain],
            },
            {
                op: "choice",
                kind: "choose-hand-card",
                player: "controller",
                zone: "hand",
                count: 1,
                prompt: "Discard a card.",
                bind: "$discarded",
            },
            {
                op: "discard",
                player: "controller",
                cards: { ref: "$discarded" },
            },
        ]);
        expect(p1.life).toBe(20);
        expect(p1.graveyard.map((c) => c.id)).toContain("held");
    });
});

describe("a looked-at card offered to a zone, with a fallback", () => {
    const finish = (state: GameState) => {
        if (head(state)?.kind === "choose-library-card") pick(state, []);
    };
    it("Territory Culler: taken, it is shown and nothing else is asked", () => {
        const state = run("Territory Culler", ELF);
        pick(state, ["lib0"]);
        expect(topCard(state)).toMatchObject({ zone: "hand", shown: true });
        expect(state.pendingChoices ?? []).toHaveLength(0);
    });
    it.each([
        ["Territory Culler", ELF, true, "graveyard", 0],
        ["Territory Culler", LAND, true, "graveyard", 0],
        ["Territory Culler", LAND, false, "library", 0],
        ["Lantern of Revealing", LAND, true, "library", 1],
        ["Lantern of Revealing", ELF, false, "library", 0],
    ])("%s over %s, fallback %s → %s", (name, top, yes, zone, index) => {
        const state = run(name, top);
        // Lantern of Revealing's first ability adds mana and is not this run.
        finish(state);
        say(state, yes);
        expect(topCard(state)).toMatchObject({ zone, index });
        expect(state.stack).toHaveLength(0);
    });
    it("Vivien's Grizzly: a card not taken goes to the bottom", () => {
        const state = run("Vivien's Grizzly", LAND);
        finish(state);
        expect(topCard(state)).toMatchObject({ zone: "library", index: 1 });
        expect(topCard(state).shown).not.toBe(true);
    });
});
