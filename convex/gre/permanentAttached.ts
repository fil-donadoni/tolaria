// "Becomes attached" (CR 701.3) — the one event every attach path queues.
//
// CR 701.3a: To attach an Aura, Equipment, or Fortification to an object or
//   player means to take it from where it currently is and put it onto that
//   object or player.
// CR 701.3b: If an effect tries to attach an Aura, Equipment, or
//   Fortification to the object or player it's already attached to, the
//   effect does nothing.
//
// Two choke points call this module, never a card: the on-battlefield move
// (`attachOnBattlefield` in `gre/state.ts` — Equip, Reconfigure, the `attach`
// Op, an Aura moved to a new host) and the entry announcement
// (`emitPermanentEntered` — an Aura spell resolving onto its target, a
// reanimated Aura, anything entering already attached). Nothing here moves a
// card; it only reads the attachment's `attachedTo` after the move and queues
// `PERMANENT_ATTACHED` for the next trigger scan.

import type { GameState, CardInstanceState } from "./state";
import type { CardType, TargetSelection } from "../cards/types";
import { findOnBattlefield } from "./lookup";
import { declareFeedbackEvent } from "./feedbackEvents";

/** The host `attachment` is attached to right now, as a target selection: a
 *  permanent on the battlefield, else a player (an Aura with enchant player,
 *  CR 303.4). Undefined when it is attached to nothing this game can find. */
function currentHost(
    state: GameState,
    hostId: string
): { host: TargetSelection; hostTypes: CardType[] } | undefined {
    const permanent = findOnBattlefield(state, hostId);
    if (permanent) {
        return {
            host: { type: "permanent", id: hostId },
            hostTypes: permanent.card.types.slice(),
        };
    }
    if (state.players.some((p) => p.id === hostId)) {
        return { host: { type: "player", id: hostId }, hostTypes: [] };
    }
    return undefined;
}

/** CR 701.3a — queue `PERMANENT_ATTACHED` for `attachment`, which has just
 *  become attached to its current `attachedTo`. The caller owns the CR 701.3b
 *  "already attached there" check: it calls this only on a real change. A
 *  no-op when the attachment is attached to nothing this game can find. */
export function queuePermanentAttached(
    state: GameState,
    attachment: CardInstanceState
): void {
    const hostId = attachment.attachedTo;
    if (hostId === undefined) return;
    const found = currentHost(state, hostId);
    if (found === undefined) return;
    // CR 701.3a — an Equipment or an Aura attaching is declared for the board
    // (a Fortification has no kind of its own).
    const kind = attachment.subtypes.includes("Aura")
        ? "aura-attached"
        : attachment.subtypes.includes("Equipment")
          ? "equipped"
          : undefined;
    if (kind) {
        declareFeedbackEvent(state, {
            kind,
            attachmentId: attachment.id,
            host: found.host as { type: "player" | "permanent"; id: string },
        });
    }
    state.pendingEvents = (state.pendingEvents ?? []).concat([
        {
            type: "PERMANENT_ATTACHED",
            attachmentId: attachment.id,
            controllerId: attachment.controllerId,
            host: found.host,
            hostTypes: found.hostTypes,
        },
    ]);
}
