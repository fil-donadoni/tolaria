import { BOARD_PLAYMAT_ART, boardPlaymatArtOpacity } from "./board-playmat";

/** Centre mask: a near-opaque graphite ellipse that fades into the art over
 *  ~70% of the radius, so the cards never sit on the picture (ADR 0103
 *  amendment, issue #11659). Built from the `surface-base` token. */
const CENTRE_MASK = [
    [96, 0],
    [93, 30],
    [84, 48],
    [68, 64],
    [46, 78],
    [22, 90],
]
    .map(
        ([pct, at]) =>
            `color-mix(in oklab, var(--color-surface-base) ${pct}%, transparent) ${at}%`
    )
    .concat("transparent 100%")
    .join(", ");

/** The in-game ground: the Playmat. Lobby illustration fully present at the
 *  edges of the table, a calm near-flat centre under the battlefield rows.
 *  Purely presentational and inert to pointer events; `aria-hidden` keeps the
 *  art out of the card-sharpness probes (they exempt decorative frames). */
export default function BoardPlaymatGround() {
    return (
        <div
            data-board-playmat
            aria-hidden
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={{ background: "var(--color-surface-base)" }}
        >
            <img
                src={BOARD_PLAYMAT_ART}
                alt=""
                className="absolute inset-0 h-full w-full select-none object-cover"
                style={{
                    opacity: boardPlaymatArtOpacity(),
                    filter: "saturate(0.75) brightness(0.8)",
                }}
            />
            <div
                className="absolute inset-0"
                style={{
                    background: `radial-gradient(ellipse 78% 74% at 50% 50%, ${CENTRE_MASK})`,
                }}
            />
            <div
                className="absolute inset-0 opacity-[0.05]"
                style={{
                    backgroundImage: "var(--grain-image)",
                    backgroundSize: "var(--grain-size)",
                }}
            />
            <div
                className="absolute inset-0"
                style={{
                    background:
                        "radial-gradient(ellipse at center, transparent 70%, color-mix(in oklab, var(--color-surface-base) 50%, black) 100%)",
                }}
            />
        </div>
    );
}
