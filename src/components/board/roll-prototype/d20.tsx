// PROTOTYPE (throwaway) — a CSS-only 3D twenty-sided die: 20 clipped
// triangles placed with matrix3d, tumbling then settling on `value`.
import { useMemo } from "react";
import { d20Faces } from "./d20-geometry";

type D20Props = { value: number; hue: string; delay?: number; size?: number };

export default function D20({ value, hue, delay = 0, size = 78 }: D20Props) {
    const { faces, h } = useMemo(() => d20Faces(size), [size]);
    const box = size * 2.1;
    return (
        <div
            className="relative"
            style={{ width: box, height: box, perspective: 700 }}
        >
            <div
                className="absolute left-1/2 top-1/2 d20-drop"
                style={{
                    transformStyle: "preserve-3d",
                    animationDelay: `${delay}ms`,
                }}
            >
                <div
                    className="d20-tumble"
                    style={{
                        transformStyle: "preserve-3d",
                        animationDelay: `${delay}ms`,
                    }}
                >
                    <div
                        style={{
                            transformStyle: "preserve-3d",
                            transform: faces[value - 1].show,
                        }}
                    >
                        {faces.map((f, i) => (
                            <div
                                key={i}
                                className="absolute left-0 top-0 flex items-end justify-center font-bold tabular-nums"
                                style={{
                                    width: size,
                                    height: h,
                                    paddingBottom: h * 0.12,
                                    fontSize: size * 0.3,
                                    color: "#14161a",
                                    transformOrigin: "0 0",
                                    transform: f.place,
                                    backfaceVisibility: "hidden",
                                    clipPath: "polygon(50% 0,0 100%,100% 100%)",
                                    background: `linear-gradient(180deg, color-mix(in srgb, #efe9da ${f.shade * 100}%, #000), color-mix(in srgb, #efe9da ${f.shade * 82}%, ${hue}))`,
                                }}
                            >
                                {i + 1}
                            </div>
                        ))}
                    </div>
                </div>
            </div>
            <div
                className="absolute bottom-1 left-1/2 h-3 w-2/3 -translate-x-1/2 rounded-full bg-black/60 blur-md"
                aria-hidden
            />
        </div>
    );
}
