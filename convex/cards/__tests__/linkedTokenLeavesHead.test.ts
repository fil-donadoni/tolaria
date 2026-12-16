// "When the token leaves the battlefield, sacrifice this enchantment" — the
// `left` head's `linked-token` scope (ADR 0182 §3, issue #12812): the one
// permanent the source's `linkedTokenId` names.
//
// CR 603.10a — a leaves-the-battlefield ability looks back in time: the token
// is gone when the trigger is collected, so it is known by the id its creator
// stored as it was created. Each case drives the printed card, Dance of Many,
// through `collectTriggers` / `resolveTopOfStack`.

import { describe, expect, it } from "vitest";
import {
    buildSpellContext,
    processPendingActionTriggers,
    removePermanentTo,
    resolveTopOfStack,
    type CardInstanceState,
    type StackItem,
} from "../../gre/state";
import { collectTriggers } from "../../gre/triggers";
import { getCardByName } from "../index";
import type { PermanentLeftEvent } from "../types";
import { makeInstance, makePlayer, makeState } from "./setup.helper";

const DANCE_ID = getCardByName("Dance of Many")!.id;
const BEARS_ID = getCardByName("Grizzly Bears")!.id;
const ABILITY_ID = "dance-of-many-sacrifice-self";

/** Dance of Many on p1's side, linked to `linked` (nothing when null), beside
 *  its token and, when given, another permanent. */
function board(
    linked: string | null,
    token: Partial<CardInstanceState> = {},
    other?: Partial<CardInstanceState>
) {
    const controller = token.controllerId ?? "p1";
    const tokenCard = makeInstance(BEARS_ID, {
        id: "token",
        isToken: true,
        createdBy: "dance",
        controllerId: controller,
        ownerId: "p1",
        ...token,
    });
    const otherCards =
        other === undefined
            ? []
            : [
                  makeInstance(BEARS_ID, {
                      id: "other",
                      ownerId: "p1",
                      ...other,
                  }),
              ];
    const dance = makeInstance(DANCE_ID, {
        id: "dance",
        controllerId: "p1",
        ownerId: "p1",
        ...(linked !== null ? { linkedTokenId: linked } : {}),
    });
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    dance,
                    ...(controller === "p1" ? [tokenCard] : []),
                    ...otherCards,
                ],
            }),
            makePlayer("p2", {
                battlefield: controller === "p2" ? [tokenCard] : [],
            }),
        ],
    });
}

const left = (
    instanceId: string,
    over: Partial<PermanentLeftEvent> = {}
): PermanentLeftEvent => ({
    type: "PERMANENT_LEFT",
    instanceId,
    controllerId: "p1",
    ownerId: "p1",
    types: ["Creature"],
    wasAura: false,
    toZone: "graveyard",
    ...over,
});

const fires = (
    state: ReturnType<typeof board>,
    event: PermanentLeftEvent
): number =>
    collectTriggers(state, [event]).filter(
        (item) => item.triggeredAbilityId === ABILITY_ID
    ).length;

describe("the linked token leaves the battlefield (CR 603.10a)", () => {
    it("fires for the linked token, whichever zone it goes to (CR 603.6c)", () => {
        for (const toZone of ["graveyard", "exile", "hand", "library"] as const)
            expect(
                fires(board("token"), left("token", { toZone })),
                toZone
            ).toBe(1);
    });

    it("fires for the linked token under another player's control", () => {
        expect(
            fires(
                board("token", { controllerId: "p2" }),
                left("token", { controllerId: "p2" })
            )
        ).toBe(1);
    });

    it("another permanent leaving does not fire it, another token included", () => {
        for (const isToken of [false, true])
            expect(
                fires(board("token", {}, { isToken }), left("other")),
                `isToken ${isToken}`
            ).toBe(0);
    });

    it("a source linked to no token never fires", () => {
        expect(fires(board(null), left("token"))).toBe(0);
    });

    it("the token leaving sacrifices the source as the ability resolves (CR 701.21a)", () => {
        const state = board("token");
        removePermanentTo(state, "token", "graveyard");
        processPendingActionTriggers(state);
        expect(state.stack.map((item) => item.triggeredAbilityId)).toEqual([
            ABILITY_ID,
        ]);
        resolveTopOfStack(state);
        expect(state.players[0].battlefield).toEqual([]);
        expect(state.players[0].graveyard.map((c) => c.id)).toContain("dance");
    });

    it("the token and its source leaving at once still trigger it, to any zone: the source looks back (CR 603.10a)", () => {
        for (const toZone of ["graveyard", "exile", "hand", "library"] as const)
            for (const order of [
                ["dance", "token"],
                ["token", "dance"],
            ]) {
                const state = board("token");
                for (const id of order) removePermanentTo(state, id, toZone);
                // Dance of Many's own "exile the token" triggers with it.
                expect(
                    collectTriggers(state, state.pendingEvents ?? []).map(
                        (item) => item.triggeredAbilityId
                    ),
                    `${order.join(" then ")} to ${toZone}`
                ).toContain(ABILITY_ID);
            }
    });

    it("a source that left and came back is a new object linked to no token (CR 400.7)", () => {
        const state = board("token");
        const ctx = buildSpellContext(state, {
            ...makeInstance(BEARS_ID, { id: "blink", controllerId: "p1" }),
            zone: "stack",
            castById: "p1",
        } as StackItem);
        ctx.exile({ type: "permanent", id: "dance" });
        ctx.returnToBattlefield("p1", "dance", "exile");
        expect(state.players[0].battlefield.map((c) => c.id)).toContain(
            "dance"
        );
        expect(fires(state, left("token"))).toBe(0);
    });
});
