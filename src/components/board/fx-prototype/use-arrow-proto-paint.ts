// PROTOTYPE (throwaway) — the paint of one board arrow under `?arrows=`
// (issue #11687), or null for today's gold filament.
import { useContext } from "react";
import { GameContext } from "~/hooks/useGameContext";
import type { TargetArrow } from "~/lib/target-arrow-geometry";
import {
    arrowPaint,
    arrowProtoKind,
    type ArrowPaint,
} from "./arrow-proto-paint";
import { useArrowProto } from "./arrow-proto-variant";

export function useArrowProtoPaint(arrow: TargetArrow): ArrowPaint | null {
    const { variant } = useArrowProto();
    const ctx = useContext(GameContext);
    if (!import.meta.env.DEV || variant === "0" || !ctx) return null;
    const kind = arrowProtoKind(arrow);
    if (!kind) return null;
    // The decider of a combat arrow is its source's controller: the attacking
    // player declares the attack (CR 508.1a), the defending one the block
    // (CR 509.1a). A target's decider does not change its hue.
    let decider: string | undefined;
    if (kind !== "target")
        for (const p of ctx.allPlayers) {
            const card = p.battlefield.find((c) => c.id === arrow.fromId);
            if (card) {
                decider = card.controllerId;
                break;
            }
        }
    return arrowPaint(kind, decider, ctx.playerId, variant);
}
