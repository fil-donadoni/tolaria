// CR 701.23b — a cost-less "you may search your library for a card, put it into
// your hand, then shuffle" is a `may-pay` guarding a search (Goblin Matron's
// enter trigger). Declining it is the empty search by another route, so where
// finding is a strict gain the decline is pruned the way the empty pick is.
//
// THE BUG. The `search-library` node already drops its empty pick where a find
// is a strict gain, but the decline of the `may-pay` that guards the search
// stayed a branch. The root read the two as tied within `outcomeEps` and
// settled them on the subtree margin's noise: the Bot declined a free tutor
// (issue #12179).
//
// Every choice here is the engine's own, raised by really resolving the spell
// through `resolveTopOfStack`: the derivation reads the SOURCE stack item, which
// a hand-built `PendingChoice` would not carry.
import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
    pushSpell,
} from "../../../cards/__tests__/setup.helper";
import {
    resolveTopOfStack,
    type GameState,
    type PendingChoice,
} from "../../state";
import { choiceCandidates } from "../choiceCandidates";
import { mayPayGuardsOnlyALibrarySearch } from "../searchDestination";
import { DEFAULT_EVAL_WEIGHTS } from "../evalWeights";
import { juggernaut } from "../../../cards/sets/lea/colorless.cards";
import { registerTokenDefinition } from "../../../cards";
import type { CardDefinition, EffectOp } from "../../../cards/types";

const ME = "p1";
const OPP = "p2";
const YES = "may-pay:yes";
const NO = "may-pay:no";

/** A library that keeps exactly the decking horizon once one card is found. */
const ROOMY = DEFAULT_EVAL_WEIGHTS.deckingHorizon + 1;

const MAY: EffectOp = {
    op: "mayPay",
    player: "controller",
    prompt: "Search your library for an artifact card?",
    bind: "$may",
} as EffectOp;

const SEARCH: EffectOp = {
    op: "choice",
    kind: "search-library",
    player: "controller",
    zone: "library",
    filter: { type: "Artifact" },
    count: { min: 0, max: 1 },
    prompt: "Search your library for an artifact card.",
    bind: "$found",
} as EffectOp;

const REVEAL: EffectOp = {
    op: "reveal",
    player: "controller",
    cards: { ref: "$found" },
} as EffectOp;

const moveFound = (to: string): EffectOp =>
    ({
        op: "moveZone",
        cards: { ref: "$found" },
        player: "controller",
        from: "library",
        to,
    }) as EffectOp;

const SHUFFLE: EffectOp = {
    op: "libraryLook",
    action: "shuffle",
    player: "controller",
} as EffectOp;

/** A sorcery whose script is the cost-less may-pay, then `guard`. */
function register(id: string, guard: EffectOp[]): string {
    registerTokenDefinition({
        id,
        name: id,
        rarity: "common",
        manaCost: {},
        types: ["Sorcery"],
        effects: [MAY, ...guard],
    } as CardDefinition);
    return id;
}

const ifMay = (then: EffectOp[], otherwise?: EffectOp[]): EffectOp =>
    ({
        op: "if",
        predicate: { binding: "$may" },
        then,
        ...(otherwise ? { else: otherwise } : {}),
    }) as EffectOp;

const FREE_TUTOR = register("test-12179-free-tutor", [
    ifMay([SEARCH, REVEAL, moveFound("hand"), SHUFFLE]),
]);

const TUTOR_THEN_LIFE = register("test-12179-tutor-then-life", [
    ifMay([
        SEARCH,
        moveFound("hand"),
        SHUFFLE,
        { op: "loseLife", player: "controller", amount: 3 } as EffectOp,
    ]),
]);

const TUTOR_OR_DRAW = register("test-12179-tutor-or-draw", [
    ifMay(
        [SEARCH, moveFound("hand"), SHUFFLE],
        [{ op: "draw", player: "controller", amount: 1 } as EffectOp]
    ),
]);

const TUTOR_TO_GRAVEYARD = register("test-12179-tutor-to-graveyard", [
    ifMay([SEARCH, moveFound("graveyard"), SHUFFLE]),
]);

