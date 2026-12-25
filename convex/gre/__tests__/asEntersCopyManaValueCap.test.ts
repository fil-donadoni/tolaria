// An as-enters copy off the battlefield capped by the mana spent to cast the
// entering permanent (CR 400.7d / 202.3 / 707.9b — the clause Mockingbird
// prints): only creatures whose mana value is at most that total are offered,
// and a permanent that entered without being cast offers only mana value 0.
import { describe, expect, it } from "vitest";
import {
    putReanimatedSetOnBattlefield,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
} from "../state";
import { applyPendingChoiceSubmit } from "../pendingChoiceSubmit";
import { compactState, expandState } from "../serialize";
import { withTemporaryDefinition } from "../../cards/registry";
import { getDefinition } from "../../cards/index";
import type { CardDefinition } from "../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../cards/__tests__/setup.helper";

const PROBE_ID = "test-14053-mana-capped-copy";
const ZERO_ID = "test-14053-zero-drop";

const probe: CardDefinition = {
    id: PROBE_ID,
    rarity: "rare",
    name: "Mana Capped Copy Probe",
    oracleText:
        "You may have this creature enter as a copy of any creature on the battlefield with mana value less than or equal to the amount of mana spent to cast this creature, except it's a Bird in addition to its other types and it has flying.",
    manaCost: { X: "X", U: 1 },
    types: ["Creature"],
    subtypes: ["Bird", "Bard"],
    power: 1,
    toughness: 1,
    noteManaSpent: true,
    entersWith: {
        asEnters: [
            {
                kind: "copy",
                filter: { types: "Creature" },
                manaValueAtMost: "manaSpentToCast",
                opts: {
                    additionalSubtypes: ["Bird"],
                    additionalStaticAbilities: ["flying"],
                },
            },
        ],
    },
};

const zeroDrop: CardDefinition = {
    id: ZERO_ID,
    rarity: "common",
    name: "Zero Drop",
    oracleText: "",
    manaCost: {},
    types: ["Creature"],
    subtypes: ["Thopter"],
    power: 0,
    toughness: 2,
};

// Registry seam (ADR 0114): the hand-written modules are retired.
const grizzlyBears = () =>
    getDefinition("ce2d603a-3231-4a8c-bf39-1617586ea870");
const serraAngel = () => getDefinition("f8ac5006-91bd-4803-93da-f87cf196dd2f");

const probed = <T>(fn: () => T): T =>
    withTemporaryDefinition(probe, () => withTemporaryDefinition(zeroDrop, fn));

function board(): CardInstanceState[] {
    return [
        makeInstance(ZERO_ID, {
            id: "zero",
            controllerId: "p2",
            ownerId: "p2",
        }),
        makeInstance(grizzlyBears().id, {
            id: "bears",
            controllerId: "p2",
            ownerId: "p2",
        }),
        makeInstance(serraAngel().id, {
            id: "angel",
            controllerId: "p2",
            ownerId: "p2",
        }),
    ];
}

function stateWithBoard(): GameState {
    return makeState({
        players: [makePlayer("p1"), makePlayer("p2", { battlefield: board() })],
    });
}

/** p1 casts the probe having spent `spent` mana on it. */
function castWith(spent: Record<string, number>): GameState {
    const state = stateWithBoard();
    const spell = pushSpell(state, PROBE_ID, "p1");
    spell.notedManaSpent = spent;
    resolveTopOfStack(state);
    return state;
}

describe("as-enters copy capped by the mana spent to cast (CR 400.7d / 202.3)", () => {
    it("offers only creatures whose mana value is at most the mana spent", () => {
        probed(() => {
            // {X}{U} with X = 2: three mana spent — the 5-drop is out.
            const state = castWith({ U: 1, C: 2 });
            const head = state.pendingChoices![0];
            expect(head.asEntersKind).toBe("copy");
            expect(head.candidateIds).toEqual(["zero", "bears"]);
        });
    });

    it("widens with the mana spent", () => {
        probed(() => {
            const state = castWith({ U: 1, W: 4 });
            expect(state.pendingChoices![0].candidateIds).toEqual([
                "zero",
                "bears",
                "angel",
            ]);
        });
    });

    it("reads 0 on a permanent that entered without being cast", () => {
        probed(() => {
            const state = stateWithBoard();
            const lifted = makeInstance(PROBE_ID, {
                id: "probe",
                controllerId: "p1",
                ownerId: "p1",
                zone: "graveyard",
            });
            putReanimatedSetOnBattlefield(state, [
                { card: lifted, controllerId: "p1" },
            ]);
            expect(state.pendingChoices![0].candidateIds).toEqual(["zero"]);
        });
    });

    it("enters as the chosen copy with its except clause (CR 707.9b)", () => {
        probed(() => {
            const state = castWith({ U: 1, C: 2 });
            const head = state.pendingChoices![0];
            applyPendingChoiceSubmit(state, {
                playerId: head.playerId,
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: ["bears"],
            });
            const entered = state.players[0].battlefield[0]!;
            expect((entered.card as { id: string }).id).toBe(grizzlyBears().id);
            expect(entered.subtypes).toEqual(["Bear", "Bird"]);
            expect(entered.staticAbilities).toEqual(["flying"]);
        });
    });
    it("keeps the cap across a save while the choice is pending", () => {
        probed(() => {
            const saved = castWith({ U: 1, C: 2 });
            const state = expandState(compactState(saved));
            const head = state.pendingChoices![0];
            // The answer re-derives the candidates from the parked spell.
            applyPendingChoiceSubmit(state, {
                playerId: head.playerId,
                stackItemId: head.stackItemId,
                step: head.step,
                choiceId: head.choiceId,
                cardInstanceIds: ["bears"],
            });
            expect(
                (state.players[0].battlefield[0]!.card as { id: string }).id
            ).toBe(grizzlyBears().id);
        });
    });
});
