// PROTOTYPE (throwaway) — variant A.
import { artSrc, GRAIN } from "./ground-proto-params";

interface Props {
    art: number;
    intensity: number;
}

/** Playmat: the illustration is fully present at the EDGES of the table and
 *  the playing area is a calm, near-flat dark centre — the cards never sit on
 *  the picture. The centre mask is an ellipse sized to the battlefield rows. */
export default function GroundPlaymat({ art, intensity }: Props) {
    const artOpacity = Math.min(1, 0.6 * intensity);
    return (
        <div
            data-ground-proto="A"
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={{ background: "var(--color-surface-base)" }}
        >
            <img
                src={artSrc(art)}
                alt=""
                className="absolute inset-0 h-full w-full select-none object-cover"
                style={{
                    opacity: artOpacity,
                    filter: "saturate(0.75) brightness(0.8)",
                }}
            />
            {/* calm centre: opaque dark ellipse, feathered into the art */}
            <div
                className="absolute inset-0"
                style={{
                    background:
                        "radial-gradient(ellipse 62% 58% at 50% 50%, color-mix(in oklab, var(--color-surface-base) 97%, transparent) 0%, color-mix(in oklab, var(--color-surface-base) 95%, transparent) 62%, color-mix(in oklab, var(--color-surface-base) 55%, transparent) 84%, transparent 100%)",
                }}
            />
            {/* the mat's edge: one hairline ellipse where the centre ends */}
            <div
                className="absolute left-1/2 top-1/2 h-[112%] w-[122%] -translate-x-1/2 -translate-y-1/2 rounded-[50%]"
                style={{
                    border: "1px solid color-mix(in oklab, var(--color-text-primary) 9%, transparent)",
                }}
            />
            <div
                className="absolute inset-0 opacity-[0.05]"
                style={{ backgroundImage: GRAIN }}
            />
            <div
                className="absolute inset-0"
                style={{
                    background:
                        "radial-gradient(ellipse at center, transparent 70%, rgba(0,0,0,0.5) 100%)",
                }}
            />
        </div>
    );
}
