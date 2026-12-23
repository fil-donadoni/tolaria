// The shortcut's test board (CR 733.2a): Splinter Twin on Deceiver Exarch, the
// proposer holding priority in their precombat main phase. One repetition is
// activate the granted copy ability → the copy enters → its trigger's mode
// "untap target permanent you control" → target the original → resolve.
import { getCardByName } from "../../cards";
import type { ScenarioSpec } from "../../debugScenarioSpec";
import { buildStateFromScenario } from "../scenarioBuilder";
import { createInitialGameState, type PlayerInput } from "../setup";
import type { CardInstanceState, GameState } from "../state";
import type { ShortcutStep } from "../types";

export const TWIN_ABILITY = "splinter-twin-copy";
export const UNTAP_MODE = "untap-yours";

function player(id: string): PlayerInput {
    const filler = getCardByName("Plains");
    return {
        id,
        name: id,
        bgColor: "#000000",
        deck: {
            id: `deck-${id}`,
            name: "test",
            format: "freeform",
            cards: Array.from({ length: 60 }, () => ({
                cardId: filler.id,
                cardName: filler.name,
            })),
        },
    };
}

/** `host` carries the Twin: "Deceiver Exarch" loops, "Grizzly Bears" does
 *  not (its copy untaps nothing). */
export function twinBoard(
    host = "Deceiver Exarch",
    seats: [string, string] = ["p1", "p2"]
): GameState {
    const spec = {
        cards: [
            {
                name: host,
                owner: "me",
                zone: "battlefield",
                summoningSick: false,
            },
            {
                name: "Splinter Twin",
                owner: "me",
                zone: "battlefield",
                attachedTo: host,
            },
            {
                name: "Grizzly Bears",
                owner: "opp",
                zone: "battlefield",
                summoningSick: false,
            },
        ],
        phase: "PRECOMBAT_MAIN",
        turn: 3,
    } as ScenarioSpec;
    return buildStateFromScenario(
        createInitialGameState([player(seats[0]), player(seats[1])], 0x732),
        spec
    );
}

export function onBattlefield(
    state: GameState,
    name: string
): CardInstanceState {
    const def = getCardByName(name);
    const card = state.players
        .flatMap((p) => p.battlefield)
        .find((c) => !c.isToken && (c.card as { id?: string }).id === def.id);
    if (!card) throw new Error(`${name} not on the battlefield`);
    return card;
}

/** Tokens the proposer controls — one per repetition taken. */
export function tokenCount(state: GameState, seat: string): number {
    return state.players
        .find((p) => p.id === seat)!
        .battlefield.filter((c) => c.isToken).length;
}

/** The proposer's choices for one repetition of the Twin loop. */
export function twinSteps(hostId: string): ShortcutStep[] {
    return [
        {
            kind: "activate-ability",
            cardInstanceId: hostId,
            abilityId: TWIN_ABILITY,
        },
        {
            kind: "resolution-choice",
            choiceKind: "trigger-mode",
            cardInstanceIds: [UNTAP_MODE],
        },
        {
            kind: "submit-target",
            targets: [{ type: "permanent", id: hostId }],
        },
    ];
}
