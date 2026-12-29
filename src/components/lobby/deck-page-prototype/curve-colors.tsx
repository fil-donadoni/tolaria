// PROTOTYPE — throwaway. The deck's colours beside the curve: cards and
// sources on one grid. `bars` draws each colour's share of the spells.
import { cn } from "~/lib/utils";
import { ColorMark } from "./curve-shared";
import { COLOR_BG, COLOR_NAME, total, type DeckModel } from "./deck-model";

export default function CurveColors({
    model,
    bars = false,
}: {
    model: DeckModel;
    bars?: boolean;
}) {
    const most = Math.max(1, ...model.colors.map((c) => total(c.rows)));
    return (
        <table className="w-full type-secondary tabular-nums">
            <thead>
                <tr className="h-7 text-text-muted">
                    <th
                        className="text-left type-panel-title text-parchment"
                        colSpan={bars ? 2 : 1}
                    >
                        Colours
                    </th>
                    <th className="w-16 text-right font-normal">Cards</th>
                    <th className="w-20 text-right font-normal">Sources</th>
                </tr>
            </thead>
            <tbody>
                {model.colors.map((c) => (
                    <tr key={c.key} className="h-8">
                        <td>
                            <span className="flex items-center gap-2 pr-4 text-text">
                                <ColorMark color={c.key} />
                                <span aria-hidden>{COLOR_NAME[c.key]}</span>
                            </span>
                        </td>
                        {bars && (
                            <td className="w-28">
                                <span
                                    className={cn(
                                        "block h-2 rounded-r-sm",
                                        COLOR_BG[c.key]
                                    )}
                                    style={{
                                        width: `${(total(c.rows) / most) * 100}%`,
                                    }}
                                />
                            </td>
                        )}
                        <td className="text-right text-parchment">
                            {total(c.rows)}
                        </td>
                        <td className="text-right text-parchment">
                            {c.sources ?? "–"}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
