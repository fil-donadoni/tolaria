// The disagreement review's real board (issue #11452): a Verdict's position
// drawn by the board a game uses, read-only.
//
// Full path: the position is built and projected by the server's own pure
// function (`verdictPositionView`), handed to the component as the query's
// answer, and drawn. The claims: both seats' zones mount with the deciding
// seat at the bottom, its hand face up and the other's face down; a position
// the builder refuses falls back to the text board with the reason.
//
// No click test: the board is inert on three layers (a spectator projection,
// the inert seams, `actingLocked`), each alone enough on this surface, so no
// single break reds one — measured with `bun run proof` on each layer.
import { phaseLabel } from "~/lib/phase-labels";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { ScenarioSpec } from "@convex/debugScenarioSpec";
import {
    verdictPositionView,
    type VerdictPositionView,
} from "@convex/verdictPositionView";
import VerdictRealBoard from "../verdict-real-board";

const mutation = vi.fn();
let view: VerdictPositionView | undefined;

vi.mock("convex/react", () => ({
    useQuery: () => view,
    useMutation: () => mutation,
    useAction: () => mutation,
}));

// The board's Token Print read (`useTokenPrintsState`): cosmetic, answered
// with nothing here.
vi.mock("~/hooks/useResilientQuery", () => ({
    useResilientQuery: () => ({ data: undefined }),
}));

vi.mock("@convex/_generated/api", () => {
    const leaf = (name: string): unknown =>
        new Proxy(
            { _name: name },
            {
                get: (target, prop) =>
                    prop === "_name" || typeof prop === "symbol"
                        ? Reflect.get(target, prop)
                        : leaf(String(prop)),
            }
        );
    return { api: leaf("") };
});

const SPEC: ScenarioSpec = {
    cards: [
        { name: "Mountain", owner: "me" },
        { name: "Grizzly Bears", owner: "me" },
        { name: "Lightning Bolt", owner: "me", zone: "hand" },
        { name: "Shock", owner: "me", zone: "hand" },
        { name: "Llanowar Elves", owner: "opp" },
        { name: "Giant Growth", owner: "opp", zone: "hand" },
    ],
    turn: 5,
    phase: "PRECOMBAT_MAIN",
};

beforeEach(() => {
    mutation.mockClear();
    view = undefined;
});

