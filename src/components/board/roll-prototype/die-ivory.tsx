// PROTOTYPE (throwaway, issue #11680) — variant A: carved ivory, still CSS 3D.
// Each face is re-lit every frame from a lamp that stays put while the die
// turns; a thin bevel and inked, sunken numerals give it a surface.
import { useRef } from "react";
import DieFrame from "./die-frame";
import { apply, dot, FACES, TRI_H, type V3 } from "./die-solid";
import { moveFrame, useThrow } from "./die-throw";

const LAMP: V3 = [-0.46, -0.68, 0.571];
const HALF: V3 = [-0.26, -0.384, 0.886]; // between lamp and viewer
const TRI = "polygon(50% 0,0 100%,100% 100%)";

export type DieProps = {
    value: number;
    hue: string;
    side: 1 | -1;
    delay?: number;
    landed?: boolean;
    lit?: boolean;
    size?: number;
};

export default function DieIvory({
    value,
    hue,
    side,
    delay = 0,
    landed = false,
    lit = false,
    size = 78,
}: DieProps) {
    const box = size * 2.1;
    const h = size * TRI_H;
    const body = useRef<HTMLDivElement>(null);
    const shadow = useRef<HTMLDivElement>(null);
    const solid = useRef<HTMLDivElement>(null);
    useThrow({
        value,
        side,
        delay,
        landed,
        lit,
        paint: (p, glow) => {
            moveFrame(body.current, shadow.current, p, box);
            const el = solid.current;
            if (!el) return;
            const m = p.turn;
            el.style.transform = `matrix3d(${[m[0][0], m[1][0], m[2][0], 0, m[0][1], m[1][1], m[2][1], 0, m[0][2], m[1][2], m[2][2], 0, 0, 0, 0, 1].map((v) => v.toFixed(5)).join(",")})`;
            el.style.setProperty("--glow", glow.toFixed(3));
            FACES.forEach((f, i) => {
                const n = apply(m, f.n);
                const s = (el.children[i] as HTMLElement).style;
                const diffuse = Math.max(0, dot(n, LAMP));
                const shine = Math.pow(Math.max(0, dot(n, HALF)), 26);
                s.setProperty("--lum", `${(44 + diffuse * 62).toFixed(1)}%`);
                s.setProperty("--shine", (shine * 0.75).toFixed(3));
                s.setProperty("--rim", `${((1 - n[2]) * 11).toFixed(1)}%`);
            });
        },
    });
    return (
        <DieFrame box={box} bodyRef={body} shadowRef={shadow}>
            <div className="absolute inset-0" style={{ perspective: size * 9 }}>
                <div
                    ref={solid}
                    className="absolute left-1/2 top-1/2"
                    style={{ transformStyle: "preserve-3d" }}
                >
                    {FACES.map((f, i) => {
                        const o = f.apex.map((v, k) => (v - f.x[k] / 2) * size);
                        const won = i + 1 === value;
                        return (
                            <div
                                key={i}
                                className="absolute left-0 top-0"
                                style={{
                                    width: size,
                                    height: h,
                                    transformOrigin: "0 0",
                                    transform: `matrix3d(${[...f.x, 0, ...f.y, 0, ...f.n, 0, ...o, 1].join(",")})`,
                                    backfaceVisibility: "hidden",
                                    clipPath: TRI,
                                    // the bevel: one step lighter than its face
                                    background:
                                        "color-mix(in srgb, #fffaf0 calc(var(--lum) + 14%), #4a3520)",
                                }}
                            >
                                <div
                                    className="absolute inset-0 flex items-end justify-center tabular-nums"
                                    style={{
                                        transform: "scale(.93)",
                                        transformOrigin: "50% 66.7%",
                                        clipPath: TRI,
                                        paddingBottom: h * 0.13,
                                        fontSize: size * 0.31,
                                        fontWeight: 800,
                                        letterSpacing: "-0.04em",
                                        background: `radial-gradient(70% 60% at 38% 42%, rgba(255,255,255,var(--shine)), transparent), linear-gradient(170deg, transparent 40%, rgba(88,52,20,.2)), linear-gradient(color-mix(in srgb, ${hue} var(--rim), transparent), color-mix(in srgb, ${hue} var(--rim), transparent)), color-mix(in srgb, #f6ecd6 var(--lum), #4a3520)`,
                                        color: won
                                            ? `color-mix(in srgb, color-mix(in srgb, ${hue} 62%, #000) calc(var(--glow) * 100%), #1b1714)`
                                            : "#1b1714",
                                        textShadow:
                                            "0 1px 0 rgba(255,255,255,.5), 0 -1px 1px rgba(0,0,0,.3)",
                                    }}
                                >
                                    {i + 1 === 6 || i + 1 === 9 ? (
                                        <span className="underline decoration-2 underline-offset-2">
                                            {i + 1}
                                        </span>
                                    ) : (
                                        i + 1
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </DieFrame>
    );
}
