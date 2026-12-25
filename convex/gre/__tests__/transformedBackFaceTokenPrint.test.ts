// CR 712.6d / 712.6c — a token made by a double-faced permanent records the
// printing of the PHYSICAL card (ADR 0140 §6), whichever face is up.
//
// A permanent showing its back face presents a back-face definition id: the
// codec's synthetic `token:` id for a nonmodal face, the `${parentId}#back`
// twin for a modal one. No Card Prints row names either, so a token stamped
// with it renders the placeholder. The card's own id survives the flip in
// `transformedFrom`, and that (or the chosen printing) is what the token
// records.
//
// Subjects: Ajani, Nacatl Pariah // Ajani, Nacatl Avenger (exile-and-return
// transform, its 0 ability makes a Cat Warrior) and Sink into Stupor //
// Soporific Springs (a modal back face).

import { describe, it, expect } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import {
    buildSpellContext,
    removePermanentTo,
    resolveTopOfStack,
} from "../state";
import type { CardInstanceState, GameState } from "../state";
import { collectTriggers } from "../triggers";
import { applyMayPaySubmit } from "../pendingChoiceSubmit";
import { buildActivatedAbilityStackItem } from "../activationCommit";
import { payLoyaltyCost } from "../../game";
import { getDefinition } from "../../cards";
import { stampModalBackFace } from "../transform";

const AJANI = "0d16e8e0-31b2-4389-afd6-783c501f6fa0";
const OCELOT_PRIDE = "89cf6f57-230f-497e-a14e-ad1e8737fd42";
const SINK_INTO_STUPOR = "5358b87a-1a29-426d-b165-40c97da2c14d";
const AJANI_ZERO = "ajani-nacatl-avenger-zero";

function ajaniBoard(ajani: Partial<CardInstanceState> = {}): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(AJANI, {
                        id: "ajani",
                        controllerId: "p1",
                        ...ajani,
                    }),
                    makeInstance(OCELOT_PRIDE, {
                        id: "fodder-cat",
                        controllerId: "p1",
                    }),
                ],
            }),
            makePlayer("p2"),
        ],
    });
}

const ajaniOf = (state: GameState) =>
    state.players[0].battlefield.find((c) => c.id === "ajani")!;

const tokensOf = (state: GameState) =>
    state.players[0].battlefield.filter((c) => c.isToken);

/** Flips Ajani through the REAL dies trigger: exiled and returned transformed. */
function flipAjani(state: GameState): void {
    removePermanentTo(state, "fodder-cat", "graveyard", "destroy");
    state.stack.push(...collectTriggers(state, state.pendingEvents ?? []));
    state.pendingEvents = [];
    resolveTopOfStack(state); // suspends on the may
    applyMayPaySubmit(state, { playerId: "p1", accept: true });
    expect(ajaniOf(state).transformed).toBe(true);
}

/** Activates the planeswalker's 0 through the real stack-item builder. */
function activateZero(state: GameState): void {
    const ajani = ajaniOf(state);
    const ability = getDefinition(
        (ajani.card as { id: string }).id
    ).activatedAbilities!.find((a) => a.id === AJANI_ZERO)!;
    payLoyaltyCost(state, ajani, ability);
    state.stack.push(
        buildActivatedAbilityStackItem(ajani, {
            castById: "p1",
            abilityId: AJANI_ZERO,
            targets: [],
        })
    );
    resolveTopOfStack(state);
}

describe("a token made by a transformed back face records the card's printing (CR 712.6d)", () => {
    it("Ajani's planeswalker face makes a Cat Warrior stamped with the Card ID, never a `token:` id", () => {
        const state = ajaniBoard();
        flipAjani(state);
        activateZero(state);
        const [token] = tokensOf(state);
        expect(token.subtypes).toEqual(["Cat", "Warrior"]);
        expect(token.sourcePrintId).toBe(AJANI);
    });

    it("a chosen printing on the flipped card wins over its Card ID", () => {
        const state = ajaniBoard({ imagePrintId: "chosen-ajani-print" });
        flipAjani(state);
        activateZero(state);
        expect(tokensOf(state)[0].sourcePrintId).toBe("chosen-ajani-print");
    });

    it("the front face's own token is unchanged (CR 712.6c)", () => {
        const state = ajaniBoard();
        state.pendingEvents = [];
        const ajani = ajaniOf(state);
        state.stack.push(
            ...collectTriggers(state, [
                {
                    type: "PERMANENT_ENTERED",
                    instanceId: ajani.id,
                    controllerId: "p1",
                    types: ajani.types,
                },
            ])
        );
        resolveTopOfStack(state);
        expect(tokensOf(state)[0].sourcePrintId).toBe(AJANI);
    });
});

describe("a token made by a modal back face records the card's printing (CR 712.6e)", () => {
    it("Soporific Springs' object stamps Sink into Stupor's Card ID, never the `#back` twin", () => {
        const springs = makeInstance(SINK_INTO_STUPOR, {
            id: "springs",
            controllerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [springs] }),
                makePlayer("p2"),
            ],
        });
        expect(stampModalBackFace(state, springs)).toBe(true);
        const item = buildActivatedAbilityStackItem(springs, {
            castById: "p1",
            abilityId: "springs-ability",
        });
        const [tokenId] = buildSpellContext(state, item).createToken(
            {
                name: "Spirit",
                types: ["Creature"],
                subtypes: ["Spirit"],
                power: 1,
                toughness: 1,
                colors: ["W"],
            },
            "p1"
        );
        const token = state.players[0].battlefield.find(
            (c) => c.id === tokenId
        )!;
        expect(token.sourcePrintId).toBe(SINK_INTO_STUPOR);
    });
});

describe("a transformed permanent that became a copy records the copied card (CR 707.2)", () => {
    it("the presented copy's Card ID wins over the front id kept in `transformedFrom`", () => {
        const springs = makeInstance(SINK_INTO_STUPOR, {
            id: "springs",
            controllerId: "p1",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { battlefield: [springs] }),
                makePlayer("p2"),
            ],
        });
        expect(stampModalBackFace(state, springs)).toBe(true);
        // What `applyCopy` leaves on a back-face permanent turned into a copy
        // of Ajani: `card.id` is the copied card, `copiedFrom` the face it
        // presented before, and `transformedFrom` is left in place.
        springs.copiedFrom = (springs.card as { id: string }).id;
        springs.card = { id: AJANI };
        const item = buildActivatedAbilityStackItem(springs, {
            castById: "p1",
            abilityId: "copied-ability",
        });
        const [tokenId] = buildSpellContext(state, item).createToken(
            {
                name: "Cat Warrior",
                types: ["Creature"],
                subtypes: ["Cat", "Warrior"],
                power: 2,
                toughness: 1,
                colors: ["W"],
            },
            "p1"
        );
        const token = state.players[0].battlefield.find(
            (c) => c.id === tokenId
        )!;
        expect(token.sourcePrintId).toBe(AJANI);
    });
});
