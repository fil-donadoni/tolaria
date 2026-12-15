// CR 406.2 / 603.2c (issue #12926) — the search executor pays a cast's exile
// cost through the same helper as the live commit, so a "whenever one or more
// cards are put into exile" watcher (Ketramose, the New Dawn) triggers ONCE in
// the Bot's tree exactly as it does in the real game.

import { describe, expect, it } from "vitest";
import { getCardByName } from "../../cards";
import { applyMoveForSearch } from "../applyMove";
import { enumerateMoves } from "../moves";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "../../cards/__tests__/setup.helper";

const CRUISE = getCardByName("Treasure Cruise").id; // {7}{U}, delve
const KETRAMOSE = getCardByName("Ketramose, the New Dawn").id;
const MOUNTAIN = getCardByName("Mountain").id;
const ISLAND = getCardByName("Island").id;

describe("applyMoveForSearch — a delve exile reports CARDS_EXILED (CR 406.2)", () => {
    it("Ketramose resolves once when the Bot delves seven graveyard cards on its turn", () => {
        const BOT = "p2";
        const bot = makePlayer(BOT, {
            hand: [
                makeInstance(CRUISE, {
                    id: "cruise",
                    controllerId: BOT,
                    ownerId: BOT,
                    zone: "hand",
                }),
            ],
            graveyard: Array.from({ length: 7 }, (_, i) =>
                makeInstance(MOUNTAIN, {
                    id: `gy${i}`,
                    controllerId: BOT,
                    ownerId: BOT,
                    zone: "graveyard",
                })
            ),
            battlefield: [
                makeInstance(KETRAMOSE, { id: "ketramose", controllerId: BOT }),
                makeInstance(ISLAND, { id: "isle", controllerId: BOT }),
            ],
        });
        const state = makeState({
            players: [makePlayer("p1"), bot],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
        });
        const move = enumerateMoves(state, BOT).find(
            (m) => m.kind === "cast-spell" && m.cardInstanceId === "cruise"
        );
        expect(move).toBeDefined();
        const next = applyMoveForSearch(state, BOT, move!);
        const nextBot = next.players.find((p) => p.id === BOT)!;
        expect(nextBot.exile).toHaveLength(7);
        // The sandbox resolves the stack: the trigger's "lose 1 life" ran
        // exactly once (seven per-card events would cost seven).
        expect(nextBot.life).toBe(state.players[1].life - 1);
    });
});
