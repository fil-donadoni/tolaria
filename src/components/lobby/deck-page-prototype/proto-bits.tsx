// PROTOTYPE — throwaway. Small blocks more than one variant reads.
import ManaSymbol from "~/components/cards/mana-symbol";
import { Banner } from "~/components/ui/banner";
import type { LobbyDeck } from "~/lib/deckTypes";
import type { DeckModel } from "./deck-model";

export function Illegal({ deck }: { deck: LobbyDeck }) {
    if (deck.isLegal) return null;
    return (
        <Banner tone="danger" role="status">
            <p className="font-semibold">
                This deck is not legal for its format.
            </p>
            <ul className="mt-1 flex flex-col gap-0.5">
                {deck.reasons.map((r) => (
                    <li key={`${r.code}:${r.message}`}>{r.message}</li>
                ))}
            </ul>
        </Banner>
    );
}

/** Asked (pips) against given (sources), as shares of the deck's whole mana. */
export function ManaBalance({ model }: { model: DeckModel }) {
    const pips = Math.max(
        1,
        model.mana.reduce((n, m) => n + m.pips, 0)
    );
    const sources = Math.max(
        1,
        model.mana.reduce((n, m) => n + m.sources, 0)
    );
    return (
        <table className="w-full type-secondary tabular-nums">
            <thead>
                <tr className="text-text-muted">
                    <th className="w-7" aria-label="Colour" />
                    <th className="pb-1 text-left font-normal">Pips asked</th>
                    <th className="w-3" aria-hidden />
                    <th className="pb-1 text-left font-normal">Sources</th>
                </tr>
            </thead>
            <tbody>
                {model.mana.map((m) => (
                    <tr key={m.color}>
                        <td className="py-1">
                            <ManaSymbol symbol={m.color} className="size-5" />
                        </td>
                        <td>
                            <Meter
                                share={m.pips / pips}
                                n={m.pips}
                                fill="bg-accent"
                            />
                        </td>
                        <td aria-hidden />
                        <td>
                            <Meter
                                share={m.sources / sources}
                                n={m.sources}
                                fill="bg-secondary-accent"
                            />
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

function Meter({ share, n, fill }: { share: number; n: number; fill: string }) {
    return (
        <span className="flex items-center gap-2">
            <span className="h-2 min-w-0 flex-1 bg-surface-elevated">
                <span
                    className={`block h-full rounded-r-sm ${fill}`}
                    style={{ width: `${share * 100}%` }}
                />
            </span>
            <span className="w-6 text-right text-text">{n}</span>
        </span>
    );
}
