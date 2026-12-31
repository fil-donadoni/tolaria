// `addTextChange` Op — a one-shot text-changing effect (CR 612.1, layer 3 per
// CR 613.1c; issue #2763). The Op's permanent test: every leg resolves
// through the REAL path (`pushSpell` → `resolveTopOfStack`, the choices
// answered through `applyPendingChoiceSubmit`), and one assertion reads the
// projection the client receives (`projectPublicState`).
//
//  - The replaced word is one the target's text USES (CR 612.2): a single
//    candidate is taken without a prompt, several are the chooser's pick, none
//    leaves the target alone with no prompt at all.
//  - The replacement is another word of the SAME family, never the word
//    itself.
//  - TIMED leg ("until end of turn"): the change ends at cleanup (CR 611.2a);
//    the INDEFINITE leg outlasts it.

import { describe, expect, it } from "vitest";
import { registerTokenDefinition } from "../../../cards";
import type { EffectOp } from "../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import { resolveTopOfStack } from "../../state";
import type { CardInstanceState, GameState } from "../../state";
import { finalizeCleanup } from "../../phases";
import { applyPendingChoiceSubmit } from "../../pendingChoiceSubmit";
import { getProtectedColors } from "../../protection";
import { getBasicLandMana } from "../../constants";
import { textChangesOf } from "../../textChanges";
import { projectPublicState } from "../../../gameProjections";

function registerScript(id: string, effects: EffectOp[]): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: { U: 1 },
        types: ["Instant"],
        effects,
    });
    return id;
}

/** "Protection from white" — one colour word in its text. */
const KNIGHT_ID = "test-textchange-pro-white";
registerTokenDefinition({
    id: KNIGHT_ID,
    name: KNIGHT_ID,
    rarity: "common",
    manaCost: { B: 2 },
    types: ["Creature"],
    power: 2,
    toughness: 2,
    staticAbilities: ["protection from white"],
});

/** "Protection from white" AND swampwalk — one word of each family. */
const WALKER_ID = "test-textchange-pro-white-swampwalk";
registerTokenDefinition({
    id: WALKER_ID,
    name: WALKER_ID,
    rarity: "common",
    manaCost: { B: 2 },
    types: ["Creature"],
    power: 2,
    toughness: 2,
    staticAbilities: ["protection from white", "swampwalk"],
});

/** No colour word and no land type anywhere in its text. */
const VANILLA_ID = "test-textchange-vanilla";
registerTokenDefinition({
    id: VANILLA_ID,
    name: VANILLA_ID,
    rarity: "common",
    manaCost: { G: 1 },
    types: ["Creature"],
    power: 2,
    toughness: 2,
});

const SWAMP_ID = "test-textchange-swamp";
registerTokenDefinition({
    id: SWAMP_ID,
    name: SWAMP_ID,
    rarity: "common",
    manaCost: {},
    types: ["Land"],
    supertypes: ["Basic"],
    subtypes: ["Swamp"],
});

const COLOR_WORD = registerScript("test-textchange-color", [
    { op: "addTextChange", target: { target: 0 }, kinds: ["color-word"] },
]);
const COLOR_WORD_EOT = registerScript("test-textchange-color-eot", [
    {
        op: "addTextChange",
        target: { target: 0 },
        kinds: ["color-word"],
        duration: { phase: "end-of-turn" },
    },
]);
const LAND_TYPE = registerScript("test-textchange-land", [
    { op: "addTextChange", target: { target: 0 }, kinds: ["land-type"] },
]);
const EITHER = registerScript("test-textchange-either", [
    {
        op: "addTextChange",
        target: { target: 0 },
        kinds: ["color-word", "land-type"],
    },
]);