/** The live `may-pay` choice of `spellId`, over a library of `size`
 *  Juggernauts; `knowTop` makes the top card's place known to its owner. */
function openMayPay(
    spellId: string,
    size: number = ROOMY,
    knowTop = false
): { state: GameState; choice: PendingChoice } {
    const state = makeState({
        players: [
            makePlayer(ME, {
                library: Array.from({ length: size }, (_, i) =>
                    makeInstance(juggernaut().id, {
                        controllerId: ME,
                        ownerId: ME,
                        zone: "library",
                        ...(knowTop && i === 0
                            ? { libraryPositionKnownTo: [ME] }
                            : {}),
                    })
                ),
            }),
            makePlayer(OPP),
        ],
    });
    pushSpell(state, spellId, ME);
    resolveTopOfStack(state);
    const choice = state.pendingChoices?.[0];
    if (!choice || choice.kind !== "may-pay") {
        throw new Error(
            `expected a live may-pay choice, got ${choice?.kind ?? "none"}`
        );
    }
    return { state, choice };
}

function keys(state: GameState, choice: PendingChoice): string[] {
    return choiceCandidates(state, choice)
        .map((c) => c.key)
        .sort();
}

describe("a may-pay guarding only a dominated search drops its decline (CR 701.23b)", () => {
    it("drops the decline of a free search into hand", () => {
        const { state, choice } = openMayPay(FREE_TUTOR);
        expect(keys(state, choice)).toEqual([YES]);
    });

    it("leaves the engine's state untouched while it reads the accept", () => {
        const { state, choice } = openMayPay(FREE_TUTOR);
        const before = structuredClone(state);
        choiceCandidates(state, choice);
        expect(state).toEqual(before);
    });

    it("keeps the decline when the paid arm does more than the search", () => {
        const { state, choice } = openMayPay(TUTOR_THEN_LIFE);
        expect(keys(state, choice)).toEqual([NO, YES]);
    });

    it("keeps the decline when declining does something of its own", () => {
        const { state, choice } = openMayPay(TUTOR_OR_DRAW);
        expect(keys(state, choice)).toEqual([NO, YES]);
    });

    it("keeps the decline when the find goes to the graveyard", () => {
        const { state, choice } = openMayPay(TUTOR_TO_GRAVEYARD);
        expect(mayPayGuardsOnlyALibrarySearch(state, choice)).toBe(true);
        expect(keys(state, choice)).toEqual([NO, YES]);
    });

    it("keeps the decline when the find would take the library below the decking horizon", () => {
        const { state, choice } = openMayPay(FREE_TUTOR, ROOMY - 1);
        expect(keys(state, choice)).toEqual([NO, YES]);
    });

    it("keeps the decline when the searcher knows a card's place in the library", () => {
        const { state, choice } = openMayPay(FREE_TUTOR, ROOMY, true);
        expect(keys(state, choice)).toEqual([NO, YES]);
    });
});

describe("mayPayGuardsOnlyALibrarySearch", () => {
    it("is true for search, reveal, move and shuffle under the answer", () => {
        const { state, choice } = openMayPay(FREE_TUTOR);
        expect(mayPayGuardsOnlyALibrarySearch(state, choice)).toBe(true);
    });

    it("is false for a choice the stack item's controller does not make", () => {
        const { state, choice } = openMayPay(FREE_TUTOR);
        expect(
            mayPayGuardsOnlyALibrarySearch(state, { ...choice, playerId: OPP })
        ).toBe(false);
    });

    it("is false for a paid arm with another Op", () => {
        const { state, choice } = openMayPay(TUTOR_THEN_LIFE);
        expect(mayPayGuardsOnlyALibrarySearch(state, choice)).toBe(false);
    });

    it("is false for an answer with an unpaid arm", () => {
        const { state, choice } = openMayPay(TUTOR_OR_DRAW);
        expect(mayPayGuardsOnlyALibrarySearch(state, choice)).toBe(false);
    });
});
