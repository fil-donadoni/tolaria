// PROTOTYPE (throwaway) — variant C.
import { artSrc, GRAIN } from "./ground-proto-params";

interface Props {
    art: number;
    intensity: number;
}

/** Full art, dimmed: the illustration covers the whole field, cards included,
 *  held back only by opacity and grading. The phase.rs recipe, darker. */
export default function GroundFullArt({ art, intensity }: Props) {
    return (
        <div
            data-ground-proto="C"
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={{ background: "#050607" }}
        >
            <img
                src={artSrc(art)}
                alt=""
                className="absolute inset-0 h-full w-full select-none object-cover"
                style={{
                    opacity: Math.min(1, 0.32 * intensity),
                    filter: "saturate(0.6) brightness(0.7)",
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
                        "radial-gradient(ellipse at center, transparent 50%, rgba(0,0,0,0.55) 100%)",
                }}
            />
        </div>
    );
}
