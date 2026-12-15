// CR 701.4 — Behold (issue #10531).
//
// 701.4a "Behold a [quality]" means "Reveal a [quality] card from your hand
// or choose a [quality] permanent you control on the battlefield."
// 701.4b "if a [quality] was beheld" — the quality is judged as the action is
// taken.
//
// Driven through the two hosts of the may-pay-only behold leg: the land-entry
// pay-choice of Theorist's Sanctum (the compiled card, CR 614.12) and the
// `mayPay` Op ("you may behold a Jace. If you do, …"). Each layer here goes
// through the real submit boundary (`applyLandEntrySubmit` /
// `applyMayPaySubmit`) and the wire projection the client reads.

import { describe, expect, it } from "vitest";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";
import { getCardByName, registerTokenDefinition } from "../../cards";
import { enteredTrigger } from "../../cards/abilities/triggers/enteredTrigger";
import type { ExpandedCardDefinition, BeholdCost } from "../../cards/types";
import { applyPlayLand } from "../playLand";
import {
    applyLandEntrySubmit,
    applyMayPaySubmit,
} from "../pendingChoiceSubmit";
import {
    canPayMayPayCost,
    getPlayer,
    mayPayBeholdPickCandidateIds,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../state";
import { validateEffectScript } from "../effects/validate";
import { projectPublicState } from "../../gameProjections";

const SANCTUM = () => getCardByName("Theorist's Sanctum");
/** Two DIFFERENT Jace cards (CR 205.3j planeswalker type Jace). */
const MIND_SCULPTOR = "0e606072-a3aa-4300-ba90-ec92a721fa76";
const WIELDER = "6adb7d73-4482-4930-8497-cffd169b57e2";
const ISLAND = "90a57c0e-fa61-45ef-955d-d296403967d5";

const BEHOLD_A_JACE: BeholdCost = { filter: { subtypes: ["Jace"] }, count: 1 };

function handCard(cardId: string, id: string): CardInstanceState {
    return makeInstance(cardId, { id, zone: "hand", controllerId: "p1" });
}

function playSanctum(opts: {
    hand?: CardInstanceState[];
    battlefield?: CardInstanceState[];
}): GameState {
    const land = makeInstance(SANCTUM().id, { id: "sanctum", zone: "hand" });
    const state = makeState({
        players: [
            makePlayer("p1", {
                hand: [land, ...(opts.hand ?? [])],
                battlefield: opts.battlefield ?? [],
            }),
            makePlayer("p2"),
        ],
    });
    applyPlayLand(state, getPlayer(state, "p1"), "sanctum");
    return state;
}

const knownToOpponent = (state: GameState, id: string): boolean =>
    getPlayer(state, "p1")
        .hand.find((c) => c.id === id)
        ?.knownTo?.includes("p2") === true;

const sanctumOnBattlefield = (state: GameState) =>
    getPlayer(state, "p1").battlefield.find((c) => c.id === "sanctum");

describe("CR 701.4a — Theorist's Sanctum's behold entry choice", () => {
    it("compiles to the behold leg and suspends entry on the land-entry choice", () => {
        expect(SANCTUM().entersTappedUnlessPay).toEqual({
            behold: BEHOLD_A_JACE,
        });
        const state = playSanctum({ hand: [handCard(MIND_SCULPTOR, "jace")] });
        const head = state.pendingChoices?.[0];
        expect(head?.kind).toBe("land-entry-tapped");
        expect(head?.prompt).toBe(
            "You may behold a Jace. If you don't, Theorist's Sanctum enters tapped."
        );
    });

    it("choosing a Jace permanent you control: enters untapped, reveals nothing", () => {
        const state = playSanctum({
            hand: [handCard(WIELDER, "jace-in-hand")],
            battlefield: [
                makeInstance(MIND_SCULPTOR, {
                    id: "jace-pw",
                    controllerId: "p1",
                }),
            ],
        });
        // The permanent is the dominant pick: no hand pick is asked.
        expect(state.pendingChoices?.[0]?.zone).toBeUndefined();
        applyLandEntrySubmit(state, { playerId: "p1", accept: true });
        expect(sanctumOnBattlefield(state)?.isTapped).toBe(false);
        expect(knownToOpponent(state, "jace-in-hand")).toBe(false);
    });

    it("revealing the one Jace card in hand: enters untapped, the card is known to all (CR 701.20a)", () => {
        const state = playSanctum({ hand: [handCard(MIND_SCULPTOR, "jace")] });
        expect(state.pendingChoices?.[0]?.zone).toBeUndefined();
        applyLandEntrySubmit(state, { playerId: "p1", accept: true });
        expect(sanctumOnBattlefield(state)?.isTapped).toBe(false);
        expect(knownToOpponent(state, "jace")).toBe(true);
        // A reveal moves nothing: the Jace stays in hand.
        expect(getPlayer(state, "p1").hand.some((c) => c.id === "jace")).toBe(
            true
        );
    });

    it("a quality the card lacks does not behold: an Island is no Jace", () => {
        const state = playSanctum({ hand: [handCard(ISLAND, "island")] });
        const cost = state.pendingChoices![0]!.cost!;
        expect(canPayMayPayCost(state, "p1", cost)).toBe(false);
        expect(() =>
            applyLandEntrySubmit(state, { playerId: "p1", accept: true })
        ).toThrow("Cannot pay the cost");
    });

    it("an opponent's Jace permanent is not one you control", () => {
        const land = makeInstance(SANCTUM().id, {
            id: "sanctum",
            zone: "hand",
        });
        const state = makeState({
            players: [
                makePlayer("p1", { hand: [land] }),
                makePlayer("p2", {
                    battlefield: [
                        makeInstance(MIND_SCULPTOR, {
                            id: "their-jace",
                            controllerId: "p2",
                        }),
                    ],
                }),
            ],
        });
        applyPlayLand(state, getPlayer(state, "p1"), "sanctum");
        expect(
            canPayMayPayCost(state, "p1", state.pendingChoices![0]!.cost!)
        ).toBe(false);
    });

    it("declining: enters tapped, nothing revealed", () => {
        const state = playSanctum({ hand: [handCard(MIND_SCULPTOR, "jace")] });
        applyLandEntrySubmit(state, { playerId: "p1", accept: false });
        expect(sanctumOnBattlefield(state)?.isTapped).toBe(true);
        expect(knownToOpponent(state, "jace")).toBe(false);
    });

    describe("two different Jace cards in hand, none on the battlefield — the player picks", () => {
        const twoJaces = () =>
            playSanctum({
                hand: [
                    handCard(MIND_SCULPTOR, "sculptor"),
                    handCard(WIELDER, "wielder"),
                    handCard(ISLAND, "island"),
                ],
            });

        it("lights up exactly the Jace cards in hand", () => {
            const state = twoJaces();
            const head = state.pendingChoices![0]!;
            expect(head.zone).toBe("hand");
            expect(head.candidateIds).toEqual(["sculptor", "wielder"]);
        });

        it("reveals the chosen card only", () => {
            const state = twoJaces();
            applyLandEntrySubmit(state, {
                playerId: "p1",
                accept: true,
                beholdIds: ["wielder"],
            });
            expect(sanctumOnBattlefield(state)?.isTapped).toBe(false);
            expect(knownToOpponent(state, "wielder")).toBe(true);
            expect(knownToOpponent(state, "sculptor")).toBe(false);
        });

        it("no named pick takes the first candidate in hand order (the Bot's minimal-legal answer)", () => {
            const state = twoJaces();
            applyLandEntrySubmit(state, { playerId: "p1", accept: true });
            expect(sanctumOnBattlefield(state)?.isTapped).toBe(false);
            expect(knownToOpponent(state, "sculptor")).toBe(true);
            expect(knownToOpponent(state, "wielder")).toBe(false);
        });

        it("refuses a non-candidate or a doubled pick", () => {
            for (const beholdIds of [["island"], ["sculptor", "wielder"]]) {
                const state = twoJaces();
                expect(() =>
                    applyLandEntrySubmit(state, {
                        playerId: "p1",
                        accept: true,
                        beholdIds,
                    })
                ).toThrow("Choose the card(s) to reveal to behold a Jace");
            }
        });
    });

    it("two copies of the SAME Jace show the same card: no pick is asked", () => {
        const state = playSanctum({
            hand: [
                handCard(MIND_SCULPTOR, "copy-a"),
                handCard(MIND_SCULPTOR, "copy-b"),
            ],
        });
        expect(state.pendingChoices?.[0]?.zone).toBeUndefined();
        expect(
            mayPayBeholdPickCandidateIds(
                state,
                "p1",
                state.pendingChoices![0]!.cost!
            )
        ).toEqual([]);
    });

    it("projects the cost and the hand pick to the chooser (wire format)", () => {
        const state = playSanctum({
            hand: [
                handCard(MIND_SCULPTOR, "sculptor"),
                handCard(WIELDER, "wielder"),
            ],
        });
        const view = projectPublicState(state, 1, "p1");
        const choice = view.pendingChoices?.[0];
        expect(choice?.kind).toBe("land-entry-tapped");
        expect(choice?.cost).toEqual({ behold: BEHOLD_A_JACE });
        expect(choice?.zone).toBe("hand");
        expect(choice?.candidateIds).toEqual(["sculptor", "wielder"]);
    });
});

// ─── The mayPay Op host — "you may behold a Jace. If you do, …" ────────────

const PROBE_ID = "test:behold-may-pay-probe";
const PROBE_TRIGGER = "behold-probe-etb";
const PROBE_ORACLE =
    "When this creature enters, you may behold a Jace. If you do, discard each Jace card in your hand, then you gain 3 life.";

/** CR 701.4b probe: the beheld card leaves the hand BEFORE "if you do" is
 *  read, and the answer still stands — the quality was judged as the action
 *  was taken. */
const beholdProbe: ExpandedCardDefinition = {
    id: PROBE_ID,
    rarity: "common",
    name: "Behold Probe",
    oracleText: PROBE_ORACLE,
    types: ["Creature"],
    subtypes: ["Human"],
    manaCost: { X: 1, U: 1 },
    power: 1,
    toughness: 1,
    triggeredAbilities: [
        enteredTrigger({
            id: PROBE_TRIGGER,
            oracleText: PROBE_ORACLE,
            scope: "self",
            effects: [
                {
                    op: "mayPay",
                    player: "controller",
                    cost: { behold: BEHOLD_A_JACE },
                    prompt: "Behold a Jace?",
                    bind: "$beheld",
                },
                {
                    op: "discard",
                    player: "controller",
                    filter: { subtype: "Jace" },
                },
                {
                    op: "if",
                    predicate: { binding: "$beheld" },
                    then: [{ op: "gainLife", player: "controller", amount: 3 }],
                },
            ],
        }),
    ],
};
registerTokenDefinition(beholdProbe);

function fireProbe(hand: CardInstanceState[]): GameState {
    const probe = makeInstance(PROBE_ID, { id: "probe", controllerId: "p1" });
    const state = makeState({
        players: [
            makePlayer("p1", { life: 20, battlefield: [probe], hand }),
            makePlayer("p2"),
        ],
    });
    state.stack.push({
        ...probe,
        zone: "stack",
        castById: "p1",
        triggeredAbilityId: PROBE_TRIGGER,
        triggerSourceId: probe.id,
        triggerEvent: {
            type: "PERMANENT_ENTERED",
            instanceId: probe.id,
            controllerId: "p1",
            types: ["Creature"],
        } as StackItem["triggerEvent"],
        targets: [],
    });
    resolveTopOfStack(state);
    return state;
}

describe("CR 701.4 — behold through the mayPay Op", () => {
    it("the Effect Script validator accepts the behold leg", () => {
        const trigger = beholdProbe.triggeredAbilities![0]!;
        expect(
            validateEffectScript(
                (trigger as { effects: unknown[] }).effects as never
            )
        ).toEqual([]);
    });

    it("CR 701.4b — the beheld card leaving the hand does not undo the behold", () => {
        const state = fireProbe([handCard(MIND_SCULPTOR, "jace")]);
        expect(state.pendingChoices?.[0]?.kind).toBe("may-pay");
        applyMayPaySubmit(state, { playerId: "p1", accept: true });
        const p1 = getPlayer(state, "p1");
        // The Jace was revealed, then discarded by the script...
        expect(p1.hand.some((c) => c.id === "jace")).toBe(false);
        expect(p1.graveyard.some((c) => c.id === "jace")).toBe(true);
        // ...and "if you do" still reads the behold made before it left.
        expect(p1.life).toBe(23);
    });

    it("declining beholds nothing", () => {
        const state = fireProbe([handCard(MIND_SCULPTOR, "jace")]);
        applyMayPaySubmit(state, { playerId: "p1", accept: false });
        expect(getPlayer(state, "p1").life).toBe(20);
    });

    it("no Jace to behold: the offer is answered no inline (forced decline)", () => {
        const state = fireProbe([handCard(ISLAND, "island")]);
        expect(state.pendingChoices ?? []).toHaveLength(0);
        expect(getPlayer(state, "p1").life).toBe(20);
    });

    it("the mayPay hand pick carries the behold candidates and reveals the chosen one", () => {
        const state = fireProbe([
            handCard(MIND_SCULPTOR, "sculptor"),
            handCard(WIELDER, "wielder"),
        ]);
        const head = state.pendingChoices![0]!;
        expect(head.zone).toBe("hand");
        expect(head.candidateIds).toEqual(["sculptor", "wielder"]);
        expect(() =>
            applyMayPaySubmit(state, {
                playerId: "p1",
                accept: true,
                beholdIds: ["probe"],
            })
        ).toThrow("Choose the card(s) to reveal to behold a Jace");
        applyMayPaySubmit(state, {
            playerId: "p1",
            accept: true,
            beholdIds: ["sculptor"],
        });
        expect(getPlayer(state, "p1").life).toBe(23);
    });
});
