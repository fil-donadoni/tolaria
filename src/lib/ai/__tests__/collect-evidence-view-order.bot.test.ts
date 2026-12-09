// The live Bot's collect-evidence exile view orders its candidates exactly as
// the server-side view the search plans with (issue #11728).
//
// `buildCastExileChoiceView` (`src/lib/ai/bot-view.ts`) sorts the evidence
// candidates itself, off the public projection, and hands them to the same
// `chooseCastExileCost` the search feeds `castExileViewFor`
// (`convex/gre/paymentPicks.ts`, `cheapestFirst`). Among equal-mana-value
// cards the server breaks ties on the DEFINITION id; a client still breaking
// them on the instance id would exile a different card than the search charged
// whenever the two orders disagree — the board below makes them disagree.

import { describe, expect, it } from "vitest";
import { getCardByName } from "@convex/cards";
import {
    makeInstance,
    makePlayer,
    makeState,
} from "@convex/cards/__tests__/setup.helper";
import { projectPublicState } from "@convex/gameProjections";
import { castExileViewFor } from "@convex/gre/paymentPicks";
import type { PendingCast } from "@convex/gre/state";
import { buildBotView } from "../bot-view";

const BOT = "u1-p2";
const HUMAN = "u1-p1";

/** Two different mana-value-1 spells, so mana value ties and the definition
 *  id decides. Instance ids are assigned AGAINST the definition-id order, so
 *  an instance-id tie-break reads the pair the other way round. */
function tiedGraveyard() {
    const [first, second] = [
        getCardByName("Brainstorm").id,
        getCardByName("Lightning Bolt").id,
    ].sort((a, b) => a.localeCompare(b));
    return [
        makeInstance(second, {
            id: "a-instance",
            controllerId: BOT,
            ownerId: BOT,
            zone: "graveyard",
        }),
        makeInstance(first, {
            id: "b-instance",
            controllerId: BOT,
            ownerId: BOT,
            zone: "graveyard",
        }),
    ];
}

/** The Bot's cast parked on a collect-evidence exile pick. */
function parkedEvidenceCast(): PendingCast {
    return {
        playerId: BOT,
        cardInstanceId: "spell",
        manaCost: { generic: 1 },
        tappedLandIds: [],
        exileFromGraveyardChoice: {
            count: 0,
            minTotalManaValue: 1,
            excludeInstanceId: "spell",
        },
    };
}

describe("collect-evidence candidate order — client view matches the server view (issue #11728)", () => {
    it("orders equal-mana-value candidates by definition id, as cheapestFirst does", () => {
        const pendingCast = parkedEvidenceCast();
        const state = makeState({
            players: [
                makePlayer(HUMAN),
                makePlayer(BOT, { graveyard: tiedGraveyard() }),
            ],
            activePlayerId: BOT,
            priorityPlayerId: BOT,
            phase: "PRECOMBAT_MAIN",
            pendingCast,
        });

        const server = castExileViewFor(
            state.players[1],
            pendingCast.exileFromGraveyardChoice
        );
        const client = buildBotView(
            projectPublicState(state, 1, BOT),
            BOT
        ).castExileChoice;

        expect(server?.candidateIds).toEqual(["b-instance", "a-instance"]);
        expect(client?.candidateIds).toEqual(server?.candidateIds);
    });
});
