// PROTOTYPE (throwaway, issue #11680) — what every rich die shares: the box it
// lands in and a contact shadow that tightens as it comes down.
import type { ReactNode, RefObject } from "react";

type DieFrameProps = {
    box: number;
    bodyRef: RefObject<HTMLDivElement | null>;
    shadowRef: RefObject<HTMLDivElement | null>;
    children: ReactNode;
};

export default function DieFrame({
    box,
    bodyRef,
    shadowRef,
    children,
}: DieFrameProps) {
    return (
        <div className="relative" style={{ width: box, height: box }}>
            <div
                ref={shadowRef}
                aria-hidden
                className="absolute left-1/2 rounded-full"
                style={{
                    bottom: -box * 0.03,
                    width: box * 0.8,
                    height: box * 0.2,
                    transform: "translateX(-50%)",
                    background:
                        "radial-gradient(closest-side, rgba(0,0,0,.95), rgba(0,0,0,.55) 45%, transparent)",
                }}
            />
            <div ref={bodyRef} className="absolute inset-0">
                {children}
            </div>
        </div>
    );
}
