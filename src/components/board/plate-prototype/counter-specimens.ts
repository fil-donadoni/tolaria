// PROTOTYPE (throwaway) — the counter specimens both medallion prototypes show
// (desktop `?medal=`, phone `?phone=`). `mc=1` shows all six (the stress case),
// otherwise the first two.
import { Ban, Clock, Gauge, Skull, Star, Zap } from "lucide-react";

export const COUNTER_SPECIMENS = [
    { icon: Skull, n: "3", tip: "3 poison counters — a player with 10 loses" },
    { icon: Zap, n: "2", tip: "2 energy counters — spent on energy costs" },
    { icon: Star, n: "1", tip: "1 experience counter" },
    {
        icon: Gauge,
        n: "4",
        tip: "Speed 4 — rises once on each of your turns when an opponent loses life",
    },
    { icon: Ban, n: "", tip: "Can't cast spells for the rest of the game" },
    { icon: Clock, n: "12:40", tip: "Match clock — time left for this player" },
];

export type CounterSpecimen = (typeof COUNTER_SPECIMENS)[number];

export function counterSpecimens(crowded: boolean): CounterSpecimen[] {
    return crowded ? COUNTER_SPECIMENS : COUNTER_SPECIMENS.slice(0, 2);
}
