import { tryGetDefinition } from "@convex/cards";
import type { CardInstance, Player } from "~/types/game";
import { displayCardId } from "~/lib/card-utils";

/** Attachment host lookup (CR 303.4 Auras, CR 301.5 Equipment, CR 702.151b
 *  Reconfigure) — the single place the UI resolves what a permanent's
 *  `attachedTo` handle points AT.
 *
 *  `attachedTo` is an opaque id: it names either a permanent on ANY
 *  battlefield (the host may be controlled by the other player — Control
 *  Magic, or an opponent's Aura enchanting your creature) or, for an "enchant
 *  player" Aura (CR 303.4), a `PlayerState.id`. Both shapes resolve to a
 *  display name here so every surface (board badge, pile dialog caption, card
 *  preview) writes the SAME "Attached to: X" text from one derivation.
 *
 *  The host can itself be attached (Power Leak — "Enchant enchantment" — on
 *  Holy Strength on a creature): each link names its OWN host, never the root
 *  of the chain, which is exactly the distinction the board's nested cluster
 *  renders visually. */

/** The permanent `card` is attached to, or undefined when it is unattached /
 *  attached to a player / the host has left the battlefield. */
export function findAttachmentHost(
    card: Pick<CardInstance, "attachedTo">,
    allPlayers: Player[]
): CardInstance | undefined {
    if (!card.attachedTo) return undefined;
    for (const p of allPlayers) {
        for (const c of p.battlefield) {
            if (c.id === card.attachedTo) return c;
        }
    }
    return undefined;
}

/** Display name of `card`'s host — a card name, a player name (CR 303.4
 *  "enchant player"), or null when the card is not attached to anything that
 *  still exists. */
export function attachmentHostName(
    card: Pick<CardInstance, "attachedTo">,
    allPlayers: Player[]
): string | null {
    if (!card.attachedTo) return null;
    const host = findAttachmentHost(card, allPlayers);
    if (host) {
        // Issue #1735 — the host may itself be a face-down permanent under
        // the viewer's OWN control (Power Leak enchanting your own face-down
        // creature): `host.card.id` stays the CR 708.2 sentinel for every
        // viewer including its controller, so the "Attached to: X" line must
        // read the display-only `knownCardId` affordance, exactly like the
        // battlefield tile that same host renders as.
        return tryGetDefinition(displayCardId(host))?.name ?? "permanent";
    }
    const player = allPlayers.find((p) => p.id === card.attachedTo);
    return player ? player.name : null;
}

/** The full "Attached to: X" line, or null when there is nothing to say.
 *  Every UI surface renders this string verbatim — do not re-word it locally. */
export function attachmentLabel(
    card: Pick<CardInstance, "attachedTo">,
    allPlayers: Player[]
): string | null {
    const name = attachmentHostName(card, allPlayers);
    return name ? `Attached to: ${name}` : null;
}

/** Chains deeper than this are cut: a cyclic `attachedTo` must never spin. */
const MAX_ATTACHMENT_DEPTH = 4;

export type AttachmentEntry = {
    card: CardInstance;
    /** 0 = on the host itself; 1+ = on another attachment (an Aura on an Aura,
     *  CR 303.4). */
    depth: number;
};

/** Everything a host carries, chains flattened in reading order: each
 *  attachment is followed by what is attached to IT. `byHost` is keyed by the
 *  DIRECT host. */
export function attachmentsOf(
    hostId: string,
    byHost: ReadonlyMap<string, CardInstance[]>,
    depth = 0
): AttachmentEntry[] {
    if (depth >= MAX_ATTACHMENT_DEPTH) return [];
    return (byHost.get(hostId) ?? []).flatMap((card) => [
        { card, depth },
        ...attachmentsOf(card.id, byHost, depth + 1),
    ]);
}

/** What the corner peek draws: at most `max` attachments of the host itself,
 *  each carrying the ids of those it stands for without drawing them (what is
 *  attached to it, and on the last one everything past `max`). */
export function peekGroups<T extends AttachmentEntry>(
    rows: readonly T[],
    max: number
): { row: T; carries: string[] }[] {
    const groups: { row: T; carries: string[] }[] = [];
    let direct = 0;
    for (const row of rows) {
        if (row.depth === 0) direct++;
        if (row.depth === 0 && direct <= max) groups.push({ row, carries: [] });
        else groups.at(-1)?.carries.push(row.card.id);
    }
    return groups;
}
