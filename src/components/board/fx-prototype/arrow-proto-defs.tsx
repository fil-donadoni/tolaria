// PROTOTYPE (throwaway) — the end markers of the coloured arrows (issue
// #11687): one per hue x end, since a marker cannot take its path's colour.
import {
    HUE_COLORS,
    protoMarkerId,
    type ArrowProtoHue,
} from "./arrow-proto-paint";

const HUES: ArrowProtoHue[] = ["self", "opponent", "target"];

export default function ArrowProtoDefs({ scope }: { scope: string }) {
    return (
        <>
            {HUES.map((hue) => {
                const c = HUE_COLORS[hue].strong;
                return (
                    <g key={hue}>
                        <marker
                            id={protoMarkerId(scope, hue, "head")}
                            markerWidth="12"
                            markerHeight="12"
                            refX="7"
                            refY="5"
                            orient="auto"
                            markerUnits="userSpaceOnUse"
                        >
                            <path
                                d="M0,0.5 L10.5,5 L0,9.5 Q3.6,5 0,0.5 Z"
                                fill={c}
                            />
                        </marker>
                        {/* block: a flat bar across the line — it stops */}
                        <marker
                            id={protoMarkerId(scope, hue, "bar")}
                            markerWidth="8"
                            markerHeight="20"
                            refX="4"
                            refY="10"
                            orient="auto"
                            markerUnits="userSpaceOnUse"
                        >
                            <rect
                                x="1.5"
                                y="1"
                                width="4"
                                height="18"
                                rx="1.5"
                                fill={c}
                            />
                        </marker>
                        {/* target: a hollow ring with a centre dot — a sight */}
                        <marker
                            id={protoMarkerId(scope, hue, "ring")}
                            markerWidth="18"
                            markerHeight="18"
                            refX="9"
                            refY="9"
                            orient="auto"
                            markerUnits="userSpaceOnUse"
                        >
                            <circle
                                cx="9"
                                cy="9"
                                r="6.5"
                                fill="none"
                                stroke={c}
                                strokeWidth="2.2"
                            />
                            <circle cx="9" cy="9" r="1.8" fill={c} />
                        </marker>
                        <marker
                            id={protoMarkerId(scope, hue, "socket")}
                            markerWidth="16"
                            markerHeight="16"
                            refX="8"
                            refY="8"
                            orient="auto"
                            markerUnits="userSpaceOnUse"
                        >
                            <circle
                                cx="8"
                                cy="8"
                                r="5.5"
                                fill="#111"
                                stroke={c}
                                strokeWidth="2.2"
                            />
                            <circle cx="8" cy="8" r="2" fill={c} />
                        </marker>
                    </g>
                );
            })}
        </>
    );
}
