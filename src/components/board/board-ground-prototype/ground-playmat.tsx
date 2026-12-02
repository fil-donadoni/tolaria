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
                        // v2 (owner, 2026-12-02): a softer falloff — the centre
                        // fades into the art over ~70% of the radius, no mat
                        // edge line.
                        "radial-gradient(ellipse 78% 74% at 50% 50%, color-mix(in oklab, var(--color-surface-base) 96%, transparent) 0%, color-mix(in oklab, var(--color-surface-base) 93%, transparent) 30%, color-mix(in oklab, var(--color-surface-base) 84%, transparent) 48%, color-mix(in oklab, var(--color-surface-base) 68%, transparent) 64%, color-mix(in oklab, var(--color-surface-base) 46%, transparent) 78%, color-mix(in oklab, var(--color-surface-base) 22%, transparent) 90%, transparent 100%)",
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