describe("VerdictRealBoard (issue #11452)", () => {
    it("draws both seats, the decider at the bottom with its hand face up", async () => {
        view = verdictPositionView(SPEC, undefined, "me");
        render(
            <VerdictRealBoard
                judgement={{ spec: SPEC, seat: "me", candidates: [] }}
            />
        );
        const board = await screen.findByTestId("static-board");
        const mine = within(board).getByTestId("zone-player-battlefield");
        const theirs = within(board).getByTestId("zone-opponent-battlefield");
        expect(within(mine).getAllByRole("img").length).toBeGreaterThan(0);
        expect(within(theirs).getAllByRole("img").length).toBeGreaterThan(0);
        const hand = within(board).getByTestId("zone-player-hand");
        const handNames = within(hand)
            .getAllByRole("img")
            .map((img) => img.getAttribute("alt"));
        expect(handNames).toEqual(
            expect.arrayContaining(["Lightning Bolt", "Shock"])
        );
        const oppHand = within(board).getByTestId("zone-opponent-hand");
        expect(oppHand.textContent ?? "").not.toContain("Giant Growth");
        expect(
            within(oppHand)
                .queryAllByRole("img")
                .map((img) => img.getAttribute("alt"))
        ).not.toContain("Giant Growth");
    });

    it("says the turn, the step and whose turn it is", async () => {
        const spec: ScenarioSpec = { ...SPEC, phase: "DECLARE_BLOCKERS" };
        view = verdictPositionView(spec, undefined, "me");
        render(
            <VerdictRealBoard
                judgement={{ spec, seat: "me", candidates: [] }}
            />
        );
        const bar = await screen.findByTestId("static-board-phase");
        // Engine turn 5 with no recorded counts: the starting player's third
        // turn (issue #12383), never "Turn 5".
        expect(bar.textContent).toContain("Turn 3");
        expect(bar.textContent).toContain(phaseLabel("DECLARE_BLOCKERS"));
        expect(bar.textContent).toContain("Your turn");
        expect(bar.textContent).toContain("You're on the play");
        // The owner's order (issue #13801).
        expect(bar.textContent).toMatch(
            /^Your turn.*Turn 3You're on the playLand drops/
        );
    });

    it("numbers the turn by the active seat's own count, and says the bottom seat is on the draw (issue #12383)", async () => {
        // Engine turn 10, five turns each, `me` active: the second player's
        // fifth turn — the board the owner saw read as "Turn 10".
        const spec: ScenarioSpec = {
            ...SPEC,
            turn: 10,
            turnsTaken: { me: 5, opp: 5 },
            activePlayer: "me",
        };
        view = verdictPositionView(spec, undefined, "me");
        render(
            <VerdictRealBoard
                judgement={{ spec, seat: "me", candidates: [] }}
            />
        );
        const bar = await screen.findByTestId("static-board-phase");
        expect(bar.textContent).toContain("Turn 5");
        expect(bar.textContent).not.toContain("Turn 10");
        expect(bar.textContent).toContain("Your turn");
        expect(screen.getByTestId("static-board-play-draw").textContent).toBe(
            "You're on the draw"
        );
    });

    it("keeps the starting player on the play after the other seat's extra turn (CR 103.1, CR 500.7)", async () => {
        // `me` started (turns 1 and 4); `opp` took turns 2, 3 (extra) and 5:
        // more turns taken, still on the draw. The counts alone read it the
        // other way round.
        const spec: ScenarioSpec = {
            ...SPEC,
            turn: 5,
            turnsTaken: { me: 2, opp: 3 },
            activePlayer: "opp",
            startingPlayer: "me",
        };
        view = verdictPositionView(spec, undefined, "me");
        render(
            <VerdictRealBoard
                judgement={{ spec, seat: "me", candidates: [] }}
            />
        );
        await screen.findByTestId("static-board-phase");
        expect(screen.getByTestId("static-board-play-draw").textContent).toBe(
            "You're on the play"
        );
    });

    it.each([
        { extra: [], played: 1, label: "Land drops 1/1" },
        {
            extra: [{ name: "Icetill Explorer", owner: "me" as const }],
            played: 1,
            label: "Land drops 1/2",
        },
        {
            extra: [{ name: "Fastbond", owner: "me" as const }],
            played: 3,
            label: "Land drops 3/any",
        },
        // CR 305.2 — an Explore turn: the extra drop a RESOLVED effect
        // granted, carried by the lowered spec rather than a permanent.
        {
            extra: [],
            granted: { me: 1 },
            played: 1,
            label: "Land drops 1/2",
        },
    ])(
        "counts the active seat's land drops against its limit: $label",
        async ({ extra, granted, played, label }) => {
            const spec: ScenarioSpec = {
                ...SPEC,
                cards: [...SPEC.cards, ...extra],
                landsPlayed: { me: played },
                extraLandDropsThisTurn: granted,
            };
            view = verdictPositionView(spec, undefined, "me");
            render(
                <VerdictRealBoard
                    judgement={{ spec, seat: "me", candidates: [] }}
                />
            );
            await screen.findByTestId("static-board-phase");
            expect(
                screen.getByTestId("static-board-land-drops").textContent
            ).toBe(label);
        }
    );

    it("draws face up the other seat's hand cards the deciding seat is looking at (CR 724.4)", async () => {
        // The Verdict v1-1415080f…: a Deep-Cavern Bat trigger at its choice
        // step — the deciding seat looks at the other's hand to pick a card.
        const spec = {
            cards: [
                { name: "Deep-Cavern Bat", owner: "me", summoningSick: true },
                { name: "Wheel of Fortune", owner: "opp", zone: "hand" },
                { name: "Chromatic Star", owner: "opp", zone: "hand" },
            ],
            turn: 7,
            phase: "PRECOMBAT_MAIN",
            priority: "me",
            stack: [
                {
                    abilityId: "deep-cavern-bat-exile",
                    controller: "me",
                    event: {
                        fields: {
                            cardId: {
                                kind: "scalar",
                                value: "69c68c95-b788-43b1-9f22-1b22c5a00b25",
                            },
                            controllerId: { kind: "player", seat: "me" },
                            instanceId: {
                                kind: "object",
                                ref: {
                                    name: "Deep-Cavern Bat",
                                    seat: "me",
                                    zone: "battlefield",
                                },
                            },
                            manaValue: { kind: "scalar", value: 2 },
                            power: { kind: "scalar", value: 1 },
                            toughness: { kind: "scalar", value: 1 },
                            types: { kind: "scalar", value: ["Creature"] },
                            wasCast: { kind: "scalar", value: true },
                        },
                        type: "PERMANENT_ENTERED",
                    },
                    kind: "trigger",
                    name: "Deep-Cavern Bat",
                    resolution: {
                        collected: {
                            "0:$source": [
                                { kind: "scalar", value: "1" },
                                { kind: "scalar", value: "1" },
                                { kind: "player", seat: "me" },
                                {
                                    kind: "object",
                                    ref: {
                                        name: "Deep-Cavern Bat",
                                        seat: "me",
                                        zone: "battlefield",
                                    },
                                },
                                { kind: "scalar", value: "2" },
                                { kind: "player", seat: "me" },
                                { kind: "scalar", value: "1" },
                                { kind: "scalar", value: "Creature" },
                                { kind: "scalar", value: "Bat" },
                                { kind: "scalar", value: "Deep-Cavern Bat" },
                            ],
                        },
                        step: 1,
                    },
                    targets: [{ kind: "player", seat: "opp" }],
                },
            ],
        } as ScenarioSpec;
        view = verdictPositionView(spec, undefined, "me");
        render(
            <VerdictRealBoard
                judgement={{ spec, seat: "me", candidates: [] }}
            />
        );
        const board = await screen.findByTestId("static-board");
        const oppHand = within(board).getByTestId("zone-opponent-hand");
        expect(
            within(oppHand)
                .queryAllByRole("img")
                .map((img) => img.getAttribute("alt"))
        ).toEqual(
            expect.arrayContaining(["Wheel of Fortune", "Chromatic Star"])
        );
    });

    it("marks an attacker blocked once its only blocker has left the battlefield (issue #13826, CR 509.1h)", async () => {
        // Two Grizzly Bears attack; the Llanowar Elves that blocked the
        // second one has died. No live blocker draws an arrow to it.
        const spec: ScenarioSpec = {
            cards: [
                { name: "Grizzly Bears", owner: "me" },
                { name: "Grizzly Bears", owner: "me" },
                { name: "Llanowar Elves", owner: "opp", zone: "graveyard" },
            ],
            turn: 5,
            phase: "DECLARE_BLOCKERS",
            activePlayer: "me",
            combat: {
                attackers: ["Grizzly Bears", { name: "Grizzly Bears", nth: 1 }],
                confirmed: true,
                blockersConfirmed: true,
                departed: {
                    blockers: [
                        {
                            blocking: [1],
                            now: {
                                zone: "graveyard",
                                name: "Llanowar Elves",
                                seat: "opp",
                            },
                        },
                    ],
                },
            },
        };
        view = verdictPositionView(spec, undefined, "me");
        render(
            <VerdictRealBoard
                judgement={{ spec, seat: "me", candidates: [] }}
            />
        );
        const board = await screen.findByTestId("static-board");
        const mine = within(board).getByTestId("zone-player-battlefield");
        const markers = mine.querySelectorAll("[data-blocked]");
        expect(markers).toHaveLength(1);
        expect(markers[0].getAttribute("aria-label")).toBe(
            "Blocked — its blocker, Llanowar Elves, left the battlefield"
        );
    });

    it("falls back to the text board with the builder's reason", () => {
        view = { ok: false, reason: "resolve-top on an empty stack" };
        render(
            <VerdictRealBoard
                judgement={{ spec: SPEC, seat: "me", candidates: [] }}
            />
        );
        expect(screen.getByText(/resolve-top on an empty stack/)).toBeTruthy();
        expect(screen.getByTestId("scenario-board")).toBeTruthy();
        expect(screen.queryByTestId("static-board")).toBeNull();
    });
});
