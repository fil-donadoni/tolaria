// PROTOTYPE (throwaway, issue #11680) — variants B (obsidian) and C (glass):
// a small canvas painted by die-shader.ts. Paints only while the die moves.
import { useEffect, useRef } from "react";
import DieFrame from "./die-frame";
import type { DieProps } from "./die-ivory";
import { dieGl, type DieGl } from "./die-shader";
import { moveFrame, useThrow } from "./die-throw";

type DieTracedProps = DieProps & { glass: boolean };

export default function DieTraced({
    value,
    hue,
    side,
    glass,
    delay = 0,
    landed = false,
    lit = false,
    size = 78,
}: DieTracedProps) {
    const box = size * 2.1;
    const px = Math.round(box * Math.min(2, window.devicePixelRatio || 1));
    const body = useRef<HTMLDivElement>(null);
    const shadow = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const gl = useRef<DieGl | null>(null);
    useEffect(() => {
        if (!canvas.current) return;
        const g = dieGl(canvas.current, glass, hue);
        gl.current = g;
        return () => {
            g?.free();
            gl.current = null;
        };
    }, [glass, hue, px]);
    useThrow({
        value,
        side,
        delay,
        landed,
        lit,
        paint: (p, glow) => {
            moveFrame(body.current, shadow.current, p, box);
            gl.current?.draw(p.turn, glow, value);
        },
    });
    return (
        <DieFrame box={box} bodyRef={body} shadowRef={shadow}>
            <canvas
                ref={canvas}
                width={px}
                height={px}
                style={{ width: box, height: box }}
            />
        </DieFrame>
    );
}