function board(defId: string): GameState {
    return makeState({
        players: [
            makePlayer("p1"),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(defId, {
                        id: "t",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

function subject(state: GameState): CardInstanceState {
    return state.players[1].battlefield.find((c) => c.id === "t")!;
}

function cast(state: GameState, scriptId: string): void {
    pushSpell(state, scriptId, "p1", [{ type: "permanent", id: "t" }]);
    resolveTopOfStack(state);
}

/** The head option-pick's ids, then answers it with `pick`. */
function answer(state: GameState, pick: string): string[] {
    const head = state.pendingChoices![0]!;
    expect(head.kind).toBe("option-pick");
    expect(head.playerId).toBe("p1");
    const ids = (head.options ?? []).map((o) => o.id);
    applyPendingChoiceSubmit(state, {
        playerId: head.playerId,
        stackItemId: head.stackItemId,
        step: head.step,
        choiceId: head.choiceId,
        cardInstanceIds: [pick],
    });
    return ids;
}

describe("Effect Script Op: addTextChange — colour words (CR 612.1, CR 612.2)", () => {
    it("replaces the one colour word the text uses with the chosen other one", () => {
        const state = board(KNIGHT_ID);
        expect(getProtectedColors(subject(state))).toEqual(["W"]);
        cast(state, COLOR_WORD);
        // One candidate: no "which word" prompt — straight to the replacement,
        // which never offers the word being replaced.
        const offered = answer(state, "blue");
        expect(offered).toEqual(["blue", "black", "red", "green"]);
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(textChangesOf(subject(state))).toEqual([
            { kind: "color-word", from: "white", to: "blue" },
        ]);
        expect(getProtectedColors(subject(state))).toEqual(["U"]);
    });

    it("re-asserts the changed protection through projectPublicState (wire format)", () => {
        const state = board(KNIGHT_ID);
        cast(state, COLOR_WORD);
        answer(state, "red");
        const projected = projectPublicState(state, 1, "p1");
        const slim = projected.players[1].battlefield.find(
            (c) => c.id === "t"
        )! as CardInstanceState;
        expect(getProtectedColors(slim)).toEqual(["R"]);
    });

    it("an indefinite change outlasts cleanup (CR 611.2a)", () => {
        const state = board(KNIGHT_ID);
        cast(state, COLOR_WORD);
        answer(state, "blue");
        state.phase = "CLEANUP";
        finalizeCleanup(state);
        expect(getProtectedColors(subject(state))).toEqual(["U"]);
    });

    it("an until-end-of-turn change ends at cleanup (CR 611.2a)", () => {
        const state = board(KNIGHT_ID);
        cast(state, COLOR_WORD_EOT);
        answer(state, "blue");
        expect(getProtectedColors(subject(state))).toEqual(["U"]);
        state.phase = "CLEANUP";
        finalizeCleanup(state);
        expect(textChangesOf(subject(state))).toEqual([]);
        expect(getProtectedColors(subject(state))).toEqual(["W"]);
    });

    it("asks nothing and changes nothing when the text uses no such word", () => {
        const state = board(VANILLA_ID);
        cast(state, COLOR_WORD);
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(state.stack).toEqual([]);
        expect(textChangesOf(subject(state))).toEqual([]);
    });

    it("is a no-op when the target is gone (CR 608.2b)", () => {
        const state = board(KNIGHT_ID);
        pushSpell(state, COLOR_WORD, "p1", [
            { type: "permanent", id: "ghost" },
        ]);
        resolveTopOfStack(state);
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(getProtectedColors(subject(state))).toEqual(["W"]);
    });
});

describe("Effect Script Op: addTextChange — basic land types (CR 612.2)", () => {
    it("rewrites a basic land type so the land's intrinsic mana follows it", () => {
        const state = board(SWAMP_ID);
        expect(getBasicLandMana(subject(state))).toBe("B");
        cast(state, LAND_TYPE);
        const offered = answer(state, "Island");
        expect(offered).not.toContain("Swamp");
        expect(offered).toHaveLength(4);
        expect(getBasicLandMana(subject(state))).toBe("U");
    });

    it("either family: the chooser picks WHICH word, then a word of that family", () => {
        const state = board(WALKER_ID);
        cast(state, EITHER);
        const words = answer(state, "land-type:Swamp");
        expect(words).toEqual(["color-word:white", "land-type:Swamp"]);
        const replacements = answer(state, "Island");
        expect(replacements).toEqual([
            "Plains",
            "Island",
            "Mountain",
            "Forest",
        ]);
        expect(state.pendingChoices ?? []).toEqual([]);
        expect(textChangesOf(subject(state))).toEqual([
            { kind: "land-type", from: "Swamp", to: "Island" },
        ]);
        // The colour word the chooser left alone still reads "white".
        expect(getProtectedColors(subject(state))).toEqual(["W"]);
    });
});
