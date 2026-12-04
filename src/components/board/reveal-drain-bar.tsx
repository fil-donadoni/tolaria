import { useEffect, useState } from "react";

/** The draining bar of a timed box (issue #11644): full on mount, empty after
 *  `durationMs`. Mount it with a `key` per box so each one starts full. Hidden
 *  under reduced motion — the box's own timer still dismisses it. */
export default function RevealDrainBar({ durationMs }: { durationMs: number }) {
    const [draining, setDraining] = useState(false);

    // Start full, then let it drain from the next frame.
    useEffect(() => {
        const frame = requestAnimationFrame(() => setDraining(true));
        return () => cancelAnimationFrame(frame);
    }, []);

    return (
        <div
            aria-hidden
            className="h-1 w-full overflow-hidden rounded-full bg-[var(--hairline)] motion-reduce:hidden"
        >
            <div
                data-testid="reveal-drain"
                className="h-full bg-accent"
                style={{
                    width: draining ? "0%" : "100%",
                    transition: draining
                        ? `width ${durationMs}ms linear`
                        : "none",
                }}
            />
        </div>
    );
}
