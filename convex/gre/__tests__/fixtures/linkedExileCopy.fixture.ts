// Assimilation Aegis (CR 611.2b / 701.3d / 607.2a, issue #11797), compiled from
// its real Oracle row and registered, with the board its tests play on. Shared
// by the GRE test (`copyWhileAttached.test.ts`) and the client and Bot tests
// of the linked exile pick spanning two owners (issue #11828), so each raises
// the pick through the real resolution rather than a hand-built PendingChoice.
import { getCardByName, registerTokenDefinition } from "../../../cards";
import type { CardDefinition } from "../../../cards/types";
import {
    makeInstance,
    makePlayer,
    makeState,
    resolveActivated,
} from "../../../cards/__tests__/setup.helper";
import { grizzlyBears } from "../../../cards/sets/lea/index.cards";
import { getDefinition } from "../../../cards/index";
import { compileCard } from "../../../oracle/compile";
import { oracleCard } from "../../../oracle/__tests__/oracle.fixture";
import { runEffectScript } from "../../effects/interpreter";
import { checkStateBasedActions } from "../../sba";
import {
    buildSpellContext,
    processPendingActionTriggers,
    resolveTopOfStack,
    type CardInstanceState,
    type GameState,
    type StackItem,
} from "../../state";

export const AEGIS_ID = "test-copy-while-attached-aegis";
export const EQUIP = "assimilation-aegis-equip";
export const SERRA = getCardByName("Serra Angel").id;
export const BEARS = grizzlyBears().id;
// Registry seam (ADR 0114): the hand-written module is retired.
export const LIONS = getDefinition("d05b92bd-797e-413f-a8b0-32e0937a1ee0").id;

const outcome = compileCard(
    oracleCard({
        name: "Assimilation Aegis",
        manaCost: "{1}{W}{U}",
        typeLine: "Artifact — Equipment",
        oracleText:
            "When this Equipment enters, exile up to one target creature until this Equipment leaves the battlefield.\nWhenever this Equipment becomes attached to a creature, for as long as this Equipment remains attached to it, that creature becomes a copy of a creature card exiled with this Equipment.\nEquip {2}",
    })
);
if (outcome.state === "unparsed")
    throw new Error(
        `Assimilation Aegis unparsed: ${JSON.stringify(outcome.gaps)}`
    );
export const AEGIS = {
    ...outcome.definition,
    id: AEGIS_ID,
    rarity: "uncommon",
} as CardDefinition;
registerTokenDefinition(AEGIS);

/** p1: the Aegis, Grizzly Bears and Savannah Lions; p2: a Serra Angel. */
export function board(): GameState {
    return makeState({
        players: [
            makePlayer("p1", {
                battlefield: [
                    makeInstance(AEGIS_ID, { id: "aegis" }),
                    makeInstance(BEARS, { id: "bears" }),
                    makeInstance(LIONS, { id: "lions" }),
                ],
            }),
            makePlayer("p2", {
                battlefield: [
                    makeInstance(SERRA, {
                        id: "angel",
                        controllerId: "p2",
                        ownerId: "p2",
                    }),
                ],
            }),
        ],
    });
}

export const onBattlefield = (state: GameState, id: string) =>
    state.players
        .flatMap((p) => p.battlefield)
        .find((c) => c.id === id) as CardInstanceState;

/** The enters trigger, resolved against the Serra Angel: CR 610.3 exile,
 *  stamped as exiled with the Aegis (CR 607.2a). */
export function exileAngel(state: GameState): void {
    const aegis = onBattlefield(state, "aegis");
    const item: StackItem = {
        ...aegis,
        zone: "stack",
        castById: "p1",
        targets: [{ type: "permanent", id: "angel" }],
    };
    runEffectScript(
        buildSpellContext(state, item),
        AEGIS.triggerDescriptors![0]!.effects!
    );
}

/** Equip onto `host`, then the attach trigger goes on the stack. */
export function equip(state: GameState, host: string): void {
    resolveActivated(state, onBattlefield(state, "aegis"), EQUIP, [
        { type: "permanent", id: host },
    ]);
    checkStateBasedActions(state);
    processPendingActionTriggers(state);
}

/** CR 607.2a (issue #11828) — the Aegis's linked pile holding creature cards
 *  of TWO owners (p2's Serra Angel, p1's own Savannah Lions — what a doubled
 *  enters trigger leaves), then equipped onto Grizzly Bears: the attach
 *  trigger has resolved up to p1's pick of which card to copy. */
export function twoOwnerLinkedExilePick(): GameState {
    const state = board();
    exileAngel(state);
    state.players[0].exile.push(
        makeInstance(LIONS, {
            id: "exiled-lions",
            zone: "exile",
            exiledBySourceId: "aegis",
        })
    );
    equip(state, "bears");
    resolveTopOfStack(state);
    return state;
}
