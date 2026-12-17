// PROTOTYPE (throwaway) — arrow colour as a pure function of (who decided
// the arrow, who is viewing, kind), PRD #11670 § Colour roles: self green,
// opponent rose, target violet whoever chose it; kinds also differ by more
// than hue (line style in A, arrow end in B).
import type { TargetArrow } from "~/lib/target-arrow-geometry";
import type { ArrowProtoVariant } from "./arrow-proto-variant";

export type ArrowProtoKind = "attack" | "block" | "target";
export type ArrowProtoHue = "self" | "opponent" | "target";
export type ArrowProtoEnd = "head" | "bar" | "ring";

export interface ArrowPaint {
    hue: ArrowProtoHue;
    /** CSS colour of the core and the aura. */
    color: string;
    /** CSS colour of the hairline and the end marker. */
    strong: string;
    dash?: string;
    end: ArrowProtoEnd;
    /** Combat arrows keep the origin socket (issue #9500). */
    socket: boolean;
}

export const HUE_COLORS: Record<
    ArrowProtoHue,
    { color: string; strong: string }
> = {
    self: {
        color: "var(--color-signal-self)",
        strong: "var(--color-signal-self-strong)",
    },
    opponent: {
        color: "var(--color-signal-opponent)",
        strong: "var(--color-signal-opponent-strong)",
    },
    target: {
        color: "var(--color-signal-target)",
        strong: "var(--color-signal-target-strong)",
    },
};

/** The arrow's kind from its geometry key (`attack:` / `block:` combat keys;
 *  every stack-item arrow is a target). Manual Mode arrows → null. */
export function arrowProtoKind(arrow: TargetArrow): ArrowProtoKind | null {
    if (arrow.key.startsWith("attack:")) return "attack";
    if (arrow.key.startsWith("block:")) return "block";
    if (arrow.stackItemId) return "target";
    return null;
}

export function arrowPaint(
    kind: ArrowProtoKind,
    deciderId: string | undefined,
    viewerId: string,
    variant: Exclude<ArrowProtoVariant, "0">
): ArrowPaint {
    const hue: ArrowProtoHue =
        kind === "target"
            ? "target"
            : deciderId === viewerId
              ? "self"
              : "opponent";
    const { color, strong } = HUE_COLORS[hue];
    const socket = kind !== "target";
    if (variant === "A")
        return {
            hue,
            color,
            strong,
            socket,
            end: "head",
            dash:
                kind === "block"
                    ? "9 6"
                    : kind === "target"
                      ? "0.1 6"
                      : undefined,
        };
    return {
        hue,
        color,
        strong,
        socket,
        end: kind === "attack" ? "head" : kind === "block" ? "bar" : "ring",
    };
}

/** Marker ids, scoped by the layer's own head id so the board layer and the
 *  focus layer never share one. */
export const protoMarkerId = (
    scope: string,
    hue: ArrowProtoHue,
    end: ArrowProtoEnd | "socket"
) => `${scope}-proto-${hue}-${end}`;
