// The Brain's mulligan view carries each own-hand card's identity, colours,
// mana cost, land flag and produced colours, plus play or draw (issue #12021),
// filled from a REAL hand through the real wire projection and view builder —
// and the keep / mulligan decision is unchanged by the new fields (ADR 0186
// Decision 8: a missing quantity, not a preference). The bottoming reads them
// (issue #13676): what the kept lands cannot cast goes first.
//
// CR 103.1 — the starting player takes the first turn (on the play).
// CR 103.5 — the London mulligan: declare, then bottom one card per mulligan.

import { describe, expect, it } from "vitest";
import { getCardByName } from "@convex/cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import type { GameState, MulliganState } from "@convex/gre/state";
import { projectPublicState } from "@convex/gameProjections";
import type { Phase } from "@convex/gre";
import { chooseMulliganBottoms, decideBotAction, type BotView } from "../brain";
import { buildBotView } from "../bot-view";

const HUMAN = "u1-p1";
const BOT = "u1-p2";

/** A MULLIGAN state with the bot's hand built from `botCards` (names) and the
 *  human's hidden hand from `humanCards`. `botStarts` picks the starting
 *  player (the first turn's active player). */
function makeGame(opts: {
    botCards: string[];
    humanCards?: string[];
    botStarts: boolean;
    botMulligansTaken?: number;
    bottomCount?: number;
}): GameState {
    const hand = (owner: string, names: string[], tag: string) =>
        names.map((name, i) =>
            makeInstance(getCardByName(name).id, {
                id: `${tag}-${i}`,
                controllerId: owner,
                ownerId: owner,
                zone: "hand",
            })
        );
    const taken = opts.botMulligansTaken ?? 0;
    const mulligan: MulliganState = {
        mulligansTaken: [0, taken],
        declarations: [null, null],
        locked: [true, opts.bottomCount !== undefined],
        declaringPlayerId: opts.bottomCount !== undefined ? "" : BOT,
        bottoming: opts.bottomCount !== undefined,
    };
    const state = makeState({
        players: [
            makePlayer(HUMAN, {
                hand: hand(HUMAN, opts.humanCards ?? [], "human"),
                library: [],
            }),
            makePlayer(BOT, {
                hand: hand(BOT, opts.botCards, "bot"),
                library: [],
            }),
        ],
        phase: "MULLIGAN" as Phase,
        activePlayerId: opts.botStarts ? BOT : HUMAN,
        priorityPlayerId: BOT,
        mulligan,
    });
    if (opts.bottomCount !== undefined) {
        state.pendingChoices = [
            {
                id: "mull-bottom",
                kind: "mulligan-bottom",
                playerId: BOT,
                count: opts.bottomCount,
            } as never,
        ];
    }
    return state;
}

function viewOf(state: GameState): BotView {
    return buildBotView(projectPublicState(state, 1, BOT), BOT);
}

describe("mulligan view carries identity, colours, cost and play/draw (issue #12021)", () => {
    it("fills every per-card field from the bot's real hand", () => {
        const view = viewOf(
            makeGame({
                botCards: ["Lightning Helix", "Savannah", "Forest"],
                botStarts: true,
            })
        );
        expect(view.mulliganHand).toEqual([
            {
                id: "bot-0",
                name: "Lightning Helix",
                isLand: false,
                colors: ["W", "R"],
                manaCost: { W: 1, R: 1 },
                producedColors: [],
            },
            {
                id: "bot-1",
                name: "Savannah",
                isLand: true,
                // CR 105.2c — a land with no cost or colour indicator is
                // colourless, whatever it taps for.
                colors: [],
                producedColors: ["W", "G"],
            },
            {
                id: "bot-2",
                name: "Forest",
                isLand: true,
                colors: [],
                producedColors: ["G"],
            },
        ]);
    });

    it("on the play when the bot is the starting player, on the draw otherwise (CR 103.1)", () => {
        const cards = ["Forest", "Lightning Bolt"];
        expect(
            viewOf(makeGame({ botCards: cards, botStarts: true }))
                .mulliganOnThePlay
        ).toBe(true);
        expect(
            viewOf(makeGame({ botCards: cards, botStarts: false }))
                .mulliganOnThePlay
        ).toBe(false);
    });

    it("holds nothing from the opponent's hidden hand", () => {
        const view = viewOf(
            makeGame({
                botCards: ["Forest", "Lightning Bolt"],
                humanCards: ["Counterspell", "Island"],
                botStarts: false,
            })
        );
        const hand = JSON.stringify(view.mulliganHand);
        expect(hand).not.toContain("human-");
        expect(hand).not.toContain("Counterspell");
        expect(hand).not.toContain("Island");
        expect(view.mulliganHand?.map((c) => c.id)).toEqual(["bot-0", "bot-1"]);
    });
});

describe("the new fields change no keep-or-mulligan decision (issue #12021, ADR 0186 Decision 8)", () => {
    // A fixed set of hands: the declaration on the full view equals the
    // declaration on the same view stripped back to the pre-#12021 shape
    // (`id` + `isLand`, no play/draw).
    const HANDS: string[][] = [
        ["Forest", "Forest", "Forest", "Forest", "Forest", "Forest", "Forest"],
        ["Lightning Bolt", "Lightning Bolt", "Counterspell", "Lightning Helix"],
        ["Forest", "Savannah", "Lightning Helix", "Grizzly Bears", "Island"],
        ["City of Brass", "Birds of Paradise", "Lightning Bolt", "Taiga"],
        [
            "Island",
            "Counterspell",
            "Counterspell",
            "Island",
            "Island",
            "Island",
        ],
    ];

    function stripped(view: BotView): BotView {
        const rest: BotView = { ...view };
        delete rest.mulliganOnThePlay;
        return {
            ...rest,
            mulliganHand: view.mulliganHand?.map((c) => ({
                id: c.id,
                isLand: c.isLand,
            })) as BotView["mulliganHand"],
        };
    }

    it("keep / mulligan is identical, on the play and on the draw", () => {
        for (const botCards of HANDS) {
            for (const botStarts of [true, false]) {
                const view = viewOf(makeGame({ botCards, botStarts }));
                expect(decideBotAction(view)).toEqual(
                    decideBotAction(stripped(view))
                );
            }
        }
    });

    it("the bottoming reads the view's colours: the spell no kept land casts goes first (issue #13676)", () => {
        const view = viewOf(
            makeGame({
                botCards: [
                    "Forest",
                    "Forest",
                    "Forest",
                    "Lightning Bolt",
                    "Grizzly Bears",
                    "Grizzly Bears",
                    "Grizzly Bears",
                ],
                botStarts: true,
                botMulligansTaken: 1,
                bottomCount: 1,
            })
        );
        // CR 103.5 — one card on the bottom; no Mountain for the Bolt.
        expect(decideBotAction(view)).toEqual({
            kind: "mulligan-bottom",
            cardInstanceIds: ["bot-3"],
        });
        // Read without colours, the trailing spell would go instead.
        const colourBlind = (view.mulliganHand ?? []).map((c) => ({
            id: c.id,
            isLand: c.isLand,
            producedColors: [],
        }));
        expect(chooseMulliganBottoms(colourBlind, 1)).toEqual(["bot-6"]);
    });
});
