// The seat medallion (issue #11676) in each ring state, from fixed props — the
// longest name and a three-digit life included, since they are what would move
// the box: every specimen keeps the same footprint.
import SeatMedallion from "~/components/board/seat-medallion";
import SeatMatchPips from "~/components/board/seat-match-pips";
import { GameContext, type GameContextValue } from "~/hooks/useGameContext";
import { Specimen, Where } from "./lib";

const STATES: {
    label: string;
    name: string;
    life: number;
    ring: "self" | "opponent" | null;
}[] = [
    {
        label: "your turn — lit in the self hue",
        name: "Jace",
        life: 20,
        ring: "self",
    },
    {
        label: "their turn — lit in the opponent hue",
        name: "Liliana",
        life: 7,
        ring: "opponent",
    },
    {
        label: "not this seat's turn — dark",
        name: "An extremely long nickname",
        life: 120,
        ring: null,
    },
];

export default function SeatMedallionSpecimens() {
    return (
        <Specimen
            label="seat medallion — ring, initial, life pill, name, Bo3 game pips"
            tone="now"
            note="the ring and the pill's edge light in the seat's hue on that seat's turn; with no avatar chosen the initial sits in the ring"
        >
            <div className="flex flex-wrap gap-3">
                {STATES.map((s) => (
                    <div
                        key={s.label}
                        data-seat-medallion-specimen={s.ring ?? "none"}
                        className="flex flex-col gap-1.5"
                    >
                        <div className="w-fit px-3 py-2">
                            <SeatMedallion
                                name={s.name}
                                life={
                                    <span className="text-2xl font-semibold leading-none tabular-nums text-text">
                                        {s.life}
                                    </span>
                                }
                                ring={s.ring}
                                pips={
                                    <GameContext
                                        value={
                                            {
                                                matchScore: {
                                                    gameNumber: 2,
                                                    scores: {
                                                        [s.name]:
                                                            s.life > 100
                                                                ? 0
                                                                : 1,
                                                    },
                                                },
                                            } as unknown as GameContextValue
                                        }
                                    >
                                        <SeatMatchPips
                                            playerId={s.name}
                                            tooltip
                                        />
                                    </GameContext>
                                }
                            />
                        </div>
                        <span className="type-secondary text-text-muted">
                            {s.label}
                        </span>
                    </div>
                ))}
            </div>
            <Where>
                seat-medallion.tsx · seatMedallionRing (board-chrome-v4.ts)
            </Where>
        </Specimen>
    );
}
