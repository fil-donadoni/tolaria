// The opening roll's d20 (issue #11681) at rest, from fixed props: the winner's
// lit number, the loser's plain one, and the flat drawing a browser without
// WebGL2 gets.
import GlassD20 from "~/components/board/glass-d20";
import { Specimen, Where } from "./lib";

const DICE: {
    label: string;
    value: number;
    seat: "self" | "opponent";
    won: boolean;
    flat: boolean;
}[] = [
    {
        label: "you, the higher roll — number lit",
        value: 20,
        seat: "self",
        won: true,
        flat: false,
    },
    {
        label: "the opponent, the lower roll",
        value: 9,
        seat: "opponent",
        won: false,
        flat: false,
    },
    {
        label: "without WebGL2",
        value: 17,
        seat: "self",
        won: true,
        flat: true,
    },
];

export default function OpeningRollSpecimen() {
    return (
        <Specimen
            label="opening roll — cut-glass d20"
            tone="now"
            note="glass in the seat's hue; opposite faces add up to 21, 6 and 9 are underlined, the winner's number lights"
        >
            <div className="flex flex-wrap gap-6 bg-background p-3">
                {DICE.map((d) => (
                    <div
                        key={d.label}
                        data-d20-specimen
                        className="flex flex-col items-center gap-3"
                    >
                        <GlassD20
                            value={d.value}
                            seat={d.seat}
                            size={164}
                            landed
                            won={d.won}
                            flat={d.flat}
                        />
                        <span className="type-secondary text-text-muted">
                            {d.label}
                        </span>
                    </div>
                ))}
            </div>
            <Where>glass-d20.tsx · d20-shader.ts · opening-roll.ts</Where>
        </Specimen>
    );
}
